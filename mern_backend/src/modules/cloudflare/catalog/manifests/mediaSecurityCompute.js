import { defineManifest } from '../helpers.js';

export const turnstileManifest = defineManifest({
  kind: 'turnstile',
  category: 'security',
  label: 'Turnstile',
  resourceNoun: 'widget',
  description: 'Smart, privacy-preserving CAPTCHA alternative.',
  requiredPermissions: ['Turnstile:Edit'],
  docsUrl: 'https://developers.cloudflare.com/turnstile/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/challenges/widgets`,
  createFields: [
    { name: 'name', label: 'Widget Name', type: 'string', required: true, placeholder: 'Login Form' },
    { name: 'domains', label: 'Domains (comma-separated)', type: 'string', required: true, placeholder: 'example.com, localhost' },
    { name: 'mode', label: 'Widget Mode', type: 'select', options: ['managed', 'non-interactive', 'invisible'], required: true },
  ],
  importFields: [
    { name: 'externalId', label: 'Site Key', type: 'string', required: true },
    { name: 'secret', label: 'Secret Key', type: 'password', required: false, sensitive: true },
  ],
  envOutputs: [
    { key: 'TURNSTILE_SITE_KEY', sensitive: false, description: 'Public Turnstile Site Key (frontend)' },
    { key: 'TURNSTILE_SECRET_KEY', sensitive: true, description: 'Secret Turnstile Key (backend verification)' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/challenges/widgets`, {
      context: 'Turnstile widget listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((w) => ({
      id: w.sitekey,
      name: w.name,
      meta: { mode: w.mode, domains: w.domains },
    }));
  },
  async provision(client, accountId, config) {
    const domains = String(config.domains ?? '')
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/challenges/widgets`, {
      body: {
        name: String(config.name ?? '').trim() || 'Shipyard Turnstile',
        domains: domains.length > 0 ? domains : ['localhost'],
        mode: config.mode || 'managed',
      },
      context: 'Turnstile widget creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.sitekey,
      displayName: res.name ?? config.name,
      secrets: { secret: res.secret ?? null },
      meta: { mode: res.mode, domains: res.domains },
    };
  },
  async importExisting(client, accountId, externalId, config) {
    const res = await client.request(
      'GET',
      `/accounts/${encodeURIComponent(accountId)}/challenges/widgets/${encodeURIComponent(externalId)}`,
      { context: 'Turnstile widget lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.sitekey ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: { secret: res?.secret ?? config?.secret ?? null },
      meta: { mode: res?.mode ?? null, domains: res?.domains ?? [] },
    };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/challenges/widgets/${encodeURIComponent(externalId)}`,
      { context: 'Turnstile widget deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ state, secrets }) {
    const vars = {
      TURNSTILE_SITE_KEY: { value: state.externalId, sensitive: false },
    };
    if (secrets?.secret) vars.TURNSTILE_SECRET_KEY = { value: secrets.secret, sensitive: true };
    return vars;
  },
});

export const streamManifest = defineManifest({
  kind: 'stream',
  category: 'media',
  label: 'Stream',
  resourceNoun: 'video library',
  description: 'Video encoding, storage, and adaptive bitrate streaming.',
  requiredPermissions: ['Stream:Edit'],
  docsUrl: 'https://developers.cloudflare.com/stream/',
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/stream/keys`,
  createFields: [],
  envOutputs: [
    { key: 'CLOUDFLARE_STREAM_KEY_ID', sensitive: false, description: 'Stream Signing Key ID' },
    { key: 'CLOUDFLARE_STREAM_JWK', sensitive: true, description: 'Stream Signing Key JWK' },
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/stream/keys`, {
      context: 'Stream signing keys listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((k) => ({
      id: k.id,
      name: k.id,
      meta: { created: k.created ?? null },
    }));
  },
  async provision(client, accountId) {
    const res = await client.request('POST', `/accounts/${encodeURIComponent(accountId)}/stream/keys`, {
      context: 'Stream signing key creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.id,
      displayName: `stream-key-${res.id.slice(0, 8)}`,
      secrets: { jwk: res.jwk ?? null, pem: res.pem ?? null },
      meta: {},
    };
  },
  async importExisting(_client, _accountId, externalId) {
    return { externalId, displayName: externalId, secrets: {}, meta: {} };
  },
  async deprovision(client, accountId, externalId) {
    await client.request(
      'DELETE',
      `/accounts/${encodeURIComponent(accountId)}/stream/keys/${encodeURIComponent(externalId)}`,
      { context: 'Stream signing key deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ accountId, state, secrets }) {
    const vars = {
      CLOUDFLARE_STREAM_KEY_ID: { value: state.externalId, sensitive: false },
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
    };
    if (secrets?.jwk) vars.CLOUDFLARE_STREAM_JWK = { value: secrets.jwk, sensitive: true };
    return vars;
  },
});

export const imagesManifest = defineManifest({
  kind: 'images',
  category: 'media',
  label: 'Images',
  resourceNoun: 'image binding',
  description: 'End-to-end image storage, resizing, and optimization.',
  requiredPermissions: ['Cloudflare Images:Edit'],
  docsUrl: 'https://developers.cloudflare.com/images/',
  supportsDeprovision: false,
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/images/v1/stats`,
  createFields: [
    { name: 'accountHash', label: 'Images Account Hash (optional)', type: 'string', required: false },
  ],
  envOutputs: [
    { key: 'CLOUDFLARE_ACCOUNT_ID', sensitive: false, description: 'Cloudflare Account ID' },
    { key: 'CLOUDFLARE_IMAGES_ACCOUNT_HASH', sensitive: false, description: 'Images delivery account hash' },
  ],
  async list(client, accountId) {
    const stats = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/images/v1/stats`, {
      context: 'Cloudflare Images stats',
      requiredPermissions: this.requiredPermissions,
    });
    return [{ id: accountId, name: 'Cloudflare Images', meta: stats?.count ?? {} }];
  },
  async provision(_client, accountId, config) {
    return {
      externalId: config.accountHash || accountId,
      displayName: 'Cloudflare Images',
      secrets: {},
      meta: { accountHash: config.accountHash || null },
    };
  },
  async importExisting(_client, accountId, externalId) {
    return {
      externalId: externalId || accountId,
      displayName: 'Cloudflare Images',
      secrets: {},
      meta: { accountHash: externalId || null },
    };
  },
  resolveEnv({ accountId, state }) {
    const vars = {
      CLOUDFLARE_ACCOUNT_ID: { value: accountId, sensitive: false },
    };
    if (state.meta?.accountHash) {
      vars.CLOUDFLARE_IMAGES_ACCOUNT_HASH = { value: state.meta.accountHash, sensitive: false };
    }
    return vars;
  },
});

export const durableObjectsManifest = defineManifest({
  kind: 'durable_objects',
  category: 'compute',
  label: 'Durable Objects',
  resourceNoun: 'namespace',
  description: 'Stateful, strongly consistent edge actors & WebSocket coordination.',
  requiredPermissions: ['Workers Scripts:Read'],
  docsUrl: 'https://developers.cloudflare.com/durable-objects/',
  supportsProvision: false,
  supportsDeprovision: false,
  probePath: (accountId) => `/accounts/${encodeURIComponent(accountId)}/workers/durable_objects/namespaces`,
  importFields: [
    { name: 'externalId', label: 'Durable Object Namespace ID', type: 'string', required: true },
  ],
  envOutputs: [
    { key: 'DO_NAMESPACE_ID', sensitive: false, description: 'Durable Object Namespace ID' },
    { key: 'DO_CLASS_NAME', sensitive: false, description: 'Durable Object Class Name' },
    { key: 'DO_SCRIPT_NAME', sensitive: false, description: 'Host Worker Script Name' },
  ],
  async list(client, accountId) {
    const rows = await client.request('GET', `/accounts/${encodeURIComponent(accountId)}/workers/durable_objects/namespaces`, {
      context: 'Durable Objects listing',
      requiredPermissions: this.requiredPermissions,
    });
    return (Array.isArray(rows) ? rows : []).map((n) => ({
      id: n.id,
      name: `${n.name} (${n.class})`,
      meta: { className: n.class, script: n.script },
    }));
  },
  async importExisting(client, accountId, externalId) {
    const list = await this.list(client, accountId);
    const found = list.find((n) => n.id === externalId);
    return {
      externalId,
      displayName: found?.name ?? externalId,
      secrets: {},
      meta: found?.meta ?? {},
    };
  },
  resolveEnv({ state }) {
    const vars = {
      DO_NAMESPACE_ID: { value: state.externalId, sensitive: false },
    };
    if (state.meta?.className) vars.DO_CLASS_NAME = { value: state.meta.className, sensitive: false };
    if (state.meta?.script) vars.DO_SCRIPT_NAME = { value: state.meta.script, sensitive: false };
    return vars;
  },
});

export const emailRoutingManifest = defineManifest({
  kind: 'email_routing',
  scope: 'zone',
  category: 'networking',
  label: 'Email Routing',
  resourceNoun: 'routing rule',
  description: 'Route custom domain emails to Workers or destination addresses.',
  requiredPermissions: ['Zone:Read', 'Email Routing Rules:Edit'],
  docsUrl: 'https://developers.cloudflare.com/email-routing/',
  probePath: () => '/zones?per_page=1',
  createFields: [
    { name: 'zoneId', label: 'Zone ID', type: 'string', required: true },
    { name: 'matchAddress', label: 'Match Email Address', type: 'string', required: true, placeholder: 'hello@example.com' },
    { name: 'forwardTo', label: 'Forward To Address', type: 'string', required: true, placeholder: 'inbox@gmail.com' },
  ],
  envOutputs: [
    { key: 'EMAIL_ROUTING_ADDRESS', sensitive: false, description: 'Configured match email address' },
    { key: 'CLOUDFLARE_ZONE_ID', sensitive: false, description: 'Zone ID' },
  ],
  async list(client) {
    const zones = await client.zones();
    return zones.map((z) => ({ id: z.id, name: z.name, meta: { status: z.status } }));
  },
  async provision(client, _accountId, config) {
    const res = await client.request('POST', `/zones/${encodeURIComponent(config.zoneId)}/email/routing/rules`, {
      body: {
        name: `Shipyard: ${config.matchAddress}`,
        enabled: true,
        matchers: [{ type: 'literal', field: 'to', value: config.matchAddress }],
        actions: [{ type: 'forward', value: [config.forwardTo] }],
      },
      context: 'Email routing rule creation',
      requiredPermissions: this.requiredPermissions,
    });
    return {
      externalId: res.id ?? res.tag,
      displayName: config.matchAddress,
      secrets: {},
      meta: { zoneId: config.zoneId, matchAddress: config.matchAddress, forwardTo: config.forwardTo },
    };
  },
  async importExisting(client, _accountId, externalId, config) {
    const res = await client.request(
      'GET',
      `/zones/${encodeURIComponent(config.zoneId)}/email/routing/rules/${encodeURIComponent(externalId)}`,
      { context: 'Email routing rule lookup', requiredPermissions: this.requiredPermissions }
    );
    return {
      externalId: res?.id ?? externalId,
      displayName: res?.name ?? externalId,
      secrets: {},
      meta: { zoneId: config.zoneId },
    };
  },
  async deprovision(client, _accountId, externalId, state) {
    const zoneId = state?.meta?.zoneId;
    if (!zoneId) return;
    await client.request(
      'DELETE',
      `/zones/${encodeURIComponent(zoneId)}/email/routing/rules/${encodeURIComponent(externalId)}`,
      { context: 'Email routing rule deletion', requiredPermissions: this.requiredPermissions }
    );
  },
  resolveEnv({ state }) {
    const vars = {};
    if (state.meta?.matchAddress) vars.EMAIL_ROUTING_ADDRESS = { value: state.meta.matchAddress, sensitive: false };
    if (state.meta?.zoneId) vars.CLOUDFLARE_ZONE_ID = { value: state.meta.zoneId, sensitive: false };
    return vars;
  },
});
