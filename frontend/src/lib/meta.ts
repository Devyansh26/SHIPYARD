import type { ServiceType } from './types'

/** Per-node-type copy. Presentation is monochrome, so the *icon* (see
 *  components/icons.tsx) is what distinguishes a type, not a colour.
 *  Lives outside ui.tsx so that file exports only components and fast refresh
 *  keeps working. */
export const TYPE_META: Record<ServiceType, { label: string; hint: string; deployable: boolean }> = {
  frontend: {
    label: 'Frontend',
    hint: 'Static site or SPA — deploys to Vercel',
    deployable: true,
  },
  backend: {
    label: 'Backend',
    // Backend services never go to Vercel. They go to Render (the user's own
    // account) or to the container host via the Container Management Service —
    // a per-service choice in service_config.deployTarget. See
    // mern_backend modules/render/ and providers/container.js.
    hint: 'API or worker — deploys to your Render account, or your own container host',
    deployable: true,
  },
  database: {
    label: 'Database',
    // Not deployable on purpose: the store lives in the user's own Neon or
    // Atlas account and ShipYard never creates or drops one. The node holds its
    // connection string and hands it to whatever is wired to it.
    hint: 'Your own Neon Postgres or Mongo Atlas — attach its connection string',
    deployable: false,
  },
  resource: {
    label: 'Cloudflare',
    hint: 'R2, D1, KV, TURN, Tunnels, AI, Turnstile, or any Cloudflare API service',
    deployable: false,
  },
}

export const SERVICE_TYPES: ServiceType[] = ['frontend', 'backend', 'database', 'resource']

/**
 * The navigation a signed-in user sees — exactly two entries, because once you
 * are in there are exactly two ways to deploy: by hand on the canvas, or by
 * asking an agent.
 *
 * The signed-out nav is different and lives in `pages/Landing.tsx`: it points
 * at the marketing sections of that one page (Workflow, Architecture, Targets)
 * and has no meaning anywhere else. This list, by contrast, is rendered by both
 * the landing header and `components/TopBar.tsx`, so it lives here — in the
 * non-component module — rather than being duplicated in each or exported from
 * a file that also exports components (which breaks fast refresh).
 */
export const SIGNED_IN_NAV: { to: string; label: string; hint: string }[] = [
  {
    to: '/projects',
    label: 'Manual deployment',
    hint: 'Lay services out on the canvas and deploy them yourself',
  },
  {
    to: '/agent',
    label: 'Agent',
    hint: 'Describe the deployment and let an agent wire it up',
  },
]

export const inputCls =
  'w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-sm text-ink outline-none transition ' +
  'placeholder:text-faint focus:border-accent focus:ring-2 focus:ring-accent/15'

/**
 * Suggested variable name when a service is wired to another service's URL.
 *
 * Keyed on the CONSUMER's framework, because that is what decides the prefix a
 * bundler will expose to client code: Vite only passes `VITE_*` through, Next
 * only `NEXT_PUBLIC_*`, CRA only `REACT_APP_*`. Getting this wrong is a silent
 * failure — the variable exists at build time and arrives as `undefined` in the
 * browser — so suggesting the right prefix is worth the table.
 *
 * Only ever a suggestion: the dialog is editable, and the user's own .env is
 * the authority.
 */
const URL_VAR_BY_FRAMEWORK: Record<string, string> = {
  vite: 'VITE_API_URL',
  nextjs: 'NEXT_PUBLIC_API_URL',
  'create-react-app': 'REACT_APP_API_URL',
  nuxtjs: 'NUXT_PUBLIC_API_URL',
  // SvelteKit, Astro and Remix all expose `PUBLIC_*` to the client.
  svelte: 'PUBLIC_API_URL',
  astro: 'PUBLIC_API_URL',
  remix: 'PUBLIC_API_URL',
}

export function suggestUrlVarName(consumer: {
  serviceType: string
  serviceConfig?: { vercel?: { framework?: string | null } }
}): string {
  // A backend reading another backend is plain server-side config: no prefix
  // rules apply, so the unadorned name is the honest suggestion.
  if (consumer.serviceType !== 'frontend') return 'API_URL'
  const framework = String(consumer.serviceConfig?.vercel?.framework ?? '').trim()
  return URL_VAR_BY_FRAMEWORK[framework] ?? 'VITE_API_URL'
}
