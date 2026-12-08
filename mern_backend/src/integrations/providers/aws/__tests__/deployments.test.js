import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: 'postgresql://test:test@localhost:5432/testdb',
  FRONTEND_URL: 'http://localhost:5173', GITHUB_CLIENT_ID: 'test-client',
  GITHUB_CLIENT_SECRET: 'test-secret', GITHUB_CALLBACK_URL: 'http://localhost:3001/callback',
  JWT_SECRET: 'test-jwt-secret-that-is-at-least-32-characters-long', TOKEN_ENCRYPTION_KEY: 'test-encryption-key',
});
const { ensureAwsProject, deployAwsImage } = await import('../deployments/index.js');

function fake(send) {
  const calls = [];
  return { calls, send: async (command) => { calls.push(command); return send(command); } };
}

const owned = [{ Key: 'shipyard:service-id', Value: 'service-1' }];

test('S3 + CloudFront setup tags the bucket and creates a private origin distribution', async () => {
  const codebuild = fake(() => ({ projects: [] }));
  const logs = fake((command) => command.constructor.name === 'DescribeLogGroupsCommand' ? { logGroups: [] } : {});
  const s3 = fake((command) => {
    if (command.constructor.name === 'HeadBucketCommand') { const error = new Error('not found'); error.name = 'NotFound'; throw error; }
    if (command.constructor.name === 'GetBucketTaggingCommand') return { TagSet: owned };
    return {};
  });
  const cloudFront = fake((command) => command.constructor.name === 'CreateOriginAccessControlCommand'
    ? { OriginAccessControl: { Id: 'oac-1' } }
    : { Distribution: { Id: 'dist-1', DomainName: 'd.example.cloudfront.net' } });
  const updates = [];
  const result = await ensureAwsProject({ s3, cloudFront, codebuild, logs, credentials: { region: 'us-east-1', accountId: '123456789012' } }, {
    serviceId: 'service-1', serviceType: 'frontend', name: 'site', aws: { deploymentType: 's3_cloudfront', bucketName: 'shipyard-test', codeBuildRoleArn: 'arn:aws:iam::123456789012:role/ShipyardCodeBuild' },
    onAwsResource: async (data) => updates.push(data),
  });
  assert.equal(result.settings.bucket, 'shipyard-test');
  assert.equal(result.settings.codeBuildProjectName, 'shipyard-service-1-build');
  assert.ok(codebuild.calls.some((command) => command.constructor.name === 'CreateProjectCommand'));
  assert.equal(result.settings.distributionId, 'dist-1');
  assert.ok(s3.calls.some((command) => command.constructor.name === 'PutPublicAccessBlockCommand'));
  assert.ok(s3.calls.some((command) => command.constructor.name === 'PutBucketPolicyCommand'));
  assert.equal(cloudFront.calls[1].input.DistributionConfigWithTags.DistributionConfig.Origins.Items[0].OriginAccessControlId, 'oac-1');
  assert.ok(updates.some((item) => item.distributionId === 'dist-1'));
});

test('Amplify Hosting creates an app and branch with the separate GitHub authorization', async () => {
  const amplify = fake((command) => command.constructor.name === 'CreateAppCommand'
    ? { app: { appId: 'app-1', appArn: 'arn:aws:amplify:us-east-1:123456789012:apps/app-1', defaultDomain: 'example.amplifyapp.com' } }
    : {});
  const updates = [];
  const result = await ensureAwsProject({ amplify, credentials: { region: 'us-east-1' } }, {
    serviceId: 'service-1', serviceType: 'frontend', name: 'site', parsedRepo: { fullName: 'owner/repo' }, ref: 'main',
    aws: { deploymentType: 'amplify' }, amplifyGithubToken: 'github-token-value',
    onAwsResource: async (data) => updates.push(data),
  });
  assert.equal(result.settings.appId, 'app-1');
  assert.equal(amplify.calls[0].input.repository, 'https://github.com/owner/repo');
  assert.equal(amplify.calls[0].input.accessToken, 'github-token-value');
  assert.ok(amplify.calls.some((command) => command.constructor.name === 'CreateBranchCommand'));
  assert.ok(updates.some((item) => item.appId === 'app-1'));
});

test('ECS Express Mode creates an Express service with the configured roles', async () => {
  const ecs = fake(() => ({ service: { serviceArn: 'arn:aws:ecs:us-east-1:123456789012:service/express-1', ingressPaths: [{ endpoint: 'https://example.aws' }] } }));
  const result = await deployAwsImage({ ecs, credentials: { region: 'us-east-1' } }, {
    serviceId: 'service-1', cfg: { deploymentType: 'ecs_express', infrastructureRoleArn: 'arn:aws:iam::123456789012:role/infra', taskExecutionRoleArn: 'arn:aws:iam::123456789012:role/exec', port: 8080 },
    resourceScope: { imageUri: '123456789012.dkr.ecr.us-east-1.amazonaws.com/app:tag' },
  });
  assert.equal(ecs.calls[0].constructor.name, 'CreateExpressGatewayServiceCommand');
  assert.equal(ecs.calls[0].input.infrastructureRoleArn, 'arn:aws:iam::123456789012:role/infra');
  assert.equal(ecs.calls[0].input.executionRoleArn, 'arn:aws:iam::123456789012:role/exec');
  assert.equal(ecs.calls[0].input.primaryContainer.containerPort, 8080);
  assert.equal(result.meta.deploymentType, 'ecs_express');
});

test('ECS Fargate registers a task definition and creates a tagged service', async () => {
  const ecs = fake((command) => {
    if (command.constructor.name === 'RegisterTaskDefinitionCommand') return { taskDefinition: { taskDefinitionArn: 'arn:aws:ecs:us-east-1:123456789012:task-definition/shipyard-service-1:1' } };
    if (command.constructor.name === 'DescribeServicesCommand') return { services: [] };
    return { service: { serviceArn: 'arn:aws:ecs:us-east-1:123456789012:service/cluster/service' } };
  });
  const result = await deployAwsImage({ ecs, credentials: { region: 'us-east-1' } }, {
    serviceId: 'service-1', cfg: { deploymentType: 'ecs_fargate', clusterArn: 'arn:aws:ecs:us-east-1:123456789012:cluster/cluster', taskSubnetIds: ['subnet-private-1'], taskSecurityGroupIds: ['sg-task'], targetGroupArn: 'tg-1', taskExecutionRoleArn: 'arn:aws:iam::123456789012:role/exec', port: 8080 },
    resourceScope: { image_uri: '123456789012.dkr.ecr.us-east-1.amazonaws.com/app:tag' },
  });
  assert.ok(ecs.calls.some((command) => command.constructor.name === 'RegisterTaskDefinitionCommand'));
  const create = ecs.calls.find((command) => command.constructor.name === 'CreateServiceCommand');
  assert.equal(create.input.launchType, 'FARGATE');
  assert.equal(create.input.networkConfiguration.awsvpcConfiguration.subnets[0], 'subnet-private-1');
  assert.equal(create.input.networkConfiguration.awsvpcConfiguration.securityGroups[0], 'sg-task');
  assert.equal(create.input.networkConfiguration.awsvpcConfiguration.assignPublicIp, 'DISABLED');
  assert.equal(create.input.loadBalancers[0].targetGroupArn, 'tg-1');
  assert.equal(create.input.tags[1].value, 'service-1');
  assert.equal(result.meta.ecsServiceName, 'shipyard-service-1');
});
