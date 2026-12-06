import { r2Manifest, kvManifest, queuesManifest } from './manifests/storage.js';
import { d1Manifest, vectorizeManifest, hyperdriveManifest } from './manifests/database.js';
import { turnManifest, callsManifest } from './manifests/realtime.js';
import { tunnelManifest, dnsRecordManifest } from './manifests/networking.js';
import { workersAiManifest, aiGatewayManifest } from './manifests/ai.js';
import {
  turnstileManifest, streamManifest, imagesManifest, durableObjectsManifest, emailRoutingManifest,
} from './manifests/mediaSecurityCompute.js';
import { customApiManifest } from './manifests/customApi.js';

const MANIFESTS = new Map();

for (const m of [
  r2Manifest,
  d1Manifest,
  kvManifest,
  queuesManifest,
  vectorizeManifest,
  hyperdriveManifest,
  turnManifest,
  callsManifest,
  tunnelManifest,
  dnsRecordManifest,
  workersAiManifest,
  aiGatewayManifest,
  turnstileManifest,
  streamManifest,
  imagesManifest,
  durableObjectsManifest,
  emailRoutingManifest,
  customApiManifest,
]) {
  MANIFESTS.set(m.kind, m);
}

export function getManifest(kind) {
  return MANIFESTS.get(kind) ?? null;
}

export function listManifests() {
  return [...MANIFESTS.values()];
}

export function publicCatalog() {
  return listManifests().map((m) => ({
    kind: m.kind,
    category: m.category,
    label: m.label,
    resourceNoun: m.resourceNoun,
    description: m.description,
    scope: m.scope,
    requiredPermissions: m.requiredPermissions,
    docsUrl: m.docsUrl,
    supportsProvision: m.supportsProvision,
    supportsImport: m.supportsImport,
    supportsDeprovision: m.supportsDeprovision,
    createFields: m.createFields,
    importFields: m.importFields,
    envOutputs: m.envOutputs,
  }));
}

/**
 * Probes each catalog manifest against the user's Cloudflare token to report
 * which services are ready vs. missing permissions.
 *
 * Uses lightweight GET probes in parallel; 403 -> missing_permission, 401 -> unauthorized,
 * 2xx/404 -> ready (404 means the endpoint is reachable and permitted, just empty).
 */
export async function checkCapabilities(client, accountId) {
  if (!accountId) {
    return listManifests().map((m) => ({
      kind: m.kind,
      status: 'unpinned_account',
      requiredPermissions: m.requiredPermissions,
    }));
  }

  const results = await Promise.all(
    listManifests().map(async (m) => {
      if (!m.probePath) {
        return {
          kind: m.kind,
          status: 'ready',
          requiredPermissions: m.requiredPermissions,
        };
      }
      const path = m.probePath(accountId);
      try {
        await client.request('GET', path, {
          context: `${m.label} capability probe`,
          requiredPermissions: m.requiredPermissions,
        });
        return {
          kind: m.kind,
          status: 'ready',
          requiredPermissions: m.requiredPermissions,
        };
      } catch (e) {
        if (e.code === 'CLOUDFLARE_FORBIDDEN' || e.status === 403) {
          return {
            kind: m.kind,
            status: 'missing_permission',
            requiredPermissions: m.requiredPermissions,
            detail: e.message,
          };
        }
        if (e.code === 'CLOUDFLARE_NOT_FOUND' || e.status === 404) {
          return {
            kind: m.kind,
            status: 'ready',
            requiredPermissions: m.requiredPermissions,
          };
        }
        return {
          kind: m.kind,
          status: 'error',
          requiredPermissions: m.requiredPermissions,
          detail: e.message,
        };
      }
    })
  );

  return results;
}
