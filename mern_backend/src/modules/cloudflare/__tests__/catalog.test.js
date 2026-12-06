import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getManifest,
  listManifests,
  publicCatalog,
  checkCapabilities,
} from '../catalog/index.js';
import { createCloudflareAdapter } from '../adapter.js';

describe('Cloudflare Unified Catalog', () => {
  it('registers all core Cloudflare service manifests plus custom_api fallback', () => {
    const kinds = listManifests().map((m) => m.kind);
    for (const expected of [
      'r2', 'd1', 'kv', 'queues', 'vectorize', 'hyperdrive',
      'turn', 'calls', 'tunnel', 'dns_record',
      'workers_ai', 'ai_gateway', 'turnstile', 'stream', 'images',
      'durable_objects', 'email_routing', 'custom_api',
    ]) {
      assert.ok(kinds.includes(expected), `Missing manifest: ${expected}`);
    }
    assert.equal(publicCatalog().length, kinds.length);
  });

  it('gives every service a noun the node UI can label its buttons with', () => {
    // The resource panel builds its copy from the catalog ("Create bucket",
    // "Attach existing namespace"). A manifest without a noun would silently
    // fall back to the generic "resource", which is the behaviour this
    // replaces — so it is asserted rather than left to the fallback.
    for (const item of publicCatalog()) {
      assert.equal(typeof item.resourceNoun, 'string', `${item.kind} has no resourceNoun`);
      assert.ok(item.resourceNoun.length > 1, `${item.kind} has an empty resourceNoun`);
      assert.notEqual(item.resourceNoun, 'resource', `${item.kind} falls back to the generic noun`);
    }
  });

  it('provisions R2 and resolves multi-var env outputs', async () => {
    const r2 = getManifest('r2');
    const mockClient = {
      async request(method, path, opts) {
        assert.equal(method, 'POST');
        assert.equal(path, '/accounts/acc-123/r2/buckets');
        return { name: opts.body.name, location: 'wnam' };
      },
    };
    const res = await r2.provision(mockClient, 'acc-123', {
      bucketName: 'My Uploads',
      locationHint: 'wnam',
      accessKeyId: 'ak-1',
      secretAccessKey: 'sk-1',
    });
    assert.equal(res.externalId, 'my-uploads');
    const env = r2.resolveEnv({
      accountId: 'acc-123',
      state: res,
      secrets: res.secrets,
    });
    assert.equal(env.R2_BUCKET_NAME.value, 'my-uploads');
    assert.equal(env.R2_ENDPOINT.value, 'https://acc-123.r2.cloudflarestorage.com');
    assert.equal(env.R2_ACCESS_KEY_ID.sensitive, true);
    assert.equal(env.R2_SECRET_ACCESS_KEY.value, 'sk-1');
  });

  it('provisions TURN key and resolves ICE server env vars', async () => {
    const turn = getManifest('turn');
    const mockClient = {
      async request(method, path) {
        assert.equal(method, 'POST');
        assert.equal(path, '/accounts/acc-123/calls/turn_keys');
        return { uid: 'turn-uid-1', name: 'webrtc', apiToken: 'turn-tok-xyz' };
      },
    };
    const res = await turn.provision(mockClient, 'acc-123', { name: 'webrtc' });
    const env = turn.resolveEnv({ accountId: 'acc-123', state: res, secrets: res.secrets });
    assert.equal(env.TURN_KEY_ID.value, 'turn-uid-1');
    assert.equal(env.TURN_API_TOKEN.value, 'turn-tok-xyz');
    assert.equal(env.TURN_API_TOKEN.sensitive, true);
    assert.match(env.TURN_ICE_SERVERS_URL.value, /turn-uid-1/);
  });

  it('supports custom_api generic escape hatch with JSON path extraction', async () => {
    const custom = getManifest('custom_api');
    const mockClient = {
      async request(method, path, opts) {
        assert.equal(method, 'POST');
        assert.equal(path, '/accounts/acc-123/some-new-service');
        assert.deepEqual(opts.body, { foo: 'bar' });
        return { id: 'res-99', nested: { endpoint: 'https://edge.cf/res-99' } };
      },
    };
    const res = await custom.provision(mockClient, 'acc-123', {
      name: 'New CF Service',
      method: 'POST',
      endpointPath: '/accounts/{accountId}/some-new-service',
      requestBody: { foo: 'bar' },
      envMappings: { CUSTOM_ID: 'id', CUSTOM_URL: 'nested.endpoint' },
      staticSecrets: { CUSTOM_SECRET: 'shh' },
    });
    const env = custom.resolveEnv({ accountId: 'acc-123', state: res, secrets: res.secrets });
    assert.equal(env.CUSTOM_ID.value, 'res-99');
    assert.equal(env.CUSTOM_URL.value, 'https://edge.cf/res-99');
    assert.equal(env.CUSTOM_SECRET.sensitive, true);
  });

  it('reports ready vs missing_permission in checkCapabilities', async () => {
    const mockClient = {
      async request(_method, path) {
        if (path.includes('/r2/')) {
          const e = new Error('Forbidden');
          e.status = 403;
          e.code = 'CLOUDFLARE_FORBIDDEN';
          throw e;
        }
        return [];
      },
    };
    const caps = await checkCapabilities(mockClient, 'acc-123');
    const r2Cap = caps.find((c) => c.kind === 'r2');
    const d1Cap = caps.find((c) => c.kind === 'd1');
    assert.equal(r2Cap.status, 'missing_permission');
    assert.equal(d1Cap.status, 'ready');
  });

  it('exposes Workers operations on Cloudflare adapter for backend services', () => {
    const adapter = createCloudflareAdapter({ token: 'tok', accountId: 'acc-123' });
    assert.equal(adapter.providerType, 'cloudflare');
    assert.equal(typeof adapter.deploy, 'function');
    assert.equal(typeof adapter.ensureProject, 'function');
  });
});
