import test from 'node:test';
import assert from 'node:assert/strict';
import { awsBuildProjectName, awsBuildSpec, ensureAwsBuildProject, startAwsBuild } from '../deployments/codeBuild.js';

test('AWS CodeBuild project is service-owned and has no direct deployment privileges', async () => {
  let created;
  const codebuild = { send: async (command) => {
    if (command.constructor.name === 'BatchGetProjectsCommand') return { projects: [] };
    created = command.input;
    return {};
  } };
  const name = await ensureAwsBuildProject(codebuild, { serviceId: 'svc-1', bucket: 'shipyard-artifacts', roleArn: 'arn:aws:iam::123456789012:role/ShipyardCodeBuild', region: 'us-east-1' });
  assert.equal(name, awsBuildProjectName('svc-1'));
  assert.equal(created.source.type, 'NO_SOURCE');
  assert.equal(created.serviceRole, 'arn:aws:iam::123456789012:role/ShipyardCodeBuild');
  assert.equal(created.environment.privilegedMode, true);
  assert.deepEqual(created.tags.find((tag) => tag.key === 'shipyard:service-id'), { key: 'shipyard:service-id', value: 'svc-1' });
  assert.equal(JSON.stringify(created).includes('ecr:'), false);
  assert.equal(JSON.stringify(created).includes('ecs:'), false);
});

test('CodeBuild starts with only public build inputs and no credential forwarding to Docker', async () => {
  const calls = [];
  const clients = {
    s3: { send: async (command) => { calls.push(command); return {}; } },
    codebuild: { send: async (command) => { calls.push(command); return { build: { id: 'shipyard:project:build-1' } }; } },
  };
  const started = await startAwsBuild(clients, {
    projectName: 'shipyard-svc-1-build', jobId: 'job-1', serviceId: 'svc-1', accountId: '123456789012', revision: 'a'.repeat(40), resourceScopeHash: 'b'.repeat(64), bucket: 'shipyard-artifacts', sourceKey: 'shipyard-source/svc-1/dep-1.tar.gz',
    artifactPath: 'shipyard-artifacts/svc-1/dep-1', deploymentId: 'dep-1', operation: 's3_cloudfront', region: 'us-east-1',
    sourceArchive: Buffer.from('source'), build: { root_directory: 'web', build_command: 'npm run build', install_command: 'npm ci', output_directory: 'dist' },
    publicEnv: { VITE_PUBLIC: 'visible' },
  });
  const start = calls.find((command) => command.constructor.name === 'StartBuildCommand').input;
  const env = Object.fromEntries(start.environmentVariablesOverride.map(({ name, value }) => [name, value]));
  assert.equal(start.projectName, 'shipyard-svc-1-build');
  assert.equal(start.buildspecOverride.includes("'docker', 'run'"), true);
  assert.equal(start.buildspecOverride.includes("'--cap-drop', 'ALL'"), true);
  assert.equal(start.buildspecOverride.includes("'--security-opt', 'no-new-privileges'"), true);
  assert.equal(start.buildspecOverride.includes('build-arg'), false);
  assert.equal(start.buildspecOverride.includes('/var/run/docker.sock'), false);
  assert.equal(start.buildspecOverride.includes('AWS_CONTAINER_CREDENTIALS_RELATIVE_URI'), false);
  assert.equal(env.VITE_PUBLIC, undefined);
  assert.equal(env.SHIPYARD_PUBLIC_ENV_JSON, JSON.stringify({ VITE_PUBLIC: 'visible' }));
  assert.equal(Object.keys(env).some((name) => /ACCESS_KEY|SECRET|SESSION_TOKEN|GITHUB|RUNTIME_SECRET/i.test(name)), false);
  assert.equal(started.providerDeploymentId, 'shipyard:project:build-1');
  assert.equal(started.meta.sourceKey, 'shipyard-source/svc-1/dep-1.tar.gz');
  assert.equal(calls[0].input.ServerSideEncryption, 'AES256');
});

test('CodeBuild rejects path traversal in a configured source root', async () => {
  const clients = { s3: { send: async () => ({}) }, codebuild: { send: async () => ({ build: { id: 'build-1' } }) } };
  await assert.rejects(() => startAwsBuild(clients, {
    projectName: 'project', jobId: 'job', serviceId: 'service', accountId: '123456789012', revision: 'a'.repeat(40), resourceScopeHash: 'b'.repeat(64), bucket: 'bucket', sourceKey: 'shipyard-source/service/deployment.tar.gz', artifactPath: 'shipyard-artifacts/service/deployment', deploymentId: 'deployment',
    operation: 's3_cloudfront', region: 'us-east-1', sourceArchive: Buffer.from('x'), build: { root_directory: '../escape' },
  }), { code: 'AWS_BUILD_ROOT_INVALID' });
});

test('frontend and Dockerfile commands run only in the nested application container', () => {
  const spec = awsBuildSpec();
  assert.match(spec, /'docker', 'run', '--rm', '--network', 'bridge'/);
  assert.match(spec, /'--cap-drop', 'ALL', '--security-opt', 'no-new-privileges'/);
  assert.match(spec, /for name, value in public_env\.items\(\):\s+args\.extend\(\['--env', f'\{name\}=\{value\}'\]\)/);
  assert.doesNotMatch(spec, /--env-file|--volume[^\n]*(\.aws|\.config\/aws|credentials)|CODEBUILD_SRC_DIR[^\n]*\.aws/);
  assert.match(spec, /'docker', 'build', '--tag'/);
  assert.doesNotMatch(spec, /--build-arg\s+AWS_|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN|AWS_CONTAINER_CREDENTIALS_RELATIVE_URI|--volume[^\n]*docker\.sock|\/var\/run\/docker\.sock/);
});
