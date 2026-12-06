import type { DeployTarget, ServiceType } from '../lib/types'

export type PresetIconKey =
  | 'frontend'
  | 'backend'
  | 'database'
  | 'vercel'
  | 'cloudflare'
  | 'render'
  | 'railway'
  | 'azure'
  | 'docker'
  | 'storage'
  | 'cache'
  | 'email'
  | 'worker'

export type ServicePreset = {
  id: string
  serviceType: ServiceType
  label: string
  providerLabel: string
  category: string
  iconKey: PresetIconKey
  defaultName: string
  preferredTarget?: DeployTarget
  keywords: string[]
  configPatch: Record<string, unknown>
}

export const SERVICE_PRESETS: Record<ServiceType, ServicePreset[]> = {
  frontend: [
    {
      id: 'vite',
      serviceType: 'frontend',
      label: 'Vite',
      providerLabel: 'Vercel / Edge',
      category: 'SPA',
      iconKey: 'frontend',
      defaultName: 'web',
      keywords: ['vite', 'react', 'vue', 'svelte', 'spa', 'frontend', 'client', 'static'],
      configPatch: {
        vercel: { framework: 'vite', outputDirectory: 'dist' },
        cloudflare: { framework: 'vite', buildCommand: 'npm run build', destinationDir: 'dist' },
      },
    },
    {
      id: 'nextjs',
      serviceType: 'frontend',
      label: 'Next.js',
      providerLabel: 'Vercel / CF',
      category: 'SSR · App Router',
      iconKey: 'vercel',
      defaultName: 'web',
      preferredTarget: 'vercel',
      keywords: ['nextjs', 'next', 'ssr', 'react', 'app router', 'fullstack', 'frontend'],
      configPatch: {
        vercel: { framework: 'nextjs' },
        cloudflare: { framework: 'nextjs', buildCommand: 'npx @cloudflare/next-on-pages@1', destinationDir: '.vercel/output/static' },
      },
    },
    {
      id: 'react-spa',
      serviceType: 'frontend',
      label: 'React SPA',
      providerLabel: 'Static CDN',
      category: 'Client Bundle',
      iconKey: 'frontend',
      defaultName: 'client',
      keywords: ['react', 'cra', 'create-react-app', 'spa', 'bundle', 'frontend'],
      configPatch: {
        vercel: { framework: 'create-react-app', outputDirectory: 'build' },
        cloudflare: { framework: 'create-react-app', buildCommand: 'npm run build', destinationDir: 'build' },
      },
    },
    {
      id: 'astro',
      serviceType: 'frontend',
      label: 'Astro',
      providerLabel: 'Edge Static',
      category: 'Islands · Docs',
      iconKey: 'cloudflare',
      defaultName: 'docs',
      preferredTarget: 'cloudflare',
      keywords: ['astro', 'docs', 'blog', 'landing', 'static site', 'jamstack', 'cloudflare pages'],
      configPatch: {
        vercel: { framework: 'astro', outputDirectory: 'dist' },
        cloudflare: { framework: 'astro', buildCommand: 'npm run build', destinationDir: 'dist' },
      },
    },
    {
      id: 'sveltekit',
      serviceType: 'frontend',
      label: 'SvelteKit',
      providerLabel: 'Vercel / Edge',
      category: 'SSR · Web App',
      iconKey: 'frontend',
      defaultName: 'app',
      keywords: ['svelte', 'sveltekit', 'ssr', 'web app', 'frontend'],
      configPatch: {
        vercel: { framework: 'svelte' },
        cloudflare: { framework: 'svelte', buildCommand: 'npm run build', destinationDir: '.svelte-kit/cloudflare' },
      },
    },
    {
      id: 'remix',
      serviceType: 'frontend',
      label: 'Remix',
      providerLabel: 'Vercel / Edge',
      category: 'Fullstack Web',
      iconKey: 'frontend',
      defaultName: 'web',
      keywords: ['remix', 'react router', 'ssr', 'frontend'],
      configPatch: {
        vercel: { framework: 'remix' },
      },
    },
    {
      id: 'static-edge',
      serviceType: 'frontend',
      label: 'Static Site',
      providerLabel: 'Cloudflare Pages',
      category: 'Static Hosting',
      iconKey: 'cloudflare',
      defaultName: 'site',
      preferredTarget: 'cloudflare',
      keywords: ['html', 'static', 'cdn', 'cloudflare pages', 'landing page', 'assets'],
      configPatch: {
        cloudflare: { framework: '', buildCommand: '', destinationDir: 'dist' },
        vercel: { framework: null, outputDirectory: 'dist' },
      },
    },
  ],
  backend: [
    {
      id: 'node',
      serviceType: 'backend',
      label: 'Node API',
      providerLabel: 'Render / Container',
      category: 'REST · Express',
      iconKey: 'backend',
      defaultName: 'api',
      keywords: ['node', 'nodejs', 'express', 'fastify', 'hono', 'rest', 'api', 'backend', 'server'],
      configPatch: {
        render: { runtime: 'node', region: 'oregon', plan: 'free', autoDeployTrigger: 'off', healthCheckPath: '/health' },
        railway: { region: 'us-west1', healthcheckPath: '/health', targetPort: 3000, numReplicas: 1 },
        container: { ports: [{ containerPort: 3000, hostPort: null, protocol: 'tcp' }], healthCheck: { path: '/health', port: 3000 } },
      },
    },
    {
      id: 'python',
      serviceType: 'backend',
      label: 'FastAPI',
      providerLabel: 'Render / Railway',
      category: 'Python API',
      iconKey: 'backend',
      defaultName: 'api',
      keywords: ['python', 'fastapi', 'flask', 'django', 'uvicorn', 'ml api', 'ai api', 'backend'],
      configPatch: {
        render: { runtime: 'python', region: 'oregon', plan: 'free', autoDeployTrigger: 'off', healthCheckPath: '/health' },
        railway: { region: 'us-west1', healthcheckPath: '/health', targetPort: 8000, numReplicas: 1 },
        container: { ports: [{ containerPort: 8000, hostPort: null, protocol: 'tcp' }], healthCheck: { path: '/health', port: 8000 } },
      },
    },
    {
      id: 'go',
      serviceType: 'backend',
      label: 'Go API',
      providerLabel: 'Container / Cloud',
      category: 'Compiled HTTP',
      iconKey: 'backend',
      defaultName: 'service',
      keywords: ['go', 'golang', 'grpc', 'microservice', 'high throughput', 'api', 'backend'],
      configPatch: {
        render: { runtime: 'go', region: 'oregon', plan: 'free', autoDeployTrigger: 'off', healthCheckPath: '/healthz' },
        railway: { region: 'us-west1', healthcheckPath: '/healthz', targetPort: 8080, numReplicas: 1 },
        container: { ports: [{ containerPort: 8080, hostPort: null, protocol: 'tcp' }], healthCheck: { path: '/healthz', port: 8080 } },
      },
    },
    {
      id: 'docker',
      serviceType: 'backend',
      label: 'Docker',
      providerLabel: 'Container Host',
      category: 'Custom Image',
      iconKey: 'docker',
      defaultName: 'container',
      preferredTarget: 'container',
      keywords: ['docker', 'dockerfile', 'container', 'self-hosted', 'vps', 'microservice', 'runtime'],
      configPatch: {
        render: { runtime: 'docker', region: 'oregon', plan: 'free', autoDeployTrigger: 'off' },
        container: { ports: [{ containerPort: 3000, hostPort: null, protocol: 'tcp' }], healthCheck: { path: '/health', port: 3000 } },
      },
    },
    {
      id: 'worker',
      serviceType: 'backend',
      label: 'Queue Worker',
      providerLabel: 'Background Job',
      category: 'Async · Cron',
      iconKey: 'worker',
      defaultName: 'worker',
      keywords: ['worker', 'queue', 'cron', 'jobs', 'background', 'celery', 'bullmq', 'scheduler'],
      configPatch: {
        render: { runtime: 'node', region: 'oregon', plan: 'free', autoDeployTrigger: 'off' },
        railway: { region: 'us-west1', numReplicas: 1 },
        container: { ports: [{ containerPort: 3000, hostPort: null, protocol: 'tcp' }] },
      },
    },
    {
      id: 'azure-api',
      serviceType: 'backend',
      label: 'Azure Apps',
      providerLabel: 'Microsoft Azure',
      category: 'Container Apps',
      iconKey: 'azure',
      defaultName: 'api',
      preferredTarget: 'azure',
      keywords: ['azure', 'microsoft', 'app service', 'container apps', 'cloud', 'enterprise api'],
      configPatch: {
        azure: { serviceKind: 'container_apps', port: 3000 },
      },
    },
  ],
  database: [
    {
      id: 'neon',
      serviceType: 'database',
      label: 'Neon',
      providerLabel: 'PostgreSQL',
      category: 'SQL Database',
      iconKey: 'database',
      defaultName: 'postgres',
      keywords: ['neon', 'postgres', 'postgresql', 'sql', 'relational', 'database', 'db', 'prisma', 'drizzle'],
      configPatch: { engine: 'postgres', providerType: 'neon', resourceCategory: 'postgres · sql' },
    },
    {
      id: 'atlas',
      serviceType: 'database',
      label: 'Mongo Atlas',
      providerLabel: 'MongoDB',
      category: 'Document NoSQL',
      iconKey: 'database',
      defaultName: 'mongo',
      keywords: ['mongo', 'mongodb', 'atlas', 'nosql', 'document', 'json database', 'db'],
      configPatch: { engine: 'mongodb', providerType: 'atlas', resourceCategory: 'mongodb · nosql' },
    },
    {
      id: 'supabase',
      serviceType: 'database',
      label: 'Supabase',
      providerLabel: 'PostgreSQL',
      category: 'SQL · Auth DB',
      iconKey: 'database',
      defaultName: 'supabase',
      keywords: ['supabase', 'postgres', 'postgresql', 'sql', 'relational', 'database', 'pgvector'],
      configPatch: { engine: 'postgres', providerType: 'neon', resourceKind: 'supabase', resourceCategory: 'postgres · sql' },
    },
    {
      id: 'cloudflare-r2',
      serviceType: 'database',
      label: 'Cloudflare R2',
      providerLabel: 'Object Storage',
      category: 'S3 · Blob Bucket',
      iconKey: 'storage',
      defaultName: 'r2-bucket',
      keywords: ['cloudflare r2', 'r2', 'object storage', 'blob storage', 's3', 'bucket', 'files', 'uploads', 'images', 'media storage', 'storage'],
      configPatch: { engine: 'postgres', resourceKind: 'r2', resourceLabel: 'Cloudflare R2', resourceCategory: 'object storage' },
    },
    {
      id: 'aws-s3',
      serviceType: 'database',
      label: 'AWS S3',
      providerLabel: 'Object Storage',
      category: 'Blob Bucket',
      iconKey: 'storage',
      defaultName: 's3-bucket',
      keywords: ['aws s3', 's3', 'amazon', 'object storage', 'blob storage', 'bucket', 'files', 'storage', 'assets'],
      configPatch: { engine: 'postgres', resourceKind: 's3', resourceLabel: 'AWS S3', resourceCategory: 'object storage' },
    },
    {
      id: 'upstash-redis',
      serviceType: 'database',
      label: 'Upstash Redis',
      providerLabel: 'In-Memory KV',
      category: 'Cache · Rate Limit',
      iconKey: 'cache',
      defaultName: 'redis',
      keywords: ['redis', 'upstash', 'cache', 'caching', 'kv', 'key value', 'session', 'rate limit', 'in-memory', 'pub sub'],
      configPatch: { engine: 'postgres', resourceKind: 'redis', resourceLabel: 'Upstash Redis', resourceCategory: 'cache · kv' },
    },
    {
      id: 'resend',
      serviceType: 'database',
      label: 'Resend',
      providerLabel: 'Mail API',
      category: 'Transactional Email',
      iconKey: 'email',
      defaultName: 'mailer',
      keywords: ['resend', 'email', 'smtp', 'mail', 'transactional email', 'notifications'],
      configPatch: { engine: 'postgres', resourceKind: 'resend', resourceLabel: 'Resend', resourceCategory: 'email' },
    },
  ],
  resource: [
    {
      id: 'cf-r2',
      serviceType: 'resource',
      label: 'R2',
      providerLabel: 'Cloudflare',
      category: 'storage',
      iconKey: 'cloudflare',
      defaultName: 'r2',
      keywords: ['cloudflare', 'r2', 'storage', 's3', 'bucket'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'r2' },
    },
    {
      id: 'cf-d1',
      serviceType: 'resource',
      label: 'D1',
      providerLabel: 'Cloudflare',
      category: 'database',
      iconKey: 'cloudflare',
      defaultName: 'd1',
      keywords: ['cloudflare', 'd1', 'sqlite', 'database'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'd1' },
    },
    {
      id: 'cf-kv',
      serviceType: 'resource',
      label: 'Workers KV',
      providerLabel: 'Cloudflare',
      category: 'storage',
      iconKey: 'cloudflare',
      defaultName: 'kv',
      keywords: ['cloudflare', 'kv', 'key-value', 'cache'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'kv' },
    },
    {
      id: 'cf-queues',
      serviceType: 'resource',
      label: 'Queues',
      providerLabel: 'Cloudflare',
      category: 'storage',
      iconKey: 'cloudflare',
      defaultName: 'queue',
      keywords: ['cloudflare', 'queues', 'queue', 'messaging'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'queues' },
    },
    {
      id: 'cf-turn',
      serviceType: 'resource',
      label: 'Realtime TURN',
      providerLabel: 'Cloudflare',
      category: 'realtime',
      iconKey: 'cloudflare',
      defaultName: 'turn',
      keywords: ['cloudflare', 'turn', 'stun', 'webrtc', 'calls', 'realtime'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'turn' },
    },
    {
      id: 'cf-tunnel',
      serviceType: 'resource',
      label: 'Tunnel',
      providerLabel: 'Cloudflare',
      category: 'networking',
      iconKey: 'cloudflare',
      defaultName: 'tunnel',
      keywords: ['cloudflare', 'tunnel', 'cloudflared', 'ingress', 'zero trust'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'tunnel' },
    },
    {
      id: 'cf-turnstile',
      serviceType: 'resource',
      label: 'Turnstile',
      providerLabel: 'Cloudflare',
      category: 'security',
      iconKey: 'cloudflare',
      defaultName: 'turnstile',
      keywords: ['cloudflare', 'turnstile', 'captcha', 'security'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'turnstile' },
    },
    {
      id: 'cf-workers_ai',
      serviceType: 'resource',
      label: 'Workers AI',
      providerLabel: 'Cloudflare',
      category: 'ai',
      iconKey: 'cloudflare',
      defaultName: 'workers-ai',
      keywords: ['cloudflare', 'workers ai', 'ai', 'llm', 'inference'],
      configPatch: { resourceProvider: 'cloudflare', resourceKind: 'workers_ai' },
    },
  ],
}

/** Flat searchable catalog combining all service presets + direct cloud target combos */
export type SearchCatalogItem = ServicePreset & {
  searchTarget?: DeployTarget | null
}

export const SEARCH_CATALOG: SearchCatalogItem[] = [
  ...SERVICE_PRESETS.frontend,
  ...SERVICE_PRESETS.backend,
  ...SERVICE_PRESETS.database,
  ...SERVICE_PRESETS.resource,
  {
    id: 'render-service',
    serviceType: 'backend',
    label: 'Render Service',
    providerLabel: 'Render',
    category: 'Managed Backend',
    iconKey: 'render',
    defaultName: 'api',
    preferredTarget: 'render',
    searchTarget: 'render',
    keywords: ['render', 'web service', 'api', 'backend', 'docker', 'managed server'],
    configPatch: SERVICE_PRESETS.backend[0].configPatch,
  },
  {
    id: 'railway-service',
    serviceType: 'backend',
    label: 'Railway App',
    providerLabel: 'Railway',
    category: 'Managed Backend',
    iconKey: 'railway',
    defaultName: 'api',
    preferredTarget: 'railway',
    searchTarget: 'railway',
    keywords: ['railway', 'backend', 'api', 'worker', 'container', 'server'],
    configPatch: SERVICE_PRESETS.backend[0].configPatch,
  },
  {
    id: 'vercel-frontend',
    serviceType: 'frontend',
    label: 'Vercel App',
    providerLabel: 'Vercel',
    category: 'Edge Frontend',
    iconKey: 'vercel',
    defaultName: 'web',
    preferredTarget: 'vercel',
    searchTarget: 'vercel',
    keywords: ['vercel', 'frontend', 'nextjs', 'vite', 'react', 'static', 'edge'],
    configPatch: SERVICE_PRESETS.frontend[1].configPatch,
  },
]

export function searchCatalog(query: string): SearchCatalogItem[] {
  const q = query.trim().toLowerCase()
  if (!q) {
    // Curated cross-category highlights when opening search without typing
    const featuredIds = ['nextjs', 'node', 'python', 'neon', 'cloudflare-r2', 'upstash-redis']
    return featuredIds
      .map((id) => SEARCH_CATALOG.find((item) => item.id === id))
      .filter((x): x is SearchCatalogItem => Boolean(x))
  }

  const terms = q.split(/\s+/).filter(Boolean)
  const scored: { item: SearchCatalogItem; score: number }[] = []

  for (const item of SEARCH_CATALOG) {
    const label = item.label.toLowerCase()
    const provider = item.providerLabel.toLowerCase()
    const category = item.category.toLowerCase()
    const haystack = [label, provider, category, item.serviceType, ...item.keywords].join(' ')

    // Every typed word must match somewhere in the item's semantic surface
    const matchesAll = terms.every((t) => haystack.includes(t))
    if (!matchesAll) continue

    let score = 0
    if (label === q) score += 100
    else if (label.startsWith(q)) score += 60
    else if (label.includes(q)) score += 40
    if (provider.includes(q)) score += 30
    if (category.includes(q)) score += 24
    if (item.keywords.some((k) => k === q || k.startsWith(q))) score += 20
    score += 10 // base keyword match

    scored.push({ item, score })
  }

  scored.sort((a, b) => b.score - a.score)
  return scored.slice(0, 12).map((s) => s.item)
}

export function buildPresetServiceConfig(
  type: ServiceType,
  deployTarget: DeployTarget | null,
  presetId: string | null,
  position: { x: number; y: number },
): Record<string, unknown> {
  const list = SERVICE_PRESETS[type]
  const catalogMatch = SEARCH_CATALOG.find((p) => p.id === presetId && p.serviceType === type)
  const preset = catalogMatch ?? list.find((p) => p.id === presetId) ?? list[0]
  const dynamicResourcePatch = type === 'resource' && !catalogMatch && presetId?.startsWith('cf-')
    ? { resourceProvider: 'cloudflare', resourceKind: presetId.slice(3) }
    : null
  const resolvedTarget = type === 'database' || type === 'resource' ? null : (deployTarget ?? preset?.preferredTarget ?? null)

  return {
    canvas: position,
    ...(dynamicResourcePatch ?? preset?.configPatch ?? {}),
    ...(resolvedTarget ? { provider: resolvedTarget, deployTarget: resolvedTarget } : {}),
  }
}
