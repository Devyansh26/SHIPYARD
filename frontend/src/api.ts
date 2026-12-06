import { CREDENTIALS, backendUrl } from './lib/backend';

// `credentials: 'include'` is what sends the session cookie cross-origin. It
// was already here for the same-origin case; it is load-bearing once the API
// lives on another host.
const opts: RequestInit = { credentials: CREDENTIALS   // --- cloudflare catalog & resources ---------------------------------------
  cloudflareCapabilities: () => req('/api/v1/connections/cloudflare/capabilities'),
  cloudflareCatalog: () => req('/api/v1/cloudflare/catalog'),
  discoverCloudflareResources: (kind: string) => req(`/api/v1/cloudflare/discover/${encodeURIComponent(kind)}`),
  provisionCloudflareResource: (pid: string, sid: string, data: { kind: string; config?: Record<string, unknown> }) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/provision`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  importCloudflareResource: (
    pid: string,
    sid: string,
    data: { kind: string; externalId: string; config?: Record<string, unknown> },
  ) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/import`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deprovisionCloudflareResource: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/deprovision`, { method: 'DELETE' }),
};

async function req(path: string, init?: RequestInit) {
  // Every call routes through `backendUrl()`: relative in dev so Vite's proxy
  // handles it, absolute once VITE_BACKEND_URL is set for a deployed build.
  const res = await fetch(backendUrl(path), {
    ...opts,
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { _raw: text   // --- cloudflare catalog & resources ---------------------------------------
  cloudflareCapabilities: () => req('/api/v1/connections/cloudflare/capabilities'),
  cloudflareCatalog: () => req('/api/v1/cloudflare/catalog'),
  discoverCloudflareResources: (kind: string) => req(`/api/v1/cloudflare/discover/${encodeURIComponent(kind)}`),
  provisionCloudflareResource: (pid: string, sid: string, data: { kind: string; config?: Record<string, unknown> }) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/provision`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  importCloudflareResource: (
    pid: string,
    sid: string,
    data: { kind: string; externalId: string; config?: Record<string, unknown> },
  ) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/import`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deprovisionCloudflareResource: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/deprovision`, { method: 'DELETE' }),
}; }
  if (!res.ok) throw { status: res.status, body   // --- cloudflare catalog & resources ---------------------------------------
  cloudflareCapabilities: () => req('/api/v1/connections/cloudflare/capabilities'),
  cloudflareCatalog: () => req('/api/v1/cloudflare/catalog'),
  discoverCloudflareResources: (kind: string) => req(`/api/v1/cloudflare/discover/${encodeURIComponent(kind)}`),
  provisionCloudflareResource: (pid: string, sid: string, data: { kind: string; config?: Record<string, unknown> }) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/provision`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  importCloudflareResource: (
    pid: string,
    sid: string,
    data: { kind: string; externalId: string; config?: Record<string, unknown> },
  ) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/import`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deprovisionCloudflareResource: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/deprovision`, { method: 'DELETE' }),
};
  return body;
}

export const api = {
  me: () => req('/api/v1/auth/me'),
  logout: () => req('/api/v1/auth/logout', { method: 'POST' }),
  mcpToken: () => req('/api/v1/auth/mcp-token', { method: 'POST' }) as Promise<{ token: string; expiresIn: string }>,
  repos: () => req('/api/v1/auth/github/repos?per_page=30'),
  branches: (o: string, r: string) => req(`/api/v1/auth/github/repos/${o}/${r}/branches`),
  projects: () => req('/api/v1/projects'),
  project: (id: string) => req(`/api/v1/projects/${id}`),
  createProject: (data: unknown) => req('/api/v1/projects', { method: 'POST', body: JSON.stringify(data) }),
  updateProject: (id: string, data: unknown) => req(`/api/v1/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteProject: (id: string) => req(`/api/v1/projects/${id}`, { method: 'DELETE' }),
  services: (pid: string) => req(`/api/v1/projects/${pid}/services`),
  createService: (pid: string, data: unknown) => req(`/api/v1/projects/${pid}/services`, { method: 'POST', body: JSON.stringify(data) }),
  updateService: (pid: string, sid: string, data: unknown) => req(`/api/v1/projects/${pid}/services/${sid}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteService: (pid: string, sid: string) => req(`/api/v1/projects/${pid}/services/${sid}`, { method: 'DELETE' }),
  // Canvas layout is merged into service_config.canvas server-side.
  saveCanvas: (pid: string, sid: string, canvas: { x: number; y: number; dependsOn?: string[] }) =>
    req(`/api/v1/projects/${pid}/services/${sid}/canvas`, { method: 'PATCH', body: JSON.stringify(canvas) }),
  health: () => req('/api/v1/health'),
  ready: () => req('/api/v1/ready'),

  // --- provider connections -------------------------------------------------
  connections: () => req('/api/v1/connections'),
  vercelConnection: () => req('/api/v1/connections/vercel'),
  // Container target for `backend` services — no user credential, just whether
  // the Container Management Service is configured and reachable.
  containerTarget: () => req('/api/v1/connections/container'),
  connectVercelToken: (token: string, teamId?: string) =>
    req('/api/v1/connections/vercel/token', {
      method: 'POST',
      body: JSON.stringify(teamId ? { token, teamId } : { token }),
    }),
  disconnectVercel: () => req('/api/v1/connections/vercel', { method: 'DELETE' }),
  azureConnection: () => req('/api/v1/connections/azure'),
  azureSubscriptions: () => req('/api/v1/connections/azure/subscriptions'),
  selectAzureSubscription: (subscriptionId: string) =>
    req('/api/v1/connections/azure/subscription', {
      method: 'PATCH',
      body: JSON.stringify({ subscriptionId }),
    }),
  disconnectAzure: () => req('/api/v1/connections/azure', { method: 'DELETE' }),

  // --- deploy targets -------------------------------------------------------
  // The target menu, served from the registry in providers/index.js. Fetched
  // rather than hardcoded so a provider added on the server shows up in the
  // picker with no frontend change. Omit `serviceType` to get every deployable
  // type at once — what the "Add service" menu wants.
  deployTargets: (serviceType?: string) =>
    req(`/api/v1/deploy-targets${serviceType ? `?serviceType=${encodeURIComponent(serviceType)}` : ''}`),

  // --- Cloudflare Pages (frontend target) -----------------------------------
  // Same connection gate as the others: 409 CLOUDFLARE_NOT_CONNECTED until a
  // token is stored. The pinned value is a Cloudflare ACCOUNT id — Pages
  // projects are created inside one.
  cloudflareConnection: () => req('/api/v1/connections/cloudflare'),
  cloudflareOptions: () => req('/api/v1/connections/cloudflare/options'),
  connectCloudflareToken: (token: string, accountId?: string) =>
    req('/api/v1/connections/cloudflare/token', {
      method: 'POST',
      body: JSON.stringify(accountId ? { token, accountId } : { token }),
    }),
  setCloudflareAccount: (accountId: string) =>
    req('/api/v1/connections/cloudflare/account', {
      method: 'PATCH',
      body: JSON.stringify({ accountId }),
    }),
  disconnectCloudflare: () => req('/api/v1/connections/cloudflare', { method: 'DELETE' }),

  // --- Render (backend target) ----------------------------------------------
  // The same connection gate as Vercel: until a key is stored, a backend
  // deploy to Render answers 409 RENDER_NOT_CONNECTED. Render has no
  // third-party OAuth app programme, so the user pastes an API key from their
  // own dashboard — verified against GET /v1/owners before it is stored,
  // encrypted server-side and never returned here.
  //
  // 404 RENDER_NOT_CONNECTED is the normal empty state, not an error.
  renderConnection: () => req('/api/v1/connections/render'),
  // The runtime / region / plan lists. Credential-free: the Settings form needs
  // them before any Render account is connected.
  renderOptions: () => req('/api/v1/connections/render/options'),
  connectRenderKey: (apiKey: string, ownerId?: string) =>
    req('/api/v1/connections/render/key', {
      method: 'POST',
      body: JSON.stringify(ownerId ? { apiKey, ownerId } : { apiKey }),
    }),
  // Switch workspace without re-pasting the key. Services already deployed to
  // the previous workspace keep running there.
  setRenderWorkspace: (ownerId: string) =>
    req('/api/v1/connections/render/workspace', {
      method: 'PATCH',
      body: JSON.stringify({ ownerId }),
    }),
  disconnectRender: () => req('/api/v1/connections/render', { method: 'DELETE' }),

  // --- Railway (backend target) ---------------------------------------------
  // Same connection gate as Render: 409 RAILWAY_NOT_CONNECTED until a token is
  // stored. Railway's API is GraphQL, but that is entirely server-side — this
  // client only ever talks to the Control API.
  //
  // The pinned value here is a Railway PROJECT, not a workspace: Railway nests
  // services inside a project, so one must be chosen before anything can be
  // created. 404 RAILWAY_NOT_CONNECTED is the normal empty state.
  railwayConnection: () => req('/api/v1/connections/railway'),
  railwayOptions: () => req('/api/v1/connections/railway/options'),
  connectRailwayToken: (token: string, projectId?: string) =>
    req('/api/v1/connections/railway/token', {
      method: 'POST',
      body: JSON.stringify(projectId ? { token, projectId } : { token }),
    }),
  setRailwayProject: (projectId: string) =>
    req('/api/v1/connections/railway/project', {
      method: 'PATCH',
      body: JSON.stringify({ projectId }),
    }),
  disconnectRailway: () => req('/api/v1/connections/railway', { method: 'DELETE' }),

  // --- deployments ----------------------------------------------------------
  deployments: (pid: string, sid: string) => req(`/api/v1/projects/${pid}/services/${sid}/deployments`),
  // Branch HEAD + whether it is already deployed. Separate from the list on
  // purpose: it calls GitHub, so it must not ride the 3s build poll.
  latestCommit: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/deployments/latest-commit`),
  deploy: (pid: string, sid: string, data: unknown = {}) =>
    req(`/api/v1/projects/${pid}/services/${sid}/deployments`, { method: 'POST', body: JSON.stringify(data) }),
  deployment: (id: string) => req(`/api/v1/deployments/${id}`),
  deploymentLogs: (id: string) => req(`/api/v1/deployments/${id}/logs`),
  cancelDeployment: (id: string) => req(`/api/v1/deployments/${id}/cancel`, { method: 'POST' }),

  // --- environment variables ------------------------------------------------
  // Values are encrypted server-side; list responses are masked, so plaintext
  // only ever arrives from revealEnvVar().
  envVars: (pid: string, sid: string) => req(`/api/v1/projects/${pid}/services/${sid}/env`),
  createEnvVar: (pid: string, sid: string, data: unknown) =>
    req(`/api/v1/projects/${pid}/services/${sid}/env`, { method: 'POST', body: JSON.stringify(data) }),
  importEnvVars: (pid: string, sid: string, data: unknown) =>
    req(`/api/v1/projects/${pid}/services/${sid}/env/import`, { method: 'POST', body: JSON.stringify(data) }),
  revealEnvVar: (pid: string, sid: string, varId: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/env/${varId}/reveal`),
  updateEnvVar: (pid: string, sid: string, varId: string, data: unknown) =>
    req(`/api/v1/projects/${pid}/services/${sid}/env/${varId}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteEnvVar: (pid: string, sid: string, varId: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/env/${varId}`, { method: 'DELETE' }),

  // --- database nodes -------------------------------------------------------
  // The connection string behind one `database` node. The user provisions the
  // database at Neon/Atlas themselves; we store the string encrypted and never
  // return it. 404 DATABASE_NOT_CONNECTED means "nothing attached yet" and
  // carries the provider descriptor for the connect form.
  databaseProviders: () => req('/api/v1/connections/database-providers'),
  databaseConnection: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/database`),
  // PUT, not POST: a node has exactly one connection string, so this is
  // idempotent and also re-syncs any service already bound to it.
  attachDatabase: (pid: string, sid: string, connectionString: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/database`, {
      method: 'PUT',
      body: JSON.stringify({ connectionString }),
    }),
  testDatabase: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/database/test`, { method: 'POST' }),
  detachDatabase: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/database`, { method: 'DELETE' }),

  // --- service links --------------------------------------------------------
  // Wiring a service to a provider node injects a value as an env var on that
  // service: a database's connection string, or another service's live URL.
  // `sid` is always the CONSUMER (the backend/frontend that reads it).
  links: (pid: string, sid: string) => req(`/api/v1/projects/${pid}/services/${sid}/links`),
  createLink: (pid: string, sid: string, data: { providerServiceId: string; varName?: string; envPrefix?: string }) =>
    req(`/api/v1/projects/${pid}/services/${sid}/links`, { method: 'POST', body: JSON.stringify(data) }),
  deleteLink: (pid: string, sid: string, providerServiceId: string, keepVar = false) =>
    req(
      `/api/v1/projects/${pid}/services/${sid}/links/${providerServiceId}${keepVar ? '?keepVar=1' : ''}`,
      { method: 'DELETE' },
    ),
  // Here `sid` is the PROVIDER: push its current value to everyone linked to it.
  resyncLinks: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/services/${sid}/links/resync`, { method: 'POST' }),
  // --- cloudflare catalog & resources ---------------------------------------
  cloudflareCapabilities: () => req('/api/v1/connections/cloudflare/capabilities'),
  cloudflareCatalog: () => req('/api/v1/cloudflare/catalog'),
  discoverCloudflareResources: (kind: string) => req(`/api/v1/cloudflare/discover/${encodeURIComponent(kind)}`),
  provisionCloudflareResource: (pid: string, sid: string, data: { kind: string; config?: Record<string, unknown> }) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/provision`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  importCloudflareResource: (
    pid: string,
    sid: string,
    data: { kind: string; externalId: string; config?: Record<string, unknown> },
  ) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/import`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deprovisionCloudflareResource: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/deprovision`, { method: 'DELETE' }),
};

// OAuth endpoints are browser redirects, not fetches — but they still have to
// point at the BACKEND. These are used as `<a href>`, so a relative path would
// navigate to the static frontend host once deployed and 404 instead of
// starting the OAuth flow. `backendUrl()` makes them absolute whenever
// VITE_BACKEND_URL is set.
export const OAUTH = {
  github: backendUrl('/api/v1/auth/github'),
  // Forces GitHub's authorize screen and drops our session first, so a second
  // sign-in does not silently reuse the previously authorized account.
  githubSwitch: backendUrl('/api/v1/auth/github?switch=1'),
  vercel: backendUrl('/api/v1/connections/vercel/authorize'),
  azure: backendUrl('/api/v1/connections/azure/authorize'),
  // --- cloudflare catalog & resources ---------------------------------------
  cloudflareCapabilities: () => req('/api/v1/connections/cloudflare/capabilities'),
  cloudflareCatalog: () => req('/api/v1/cloudflare/catalog'),
  discoverCloudflareResources: (kind: string) => req(`/api/v1/cloudflare/discover/${encodeURIComponent(kind)}`),
  provisionCloudflareResource: (pid: string, sid: string, data: { kind: string; config?: Record<string, unknown> }) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/provision`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  importCloudflareResource: (
    pid: string,
    sid: string,
    data: { kind: string; externalId: string; config?: Record<string, unknown> },
  ) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/import`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  deprovisionCloudflareResource: (pid: string, sid: string) =>
    req(`/api/v1/projects/${pid}/cloudflare/resources/${sid}/deprovision`, { method: 'DELETE' }),
};
