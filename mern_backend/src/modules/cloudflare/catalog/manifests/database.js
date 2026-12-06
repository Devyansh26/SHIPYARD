import { defineManifest, slugName } from '../helpers.js';

export const d1Manifest = defineManifest({
  kind: 'd1',
  category: 'database',
  label: 'D1',
  resourceNoun: 'database',
  description: 'Serverless SQLite database at the edge.',
  requiredPermissions: ['D1:Edit'],
  docsUrl: 'https://developers.cloudflare.com/d1/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/d1/database?per_page=1`,
  createFields: [
    { name: 'name', label: 'Database Name', type: 'string', required: true, placeholder: 'my-app-db' },
    {
      name: 'primaryLocationHint',
      label: 'Primary Location Hint',
      type: 'select',
      options: ['', 'wnam', 'enam', 'weur', 'eeur', 'apac'],
      required: false,
    },
  ],
  envOutputs: [
    { key: 'D1_DATABASE_ID', sensitive: false, description: 'D1 Database UUID' },
    { key: 'D1_DATABASE_NAME', sensitive: false, description: 'D1 Database Name' },
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/d1/database`, {
      query: { per_page: 100 },
      context: 'D1 database listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((d) => ({
      id: d.uuid,
      name: d.name,
      meta: { version: d.version ?? null, numTables: d.num_tables ?? null },
    }));
  },
  async provision(client, accountId, config) {
    const name = slugName(config.name, 'shipyard-d1');
    const body = { name };
    if (config.primaryLocationHint) body.primary_location_hint = config.primaryLocationHint;
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/d1/database`, {
      body,
      context: 'D1 database creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.uuid,
      displayName: res.name ?? name,
      secrets: {},
      meta: { databaseName: res.name ?? name },
    };
  },
  async importExisting(client, accountId, externalId) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(externalId)}`,
      { context: 'D1 database lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.uuid ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: {},
      meta: { databaseName: res?.name ?? externalId },
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/d1/database/${encodeURIComponent(externalId)}`,
      { context: 'D1 database deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state }) {
    return {
      D1_DATABASE_ID: { value: state.externalId, sensitive: false },
      D1_DATABASE_NAME: { value: state.meta?.databaseName ?? state.displayName, sensitive: false },
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
    };
  },
});

export const vectorizeManifest = defineManifest({
  kind: 'vectorize',
  category: 'database',
  label: 'Vectorize',
  resourceNoun: 'index',
  description: 'Globally distributed vector database for AI & RAG workloads.',
  requiredPermissions: ['Vectorize:Edit'],
  docsUrl: 'https://developers.cloudflare.com/vectorize/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/vectorize/v2/indexes`,
  createFields: [
    { name: 'name', label: 'Index Name', type: 'string', required: true, placeholder: 'embeddings-index' },
    { name: 'dimensions', label: 'Dimensions', type: 'number', required: true, placeholder: '768' },
    { name: 'metric', label: 'Distance Metric', type: 'select', options: ['cosine', 'euclidean', 'dot-product'], required: true },
  ],
  envOutputs: [
    { key: 'VECTORIZE_INDEX_NAME', sensitive: false, description: 'Vectorize Index Name' },
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/vectorize/v2/indexes`, {
      context: 'Vectorize index listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((idx) => ({
      id: idx.name,
      name: idx.name,
      meta: { config: idx.config ?? null },
    }));
  },
  async provision(client, accountId, config) {
    const name = slugName(config.name, 'shipyard-vectorize');
    const dimensions = Number(config.dimensions) || 768;
    const metric = config.metric || 'cosine';
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/vectorize/v2/indexes`, {
      body: { name, config: { dimensions, metric } },
      context: 'Vectorize index creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res?.name ?? name,
      displayName: res?.name ?? name,
      secrets: {},
      meta: { dimensions, metric },
    };
  },
  async importExisting(client, accountId, externalId) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/vectorize/v2/indexes/${encodeURIComponent(externalId)}`,
      { context: 'Vectorize index lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.name ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: {},
      meta: res?.config ?? {},
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/vectorize/v2/indexes/${encodeURIComponent(externalId)}`,
      { context: 'Vectorize index deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state }) {
    return {
      VECTORIZE_INDEX_NAME: { value: state.externalId, sensitive: false },
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
    };
  },
});

export const hyperdriveManifest = defineManifest({
  kind: 'hyperdrive',
  category: 'database',
  label: 'Hyperdrive',
  resourceNoun: 'config',
  description: 'Global connection pooling and query caching for PostgreSQL/MySQL.',
  requiredPermissions: ['Hyperdrive:Edit'],
  docsUrl: 'https://developers.cloudflare.com/hyperdrive/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/hyperdrive/configs`,
  createFields: [
    { name: 'name', label: 'Config Name', type: 'string', required: true, placeholder: 'my-postgres-pool' },
    { name: 'originUrl', label: 'Origin Database URL', type: 'password', required: true, sensitive: true, placeholder: 'postgresql://user:pass@host:5432/db' },
  ],
  envOutputs: [
    { key: 'HYPERDRIVE_CONFIG_ID', sensitive: false, description: 'Hyperdrive Config ID' },
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/hyperdrive/configs`, {
      context: 'Hyperdrive listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((h) => ({
      id: h.id,
      name: h.name,
      meta: { origin: h.origin ?? null },
    }));
  },
  async provision(client, accountId, config) {
    const u = new URL(config.originUrl);
    const scheme = u.protocol.replace(':', '') === 'mysql' ? 'mysql' : 'postgresql';
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/hyperdrive/configs`, {
      body: {
        name: String(config.name ?? '').trim() || 'shipyard-hyperdrive',
        origin: {
          database: u.pathname.replace(/^\//, ''),
          host: u.hostname,
          port: Number(u.port) || (scheme === 'mysql' ? 3306 : 5432),
          scheme,
          user: decodeURIComponent(u.username),
          password: decodeURIComponent(u.password),
        },
      },
      context: 'Hyperdrive config creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.id,
      displayName: res.name ?? config.name,
      secrets: {},
      meta: {},
    };
  },
  async importExisting(client, accountId, externalId) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/hyperdrive/configs/${encodeURIComponent(externalId)}`,
      { context: 'Hyperdrive lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.id ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: {},
      meta: {},
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/hyperdrive/configs/${encodeURIComponent(externalId)}`,
      { context: 'Hyperdrive deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state }) {
    return {
      HYPERDRIVE_CONFIG_ID: { value: state.externalId, sensitive: false },
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
    };
  },
});
