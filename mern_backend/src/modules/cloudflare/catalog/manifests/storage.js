import { defineManifest, slugName } from '../helpers.js';

export const r2Manifest = defineManifest({
  kind: 'r2',
  category: 'storage',
  label: 'R2',
  resourceNoun: 'bucket',
  description: 'S3-compatible object storage with zero egress fees.',
  requiredPermissions: ['Workers R2 Storage:Edit'],
  docsUrl: 'https://developers.cloudflare.com/r2/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/r2/buckets`,
  createFields: [
    { name: 'bucketName', label: 'Bucket Name', type: 'string', required: true, placeholder: 'my-app-uploads' },
    {
      name: 'locationHint',
      label: 'Location Hint',
      type: 'select',
      options: ['', 'wnam', 'enam', 'weur', 'eeur', 'apac'],
      required: false,
    },
    { name: 'accessKeyId', label: 'R2 S3 Access Key ID (optional)', type: 'string', required: false, sensitive: false },
    { name: 'secretAccessKey', label: 'R2 S3 Secret Access Key (optional)', type: 'password', required: false, sensitive: true },
  ],
  importFields: [
    { name: 'externalId', label: 'Bucket Name', type: 'string', required: true },
    { name: 'accessKeyId', label: 'R2 S3 Access Key ID (optional)', type: 'string', required: false },
    { name: 'secretAccessKey', label: 'R2 S3 Secret Access Key (optional)', type: 'password', required: false, sensitive: true },
  ],
  envOutputs: [
    { key: 'R2_BUCKET_NAME', sensitive: false, description: 'R2 bucket name' },
    { key: 'R2_ACCOUNT_ID', sensitive: false, description: 'Cloudflare account ID' },
    { key: 'R2_ENDPOINT', sensitive: false, description: 'S3-compatible R2 endpoint URL' },
    { key: 'R2_ACCESS_KEY_ID', sensitive: true, description: 'R2 S3 API Access Key ID' },
    { key: 'R2_SECRET_ACCESS_KEY', sensitive: true, description: 'R2 S3 API Secret Access Key' },
  ],
  async list(client, accountId) {
    const res = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/r2/buckets`, {
      context: 'R2 bucket listing',
      requiredPermissions: this.requiredPermissions,
    });
    const buckets = res?.buckets ?? (Array.isArray(res) ? res : []);
    return buckets.map((b) => ({
      id: b.name,
      name: b.name,
      meta: { location: b.location ?? null, creationDate: b.creation_date ?? null },
    }));
  },
  async provision(client, accountId, config) {
    const name = slugName(config.bucketName, 'shipyard-bucket');
    const body = { name };
    if (config.locationHint) body.locationHint = config.locationHint;
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/r2/buckets`, {
      body,
      context: 'R2 bucket creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res?.name ?? name,
      displayName: res?.name ?? name,
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      secrets: {
        accessKeyId: config.accessKeyId || null,
        secretAccessKey: config.secretAccessKey || null,
      },
      meta: { location: res?.location ?? config.locationHint ?? null },
    };
  },
  async importExisting(client, accountId, externalId, config) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/r2/buckets/${encodeURIComponent(externalId)}`,
      { context: 'R2 bucket lookup', requiredPermissions: this.requiredPermissions }
    );
    const name = res?.name ?? externalId;
    return {
      externalId: name,
      displayName: name,
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      secrets: {
        accessKeyId: config?.accessKeyId || null,
        secretAccessKey: config?.secretAccessKey || null,
      },
      meta: { location: res?.location ?? null },
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/r2/buckets/${encodeURIComponent(externalId)}`,
      { context: 'R2 bucket deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state, secrets }) {
    const vars = {
      R2_BUCKET_NAME: { value: state.externalId, sensitive: false },
      R2_ACCOUNT_ID: { value: accountId, sensitive: false },
      R2_ENDPOINT: { value: state.endpoint ?? `https://${accountId}.r2.cloudflarestorage.com`, sensitive: false },
    };
    if (secrets?.accessKeyId) vars.R2_ACCESS_KEY_ID = { value: secrets.accessKeyId, sensitive: true };
    if (secrets?.secretAccessKey) vars.R2_SECRET_ACCESS_KEY = { value: secrets.secretAccessKey, sensitive: true };
    return vars;
  },
});

export const kvManifest = defineManifest({
  kind: 'kv',
  category: 'storage',
  label: 'Workers KV',
  resourceNoun: 'namespace',
  description: 'Global, low-latency key-value data store.',
  requiredPermissions: ['Workers KV Storage:Edit'],
  docsUrl: 'https://developers.cloudflare.com/kv/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/storage/kv/namespaces?per_page=1`,
  createFields: [
    { name: 'title', label: 'Namespace Title', type: 'string', required: true, placeholder: 'my-app-cache' },
  ],
  envOutputs: [
    { key: 'CLOUDFLARE_KV_NAMESPACE_ID', sensitive: false, description: 'KV Namespace ID' },
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/storage/kv/namespaces`, {
      query: { per_page: 100 },
      context: 'KV namespace listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((n) => ({
      id: n.id,
      name: n.title ?? n.id,
      meta: { supportsUrlEncoding: n.supports_url_encoding ?? true },
    }));
  },
  async provision(client, accountId, config) {
    const title = String(config.title ?? '').trim() || 'shipyard-kv';
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/storage/kv/namespaces`, {
      body: { title },
      context: 'KV namespace creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.id,
      displayName: res.title ?? title,
      secrets: {},
      meta: {},
    };
  },
  async importExisting(client, accountId, externalId) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/storage/kv/namespaces/${encodeURIComponent(externalId)}`,
      { context: 'KV namespace lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.id ?? externalId,
      displayName: res?.title ?? externalId,
      secrets: {},
      meta: {},
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/storage/kv/namespaces/${encodeURIComponent(externalId)}`,
      { context: 'KV namespace deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state }) {
    return {
      CLOUDFLARE_KV_NAMESPACE_ID: { value: state.externalId, sensitive: false },
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
    };
  },
});

export const queuesManifest = defineManifest({
  kind: 'queues',
  category: 'storage',
  label: 'Queues',
  resourceNoun: 'queue',
  description: 'Flexible messaging queue with guaranteed delivery and zero egress fees.',
  requiredPermissions: ['Queues:Edit'],
  docsUrl: 'https://developers.cloudflare.com/queues/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/queues`,
  createFields: [
    { name: 'queueName', label: 'Queue Name', type: 'string', required: true, placeholder: 'my-jobs-queue' },
  ],
  envOutputs: [
    { key: 'CLOUDFLARE_QUEUE_ID', sensitive: false, description: 'Queue ID' },
    { key: 'CLOUDFLARE_QUEUE_NAME', sensitive: false, description: 'Queue Name' },
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/queues`, {
      context: 'Queues listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((q) => ({
      id: q.queue_id,
      name: q.queue_name,
      meta: { createdOn: q.created_on ?? null },
    }));
  },
  async provision(client, accountId, config) {
    const queueName = slugName(config.queueName, 'shipyard-queue');
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/queues`, {
      body: { queue_name: queueName },
      context: 'Queue creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.queue_id,
      displayName: res.queue_name ?? queueName,
      secrets: {},
      meta: { queueName: res.queue_name ?? queueName },
    };
  },
  async importExisting(client, accountId, externalId) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/queues/${encodeURIComponent(externalId)}`,
      { context: 'Queue lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.queue_id ?? externalId,
      displayName: res?.queue_name ?? externalId,
      secrets: {},
      meta: { queueName: res?.queue_name ?? externalId },
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/queues/${encodeURIComponent(externalId)}`,
      { context: 'Queue deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state }) {
    return {
      CLOUDFLARE_QUEUE_ID: { value: state.externalId, sensitive: false },
      CLOUDFLARE_QUEUE_NAME: { value: state.meta?.queueName ?? state.displayName, sensitive: false },
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
    };
  },
});
