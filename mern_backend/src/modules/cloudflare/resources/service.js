import { decryptSecret, encryptSecret } from '../../../utils/crypto.js';
import { findConnection } from '../../connections/repository.js';
import { getService, mergeServiceConfig } from '../../services/repository.js';
import { cloudflareClient } from '../client.js';
import { getManifest } from '../catalog/index.js';

function fail(status, code, message) {
  const e = new Error(message);
  e.status = status;
  e.code = code;
  return e;
}

export async function requireCloudflareClient(userId) {
  const row = await findConnection(userId, 'cloudflare');
  if (!row || row.connection_status !== 'active') {
    throw fail(409, 'CLOUDFLARE_NOT_CONNECTED', 'Connect your Cloudflare account before managing Cloudflare resources.');
  }
  const token = decryptSecret(row.credentials_ref);
  if (!row.external_account_id) {
    throw fail(
      409,
      'CLOUDFLARE_ACCOUNT_REQUIRED',
      'Select which Cloudflare account to use in the Cloudflare connection settings.'
    );
  }
  return {
    client: cloudflareClient({ token, accountId: row.external_account_id }),
    accountId: row.external_account_id,
    connectionId: row.connection_id,
  };
}

function requireManifest(kind) {
  const manifest = getManifest(kind);
  if (!manifest) {
    throw fail(400, 'UNKNOWN_CLOUDFLARE_RESOURCE', `Unknown Cloudflare resource kind "${kind}".`);
  }
  return manifest;
}

function encryptSecretsMap(secrets) {
  if (!secrets || typeof secrets !== 'object') return null;
  const clean = {};
  for (const [k, v] of Object.entries(secrets)) {
    if (v !== undefined && v !== null && v !== '') clean[k] = v;
  }
  if (Object.keys(clean).length === 0) return null;
  return encryptSecret(JSON.stringify(clean));
}

function decryptSecretsMap(secretsRef) {
  if (!secretsRef) return {};
  try {
    const raw = decryptSecret(secretsRef);
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function discoverResources(userId, kind) {
  const manifest = requireManifest(kind);
  const { client, accountId } = await requireCloudflareClient(userId);
  const items = await manifest.list(client, accountId);
  return { kind, accountId, items };
}

export async function provisionResource(userId, projectId, serviceId, { kind, config }) {
  const manifest = requireManifest(kind);
  if (!manifest.supportsProvision) {
    throw fail(400, 'PROVISION_NOT_SUPPORTED', `${manifest.label} only supports importing existing resources.`);
  }
  const service = await getService(userId, projectId, serviceId);
  if (service.serviceType !== 'resource') {
    throw fail(400, 'NOT_A_RESOURCE_SERVICE', 'Only services of type "resource" can hold a Cloudflare resource.');
  }
  const { client, accountId, connectionId } = await requireCloudflareClient(userId);

  const result = await manifest.provision(client, accountId, config ?? {});
  const secretsRef = encryptSecretsMap(result.secrets);

  const state = {
    resourceProvider: 'cloudflare',
    resourceKind: kind,
    cloudflareResource: {
      kind,
      accountId,
      connectionId,
      externalId: result.externalId,
      displayName: result.displayName,
      endpoint: result.endpoint ?? null,
      meta: result.meta ?? {},
      secretsRef,
      mode: 'provisioned',
      provisionedAt: new Date().toISOString(),
    },
  };

  const updated = await mergeServiceConfig(userId, projectId, serviceId, state);
  return { service: updated, resource: sanitizeResourceState(state.cloudflareResource) };
}

export async function importResource(userId, projectId, serviceId, { kind, externalId, config }) {
  const manifest = requireManifest(kind);
  if (!manifest.supportsImport) {
    throw fail(400, 'IMPORT_NOT_SUPPORTED', `${manifest.label} does not support importing existing resources.`);
  }
  const service = await getService(userId, projectId, serviceId);
  if (service.serviceType !== 'resource') {
    throw fail(400, 'NOT_A_RESOURCE_SERVICE', 'Only services of type "resource" can hold a Cloudflare resource.');
  }
  const { client, accountId, connectionId } = await requireCloudflareClient(userId);

  const result = await manifest.importExisting(client, accountId, externalId, config ?? {});
  const secretsRef = encryptSecretsMap(result.secrets);

  const state = {
    resourceProvider: 'cloudflare',
    resourceKind: kind,
    cloudflareResource: {
      kind,
      accountId,
      connectionId,
      externalId: result.externalId,
      displayName: result.displayName,
      endpoint: result.endpoint ?? null,
      meta: result.meta ?? {},
      secretsRef,
      mode: 'imported',
      provisionedAt: new Date().toISOString(),
    },
  };

  const updated = await mergeServiceConfig(userId, projectId, serviceId, state);
  return { service: updated, resource: sanitizeResourceState(state.cloudflareResource) };
}

export async function deprovisionResource(userId, projectId, serviceId) {
  const service = await getService(userId, projectId, serviceId);
  const state = service.serviceConfig?.cloudflareResource;
  if (!state?.kind || !state?.externalId) {
    return { deprovisioned: false, reason: 'No Cloudflare resource attached.' };
  }
  const manifest = getManifest(state.kind);
  if (!manifest || !manifest.supportsDeprovision) {
    return { deprovisioned: false, reason: `${state.kind} does not support remote deletion.` };
  }
  const { client, accountId } = await requireCloudflareClient(userId);
  await manifest.deprovision(client, state.accountId ?? accountId, state.externalId, state);
  return { deprovisioned: true, kind: state.kind, externalId: state.externalId };
}

/**
 * Resolves all environment variables a Cloudflare resource node produces when
 * linked to a backend/frontend service.
 */
export function resolveResourceEnv(resourceService) {
  const state = resourceService?.serviceConfig?.cloudflareResource;
  if (!state?.kind || !state?.externalId) {
    throw fail(
      409,
      'RESOURCE_NOT_PROVISIONED',
      `"${resourceService?.name ?? 'Resource'}" has no Cloudflare resource provisioned or imported yet.`
    );
  }
  const manifest = requireManifest(state.kind);
  const secrets = decryptSecretsMap(state.secretsRef);
  const envMap = manifest.resolveEnv({
    accountId: state.accountId,
    state,
    secrets,
  });
  return {
    kind: state.kind,
    label: manifest.label,
    envMap,
  };
}

export function sanitizeResourceState(state) {
  if (!state) return null;
  const { secretsRef, ...pub } = state;
  return { ...pub, hasSecrets: Boolean(secretsRef) };
}
