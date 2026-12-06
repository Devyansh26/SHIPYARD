import { defineManifest, slugName } from '../helpers.js';

export const tunnelManifest = defineManifest({
  kind: 'tunnel',
  category: 'networking',
  label: 'Tunnel',
  resourceNoun: 'tunnel',
  description: 'Zero-trust outbound-only tunnel (cloudflared) with automated ingress & optional DNS CNAME.',
  requiredPermissions: ['Cloudflare Tunnel:Edit', 'DNS:Edit'],
  docsUrl: 'https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel?is_deleted=false&per_page=1`,
  createFields: [
    { name: 'name', label: 'Tunnel Name', type: 'string', required: true, placeholder: 'shipyard-homelab' },
    { name: 'hostname', label: 'Public Hostname (optional)', type: 'string', required: false, placeholder: 'api.example.com' },
    { name: 'serviceUrl', label: 'Origin Service URL (optional)', type: 'string', required: false, placeholder: 'http://localhost:8080' },
    { name: 'zoneId', label: 'Cloudflare Zone ID (for DNS CNAME)', type: 'string', required: false },
  ],
  envOutputs: [
    { key: 'CLOUDFLARE_TUNNEL_ID', sensitive: false, description: 'Cloudflare Tunnel UUID' },
    { key: 'CLOUDFLARE_TUNNEL_TOKEN', sensitive: true, description: 'cloudflared run --token value' },
    { key: 'TUNNEL_HOSTNAME', sensitive: false, description: 'Public hostname routed to the tunnel' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel`, {
      query: { is_deleted: false, per_page: 50 },
      context: 'Tunnel listing',
      requiredPermissions: ['Cloudflare Tunnel:Edit'],
    });
    return (Array.isArray(rows) ? rows : []).map((t) => ({
      id: t.id,
      name: t.name,
      meta: { status: t.status ?? null },
    }));
  },
  async provision(client, accountId, config) {
    const name = slugName(config.name, 'shipyard-tunnel');
    const tunnel = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel`, {
      body: { name, config_src: 'cloudflare' },
      context: 'Tunnel creation',
      requiredPermissions: ['Cloudflare Tunnel:Edit'],
    });

    if (config.hostname && config.serviceUrl) {
      await client.request(
        'PUT',
        `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel/${encodeURIComponent(tunnel.id)}/configurations`,
        {
          body: {
            config: {
              ingress: [
                { hostname: config.hostname, service: config.serviceUrl },
                { service: 'http_status:404' },
              ],
            },
          },
          context: 'Tunnel ingress configuration',
          requiredPermissions: ['Cloudflare Tunnel:Edit'],
        }
      );
    }

    if (config.zoneId && config.hostname) {
      await client.request('POST', `/zones/${encodeURIComponent(config.zoneId)}/dns_records`, {
        body: {
          type: 'CNAME',
          name: config.hostname,
          content: `${tunnel.id}.cfargotunnel.com`,
          proxied: true,
        },
        context: 'Tunnel DNS CNAME creation',
        requiredPermissions: ['DNS:Edit'],
      });
    }

    const token = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel/${encodeURIComponent(tunnel.id)}/token`,
      { context: 'Tunnel token fetch', requiredPermissions: ['Cloudflare Tunnel:Edit'] }
    );

    return {
      externalId: tunnel.id,
      displayName: tunnel.name ?? name,
      secrets: { tunnelToken: typeof token === 'string' ? token : (tunnel.token ?? null) },
      meta: { hostname: config.hostname || null, serviceUrl: config.serviceUrl || null },
    };
  },
  async importExisting(client, accountId, externalId) {
    const tunnel = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel/${encodeURIComponent(externalId)}`,
      { context: 'Tunnel lookup', requiredPermissions: ['Cloudflare Tunnel:Edit'] }
    );
    let token = null;
    try {
      const t = await client.request(
        'GET',
        `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel/${encodeURIComponent(externalId)}/token`,
        { context: 'Tunnel token fetch', requiredPermissions: ['Cloudflare Tunnel:Edit'] }
      );
      if (typeof t === 'string') token = t;
    } catch {
      // Token fetch may require extra permission; proceed without crashing import.
    }
    return {
      externalId: tunnel?.id ?? externalId,
      displayName: tunnel?.name ?? externalId,
      secrets: { tunnelToken: token },
      meta: { status: tunnel?.status ?? null },
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/cfd_tunnel/${encodeURIComponent(externalId)}`,
      { context: 'Tunnel deletion', requiredPermissions: ['Cloudflare Tunnel:Edit'] }
    );
  },
  resolveEnv({ state, secrets }) {
    const vars = {
      CLOUDFLARE_TUNNEL_ID: { value: state.externalId, sensitive: false },
    };
    if (secrets?.tunnelToken) vars.CLOUDFLARE_TUNNEL_TOKEN = { value: secrets.tunnelToken, sensitive: true };
    if (state.meta?.hostname) vars.TUNNEL_HOSTNAME = { value: state.meta.hostname, sensitive: false };
    return vars;
  },
});

export const dnsRecordManifest = defineManifest({
  kind: 'dns_record',
  scope: 'zone',
  category: 'networking',
  label: 'DNS Record',
  resourceNoun: 'DNS record',
  description: 'Managed DNS record (A, AAAA, CNAME, TXT) in a Cloudflare zone.',
  requiredPermissions: ['Zone:Read', 'DNS:Edit'],
  docsUrl: 'https://developers.cloudflare.com/dns/',
  probePath: () => '/zones?per_page=1',
  createFields: [
    { name: 'zoneId', label: 'Zone ID', type: 'string', required: true },
    { name: 'type', label: 'Record Type', type: 'select', options: ['CNAME', 'A', 'AAAA', 'TXT'], required: true },
    { name: 'name', label: 'Hostname', type: 'string', required: true, placeholder: 'app.example.com' },
    { name: 'content', label: 'Target / Content', type: 'string', required: true, placeholder: 'target.example.com' },
    { name: 'proxied', label: 'Proxied (Orange Cloud)', type: 'boolean', required: false },
  ],
  importFields: [
    { name: 'zoneId', label: 'Zone ID', type: 'string', required: true },
    { name: 'externalId', label: 'DNS Record ID', type: 'string', required: true },
  ],
  envOutputs: [
    { key: 'CLOUDFLARE_DNS_RECORD_ID', sensitive: false, description: 'DNS Record ID' },
    { key: 'CLOUDFLARE_DNS_HOSTNAME', sensitive: false, description: 'DNS Hostname' },
  ],
  async list(client) {
    const zones = await client.zones();
    return zones.map((z) => ({ id: z.id, name: z.name, meta: { status: z.status } }));
  },
  async provision(client, _accountId, config) {
    const res = await client.request('POST', `/zones/${encodeURIComponent(config.zoneId)}/dns_records`, {
      body: {
        type: config.type || 'CNAME',
        name: config.name,
        content: config.content,
        proxied: config.proxied !== undefined ? Boolean(config.proxied) : true,
      },
      context: 'DNS record creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.id,
      displayName: res.name ?? config.name,
      secrets: {},
      meta: { zoneId: config.zoneId, type: res.type, hostname: res.name, content: res.content },
    };
  },
  async importExisting(client, _accountId, externalId, config) {
    const res = await client.request(
      'GET',
      `/zones/${encodeURIComponent(config.zoneId)}/dns_records/${encodeURIComponent(externalId)}`,
      { context: 'DNS record lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.id ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: {},
      meta: { zoneId: config.zoneId, hostname: res?.name ?? null, type: res?.type ?? null },
    };
  },
  async deprovision(client, _accountId, externalId, state) {
    const zoneId = state?.meta?.zoneId;
    if (!zoneId) return;
    await client.request(
      'DELETE',
      `/zones/${encodeURIComponent(zoneId)}/dns_records/${encodeURIComponent(externalId)}`,
      { context: 'DNS record deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ state }) {
    return {
      CLOUDFLARE_DNS_RECORD_ID: { value: state.externalId, sensitive: false },
      CLOUDFLARE_DNS_HOSTNAME: { value: state.meta?.hostname ?? state.displayName, sensitive: false },
    };
  },
});
