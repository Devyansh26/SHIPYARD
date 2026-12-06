// Shared helpers for Cloudflare resource manifests.

/**
 * Safely reads a dotted path (e.g. "result.id" or "uid") from an object.
 */
export function pickPath(obj, path) {
  if (!obj || typeof path !== 'string' || !path) return undefined;
  return path.split('.').reduce((acc, part) => (acc != null ? acc[part] : undefined), obj);
}

/**
 * Normalizes a resource name to lowercase alphanumeric + hyphens.
 */
export function slugName(raw, fallback = 'shipyard-resource') {
  const s = String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return s || fallback;
}

/**
 * Builds a standard manifest object with sensible defaults for optional hooks.
 */
export function defineManifest(def) {
  return {
    scope: 'account', // 'account' | 'zone'
    supportsProvision: true,
    supportsImport: true,
    supportsDeprovision: true,
    createFields: [],
    importFields: [
      { name: 'externalId', label: 'Resource ID / Name', type: 'string', required: true },
    ],
    envOutputs: [],
    probePath: null,
    ...def,
  };
}
