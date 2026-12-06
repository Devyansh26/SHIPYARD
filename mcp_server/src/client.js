/**
 * HTTP client for SHIPYARD's Control API (`mern_backend`).
 * Authenticates via Bearer JWT (`SHIPYARD_API_TOKEN`) so secrets remain
 * AES-256-GCM encrypted server-side and never enter LLM context.
 */
export function createShipyardClient({
  baseUrl = process.env.SHIPYARD_API_URL || 'http://localhost:3001',
  token = process.env.SHIPYARD_API_TOKEN || '',
  fetchImpl = fetch,
  timeoutMs = 30_000,
} = {}) {
  const normalizedBase = baseUrl.replace(/\/+$/, '');

  async function request(method, path, body) {
    if (!token) {
      throw new Error(
        'SHIPYARD_API_TOKEN is not set. Sign in to SHIPYARD and POST /api/v1/auth/mcp-token to generate one.'
      );
    }

    const res = await fetchImpl(`${normalizedBase}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': 'shipyard-mcp-server/0.1.0',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }

    if (!res.ok) {
      const code = parsed?.error?.code ?? `HTTP_${res.status}`;
      const message = parsed?.error?.message ?? `Request failed (${res.status})`;
      const err = new Error(`${code}: ${message}`);
      err.status = res.status;
      err.code = code;
      throw err;
    }

    return parsed;
  }

  return {
    baseUrl: normalizedBase,

    // --- Providers & Connections --------------------------------------------
    listConnections: () => request('GET', '/api/v1/connections'),
    listDatabaseProviders: () => request('GET', '/api/v1/connections/database-providers'),
    getContainerTarget: () => request('GET', '/api/v1/connections/container'),
    listAzureSubscriptions: () => request('GET', '/api/v1/connections/azure/subscriptions'),
    selectAzureSubscription: (subscriptionId) =>
      request('PATCH', '/api/v1/connections/azure/subscription', { subscriptionId }),

    // --- Projects & Services ------------------------------------------------
    listProjects: () => request('GET', '/api/v1/projects'),
    getProject: (projectId) => request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}`),
    createProject: (payload) => request('POST', '/api/v1/projects', payload),
    listServices: (projectId) => request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/services`),
    getService: (projectId, serviceId) =>
      request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}`),
    createService: (projectId, payload) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/services`, payload),
    updateService: (projectId, serviceId, payload) =>
      request('PATCH', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}`, payload),

    // --- Deployments --------------------------------------------------------
    deployService: (projectId, serviceId, payload = {}) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/deployments`, payload),
    listDeployments: (projectId, serviceId) =>
      request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/deployments`),
    getLatestCommit: (projectId, serviceId) =>
      request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/deployments/latest-commit`),
    getDeployment: (deploymentId) =>
      request('GET', `/api/v1/deployments/${encodeURIComponent(deploymentId)}`),
    getDeploymentLogs: (deploymentId) =>
      request('GET', `/api/v1/deployments/${encodeURIComponent(deploymentId)}/logs`),
    cancelDeployment: (deploymentId) =>
      request('POST', `/api/v1/deployments/${encodeURIComponent(deploymentId)}/cancel`),

    // --- Env Vars & Service Links -------------------------------------------
    listEnvVars: (projectId, serviceId) =>
      request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/env`),
    upsertEnvVar: (projectId, serviceId, payload) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/env`, payload),
    listServiceLinks: (projectId, serviceId) =>
      request('GET', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/links`),
    createServiceLink: (projectId, serviceId, payload) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/services/${encodeURIComponent(serviceId)}/links`, payload),

    // --- Cloudflare Catalog & Resources -------------------------------------
    listCloudflareCatalog: () => request('GET', '/api/v1/cloudflare/catalog'),
    getCloudflareCapabilities: () => request('GET', '/api/v1/connections/cloudflare/capabilities'),
    discoverCloudflareResources: (kind) =>
      request('GET', `/api/v1/cloudflare/discover/${encodeURIComponent(kind)}`),
    provisionCloudflareResource: (projectId, serviceId, payload) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/cloudflare/resources/${encodeURIComponent(serviceId)}/provision`, payload),
    importCloudflareResource: (projectId, serviceId, payload) =>
      request('POST', `/api/v1/projects/${encodeURIComponent(projectId)}/cloudflare/resources/${encodeURIComponent(serviceId)}/import`, payload),
  };
}
