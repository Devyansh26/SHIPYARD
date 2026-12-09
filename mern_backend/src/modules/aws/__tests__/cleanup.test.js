import test from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: 'postgresql://test:test@localhost:5432/testdb',
  FRONTEND_URL: 'http://localhost:5173', GITHUB_CLIENT_ID: 'test-client',
  GITHUB_CLIENT_SECRET: 'test-secret', GITHUB_CALLBACK_URL: 'http://localhost:3001/callback',
  JWT_SECRET: 'test-jwt-secret-that-is-at-least-32-characters-long', TOKEN_ENCRYPTION_KEY: 'test-encryption-key',
});

const { awsConfigsForCleanup, deleteOwnedResources, hasAwsResources } = await import('../cleanup.js');

test('AWS cleanup refuses to delete an unowned bucket', async () => {
  const deleted = [];
  const clients = {
    s3: { send: async (command) => {
      if (command.constructor.name === 'GetBucketTaggingCommand') return { TagSet: [{ Key: 'shipyard:service-id', Value: 'another-service' }] };
      deleted.push(command.constructor.name); return {};
    } },
    secrets: { send: async () => ({ SecretList: [] }) },
  };
  await assert.rejects(deleteOwnedResources(clients, 'service-1', { bucket: 'shared-bucket', deploymentType: 's3_cloudfront' }),
    { code: 'AWS_RESOURCE_NOT_OWNED' });
  assert.deepEqual(deleted, []);
});

test('AWS cleanup refuses to delete an unowned CodeBuild project', async () => {
  const codebuild = { send: async () => ({ projects: [{ tags: [] }] }) };
  await assert.rejects(() => deleteOwnedResources({ codebuild }, 'service-1', { codeBuildProjectName: 'foreign-project' }),
    { code: 'AWS_RESOURCE_NOT_OWNED' });
});

test('AWS cleanup removes a tagged per-service CodeBuild project after checking its jobs', async () => {
  const names = [];
  const codebuild = { send: async (command) => {
    names.push(command.constructor.name);
    if (command.constructor.name === 'BatchGetProjectsCommand') return { projects: [{ tags: [{ key: 'shipyard:service-id', value: 'service-1' }] }] };
    if (command.constructor.name === 'ListBuildsForProjectCommand') return { ids: [] };
    return {};
  } };
  const secrets = { send: async () => ({ SecretList: [] }) };
  await deleteOwnedResources({ codebuild, secrets }, 'service-1', { codeBuildProjectName: 'shipyard-service-1-build' });
  assert.deepEqual(names, ['BatchGetProjectsCommand','ListBuildsForProjectCommand','ListBuildsForProjectCommand','DeleteProjectCommand']);
});

test('AWS cleanup removes owned Fargate listeners and load balancer before the target group', async () => {
  const calls = [];
  let deletedLoadBalancer = false;
  let deletedTargetGroup = false;
  let deletedListener = false;
  const elbv2 = { send: async (command) => {
    calls.push(command.constructor.name);
    if (command.constructor.name === 'DescribeLoadBalancersCommand') return { LoadBalancers: deletedLoadBalancer ? [] : [{ LoadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/alb/1' }] };
    if (command.constructor.name === 'DescribeTargetGroupsCommand') return { TargetGroups: deletedTargetGroup ? [] : [{ TargetGroupArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/tg/1' }] };
    if (command.constructor.name === 'DescribeListenersCommand') return command.input.ListenerArns
      ? { Listeners: deletedListener ? [] : [{ ListenerArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/alb/1/listener/1' }] }
      : { Listeners: deletedListener ? [] : [{ ListenerArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:listener/app/alb/1/listener/1' }] };
    if (command.constructor.name === 'DescribeTagsCommand') return { TagDescriptions: [{ Tags: [{ Key: 'shipyard:service-id', Value: 'service-1' }] }] };
    if (command.constructor.name === 'DeleteListenerCommand') deletedListener = true;
    if (command.constructor.name === 'DeleteLoadBalancerCommand') deletedLoadBalancer = true;
    if (command.constructor.name === 'DeleteTargetGroupCommand') deletedTargetGroup = true;
    return {};
  } };
  const secrets = { send: async () => ({ SecretList: [] }) };
  await deleteOwnedResources({ elbv2, secrets }, 'service-1', { deploymentType: 'ecs_fargate', managedLoadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/alb/1', managedTargetGroupArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/tg/1' });
  assert.ok(calls.indexOf('DeleteListenerCommand') < calls.indexOf('DeleteLoadBalancerCommand'));
  assert.ok(calls.indexOf('DeleteLoadBalancerCommand') < calls.indexOf('DeleteTargetGroupCommand'));
});

test('AWS cleanup retries successfully when the load balancer and target group are already missing', async () => {
  const calls = [];
  const elbv2 = { send: async (command) => {
    calls.push(command.constructor.name);
    if (command.constructor.name === 'DescribeLoadBalancersCommand') return { LoadBalancers: [] };
    if (command.constructor.name === 'DescribeTargetGroupsCommand') return { TargetGroups: [] };
    throw new Error('Missing resources must not require tags or deletion');
  } };
  await deleteOwnedResources({ elbv2, secrets: { send: async () => ({ SecretList: [] }) } }, 'service-1', {
    deploymentType: 'ecs_fargate', managedLoadBalancerArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:loadbalancer/app/gone/1', managedTargetGroupArn: 'arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/gone/1',
  });
  assert.deepEqual(calls, ['DescribeLoadBalancersCommand', 'DescribeTargetGroupsCommand']);
});

test('AWS cleanup retries successfully when ECS Express service is already missing', async () => {
  const calls = [];
  const ecs = { send: async (command) => {
    calls.push(command.constructor.name);
    if (command.constructor.name === 'DescribeExpressGatewayServiceCommand') return {};
    throw new Error('Missing service must not require tags or deletion');
  } };
  await deleteOwnedResources({ ecs, secrets: { send: async () => ({ SecretList: [] }) } }, 'service-1', {
    deploymentType: 'ecs_express', expressServiceArn: 'express-gone',
  });
  assert.deepEqual(calls, ['DescribeExpressGatewayServiceCommand']);
});

test('AWS cleanup retries successfully when ECS Fargate service is already missing', async () => {
  const calls = [];
  const ecs = { send: async (command) => {
    calls.push(command.constructor.name);
    if (command.constructor.name === 'DescribeServicesCommand') return { services: [] };
    if (command.constructor.name === 'ListTaskDefinitionsCommand') return { taskDefinitionArns: [] };
    throw new Error('Missing service must not require tags or service mutation');
  } };
  await deleteOwnedResources({ ecs, secrets: { send: async () => ({ SecretList: [] }) } }, 'service-1', {
    deploymentType: 'ecs_fargate', clusterArn: 'cluster-1', ecsServiceName: 'service-gone',
  });
  assert.deepEqual(calls, ['DescribeServicesCommand', 'ListTaskDefinitionsCommand']);
});

test('AWS cleanup safely treats an empty owned-resource set as idempotent', async () => {
  let secretListCalls = 0;
  const clients = { secrets: { send: async () => { secretListCalls += 1; return { SecretList: [] }; } } };
  await deleteOwnedResources(clients, 'service-1', {});
  assert.equal(secretListCalls, 1);
  assert.equal(hasAwsResources({ aws: { bucket: 'app-bucket' } }), true);
  assert.equal(hasAwsResources({ aws: {} }), false);
});

test('AWS cleanup removes object versions, delete markers, and multipart uploads across pages before bucket deletion', async () => {
  const calls = [];
  let versionPage = 0;
  let uploadPage = 0;
  const clients = {
    s3: { send: async (command) => {
      calls.push(command);
      switch (command.constructor.name) {
        case 'GetBucketTaggingCommand': return { TagSet: [{ Key: 'shipyard:service-id', Value: 'service-1' }] };
        case 'ListObjectVersionsCommand':
          if (command.input.MaxKeys === 1) return { Versions: [], DeleteMarkers: [] };
          versionPage += 1;
          return versionPage === 1
            ? { Versions: [{ Key: 'a', VersionId: 'v1' }], DeleteMarkers: [{ Key: 'b', VersionId: 'd1' }], IsTruncated: true, NextKeyMarker: 'b', NextVersionIdMarker: 'd1' }
            : { Versions: [{ Key: 'c', VersionId: 'v2' }], IsTruncated: false };
        case 'ListMultipartUploadsCommand':
          if (command.input.MaxUploads === 1) return { Uploads: [] };
          uploadPage += 1;
          return uploadPage === 1
            ? { Uploads: [{ Key: 'large-a', UploadId: 'u1' }], IsTruncated: true, NextKeyMarker: 'large-a', NextUploadIdMarker: 'u1' }
            : { Uploads: [{ Key: 'large-b', UploadId: 'u2' }], IsTruncated: false };
        default: return {};
      }
    } },
    secrets: { send: async () => ({ SecretList: [] }) },
  };
  await deleteOwnedResources(clients, 'service-1', { bucket: 'owned-bucket', deploymentType: 's3_cloudfront' });
  const names = calls.map((command) => command.constructor.name);
  assert.equal(names.filter((name) => name === 'DeleteObjectsCommand').length, 2);
  assert.equal(names.filter((name) => name === 'AbortMultipartUploadCommand').length, 2);
  assert.ok(names.indexOf('DeleteBucketCommand') > names.lastIndexOf('AbortMultipartUploadCommand'));
  assert.ok(calls.find((command) => command.constructor.name === 'DeleteObjectsCommand').input.Delete.Objects.some((item) => item.VersionId === 'd1'));
});

test('AWS cleanup includes historical AWS deployment snapshots after the current provider changed', () => {
  const resources = awsConfigsForCleanup({ provider: 'vercel' }, [{
    provider: { type: 'aws', awsMeta: { deploymentType: 'ecs_fargate', ecsServiceName: 'old-service', accountId: '123456789012', connectionId: 'aws-conn' } },
    aws: { accountId: '123456789012', connectionId: 'aws-conn', deploymentType: 'ecs_fargate' },
  }]);
  assert.equal(resources.length, 1);
  assert.equal(resources[0].ecsServiceName, 'old-service');
  assert.equal(resources[0].accountId, '123456789012');
});
