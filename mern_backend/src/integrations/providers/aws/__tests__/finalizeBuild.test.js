import test from 'node:test';
import assert from 'node:assert/strict';
Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: 'postgresql://test:test@localhost:5432/testdb',
  FRONTEND_URL: 'http://localhost:5173', GITHUB_CLIENT_ID: 'test-client',
  GITHUB_CLIENT_SECRET: 'test-secret', GITHUB_CALLBACK_URL: 'http://localhost:3001/callback',
  JWT_SECRET: 'test-jwt-secret-that-is-at-least-32-characters-long', TOKEN_ENCRYPTION_KEY: 'test-encryption-key',
});
const { uploadDockerImage } = await import('../deployments/finalizeBuild.js');

function dockerArchive(files) {
  const blocks = [];
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const header = Buffer.alloc(512);
    header.write(name, 0, 100);
    header.write('0000644\0', 100, 8);
    header.write('0000000\0', 108, 8);
    header.write('0000000\0', 116, 8);
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 12);
    header.write('00000000000\0', 136, 12);
    header[156] = '0'.charCodeAt(0);
    header.write('ustar\0', 257, 6);
    blocks.push(header, data, Buffer.alloc((512 - data.length % 512) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return Buffer.concat(blocks);
}

test('ECS image artifact is uploaded through scoped ECR layer APIs with an immutable deployment tag', async () => {
  const config = JSON.stringify({ architecture: 'amd64', rootfs: { type: 'layers', diff_ids: ['sha256:example'] } });
  const layer = Buffer.from('layer-data');
  const manifest = JSON.stringify([{ Config: 'config.json', RepoTags: ['shipyard:build'], Layers: ['layer/layer.tar'] }]);
  const archive = dockerArchive({ 'manifest.json': manifest, 'config.json': config, 'layer/layer.tar': layer });
  const calls = [];
  const ecr = { send: async (command) => {
    calls.push(command);
    if (command.constructor.name === 'BatchCheckLayerAvailabilityCommand') return { layers: [] };
    if (command.constructor.name === 'InitiateLayerUploadCommand') return { uploadId: 'upload-1', partSize: 5 * 1024 * 1024 };
    return {};
  } };
  await uploadDockerImage(ecr, 'shipyard/service', 'deployment-123', archive);
  const names = calls.map((command) => command.constructor.name);
  assert.deepEqual(names, ['BatchCheckLayerAvailabilityCommand','InitiateLayerUploadCommand','UploadLayerPartCommand','CompleteLayerUploadCommand','PutImageCommand']);
  assert.equal(calls.at(-1).input.repositoryName, 'shipyard/service');
  assert.equal(calls.at(-1).input.imageTag, 'deployment-123');
  const pushed = JSON.parse(calls.at(-1).input.imageManifest);
  assert.equal(pushed.schemaVersion, 2);
  assert.equal(pushed.layers[0].mediaType, 'application/vnd.docker.image.rootfs.diff.tar.gzip');
});