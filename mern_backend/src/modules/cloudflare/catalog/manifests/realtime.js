import { defineManifest } from '../helpers.js';

export const turnManifest = defineManifest({
  kind: 'turn',
  category: 'realtime',
  label: 'Realtime TURN',
  resourceNoun: 'TURN key',
  description: 'Global WebRTC TURN/STUN server with short-lived ICE credentials.',
  requiredPermissions: ['Calls:Edit'],
  docsUrl: 'https://developers.cloudflare.com/realtime/turn/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/calls/turn_keys`,
  createFields: [
    { name: 'name', label: 'TURN Key Name', type: 'string', required: true, placeholder: 'my-webrtc-turn' },
  ],
  importFields: [
    { name: 'externalId', label: 'TURN Key ID', type: 'string', required: true },
    { name: 'apiToken', label: 'TURN API Token', type: 'password', required: true, sensitive: true },
  ],
  envOutputs: [
    { key: 'TURN_KEY_ID', sensitive: false, description: 'Cloudflare TURN Key ID' },
    { key: 'TURN_API_TOKEN', sensitive: true, description: 'TURN Key API Token for generating ICE credentials' },
    { key: 'TURN_ICE_SERVERS_URL', sensitive: false, description: 'Endpoint to request ephemeral ICE servers' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/calls/turn_keys`, {
      context: 'TURN keys listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((k) => ({
      id: k.uid,
      name: k.name ?? k.uid,
      meta: { created: k.created ?? null },
    }));
  },
  async provision(client, accountId, config) {
    const name = String(config.name ?? '').trim() || 'shipyard-turn';
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/calls/turn_keys`, {
      body: { name },
      context: 'TURN key creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.uid,
      displayName: res.name ?? name,
      secrets: {
        apiToken: res.apiToken ?? null,
      },
      meta: {
        iceServersUrl: `https://rtc.live.cloudflare.com/v1/turn/keys/${res.uid}/credentials/generate-ice-servers`,
      },
    };
  },
  async importExisting(client, accountId, externalId, config) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/calls/turn_keys/${encodeURIComponent(externalId)}`,
      { context: 'TURN key lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.uid ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: {
        apiToken: config?.apiToken ?? null,
      },
      meta: {
        iceServersUrl: `https://rtc.live.cloudflare.com/v1/turn/keys/${res?.uid ?? externalId}/credentials/generate-ice-servers`,
      },
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/calls/turn_keys/${encodeURIComponent(externalId)}`,
      { context: 'TURN key deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ state, secrets }) {
    const vars = {
      TURN_KEY_ID: { value: state.externalId, sensitive: false },
      TURN_ICE_SERVERS_URL: {
        value: state.meta?.iceServersUrl
          ?? `https://rtc.live.cloudflare.com/v1/turn/keys/${state.externalId}/credentials/generate-ice-servers`,
        sensitive: false,
      },
    };
    if (secrets?.apiToken) vars.TURN_API_TOKEN = { value: secrets.apiToken, sensitive: true };
    return vars;
  },
});

export const callsManifest = defineManifest({
  kind: 'calls',
  category: 'realtime',
  label: 'Realtime SFU (Calls)',
  resourceNoun: 'Calls app',
  description: 'Serverless WebRTC SFU for multi-party audio, video, and data channels.',
  requiredPermissions: ['Calls:Edit'],
  docsUrl: 'https://developers.cloudflare.com/calls/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/calls/apps`,
  createFields: [
    { name: 'name', label: 'Calls App Name', type: 'string', required: true, placeholder: 'my-video-app' },
  ],
  importFields: [
    { name: 'externalId', label: 'Calls App ID', type: 'string', required: true },
    { name: 'appSecret', label: 'Calls App Secret', type: 'password', required: true, sensitive: true },
  ],
  envOutputs: [
    { key: 'CALLS_APP_ID', sensitive: false, description: 'Cloudflare Calls App ID' },
    { key: 'CALLS_APP_SECRET', sensitive: true, description: 'Cloudflare Calls App Secret' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/calls/apps`, {
      context: 'Calls apps listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((a) => ({
      id: a.uid,
      name: a.name ?? a.uid,
      meta: {},
    }));
  },
  async provision(client, accountId, config) {
    const name = String(config.name ?? '').trim() || 'shipyard-calls';
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/calls/apps`, {
      body: { name },
      context: 'Calls app creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.uid,
      displayName: res.name ?? name,
      secrets: { appSecret: res.secret ?? null },
      meta: {},
    };
  },
  async importExisting(client, accountId, externalId, config) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/calls/apps/${encodeURIComponent(externalId)}`,
      { context: 'Calls app lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.uid ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: { appSecret: config?.appSecret ?? null },
      meta: {},
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/calls/apps/${encodeURIComponent(externalId)}`,
      { context: 'Calls app deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ state, secrets }) {
    const vars = {
      CALLS_APP_ID: { value: state.externalId, sensitive: false },
    };
    if (secrets?.appSecret) vars.CALLS_APP_SECRET = { value: secrets.appSecret, sensitive: true };
    return vars;
  },
});
