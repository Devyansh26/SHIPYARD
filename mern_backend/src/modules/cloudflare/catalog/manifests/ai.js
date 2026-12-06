import { defineManifest, slugName } from '../helpers.js';

export const workersAiManifest = defineManifest({
  kind: 'workers_ai',
  category: 'ai',
  label: 'Workers AI',
  resourceNoun: 'model binding',
  description: 'Serverless GPU inference for LLMs, embeddings, and image models at the edge.',
  requiredPermissions: ['Workers AI:Edit'],
  docsUrl: 'https://developers.cloudflare.com/workers-ai/',
  supportsImport: false,
  supportsDeprovision: false,
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/ai/models/search?per_page=1`,
  createFields: [
    { name: 'model', label: 'Default Model', type: 'string', required: false, placeholder: '@cf/meta/llama-3.1-8b-instruct' },
  ],
  envOutputs: [
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
    { key: 'WORKERS_AI_MODEL', sensitive: false, description: 'Configured Workers AI model ID' },
    { key: 'WORKERS_AI_BASE_URL', sensitive: false, description: 'OpenAI-compatible Workers AI base URL' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/ai/models/search`, {
      query: { per_page: 25 },
      context: 'Workers AI models listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((m) => ({
      id: m.name,
      name: m.name,
      meta: { task: m.task?.name ?? null },
    }));
  },
  async provision(_client, accountId, config) {
    const model = String(config.model ?? '').trim() || '@cf/meta/llama-3.1-8b-instruct';
    return {
      externalId: model,
      displayName: model,
      secrets: {},
      meta: {
        model,
        baseUrl: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
      },
    };
  },
  resolveEnv({ accountId, state }) {
    return {
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
      WORKERS_AI_MODEL: { value: state.meta?.model ?? state.externalId, sensitive: false },
      WORKERS_AI_BASE_URL: {
        value: state.meta?.baseUrl ?? `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1`,
        sensitive: false,
      },
    };
  },
});

export const aiGatewayManifest = defineManifest({
  kind: 'ai_gateway',
  category: 'ai',
  label: 'AI Gateway',
  resourceNoun: 'gateway',
  description: 'Unified proxy with caching, rate limiting, and analytics for AI providers.',
  requiredPermissions: ['AI Gateway:Edit'],
  docsUrl: 'https://developers.cloudflare.com/ai-gateway/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/ai-gateway/gateways`,
  createFields: [
    { name: 'id', label: 'Gateway ID', type: 'string', required: true, placeholder: 'my-ai-gateway' },
    { name: 'collectLogs', label: 'Collect Logs', type: 'boolean', required: false },
  ],
  envOutputs: [
    { key: 'AI_GATEWAY_ID', sensitive: false, description: 'AI Gateway ID' },
    { key: 'AI_GATEWAY_BASE_URL', sensitive: false, description: 'AI Gateway endpoint URL' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/ai-gateway/gateways`, {
      context: 'AI Gateway listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((g) => ({
      id: g.id,
      name: g.id,
      meta: {},
    }));
  },
  async provision(client, accountId, config) {
    const id = slugName(config.id, 'shipyard-ai-gateway');
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/ai-gateway/gateways`, {
      body: {
        id,
        cache_invalidate_on_update: true,
        cache_ttl: 0,
        collect_logs: config.collectLogs !== false,
        rate_limiting_interval: 0,
        rate_limiting_limit: 0,
      },
      context: 'AI Gateway creation',
      requiredPermissions: this.requiredPermissions,
    });
    const gwId = res?.id ?? id;
    return {
      externalId: gwId,
      displayName: gwId,
      secrets: {},
      meta: { baseUrl: `https://gateway.ai.cloudflare.com/v1/${accountId}/${gwId}` },
    };
  },
  async importExisting(client, accountId, externalId) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/ai-gateway/gateways/${encodeURIComponent(externalId)}`,
      { context: 'AI Gateway lookup', requiredPermissions: this.requiredPermissions }
    );
    const gwId = res?.id ?? externalId;
    return {
      externalId: gwId,
      displayName: gwId,
      secrets: {},
      meta: { baseUrl: `https://gateway.ai.cloudflare.com/v1/${accountId}/${gwId}` },
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/ai-gateway/gateways/${encodeURIComponent(externalId)}`,
      { context: 'AI Gateway deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state }) {
    return {
      AI_GATEWAY_ID: { value: state.externalId, sensitive: false },
      AI_GATEWAY_BASE_URL: {
        value: state.meta?.baseUrl ?? `https://gateway.ai.cloudflare.com/v1/${accountId}/${state.externalId}`,
        sensitive: false,
      },
    };
  },
});
