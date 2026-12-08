import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, OAUTH } from '../api'
import { TopBar } from '../components/TopBar'
import AppFooter from '../components/AppFooter'
import { Button, Spinner } from '../components/ui'
import {
  AzureMark, ChevronDown, CloudflareMark, DockerMark, GithubMark,
  RailwayMark, RenderMark, VercelMark,
} from '../components/icons'
import { errMessage, type Connection, type DeployTargetOption, type User } from '../lib/types'
import { inputCls } from '../lib/meta'
import AzureConnect from '../integrations/AzureConnect'
import CloudflareConnect from '../canvas/CloudflareConnect'
import RenderConnect from '../canvas/RenderConnect'
import RailwayConnect from '../canvas/RailwayConnect'

/**
 * `/connections` — connect every provider once, then deploy from anywhere.
 *
 * The point of this page is that the per-service Connection tab is the wrong
 * place to *discover* that a provider needs connecting: you find out mid-deploy,
 * on one service, with a 409. Here the whole list is visible up front, which is
 * also what the MCP server needs — an agent cannot click through an OAuth flow,
 * so every credential has to already be stored before a session starts.
 *
 * **The provider list is not hardcoded.** It comes from
 * `GET /api/v1/deploy-targets`, which serves the server-side registry plus this
 * user's per-provider availability. A provider registered in
 * `integrations/index.js` therefore appears on this page with no change here —
 * the same property the canvas target picker relies on. All this file adds
 * locally is a glyph and the connect panel, and it degrades gracefully when it
 * has neither.
 */

/**
 * Per-provider glyph and connect panel. Keyed on provider; absent is fine —
 * an unknown provider still renders as a row with its status and description.
 *
 * `panel` takes the row's refresh callback and hands it to the component's
 * `onConnectedChange`, so storing a credential updates the status badge above
 * it without a reload.
 */
const PROVIDER_UI: Record<
  string,
  { icon: ReactNode; panel?: (onChanged: () => void) => ReactNode }
> = {
  vercel: { icon: <VercelMark size={15} />, panel: (f) => <VercelPanel onChanged={f} /> },
  azure: { icon: <AzureMark size={15} />, panel: (f) => <AzureConnect onChange={f} /> },
  cloudflare: { icon: <CloudflareMark size={16} />, panel: (f) => <CloudflareConnect onConnectedChange={f} /> },
  render: { icon: <RenderMark size={15} />, panel: (f) => <RenderConnect onConnectedChange={f} /> },
  railway: { icon: <RailwayMark size={15} />, panel: (f) => <RailwayConnect onConnectedChange={f} /> },
  // Keyless: there is no account to connect, only whether this server is
  // pointed at a Container Management Service. `reason` from the registry says
  // which env vars are missing, so no panel is needed.
  container: { icon: <DockerMark size={16} /> },
}

/**
 * Vercel's own connect panel.
 *
 * `VercelConnect.tsx` is not reused: it predates the product UI, takes a
 * `show(label, value)` debug logger as a required prop, and belongs to
 * `/debug`. This is the same two paths — the OAuth integration when the server
 * has the `VERCEL_*` vars, a pasted token otherwise — without the console.
 */
function VercelPanel({ onChanged }: { onChanged: () => void }) {
  const [connection, setConnection] = useState<Connection | null>(null)
  const [oauthAvailable, setOauthAvailable] = useState(false)
  const [token, setToken] = useState('')
  const [teamId, setTeamId] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api.connections()
      setConnection(
        (r.connections ?? []).find(
          (c: Connection) => c.providerType === 'vercel' && c.status === 'active',
        ) ?? null,
      )
      setOauthAvailable(Boolean(r.vercelOAuthAvailable))
    } catch {
      setConnection(null)
    } finally {
      setLoading(false)
    }
  }, [])

  /** Reloads this panel AND the row's status badge above it. */
  const reload = useCallback(async () => {
    await load()
    onChanged()
  }, [load, onChanged])

  useEffect(() => { void load() }, [load])

  async function connect() {
    setBusy(true)
    setError(null)
    try {
      await api.connectVercelToken(token.trim(), teamId.trim() || undefined)
      setToken('')
      setTeamId('')
      await reload()
    } catch (e) {
      setError(errMessage(e, 'That token was rejected by Vercel'))
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    try {
      await api.disconnectVercel()
      await reload()
    } finally {
      setBusy(false)
    }
  }

  if (loading) return <Spinner className="text-faint" />

  if (connection) {
    return (
      <div className="space-y-3">
        <p className="truncate font-mono text-[11.5px] text-muted">
          {connection.externalAccountId || connection.scope}
          {connection.scope === 'team' && ' · team-scoped'}
        </p>
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void disconnect()}>
          Disconnect
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {oauthAvailable && (
        <>
          <a href={OAUTH.vercel} className="inline-block">
            <Button size="sm">Connect with Vercel</Button>
          </a>
          <p className="text-[11.5px] text-faint">or paste a token instead</p>
        </>
      )}
      <label className="block">
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-faint">
          Access token
        </span>
        <input
          className={inputCls}
          type="password"
          autoComplete="off"
          placeholder="vercel_..."
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-faint">
          Team ID <span className="font-normal normal-case tracking-normal">(optional)</span>
        </span>
        <input
          className={inputCls}
          placeholder="team_..."
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
        />
      </label>
      {error && (
        <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[11.5px] leading-relaxed text-danger">
          {error}
        </p>
      )}
      <Button size="sm" disabled={busy || token.trim() === ''} onClick={() => void connect()}>
        {busy ? 'Verifying…' : 'Save token'}
      </Button>
      <p className="text-[11.5px] leading-relaxed text-faint">
        The token is verified against Vercel before it is stored, encrypted at rest, and never
        returned to this page.
      </p>
    </div>
  )
}

/** One provider row: status, what it deploys, and its connect panel. */
function ProviderRow({
  target, serviceTypes, openByDefault, onChanged,
}: {
  target: DeployTargetOption
  serviceTypes: string[]
  openByDefault: boolean
  onChanged: () => void
}) {
  const [open, setOpen] = useState(openByDefault)
  const ui = PROVIDER_UI[target.provider]
  const keyless = !target.requiresConnection

  // Three states, not two. A keyless target (the container host) is configured
  // by the operator, not connected by the user, and saying "Not connected"
  // there would send them hunting for a login that does not exist.
  const status = keyless
    ? (target.usable
      ? { label: 'Configured', tone: 'text-nominal', dot: 'bg-nominal' }
      : { label: 'Not configured', tone: 'text-faint', dot: 'bg-faint' })
    : (target.connected
      ? { label: 'Connected', tone: 'text-nominal', dot: 'bg-nominal' }
      : { label: 'Not connected', tone: 'text-faint', dot: 'bg-faint' })

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!ui?.panel}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition enabled:hover:bg-raised disabled:cursor-default"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-sunken text-ink">
          {ui?.icon ?? <span className="font-mono text-[11px] uppercase">{target.provider.slice(0, 2)}</span>}
        </span>

        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-medium text-ink">{target.label}</span>
            <span className={`inline-flex items-center gap-1.5 font-mono text-[10.5px] font-medium ${status.tone}`}>
              <span className={`size-1.5 rounded-[2px] ${status.dot}`} />
              {status.label}
            </span>
          </span>
          <span className="mt-1 block text-[12px] leading-relaxed text-muted">{target.description}</span>
          {serviceTypes.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1.5">
              {serviceTypes.map((t) => (
                <span
                  key={t}
                  className="rounded border border-line bg-sunken px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-faint"
                >
                  {t}
                </span>
              ))}
            </span>
          )}
        </span>

        {ui?.panel && (
          <ChevronDown
            size={16}
            className={`shrink-0 text-faint transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          />
        )}
      </button>

      {/* The keyless target has no panel, so its reason is the whole story and
          belongs on the row itself rather than behind a disclosure. */}
      {!ui?.panel && target.reason && (
        <p className="border-t border-line bg-sunken px-4 py-3 text-[12px] leading-relaxed text-muted">
          {target.reason}
        </p>
      )}

      {open && ui?.panel && (
        <div className="border-t border-line bg-sunken px-4 py-4">
          {ui.panel(onChanged)}
        </div>
      )}
    </div>
  )
}

export default function Connections({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [byType, setByType] = useState<Record<string, DeployTargetOption[]> | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const r = await api.deployTargets()
      setByType((r.byServiceType ?? {}) as Record<string, DeployTargetOption[]>)
      setError(null)
    } catch (e) {
      setError(errMessage(e, 'Could not load the provider list'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  /**
   * One row per provider, not one per (provider, service type).
   *
   * The endpoint answers per service type because that is what the canvas
   * picker needs, and Azure and Cloudflare appear under both — but a
   * credential is per provider, so connecting Azure twice is meaningless.
   * The service types it serves become badges on the single row.
   */
  const providers = useMemo(() => {
    if (!byType) return []
    const merged = new Map<string, { target: DeployTargetOption; serviceTypes: string[] }>()
    for (const [serviceType, targets] of Object.entries(byType)) {
      for (const t of targets) {
        const seen = merged.get(t.provider)
        if (seen) seen.serviceTypes.push(serviceType)
        else merged.set(t.provider, { target: t, serviceTypes: [serviceType] })
      }
    }
    // Needs-attention first: the reason to open this page is what is missing.
    return [...merged.values()].sort((a, b) => {
      const rank = (x: typeof a) => (x.target.usable ? 1 : 0)
      return rank(a) - rank(b)
    })
  }, [byType])

  const needConnecting = providers.filter((p) => p.target.requiresConnection)
  const connectedCount = needConnecting.filter((p) => p.target.connected).length

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <TopBar user={user} onLogout={onLogout}>
        <span className="shrink-0 text-line-strong">/</span>
        <span className="text-sm font-medium text-ink">Connections</span>
      </TopBar>

      <main className="mx-auto w-full max-w-3xl flex-1 px-5 py-10">
        <h1 className="font-display text-[clamp(1.6rem,3vw,2.1rem)] font-semibold leading-tight tracking-[-0.03em] text-ink">
          Connections
        </h1>
        <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-muted">
          Connect each provider once and every project can deploy to it &mdash; from the canvas or
          from an agent over MCP. Credentials live in your account, encrypted at rest, and are
          never returned to the browser. Revoking one here leaves whatever it already deployed
          running.
        </p>

        {/* --------------------------------------------------------- GitHub */}
        <div className="mt-8 flex items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-sunken text-ink">
            <GithubMark size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-medium text-ink">GitHub</span>
              <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-medium text-nominal">
                <span className="size-1.5 rounded-[2px] bg-nominal" />
                Connected
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-muted">
              Source of every repository, branch and commit. Connected when you signed in
              {user.github?.username ? <> as <span className="font-mono text-ink">{user.github.username}</span></> : null}.
            </p>
          </div>
        </div>

        {/* ------------------------------------------------------ providers */}
        <div className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-semibold tracking-tight text-ink">
              Deployment targets
            </h2>
            {!loading && needConnecting.length > 0 && (
              <p className="font-mono text-[11px] tabular-nums text-faint">
                {connectedCount} of {needConnecting.length} connected
              </p>
            )}
          </div>

          {loading ? (
            <div className="mt-6 grid place-items-center py-10 text-faint">
              <Spinner className="size-5" />
            </div>
          ) : error ? (
            <p className="mt-4 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger">
              {error}
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {providers.map(({ target, serviceTypes }, i) => (
                <ProviderRow
                  key={target.provider}
                  target={target}
                  serviceTypes={serviceTypes}
                  // Open the first one that needs attention, so the page lands
                  // on something actionable rather than a list of headers.
                  openByDefault={i === 0 && !target.usable && target.requiresConnection}
                  onChanged={load}
                />
              ))}
            </div>
          )}
        </div>

        <p className="mt-8 text-[12px] leading-relaxed text-faint">
          Database nodes are not listed here: a Neon or MongoDB Atlas store is attached per node
          with its own connection string, on that node&rsquo;s Connection tab. ShipYard never
          creates or drops a database.
        </p>
      </main>

      <AppFooter />
    </div>
  )
}
