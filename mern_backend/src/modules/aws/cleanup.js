import { pool, query } from '../../db/pool.js';
import { createAwsClients } from '../../integrations/providers/aws/client/awsClients.js';
import { decryptSecret } from '../../utils/crypto.js';
import { AbortMultipartUploadCommand, DeleteObjectsCommand, ListMultipartUploadsCommand, ListObjectVersionsCommand, DeleteBucketPolicyCommand, DeleteBucketCommand, GetBucketTaggingCommand } from '@aws-sdk/client-s3';
import { DeleteDistributionCommand, GetDistributionConfigCommand, UpdateDistributionCommand, GetDistributionCommand, DeleteOriginAccessControlCommand, GetOriginAccessControlCommand, GetOriginAccessControlConfigCommand } from '@aws-sdk/client-cloudfront';
import { DeleteRepositoryCommand, DescribeRepositoriesCommand, ListTagsForResourceCommand as EcrTags } from '@aws-sdk/client-ecr';
import { DeleteAppCommand, GetAppCommand, ListTagsForResourceCommand as AmplifyTags } from '@aws-sdk/client-amplify';
import { DeleteExpressGatewayServiceCommand, DescribeExpressGatewayServiceCommand, DeleteServiceCommand, DescribeServicesCommand, UpdateServiceCommand, ListTagsForResourceCommand as EcsTags, ListTaskDefinitionsCommand, DescribeTaskDefinitionCommand, DeregisterTaskDefinitionCommand } from '@aws-sdk/client-ecs';
import { DeleteSecretCommand, ListSecretsCommand } from '@aws-sdk/client-secrets-manager';
import { DeleteLogGroupCommand, DescribeLogGroupsCommand, ListTagsLogGroupCommand } from '@aws-sdk/client-cloudwatch-logs';
import { BatchGetBuildsCommand, BatchGetProjectsCommand, DeleteProjectCommand, ListBuildsForProjectCommand, StopBuildCommand } from '@aws-sdk/client-codebuild';
import { DeleteListenerCommand, DeleteLoadBalancerCommand, DeleteTargetGroupCommand, DescribeListenersCommand, DescribeLoadBalancersCommand, DescribeTagsCommand, DescribeTargetGroupsCommand } from '@aws-sdk/client-elastic-load-balancing-v2';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const serviceTag = (tags, serviceId) => (tags ?? []).some((tag) => (tag.Key ?? tag.key) === 'shipyard:service-id' && (tag.Value ?? tag.value) === String(serviceId));
const awsError = (code, message) => Object.assign(new Error(message), { status: 409, code });
const isAwsResourceMissing = (error) => ['LoadBalancerNotFound', 'TargetGroupNotFound', 'ListenerNotFound', 'ServiceNotFoundException', 'ClusterNotFoundException', 'ResourceNotFoundException'].includes(error?.name);

export function hasAwsResources(config = {}) {
  const a = config.aws ?? {};
  return Boolean(a.bucket || a.artifactBucket || a.codeBuildProjectName || a.codeBuildLogGroup || a.distributionId || a.originAccessControlId || a.repositoryName || a.appId || a.amplifyAppId || a.expressServiceArn || a.ecsServiceName || a.logGroup || a.managedLoadBalancerArn || a.managedTargetGroupArn || (a.secretArns && Object.keys(a.secretArns).length));
}

export function awsConfigsForCleanup(serviceConfig = {}, snapshots = []) {
  const configs = [];
  if (hasAwsResources(serviceConfig)) configs.push(serviceConfig.aws);
  for (const snapshot of snapshots) {
    if (snapshot?.provider?.type !== 'aws') continue;
    const meta = snapshot.provider.awsMeta;
    if (hasAwsResources({ aws: meta })) configs.push({ ...meta,
      accountId: snapshot.aws?.accountId ?? meta?.accountId,
      connectionId: snapshot.aws?.connectionId ?? meta?.connectionId,
      deploymentType: snapshot.aws?.deploymentType ?? meta?.deploymentType,
    });
  }
  const seen = new Set();
  return configs.filter((config) => {
    const key = JSON.stringify(config);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}

export async function assertNoAwsCleanupPending(serviceId) {
  const { rows } = await query("SELECT service_config #>> '{aws,cleanup,status}' AS state FROM services WHERE service_id=$1", [serviceId]);
  if (['pending', 'running', 'failed'].includes(rows[0]?.state)) throw awsError('AWS_CLEANUP_PENDING', 'AWS cleanup is pending or failed. Retry service deletion after cleanup succeeds.');
}

export async function requestAwsServiceCleanup(userId, projectId, serviceId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const found = await client.query(`SELECT s.service_config FROM services s JOIN projects p ON p.project_id=s.project_id
      WHERE s.service_id=$1 AND s.project_id=$2 AND p.user_id=$3 FOR UPDATE OF s`, [serviceId, projectId, userId]);
    if (!found.rows.length) { await client.query('COMMIT'); return false; }
    const config = found.rows[0].service_config ?? {};
    const history = await client.query('SELECT config_snapshot FROM deployments WHERE service_id=$1', [serviceId]);
    if (!awsConfigsForCleanup(config, history.rows.map((item) => item.config_snapshot)).length) { await client.query('COMMIT'); return false; }
    const state = config.aws?.cleanup?.status;
    if (state === 'complete') { await client.query('COMMIT'); return false; }
    if (state === 'pending' || state === 'running') { await client.query('COMMIT'); return true; }
    const active = await client.query("SELECT COUNT(*)::int AS n FROM deployments WHERE service_id=$1 AND status=ANY($2)", [serviceId, ['queued', 'validating', 'building', 'deploying', 'rolling_back']]);
    if (active.rows[0].n) throw awsError('ACTIVE_DEPLOYMENTS', 'Cancel active deployments before AWS cleanup.');
    await client.query(`UPDATE services SET service_config=jsonb_set(COALESCE(service_config,'{}'::jsonb),'{aws,cleanup}',
      COALESCE(service_config->'aws'->'cleanup','{}'::jsonb) || jsonb_build_object('status','pending','requestedAt',NOW(),'error',NULL),true) WHERE service_id=$1`, [serviceId]);
    await client.query('COMMIT');
    return true;
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function requestAwsProjectCleanup(userId, projectId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query(`SELECT s.service_id,s.service_config FROM services s JOIN projects p ON p.project_id=s.project_id
      WHERE s.project_id=$1 AND p.user_id=$2 ORDER BY s.service_id FOR UPDATE OF s`, [projectId, userId]);
    const awsRows = [];
    for (const row of locked.rows) {
      const history = await client.query('SELECT config_snapshot FROM deployments WHERE service_id=$1', [row.service_id]);
      row.snapshots = history.rows.map((item) => item.config_snapshot);
      if (awsConfigsForCleanup(row.service_config, row.snapshots).length) awsRows.push(row);
    }
    const ids = awsRows.map((row) => row.service_id);
    if (ids.length) {
      const active = await client.query("SELECT COUNT(*)::int AS n FROM deployments WHERE service_id=ANY($1) AND status=ANY($2)", [ids, ['queued', 'validating', 'building', 'deploying', 'rolling_back']]);
      if (active.rows[0].n) throw awsError('ACTIVE_DEPLOYMENTS', 'Cancel active deployments before AWS cleanup.');
      for (const row of awsRows) {
        const state = row.service_config?.aws?.cleanup?.status;
        if (state === 'complete' || state === 'pending' || state === 'running') continue;
        await client.query(`UPDATE services SET service_config=jsonb_set(COALESCE(service_config,'{}'::jsonb),'{aws,cleanup}',
          COALESCE(service_config->'aws'->'cleanup','{}'::jsonb) || jsonb_build_object('status','pending','requestedAt',NOW(),'error',NULL),true) WHERE service_id=$1`, [row.service_id]);
      }
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
  const pending = await query(`SELECT s.service_id,s.service_config FROM services s JOIN projects p ON p.project_id=s.project_id WHERE s.project_id=$1 AND p.user_id=$2`, [projectId, userId]);
  let remaining = 0;
  for (const service of pending.rows) {
    const history = await query('SELECT config_snapshot FROM deployments WHERE service_id=$1', [service.service_id]);
    if (awsConfigsForCleanup(service.service_config, history.rows.map((item) => item.config_snapshot)).length
      && service.service_config?.aws?.cleanup?.status !== 'complete') remaining += 1;
  }
  return remaining;
}

async function waitFor(check, label, max = 60) {
  for (let i = 0; i < max; i += 1) {
    const done = await check();
    if (done) return;
    await sleep(5000);
  }
  throw new Error(`${label} deletion is still in progress`);
}

async function deleteDistribution(clients, id, serviceId) {
  let current;
  try { current = await clients.cloudFront.send(new GetDistributionConfigCommand({ Id: id })); }
  catch (e) { if (e.name === 'NoSuchDistribution') return; throw e; }
  const dist = await clients.cloudFront.send(new GetDistributionCommand({ Id: id }));
  if (!String(dist.Distribution?.Config?.Comment ?? '').includes(`shipyard-service:${serviceId}`)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'CloudFront distribution ownership check failed.');
  if (current.DistributionConfig.Enabled) {
    const disabled = { ...current.DistributionConfig, Enabled: false };
    await clients.cloudFront.send(new UpdateDistributionCommand({ Id: id, IfMatch: current.ETag, DistributionConfig: disabled }));
    current = await clients.cloudFront.send(new GetDistributionConfigCommand({ Id: id }));
  }
  await waitFor(async () => (await clients.cloudFront.send(new GetDistributionCommand({ Id: id }))).Distribution?.Status === 'Deployed', 'CloudFront disable');
  try { await clients.cloudFront.send(new DeleteDistributionCommand({ Id: id, IfMatch: current.ETag })); }
  catch (e) { if (e.name !== 'NoSuchDistribution') throw e; }
  await waitFor(async () => { try { await clients.cloudFront.send(new GetDistributionCommand({ Id: id })); return false; } catch (e) { if (e.name === 'NoSuchDistribution') return true; throw e; } }, 'CloudFront distribution');
}

async function deleteBucketContents(clients, bucket) {
  let keyMarker;
  let versionIdMarker;
  let versionsTruncated;
  do {
    let listed;
    try { listed = await clients.s3.send(new ListObjectVersionsCommand({ Bucket: bucket, KeyMarker: keyMarker, VersionIdMarker: versionIdMarker })); }
    catch (error) { if (error.name === 'NoSuchBucket') return false; throw error; }
    const objects = [...(listed.Versions ?? []), ...(listed.DeleteMarkers ?? [])]
      .map((item) => ({ Key: item.Key, VersionId: item.VersionId }));
    if (objects.length) {
      const result = await clients.s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: objects, Quiet: true } }));
      if (result.Errors?.length) throw awsError('AWS_S3_OBJECT_DELETE_FAILED', 'Some S3 object versions could not be removed; cleanup will retry.');
    }
    versionsTruncated = Boolean(listed.IsTruncated);
    keyMarker = versionsTruncated ? listed.NextKeyMarker : undefined;
    versionIdMarker = versionsTruncated ? listed.NextVersionIdMarker : undefined;
  } while (versionsTruncated);

  let uploadKeyMarker;
  let uploadIdMarker;
  let uploadsTruncated;
  do {
    let listed;
    try { listed = await clients.s3.send(new ListMultipartUploadsCommand({ Bucket: bucket, KeyMarker: uploadKeyMarker, UploadIdMarker: uploadIdMarker })); }
    catch (error) { if (error.name === 'NoSuchBucket') return false; throw error; }
    for (const upload of listed.Uploads ?? []) {
      await clients.s3.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: upload.Key, UploadId: upload.UploadId }))
        .catch((error) => { if (error.name !== 'NoSuchUpload' && error.name !== 'NoSuchBucket') throw error; });
    }
    uploadsTruncated = Boolean(listed.IsTruncated);
    uploadKeyMarker = uploadsTruncated ? listed.NextKeyMarker : undefined;
    uploadIdMarker = uploadsTruncated ? listed.NextUploadIdMarker : undefined;
  } while (uploadsTruncated);

  const remainingVersions = await clients.s3.send(new ListObjectVersionsCommand({ Bucket: bucket, MaxKeys: 1 }));
  const remainingUploads = await clients.s3.send(new ListMultipartUploadsCommand({ Bucket: bucket, MaxUploads: 1 }));
  if (remainingVersions.Versions?.length || remainingVersions.DeleteMarkers?.length || remainingUploads.Uploads?.length) {
    throw awsError('AWS_S3_BUCKET_NOT_EMPTY', 'S3 objects or multipart uploads remain; cleanup will retry before deleting the bucket.');
  }
  return true;
}

export async function deleteOwnedResources(clients, serviceId, aws) {
  if (Array.isArray(aws)) {
    for (const resourceConfig of aws) await deleteOwnedResources(clients, serviceId, resourceConfig);
    return;
  }
  const kind = aws.deploymentType;
  if (aws.codeBuildProjectName) {
    const projects = await clients.codebuild.send(new BatchGetProjectsCommand({ names: [aws.codeBuildProjectName] }));
    const project = projects.projects?.[0];
    if (project) {
      if (!project.tags?.some((tag) => tag.key === 'shipyard:service-id' && tag.value === String(serviceId))) throw awsError('AWS_RESOURCE_NOT_OWNED', 'CodeBuild project ownership check failed.');
      let nextToken;
      do {
        const listed = await clients.codebuild.send(new ListBuildsForProjectCommand({ projectName: aws.codeBuildProjectName, sortOrder: 'DESCENDING', nextToken }));
        for (let i = 0; i < (listed.ids ?? []).length; i += 100) {
          const builds = await clients.codebuild.send(new BatchGetBuildsCommand({ ids: listed.ids.slice(i, i + 100) }));
          for (const build of builds.builds ?? []) if (['IN_PROGRESS', 'QUEUED'].includes(build.buildStatus)) await clients.codebuild.send(new StopBuildCommand({ id: build.id }));
        }
        nextToken = listed.nextToken;
      } while (nextToken);
      await waitFor(async () => {
        let token;
        do {
          const listed = await clients.codebuild.send(new ListBuildsForProjectCommand({ projectName: aws.codeBuildProjectName, sortOrder: 'DESCENDING', nextToken: token }));
          for (let i = 0; i < (listed.ids ?? []).length; i += 100) {
            const builds = await clients.codebuild.send(new BatchGetBuildsCommand({ ids: listed.ids.slice(i, i + 100) }));
            if ((builds.builds ?? []).some((build) => ['IN_PROGRESS', 'QUEUED'].includes(build.buildStatus))) return false;
          }
          token = listed.nextToken;
        } while (token);
        return true;
      }, 'CodeBuild jobs');
      await clients.codebuild.send(new DeleteProjectCommand({ name: aws.codeBuildProjectName }));
    }
  }
  if (kind === 'ecs_express' && aws.expressServiceArn) {
    let described;
    try { described = await clients.ecs.send(new DescribeExpressGatewayServiceCommand({ serviceArn: aws.expressServiceArn })); }
    catch (error) { if (!isAwsResourceMissing(error)) throw error; }
    if (described?.service && !['DELETED', 'INACTIVE'].includes(described.service.status)) {
      const ownership = await clients.ecs.send(new EcsTags({ resourceArn: aws.expressServiceArn }));
      if (!serviceTag(ownership.tags, serviceId)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'ECS Express service ownership check failed.');
      try { await clients.ecs.send(new DeleteExpressGatewayServiceCommand({ serviceArn: aws.expressServiceArn })); }
      catch (error) { if (!isAwsResourceMissing(error)) throw error; }
      await waitFor(async () => { try { const r = await clients.ecs.send(new DescribeExpressGatewayServiceCommand({ serviceArn: aws.expressServiceArn })); return ['DELETED', 'INACTIVE'].includes(r.service?.status); } catch (error) { if (isAwsResourceMissing(error)) return true; throw error; } }, 'ECS Express service');
    }
  }
  if (kind === 'ecs_fargate' && aws.clusterArn && aws.ecsServiceName) {
    let described;
    try { described = await clients.ecs.send(new DescribeServicesCommand({ cluster: aws.clusterArn, services: [aws.ecsServiceName] })); }
    catch (error) { if (!isAwsResourceMissing(error)) throw error; }
    const service = described?.services?.find((item) => item.status !== 'INACTIVE');
    if (service) {
      const arn = aws.ecsServiceArn ?? service.serviceArn;
      if (!arn) throw awsError('AWS_RESOURCE_OWNERSHIP_UNVERIFIABLE', 'ECS service ARN is unavailable; cleanup will not delete by name alone.');
      const tags = await clients.ecs.send(new EcsTags({ resourceArn: arn }));
      if (!serviceTag(tags.tags, serviceId)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'ECS service ownership check failed.');
      await clients.ecs.send(new UpdateServiceCommand({ cluster: aws.clusterArn, service: aws.ecsServiceName, desiredCount: 0 })).catch((error) => { if (!isAwsResourceMissing(error)) throw error; });
      await waitFor(async () => { try { const d = await clients.ecs.send(new DescribeServicesCommand({ cluster: aws.clusterArn, services: [aws.ecsServiceName] })); const current = d.services?.[0]; return !current || current.status === 'INACTIVE' || (current.runningCount === 0 && current.pendingCount === 0); } catch (error) { if (isAwsResourceMissing(error)) return true; throw error; } }, 'ECS Fargate tasks');
      await clients.ecs.send(new DeleteServiceCommand({ cluster: aws.clusterArn, service: aws.ecsServiceName, force: true })).catch((error) => { if (!isAwsResourceMissing(error)) throw error; });
      await waitFor(async () => { try { const d = await clients.ecs.send(new DescribeServicesCommand({ cluster: aws.clusterArn, services: [aws.ecsServiceName] })); return !d.services?.length || d.services[0].status === 'INACTIVE'; } catch (error) { if (isAwsResourceMissing(error)) return true; throw error; } }, 'ECS Fargate service');
    }
    let nextToken;
    do {
      const defs = await clients.ecs.send(new ListTaskDefinitionsCommand({ familyPrefix: `shipyard-${String(serviceId).toLowerCase().replace(/[^a-z0-9-]/g, '-')}`, status: 'ACTIVE', nextToken }));
      for (const taskDefinitionArn of defs.taskDefinitionArns ?? []) {
        const task = await clients.ecs.send(new DescribeTaskDefinitionCommand({ taskDefinition: taskDefinitionArn, include: ['TAGS'] }));
        if (serviceTag(task.tags, serviceId)) await clients.ecs.send(new DeregisterTaskDefinitionCommand({ taskDefinition: taskDefinitionArn }));
      }
      nextToken = defs.nextToken;
    } while (nextToken);
  }
  if (aws.managedLoadBalancerArn) {
    if (await assertElbv2Owned(clients, aws.managedLoadBalancerArn, serviceId)) {
      const listeners = await clients.elbv2.send(new DescribeListenersCommand({ LoadBalancerArn: aws.managedLoadBalancerArn })).catch((error) => { if (isAwsResourceMissing(error)) return { Listeners: [] }; throw error; });
      for (const listener of listeners.Listeners ?? []) {
        if (!await assertElbv2Owned(clients, listener.ListenerArn, serviceId)) continue;
        await clients.elbv2.send(new DeleteListenerCommand({ ListenerArn: listener.ListenerArn })).catch((error) => { if (!isAwsResourceMissing(error)) throw error; });
      }
      await clients.elbv2.send(new DeleteLoadBalancerCommand({ LoadBalancerArn: aws.managedLoadBalancerArn })).catch((error) => { if (!isAwsResourceMissing(error)) throw error; });
      await waitFor(async () => {
        try { return !(await clients.elbv2.send(new DescribeLoadBalancersCommand({ LoadBalancerArns: [aws.managedLoadBalancerArn] }))).LoadBalancers?.length; }
        catch (error) { if (isAwsResourceMissing(error)) return true; throw error; }
      }, 'Fargate load balancer');
    }
  }
  if (aws.managedTargetGroupArn) {
    if (await assertElbv2Owned(clients, aws.managedTargetGroupArn, serviceId)) {
      await clients.elbv2.send(new DeleteTargetGroupCommand({ TargetGroupArn: aws.managedTargetGroupArn })).catch((error) => { if (!isAwsResourceMissing(error)) throw error; });
    }
  }
  for (const logGroup of [...new Set([aws.logGroup, aws.codeBuildLogGroup].filter(Boolean))]) {
    const found = await clients.logs.send(new DescribeLogGroupsCommand({ logGroupNamePrefix: logGroup }));
    if (found.logGroups?.some((g) => g.logGroupName === logGroup)) {
      const tags = await clients.logs.send(new ListTagsLogGroupCommand({ logGroupName: logGroup }));
      if (tags.tags?.['shipyard:service-id'] !== serviceId) throw awsError('AWS_RESOURCE_NOT_OWNED', 'CloudWatch log group ownership check failed.');
      await clients.logs.send(new DeleteLogGroupCommand({ logGroupName: logGroup }));
    }
  }
  if (kind === 'amplify' && aws.appId) {
    const app = await clients.amplify.send(new GetAppCommand({ appId: aws.appId })).catch((e) => { if (e.name === 'NotFoundException') return { app: null }; throw e; });
    if (!app.app) return;
    const tags = await clients.amplify.send(new AmplifyTags({ resourceArn: app.app?.appArn }));
    if (!serviceTag(Object.entries(tags.tags ?? {}).map(([key,value]) => ({ key, value })), serviceId)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'Amplify app ownership check failed.');
    await clients.amplify.send(new DeleteAppCommand({ appId: aws.appId }));
    await waitFor(async () => { try { await clients.amplify.send(new GetAppCommand({ appId: aws.appId })); return false; } catch (e) { if (e.name === 'NotFoundException') return true; throw e; } }, 'Amplify app');
  }
  if (aws.distributionId) await deleteDistribution(clients, aws.distributionId, serviceId);
  if (aws.originAccessControlId) {
    try {
      const oac = await clients.cloudFront.send(new GetOriginAccessControlCommand({ Id: aws.originAccessControlId }));
      if (!String(oac.OriginAccessControl?.Description ?? '').includes(`SHIPYARD service ${serviceId}`)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'CloudFront origin access control ownership check failed.');
      const config = await clients.cloudFront.send(new GetOriginAccessControlConfigCommand({ Id: aws.originAccessControlId }));
      await clients.cloudFront.send(new DeleteOriginAccessControlCommand({ Id: aws.originAccessControlId, IfMatch: config.ETag }));
    } catch (e) { if (e.name !== 'NoSuchOriginAccessControl') throw e; }
  }
  for (const bucket of [...new Set([aws.bucket, aws.artifactBucket].filter(Boolean))]) {
    const tags = await getBucketTags(clients, bucket);
    if (tags && !serviceTag(tags, serviceId)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'S3 bucket ownership check failed.');
    if (tags?.length === 0) throw awsError('AWS_RESOURCE_OWNERSHIP_UNVERIFIABLE', 'S3 bucket has no ownership tags; cleanup will not delete it.');
    if (tags) {
    const emptied = await deleteBucketContents(clients, bucket);
    if (!emptied) continue;
    await clients.s3.send(new DeleteBucketPolicyCommand({ Bucket: bucket })).catch((e) => { if (!['NoSuchBucketPolicy', 'NoSuchBucket'].includes(e.name)) throw e; });
    await clients.s3.send(new DeleteBucketCommand({ Bucket: bucket })).catch((e) => { if (e.name !== 'NoSuchBucket') throw e; });
    }
  }
  if (aws.repositoryName) {
    const repo = await clients.ecr.send(new DescribeRepositoriesCommand({ repositoryNames: [aws.repositoryName] })).then((r) => r.repositories?.[0]).catch((e) => { if (e.name === 'RepositoryNotFoundException') return null; throw e; });
    if (repo) {
      const tags = await clients.ecr.send(new EcrTags({ resourceArn: repo.repositoryArn }));
      if (!serviceTag(tags.tags, serviceId)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'ECR repository ownership check failed.');
      await clients.ecr.send(new DeleteRepositoryCommand({ repositoryName: aws.repositoryName, force: true }));
    }
  }
  await deleteOwnedSecrets(clients, serviceId);
}

async function assertElbv2Owned(clients, resourceArn, serviceId) {
  let exists;
  try {
    if (resourceArn.includes(':loadbalancer/')) exists = (await clients.elbv2.send(new DescribeLoadBalancersCommand({ LoadBalancerArns: [resourceArn] }))).LoadBalancers?.length > 0;
    else if (resourceArn.includes(':targetgroup/')) exists = (await clients.elbv2.send(new DescribeTargetGroupsCommand({ TargetGroupArns: [resourceArn] }))).TargetGroups?.length > 0;
    else if (resourceArn.includes(':listener/')) exists = (await clients.elbv2.send(new DescribeListenersCommand({ ListenerArns: [resourceArn] }))).Listeners?.length > 0;
    else throw awsError('AWS_RESOURCE_OWNERSHIP_UNVERIFIABLE', 'Could not identify the AWS load-balancing resource type.');
  } catch (error) { if (isAwsResourceMissing(error)) return false; throw error; }
  if (!exists) return false;
  let result;
  try { result = await clients.elbv2.send(new DescribeTagsCommand({ ResourceArns: [resourceArn] })); }
  catch (error) { if (isAwsResourceMissing(error)) return false; throw error; }
  if (!serviceTag(result.TagDescriptions?.[0]?.Tags, serviceId)) throw awsError('AWS_RESOURCE_NOT_OWNED', 'Fargate ingress resource ownership check failed.');
  return true;
}

async function getBucketTags(clients, bucket) {
  try { return (await clients.s3.send(new GetBucketTaggingCommand({ Bucket: bucket }))).TagSet ?? []; }
  catch (e) { if (e.name === 'NoSuchBucket') return null; throw e; }
}

async function deleteOwnedSecrets(clients, serviceId) {
  let nextToken;
  do {
    const response = await clients.secrets.send(new ListSecretsCommand({ NextToken: nextToken, Filters: [{ Key: 'tag-key', Values: ['shipyard:service-id'] }] }));
    for (const secret of response.SecretList ?? []) {
      if (!serviceTag(secret.Tags, serviceId)) continue;
      await clients.secrets.send(new DeleteSecretCommand({ SecretId: secret.ARN, ForceDeleteWithoutRecovery: true }));
    }
    nextToken = response.NextToken;
  } while (nextToken);
}

export async function runPendingAwsCleanup() {
  const { rows } = await query(`WITH candidate AS (
      SELECT s.service_id,s.project_id,s.provider_connection_id,p.user_id FROM services s JOIN projects p ON p.project_id=s.project_id
      WHERE (s.service_config->'aws'->'cleanup'->>'status'='pending'
          OR (s.service_config->'aws'->'cleanup'->>'status'='running' AND (s.service_config->'aws'->'cleanup'->>'leaseUntil')::timestamptz < NOW())
          OR (s.service_config->'aws'->'cleanup'->>'status'='failed' AND COALESCE((s.service_config->'aws'->'cleanup'->>'retryAt')::timestamptz,NOW()) <= NOW()))
      ORDER BY s.updated_at LIMIT 1 FOR UPDATE OF s SKIP LOCKED
    )
    UPDATE services s SET service_config=jsonb_set(COALESCE(s.service_config,'{}'::jsonb),'{aws,cleanup}',
      COALESCE(s.service_config->'aws'->'cleanup','{}'::jsonb) || jsonb_build_object('status','running','startedAt',NOW(),'leaseUntil',NOW()+INTERVAL '4 hours'),true)
    FROM candidate c
    WHERE s.service_id=c.service_id
    RETURNING s.service_id,s.project_id,s.provider_connection_id,s.service_config,c.user_id`);
  if (!rows.length) return false;
  const row = rows[0];
  const serviceId = String(row.service_id);
  const config = row.service_config?.aws ?? {};
  let clients = [];
  try {
    const history = await query('SELECT config_snapshot FROM deployments WHERE service_id=$1', [serviceId]);
    const resourceConfigs = awsConfigsForCleanup(row.service_config, history.rows.map((item) => item.config_snapshot));
    const groups = new Map();
    for (const resource of resourceConfigs) {
      const key = [resource.connectionId ?? '', resource.accountId ?? '', resource.roleArn ?? ''].join('|');
      groups.set(key, [...(groups.get(key) ?? []), resource]);
    }
    for (const resources of groups.values()) {
      const identity = resources[0];
      const { rows: connections } = await query(`SELECT credentials_ref,connection_id,external_account_id FROM provider_connections
        WHERE user_id=$1 AND provider_type='aws' AND connection_status='active'
          AND (($2::text IS NOT NULL AND connection_id::text=$2) OR ($3::text IS NOT NULL AND external_account_id=$3))
        ORDER BY CASE WHEN connection_id::text=$2 THEN 0 ELSE 1 END LIMIT 1`,
      [row.user_id, identity.connectionId ?? (row.provider_connection_id ? String(row.provider_connection_id) : null), identity.accountId ?? null]);
      if (!connections.length) throw awsError('AWS_CLEANUP_CREDENTIALS_UNAVAILABLE', 'The AWS account connection for these resources is unavailable; reconnect that account to retry cleanup.');
      const accountId = String(identity.accountId ?? connections[0].external_account_id);
      if (String(connections[0].external_account_id) !== accountId) throw awsError('AWS_CLEANUP_ACCOUNT_MISMATCH', 'The stored AWS connection does not match the account that owns these resources.');
      const accountClients = createAwsClients(connections[0].credentials_ref, {}, accountId);
      if (identity.roleArn && accountClients.credentials.roleArn !== identity.roleArn) {
        accountClients.close();
        throw awsError('AWS_CLEANUP_ROLE_MISMATCH', 'The saved AWS connection role does not match the role that owns these resources.');
      }
      clients.push(accountClients);
      await deleteOwnedResources(accountClients, serviceId, resources);
    }
    await query(`UPDATE services SET service_config=jsonb_set(service_config,'{aws,cleanup}',
      COALESCE(service_config->'aws'->'cleanup','{}'::jsonb) || jsonb_build_object('status','complete','completedAt',NOW(),'error',NULL),true)
      WHERE service_id=$1 AND service_config->'aws'->'cleanup'->>'status'='running'`, [serviceId]);
  } catch (error) {
    const attempts = Number(config.cleanup?.attempts ?? 0) + 1;
    const retrySeconds = Math.min(3600, 30 * (2 ** Math.min(attempts, 7)));
    await query(`UPDATE services SET service_config=jsonb_set(service_config,'{aws,cleanup}',
      COALESCE(service_config->'aws'->'cleanup','{}'::jsonb) || jsonb_build_object('status','failed','attempts',$2,'retryAt',NOW()+($3::text||' seconds')::interval,'error',$4),true)
      WHERE service_id=$1 AND service_config->'aws'->'cleanup'->>'status'='running'`, [serviceId, attempts, retrySeconds, error.code ?? 'AWS_CLEANUP_FAILED']);
  } finally { for (const client of clients) client.close(); }
  return true;
}
