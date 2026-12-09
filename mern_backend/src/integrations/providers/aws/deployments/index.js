import crypto from 'node:crypto';
import {
  CreateBucketCommand, PutBucketTaggingCommand, PutPublicAccessBlockCommand,
  HeadBucketCommand, GetBucketTaggingCommand, PutBucketPolicyCommand,
} from '@aws-sdk/client-s3';
import { CreateOriginAccessControlCommand, CreateDistributionWithTagsCommand, CreateInvalidationCommand, GetDistributionCommand } from '@aws-sdk/client-cloudfront';
import { CreateRepositoryCommand, DescribeRepositoriesCommand, ListTagsForResourceCommand } from '@aws-sdk/client-ecr';
import { CreateAppCommand, CreateBranchCommand, GetAppCommand, GetBranchCommand, GetJobCommand, StartJobCommand, StopJobCommand, UpdateAppCommand, ListTagsForResourceCommand as AmplifyTags } from '@aws-sdk/client-amplify';
import { CreateExpressGatewayServiceCommand, UpdateExpressGatewayServiceCommand, DescribeExpressGatewayServiceCommand, CreateServiceCommand, UpdateServiceCommand, DescribeServicesCommand, RegisterTaskDefinitionCommand, DescribeTaskDefinitionCommand, ListTasksCommand, ListTagsForResourceCommand as EcsTags } from '@aws-sdk/client-ecs';
import { CreateLogGroupCommand, DescribeLogGroupsCommand, FilterLogEventsCommand, ListTagsLogGroupCommand } from '@aws-sdk/client-cloudwatch-logs';
import { CreateSecretCommand, DescribeSecretCommand, PutSecretValueCommand, DeleteSecretCommand } from '@aws-sdk/client-secrets-manager';
import { providerFail } from '../../../core/shared/errors.js';
import { awsCodeBuildLogGroup, ensureAwsBuildProject, getAwsBuild, startAwsBuild, stopAwsBuild } from './codeBuild.js';
import { cleanupAwsBuildArtifacts, finalizeAwsCodeBuild } from './finalizeBuild.js';
import { ensureFargateIngress, ensureTaskSecurityIngress, validateFargateNetworkConfig } from './fargateIngress.js';

const tagSet = (serviceId) => [{ Key: 'shipyard:managed', Value: 'true' }, { Key: 'shipyard:service-id', Value: serviceId }];
const safe = (value) => String(value).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 48);

export function deploymentType(serviceType, aws = {}) {
  const selected = aws.deploymentType || (serviceType === 'frontend' ? 's3_cloudfront' : 'ecs_express');
  const allowed = serviceType === 'frontend' ? ['s3_cloudfront', 'amplify'] : ['ecs_express', 'ecs_fargate'];
  if (!allowed.includes(selected)) throw providerFail(400, 'AWS_DEPLOYMENT_TYPE_INVALID', `Unsupported AWS deployment option for ${serviceType}.`);
  return selected;
}

async function getS3Tags(s3, bucket) {
  try { return (await s3.send(new GetBucketTaggingCommand({ Bucket: bucket }))).TagSet ?? []; }
  catch (e) { if (e.name === 'NoSuchTagSet') return []; throw e; }
}

async function ensureBucket(clients, { serviceId, cfg, onResource }) {
  const bucket = cfg.bucketName || `shipyard-${safe(serviceId)}-${crypto.randomBytes(5).toString('hex')}`;
  try { await clients.s3.send(new HeadBucketCommand({ Bucket: bucket })); }
  catch (e) {
    if (!['NotFound', 'NoSuchBucket', '404'].includes(e.name) && e.$metadata?.httpStatusCode !== 404) throw e;
    await clients.s3.send(new CreateBucketCommand({ Bucket: bucket, ...(clients.credentials.region !== 'us-east-1' ? { CreateBucketConfiguration: { LocationConstraint: clients.credentials.region } } : {}) }));
    await clients.s3.send(new PutBucketTaggingCommand({ Bucket: bucket, Tagging: { TagSet: tagSet(serviceId) } }));
    await onResource?.({ bucket, region: clients.credentials.region });
    await clients.s3.send(new PutPublicAccessBlockCommand({ Bucket: bucket, PublicAccessBlockConfiguration: { BlockPublicAcls: true, IgnorePublicAcls: true, BlockPublicPolicy: true, RestrictPublicBuckets: true } }));
  }
  const tags = await getS3Tags(clients.s3, bucket);
  if (!tags.some((t) => t.Key === 'shipyard:service-id' && t.Value === serviceId)) {
    throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', `S3 bucket ${bucket} is not tagged as owned by this SHIPYARD service.`);
  }
  return bucket;
}

async function ensureEcr(clients, serviceId, cfg) {
  const repositoryName = cfg.repositoryName || `shipyard/${safe(serviceId)}`;
  let repo;
  try { repo = (await clients.ecr.send(new DescribeRepositoriesCommand({ repositoryNames: [repositoryName] }))).repositories?.[0]; }
  catch (e) { if (e.name !== 'RepositoryNotFoundException') throw e; }
  let createdNow = false;
  if (!repo) { repo = (await clients.ecr.send(new CreateRepositoryCommand({ repositoryName, imageTagMutability: 'IMMUTABLE', imageScanningConfiguration: { scanOnPush: true }, tags: tagSet(serviceId) }))).repository; createdNow = true; }
  const ownTags = (await clients.ecr.send(new ListTagsForResourceCommand({ resourceArn: repo.repositoryArn }))).tags ?? [];
  if (!ownTags.some((t) => t.key === 'shipyard:service-id' && t.value === serviceId)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'The ECR repository exists but is not owned by this SHIPYARD service.');
  return { repositoryName, repositoryArn: repo.repositoryArn, imageUri: `${repo.repositoryUri}:${safe(serviceId)}-${Date.now()}`, createdNow };
}

async function ensureLogGroup(clients, serviceId, onResource, configuredName = null) {
  const logGroup = configuredName ?? `/shipyard/${safe(serviceId)}`;
  const listed = await clients.logs.send(new DescribeLogGroupsCommand({ logGroupNamePrefix: logGroup }));
  if (!listed.logGroups?.some((entry) => entry.logGroupName === logGroup)) {
    await clients.logs.send(new CreateLogGroupCommand({ logGroupName: logGroup, tags: { 'shipyard:managed': 'true', 'shipyard:service-id': String(serviceId) } }));
    await onResource?.(configuredName ? { codeBuildLogGroup: logGroup } : { logGroup });
  } else {
    const tags = await clients.logs.send(new ListTagsLogGroupCommand({ logGroupName: logGroup }));
    if (tags.tags?.['shipyard:service-id'] !== String(serviceId)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'CloudWatch log group is not owned by this SHIPYARD service.');
  }
  return logGroup;
}

export async function ensureAwsProject(clients, spec) {
  const aws = spec.serviceConfig?.aws ?? spec.aws ?? {};
  const type = deploymentType(spec.serviceType, aws);
  if (type === 'ecs_fargate') {
    validateFargateNetworkConfig(aws);
    await ensureTaskSecurityIngress(clients.ec2, aws, Number(aws.port ?? 3000));
  }
  await spec.onAwsResource?.({ deploymentType: type, region: clients.credentials.region });
  if (type === 's3_cloudfront') {
    const bucket = await ensureBucket(clients, { serviceId: String(spec.serviceId), cfg: aws, onResource: spec.onAwsResource });
    await spec.onAwsResource?.({ bucket, region: clients.credentials.region });
    const codeBuildProjectName = await ensureAwsBuildProject(clients.codebuild, { serviceId: spec.serviceId, bucket, roleArn: aws.codeBuildRoleArn, region: clients.credentials.region });
    await spec.onAwsResource?.({ codeBuildProjectName, artifactBucket: bucket });
    const codeBuildLogGroup = await ensureLogGroup(clients, String(spec.serviceId), spec.onAwsResource, awsCodeBuildLogGroup(spec.serviceId));
    let distributionId = aws.distributionId;
    let domainName = aws.domainName;
    let originAccessControlId = aws.originAccessControlId;
    if (distributionId) {
      const dist = await clients.cloudFront.send(new GetDistributionCommand({ Id: distributionId }));
      if (!String(dist.Distribution?.Config?.Comment ?? '').includes(`shipyard-service:${spec.serviceId}`)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'CloudFront distribution is not owned by this SHIPYARD service.');
    }
    if (!distributionId) {
      const oac = await clients.cloudFront.send(new CreateOriginAccessControlCommand({ OriginAccessControlConfig: { Name: `shipyard-${safe(spec.serviceId)}`, Description: `SHIPYARD service ${spec.serviceId}`, SigningProtocol: 'sigv4', SigningBehavior: 'always', OriginAccessControlOriginType: 's3' } }));
      originAccessControlId = oac.OriginAccessControl?.Id;
      await spec.onAwsResource?.({ bucket, region: clients.credentials.region, originAccessControlId });
      const created = await clients.cloudFront.send(new CreateDistributionWithTagsCommand({ DistributionConfigWithTags: { DistributionConfig: {
        CallerReference: `shipyard-${spec.serviceId}`, Comment: `shipyard-service:${spec.serviceId}`, Enabled: true, DefaultRootObject: 'index.html',
        Origins: { Quantity: 1, Items: [{ Id: `shipyard-${safe(spec.serviceId)}`, DomainName: `${bucket}.s3.${clients.credentials.region}.amazonaws.com`, OriginAccessControlId: originAccessControlId, OriginPath: `/${safe(spec.serviceId)}`, S3OriginConfig: { OriginAccessIdentity: '' } }] },
        DefaultCacheBehavior: { TargetOriginId: `shipyard-${safe(spec.serviceId)}`, ViewerProtocolPolicy: 'redirect-to-https', AllowedMethods: { Quantity: 2, Items: ['GET', 'HEAD'], CachedMethods: { Quantity: 2, Items: ['GET', 'HEAD'] } }, ForwardedValues: { QueryString: false, Cookies: { Forward: 'none' } }, Compress: true, MinTTL: 0 },
        PriceClass: 'PriceClass_100', Restrictions: { GeoRestriction: { RestrictionType: 'none', Quantity: 0 } }, ViewerCertificate: { CloudFrontDefaultCertificate: true },
      }, Tags: { Items: tagSet(String(spec.serviceId)) } } }));
      distributionId = created.Distribution?.Id;
      domainName = created.Distribution?.DomainName;
      if (!distributionId) throw providerFail(502, 'AWS_CLOUDFRONT_CREATE_FAILED', 'CloudFront did not return a distribution id.');
      await spec.onAwsResource?.({ bucket, region: clients.credentials.region, originAccessControlId, distributionId, domainName, deploymentType: type });
      await clients.s3.send(new PutBucketPolicyCommand({ Bucket: bucket, Policy: JSON.stringify({ Version: '2012-10-17', Statement: [{ Sid: 'AllowCloudFrontRead', Effect: 'Allow', Principal: { Service: 'cloudfront.amazonaws.com' }, Action: 's3:GetObject', Resource: `arn:aws:s3:::${bucket}/*`, Condition: { StringEquals: { 'AWS:SourceArn': `arn:aws:cloudfront::${clients.credentials.accountId}:distribution/${distributionId}` } } }] }) }));
    }
    return { id: bucket, name: bucket, createdNow: false, settings: { deploymentType: type, bucket, artifactBucket: bucket, codeBuildProjectName, codeBuildLogGroup, distributionId, distributionArn: `arn:aws:cloudfront::${clients.credentials.accountId}:distribution/${distributionId}`, domainName, originAccessControlId, region: clients.credentials.region, url: domainName ? `https://${domainName}` : null } };
  }
  if (type === 'amplify') {
    const existingAppId = aws.amplifyAppId ?? aws.appId;
    if (existingAppId) {
      const app = await clients.amplify.send(new GetAppCommand({ appId: existingAppId }));
      const tags = await clients.amplify.send(new AmplifyTags({ resourceArn: app.app?.appArn }));
      if (tags.tags?.['shipyard:service-id'] !== String(spec.serviceId)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'Amplify app is not owned by this SHIPYARD service.');
    }
    if (!existingAppId) {
      if (!spec.amplifyGithubToken) throw providerFail(409, 'AWS_AMPLIFY_GITHUB_AUTH_REQUIRED', 'Authorize GitHub for AWS Amplify before deploying.');
      const repository = spec.parsedRepo?.fullName ?? spec.repoFullName;
      if (!repository) throw providerFail(400, 'AWS_AMPLIFY_REPOSITORY_REQUIRED', 'A GitHub repository is required for Amplify Hosting.');
      const app = await clients.amplify.send(new CreateAppCommand({ name: spec.name, repository: `https://github.com/${repository}`, accessToken: spec.amplifyGithubToken, platform: 'WEB', tags: { 'shipyard:managed': 'true', 'shipyard:service-id': String(spec.serviceId) } }));
      await spec.onAwsResource?.({ deploymentType: type, appId: app.app.appId, amplifyAppId: app.app.appId, branch: spec.ref || 'main', defaultDomain: app.app.defaultDomain });
      await clients.amplify.send(new CreateBranchCommand({ appId: app.app.appId, branchName: spec.ref || 'main', enableAutoBuild: false }));
      return { id: app.app.appId, name: spec.name, createdNow: true, settings: { deploymentType: type, appId: app.app.appId, branch: spec.ref || 'main', defaultDomain: app.app.defaultDomain } };
    }
    const branch = spec.ref || 'main';
    await clients.amplify.send(new GetBranchCommand({ appId: existingAppId, branchName: branch })).catch(async (error) => {
      if (error.name !== 'NotFoundException') throw error;
      await clients.amplify.send(new CreateBranchCommand({ appId: existingAppId, branchName: branch, enableAutoBuild: false }));
    });
    return { id: existingAppId, name: spec.name, createdNow: false, settings: { deploymentType: type, appId: existingAppId, amplifyAppId: existingAppId, branch, defaultDomain: aws.defaultDomain } };
  }
  const ecr = await ensureEcr(clients, String(spec.serviceId), aws);
  const ecrSettings = { ...ecr }; delete ecrSettings.createdNow;
  await spec.onAwsResource?.(ecrSettings);
  const artifactBucket = await ensureBucket(clients, { serviceId: String(spec.serviceId), cfg: { bucketName: aws.artifactBucket }, onResource: spec.onAwsResource });
  await spec.onAwsResource?.({ artifactBucket, region: clients.credentials.region });
  const codeBuildProjectName = await ensureAwsBuildProject(clients.codebuild, { serviceId: spec.serviceId, bucket: artifactBucket, roleArn: aws.codeBuildRoleArn, region: clients.credentials.region });
  await spec.onAwsResource?.({ codeBuildProjectName, artifactBucket });
  const codeBuildLogGroup = await ensureLogGroup(clients, String(spec.serviceId), spec.onAwsResource, awsCodeBuildLogGroup(spec.serviceId));
  const logGroup = await ensureLogGroup(clients, String(spec.serviceId), spec.onAwsResource);
  const ingress = type === 'ecs_fargate' ? await ensureFargateIngress(clients.elbv2, { serviceId: String(spec.serviceId), cfg: aws, onResource: spec.onAwsResource }) : {};
  return { id: String(spec.serviceId), name: spec.name, createdNow: false, settings: { deploymentType: type, artifactBucket, codeBuildProjectName, codeBuildLogGroup, ...ecr, logGroup, ...ingress } };
}

export async function startAwsSourceBuild(clients, spec) {
  return startAwsBuild(clients, spec);
}

export async function cleanupAwsDeploymentBuild(clients, context = {}) {
  return cleanupAwsBuildArtifacts(clients, context);
}

export async function startAmplifyDeployment(clients, { appId, branch, commitSha, envVars = [] }) {
  await clients.amplify.send(new UpdateAppCommand({ appId, environmentVariables: Object.fromEntries(envVars.map((v) => [v.key, v.value])) }));
  const job = await clients.amplify.send(new StartJobCommand({ appId, branchName: branch, jobType: 'RELEASE', commitId: commitSha }));
  return { providerDeploymentId: job.jobSummary?.jobId, status: 'building', url: job.jobSummary?.webUrl ?? null, meta: { appId, branch } };
}

export async function syncAwsRuntimeSecrets(clients, serviceId, vars) {
  const secretArns = {};
  let created = 0; let updated = 0;
  for (const variable of vars ?? []) {
    const name = `shipyard/${safe(serviceId)}/${crypto.createHash('sha256').update(variable.key).digest('hex').slice(0, 20)}`;
    let arn;
    try {
      const existing = await clients.secrets.send(new DescribeSecretCommand({ SecretId: name }));
      if (!serviceTag(existing.Tags?.map((tag) => ({ Key: tag.Key, Value: tag.Value })), String(serviceId))) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', `Secrets Manager entry for ${variable.key} is not owned by this SHIPYARD service.`);
      arn = existing.ARN; updated += 1;
      await clients.secrets.send(new PutSecretValueCommand({ SecretId: arn, SecretString: variable.value }));
    } catch (error) {
      if (error.name !== 'ResourceNotFoundException') throw error;
      const result = await clients.secrets.send(new CreateSecretCommand({ Name: name, SecretString: variable.value, Tags: tagSet(String(serviceId)) }));
      arn = result.ARN; created += 1;
    }
    secretArns[variable.key] = arn;
  }
  return { secretArns, created, updated, removed: 0 };
}

export async function deployAwsImage(clients, { serviceId, serviceName, cfg, resourceScope }) {
  const type = deploymentType('backend', cfg);
  const image = resourceScope.imageUri ?? resourceScope.image_uri;
  const port = Number(cfg.port ?? 3000);
  if (type === 'ecs_express') {
    const request = { cluster: cfg.clusterArn, serviceName: `shipyard-${safe(serviceId)}`, primaryContainer: { image, containerPort: port, secrets: Object.entries(cfg.secretArns ?? {}).map(([name,valueFrom]) => ({ name, valueFrom })), awsLogsConfiguration: { logGroup: cfg.logGroup, logStreamPrefix: safe(serviceId) } }, executionRoleArn: cfg.taskExecutionRoleArn, infrastructureRoleArn: cfg.infrastructureRoleArn, taskRoleArn: cfg.taskRoleArn, tags: [{ key: 'shipyard:managed', value: 'true' }, { key: 'shipyard:service-id', value: serviceId }] };
    if (cfg.expressServiceArn) {
      const ownership = await clients.ecs.send(new EcsTags({ resourceArn: cfg.expressServiceArn }));
      if (!ownership.tags?.some((tag) => tag.key === 'shipyard:service-id' && tag.value === serviceId)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'ECS Express service is not owned by this SHIPYARD service.');
    }
    const result = cfg.expressServiceArn
      ? await clients.ecs.send(new UpdateExpressGatewayServiceCommand({ serviceArn: cfg.expressServiceArn, primaryContainer: request.primaryContainer, executionRoleArn: request.executionRoleArn, taskRoleArn: request.taskRoleArn }))
      : await clients.ecs.send(new CreateExpressGatewayServiceCommand(request));
    return { providerDeploymentId: result.service?.serviceArn ?? result.serviceArn, status: 'deploying', url: result.service?.ingressPaths?.[0]?.endpoint ?? null, meta: { deploymentType: type, expressServiceArn: result.service?.serviceArn ?? result.serviceArn } };
  }
  if (!cfg.clusterArn || !Array.isArray(cfg.taskSubnetIds) || !cfg.taskSubnetIds.length
    || !Array.isArray(cfg.taskSecurityGroupIds) || !cfg.taskSecurityGroupIds.length || !cfg.taskExecutionRoleArn) {
    throw providerFail(400, 'AWS_FARGATE_CONFIGURATION_REQUIRED', 'Fargate requires cluster ARN, task subnets, task security groups, and task execution role ARN.');
  }
  const family = `shipyard-${safe(serviceId)}`;
  const task = await clients.ecs.send(new RegisterTaskDefinitionCommand({ family, requiresCompatibilities: ['FARGATE'], networkMode: 'awsvpc', cpu: String(cfg.cpu ?? '256'), memory: String(cfg.memory ?? '512'), executionRoleArn: cfg.taskExecutionRoleArn, ...(cfg.taskRoleArn ? { taskRoleArn: cfg.taskRoleArn } : {}), containerDefinitions: [{ name: 'app', image, essential: true, portMappings: [{ containerPort: port, protocol: 'tcp' }], secrets: Object.entries(cfg.secretArns ?? {}).map(([name,valueFrom]) => ({ name, valueFrom })), logConfiguration: { logDriver: 'awslogs', options: { 'awslogs-group': cfg.logGroup, 'awslogs-region': clients.credentials.region, 'awslogs-stream-prefix': safe(serviceId) } } }], tags: [{ key: 'shipyard:managed', value: 'true' }, { key: 'shipyard:service-id', value: serviceId }] }));
  let service;
  const existing = await clients.ecs.send(new DescribeServicesCommand({ cluster: cfg.clusterArn, services: [family] }));
  if (existing.services?.length) {
    const ownership = await clients.ecs.send(new EcsTags({ resourceArn: existing.services[0].serviceArn }));
    if (!ownership.tags?.some((tag) => tag.key === 'shipyard:service-id' && tag.value === serviceId)) throw providerFail(409, 'AWS_RESOURCE_NOT_OWNED', 'ECS Fargate service is not owned by this SHIPYARD service.');
  }
  const input = { cluster: cfg.clusterArn, service: family, taskDefinition: task.taskDefinition?.taskDefinitionArn, desiredCount: Number(cfg.desiredCount ?? 1), networkConfiguration: { awsvpcConfiguration: { subnets: cfg.taskSubnetIds, securityGroups: cfg.taskSecurityGroupIds, assignPublicIp: cfg.assignPublicIp === true ? 'ENABLED' : 'DISABLED' } }, ...(cfg.targetGroupArn ? { loadBalancers: [{ targetGroupArn: cfg.targetGroupArn, containerName: 'app', containerPort: port }] } : {}) };
  service = existing.services?.length ? await clients.ecs.send(new UpdateServiceCommand(input)) : await clients.ecs.send(new CreateServiceCommand({ ...input, launchType: 'FARGATE', tags: [{ key: 'shipyard:managed', value: 'true' }, { key: 'shipyard:service-id', value: serviceId }] }));
  return { providerDeploymentId: service.service?.serviceArn, status: 'deploying', url: cfg.endpointUrl ?? null, meta: { deploymentType: type, clusterArn: cfg.clusterArn, serviceName: family, ecsServiceName: family, ecsServiceArn: service.service?.serviceArn, taskDefinitionArn: task.taskDefinition?.taskDefinitionArn, endpointUrl: cfg.endpointUrl ?? null, logGroup: cfg.logGroup, serviceId: String(serviceId) } };
}

export async function finalizeAwsUpload(clients, context = {}) {
  const meta = context.awsMeta ?? {};
  if (meta.deploymentType === 's3_cloudfront' && meta.distributionId) {
    for (let i = 0; i < 120; i += 1) {
      const state = await clients.cloudFront.send(new GetDistributionCommand({ Id: meta.distributionId }));
      if (state.Distribution?.Status === 'Deployed') break;
      if (i === 119) throw providerFail(504, 'AWS_CLOUDFRONT_TIMEOUT', 'CloudFront distribution did not finish provisioning in time. Retry the deployment.');
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    await clients.cloudFront.send(new CreateInvalidationCommand({ DistributionId: meta.distributionId, InvalidationBatch: { CallerReference: context.deploymentId, Paths: { Quantity: 1, Items: ['/*'] } } }));
  }
  if (meta.deploymentType === 's3_cloudfront') return { url: meta.url ?? null };
  return null;
}

export async function getAwsStatus(clients, deploymentId, context = {}) {
  const type = context.awsMeta?.deploymentType || context.deploymentType;
  const awsMeta = context.awsMeta ?? {};
  if (awsMeta.codeBuildBuildId && !(awsMeta.finalizedBuildId === awsMeta.codeBuildBuildId && type !== 's3_cloudfront')) {
    if (awsMeta.finalizedBuildId === awsMeta.codeBuildBuildId && type === 's3_cloudfront') return { status: 'healthy', url: awsMeta.url ?? null, readyState: 'SUCCEEDED', finished: true };
    const build = await getAwsBuild(clients.codebuild, awsMeta.codeBuildBuildId);
    const state = build.buildStatus;
    if (state === 'SUCCEEDED') {
      const result = await finalizeAwsCodeBuild(clients, { build, context });
      return { ...result, readyState: 'SUCCEEDED' };
    }
    if (['FAILED', 'FAULT', 'STOPPED', 'TIMED_OUT'].includes(state)) return { status: state === 'STOPPED' ? 'cancelled' : 'failed', errorMessage: `AWS CodeBuild ${String(state).toLowerCase()}`, readyState: state, finished: true };
    return { status: 'building', readyState: state ?? 'QUEUED', finished: false };
  }
  if (type === 'amplify') {
    const job = (await clients.amplify.send(new GetJobCommand({ appId: context.awsMeta.appId, branchName: context.awsMeta.branch, jobId: deploymentId }))).job?.summary;
    const status = job?.status;
    if (status === 'SUCCEED') return { status: 'healthy', url: job.webUrl, readyState: status, finished: true };
    if (['FAILED', 'CANCELLED'].includes(status)) return { status: status === 'CANCELLED' ? 'cancelled' : 'failed', url: job.webUrl, errorMessage: `Amplify job ${String(status).toLowerCase()}`, readyState: status, finished: true };
    return { status: 'building', url: job?.webUrl ?? null, readyState: status ?? 'PENDING', finished: false };
  }
  if (type === 'ecs_express') {
    const service = (await clients.ecs.send(new DescribeExpressGatewayServiceCommand({ serviceArn: context.awsMeta.expressServiceArn }))).service;
    const endpoint = service?.ingressPaths?.[0]?.endpoint;
    const state = service?.status ?? 'DEPLOYING';
    return { status: ['ACTIVE', 'RUNNING'].includes(state) ? 'healthy' : state === 'FAILED' ? 'failed' : 'deploying', url: endpoint ? (endpoint.startsWith('http') ? endpoint : `https://${endpoint}`) : null, readyState: state, finished: ['ACTIVE', 'RUNNING', 'FAILED'].includes(state) };
  }
  if (type === 'ecs_fargate') {
    const res = await clients.ecs.send(new DescribeServicesCommand({ cluster: context.awsMeta.clusterArn, services: [context.awsMeta.serviceName] }));
    const svc = res.services?.[0]; const state = svc?.deployments?.[0]?.rolloutState ?? svc?.status ?? 'IN_PROGRESS';
    return { status: state === 'COMPLETED' && svc?.runningCount >= 1 ? 'healthy' : state === 'FAILED' ? 'failed' : 'deploying', url: context.awsMeta.endpointUrl ?? null, readyState: state, finished: ['COMPLETED', 'FAILED'].includes(state) };
  }
  if (context.readyState === 'healthy') return { status: 'healthy', url: context.url ?? null, readyState: 'uploaded', finished: true };
  return { status: 'building', finished: false };
}

export async function getAwsLogs(clients, deploymentId, context = {}) {
  const meta = context.awsMeta ?? {};
  if (meta.codeBuildBuildId) {
    const build = await getAwsBuild(clients.codebuild, meta.codeBuildBuildId);
    const group = build.logs?.cloudWatchLogs?.groupName;
    const stream = build.logs?.cloudWatchLogs?.streamName;
    if (group && stream) {
      const result = await clients.logs.send(new FilterLogEventsCommand({ logGroupName: group, logStreamNames: [stream], limit: 500 }));
      return (result.events ?? []).map((event) => ({ at: event.timestamp ? new Date(event.timestamp).toISOString() : null, level: 'info', text: event.message ?? '' }));
    }
    return [];
  }
  if (meta.deploymentType === 'amplify') {
    const job = (await clients.amplify.send(new GetJobCommand({ appId: meta.appId, branchName: meta.branch, jobId: deploymentId }))).job;
    const logs = [];
    for (const step of job?.steps ?? []) {
      logs.push({ at: step.startTime ?? null, level: step.status === 'FAILED' ? 'error' : 'info', text: `${step.stepName}: ${step.status}` });
      if (step.logUrl) {
        try {
          const response = await fetch(step.logUrl, { signal: AbortSignal.timeout(10000) });
          if (response.ok) logs.push({ at: step.startTime ?? null, level: 'info', text: (await response.text()).slice(-200000) });
        } catch { /* The step summary remains useful when an expiring log URL is unavailable. */ }
      }
    }
    return logs;
  }
  if (meta.logGroup) {
    const result = await clients.logs.send(new FilterLogEventsCommand({ logGroupName: meta.logGroup, logStreamNamePrefix: safe(meta.serviceId ?? ''), limit: 500 }));
    return (result.events ?? []).map((event) => ({ at: event.timestamp ? new Date(event.timestamp).toISOString() : null, level: 'info', text: event.message ?? '' }));
  }
  return [];
}

export async function cancelAwsBuild(clients, deploymentId, context = {}) {
  const meta = context.awsMeta ?? {};
  if (meta.deploymentType === 'amplify') await clients.amplify.send(new StopJobCommand({ appId: meta.appId, branchName: meta.branch, jobId: deploymentId }));
  else if (meta.codeBuildBuildId) await stopAwsBuild(clients.codebuild, meta.codeBuildBuildId);
  return { cancelled: true };
}

export async function removeAwsRuntimeSecret(clients, context, key) {
  const meta = context?.awsMeta ?? context;
  const arn = meta?.secretArns?.[key];
  if (!arn) return { removed: false };
  const existing = await clients.secrets.send(new DescribeSecretCommand({ SecretId: arn }));
  if (!existing.Tags?.some((tag) => tag.Key === 'shipyard:service-id' && tag.Value === meta.serviceId)) throw providerFail(403, 'AWS_RESOURCE_NOT_OWNED', 'Secrets Manager entry ownership check failed.');
  await clients.secrets.send(new DeleteSecretCommand({ SecretId: arn, ForceDeleteWithoutRecovery: true }));
  return { removed: true };
}

export async function removeAwsEnv(clients, context, key) {
  const meta = context?.awsMeta ?? context;
  if (meta?.deploymentType === 'amplify' && meta.appId) {
    const app = await clients.amplify.send(new GetAppCommand({ appId: meta.appId }));
    const vars = { ...(app.app?.environmentVariables ?? {}) };
    delete vars[key];
    await clients.amplify.send(new UpdateAppCommand({ appId: meta.appId, environmentVariables: vars }));
    return { removed: true };
  }
  if (['ecs_express', 'ecs_fargate'].includes(meta?.deploymentType)) return removeAwsRuntimeSecret(clients, meta, key);
  return { removed: false };
}
