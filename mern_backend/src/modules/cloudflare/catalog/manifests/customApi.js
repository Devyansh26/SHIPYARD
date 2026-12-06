import { defineManifest, pickPath } from '../helpers.js';

/**
 * Generic Cloudflare API Escape Hatch.
 *
 * Allows provisioning or binding *any* Cloudflare v4 service/endpoint not yet
 * covered by a dedicated manifest, ensuring zero Cloudflare services are left out.
 */
export const customApiManifest = defineManifest({
  kind: 'custom_api',
  category: 'custom',
  label: 'Custom API',
  resourceNoun: 'API call',
  description: 'Provision or bind any Cloudflare v4 API endpoint (for any service not listed above).',
  requiredPermissions: [],
  docsUrl: 'https://developers.cloudflare.com/api/',
  supportsDeprovision: false,
  createFields: [
    { name: 'name', label: 'Resource Label', type: 'string', required: true, placeholder: 'My Cloudflare Service' },
    { name: 'method', label: 'HTTP Method', type: 'select', options: ['POST', 'PUT', 'GET'], required: true },
    { name: 'endpointPath', label: 'API Path ({accountId} supported)', type: 'string', required: true, placeholder: '/accounts/{accountId}/...' },
    { name: 'requestBody', label: 'JSON Body (optional)', type: 'json', required: false },
    { name: 'envMappings', label: 'Env Mappings JSON ({"ENV_KEY": "response.path"})', type: 'json', required: false },
    { name: 'staticSecrets', label: 'Static Secrets JSON (optional)', type: 'json', required: false, sensitive: true },
  ],
  importFields: [
    { name: 'externalId', label: 'Resource Identifier / Name', type: 'string', required: true },
    { name: 'staticVars', label: 'Plaintext Env Vars JSON (optional)', type: 'json', required: false },
    { name: 'staticSecrets', label: 'Secret Env Vars JSON (optional)', type: 'json', required: false, sensitive: true },
  ],
  envOutputs: [],
  async list() {
    return [];
  },
  async provision(client, accountId, config) {
    const method = String(config.method ?? 'POST').toUpperCase();
    const rawPath = String(config.endpointPath ?? '').trim();
    if (!rawPath.startsWith('/')) {
      const e = new Error('endpointPath must start with "/"');
      e.status = 400;
      e.code = 'INVALID_CUSTOM_ENDPOINT';
      throw e;
    }
    const path = rawPath.replace(/\{accountId\}/g, encodeURIComponent(accountId));
    const body = typeof config.requestBody === 'string' && config.requestBody.trim()
      ? JSON.parse(config.requestBody)
      : (config.requestBody ?? undefined);

    const res = await client.request(method, path, {
      body: method === 'GET' ? undefined : body,
      context: `custom Cloudflare API (${method} ${path})`,
    });

    const envMappings = typeof config.envMappings === 'string' && config.envMappings.trim()
      ? JSON.parse(config.envMappings)
      : (config.envMappings ?? {});
    const extracted = {};
    for (const [envKey, jsonPath] of Object.entries(envMappings)) {
      const val = pickPath(res, String(jsonPath));
      if (val !== undefined && val !== null) extracted[envKey] = String(val);
    }

    const staticSecrets = typeof config.staticSecrets === 'string' && config.staticSecrets.trim()
      ? JSON.parse(config.staticSecrets)
      : (config.staticSecrets ?? {});

    const externalId = String(res?.id ?? res?.uid ?? res?.name ?? config.name ?? 'custom-cf');
    return {
      externalId,
      displayName: String(config.name ?? externalId),
      secrets: staticSecrets,
      meta: { endpointPath: path, extractedVars: extracted },
    };
  },
  async importExisting(_client, _accountId, externalId, config) {
    const staticVars = typeof config?.staticVars === 'string' && config.staticVars.trim()
      ? JSON.parse(config.staticVars)
      : (config?.staticVars ?? {});
    const staticSecrets = typeof config?.staticSecrets === 'string' && config.staticSecrets.trim()
      ? JSON.parse(config.staticSecrets)
      : (config?.staticSecrets ?? {});
    return {
      externalId,
      displayName: externalId,
      secrets: staticSecrets,
      meta: { extractedVars: staticVars },
    };
  },
  resolveEnv({ state, secrets }) {
    const vars = {};
    for (const [k, v] of Object.entries(state.meta?.extractedVars ?? {})) {
      if (v !== undefined && v !== null) vars[k] = { value: String(v), sensitive: false };
    }
    for (const [k, v] of Object.entries(secrets ?? {})) {
      if (v !== undefined && v !== null) vars[k] = { value: String(v), sensitive: true };
    }
    return vars;
  },
});
