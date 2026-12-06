import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import { errCode, errMessage, type CloudflareConnection } from '../lib/types'
import { Button, Field, Spinner } from '../components/ui'
import { CloudflareMark } from '../components/icons'
import { inputCls } from '../lib/meta'

/**
 * Connect a Cloudflare account.
 *
 * Same gate for both kinds of work ShipYard does there:
 *
 *  - `pages` — a `frontend` service deploys to Cloudflare Pages.
 *  - `resources` — a `resource` node provisions or attaches R2, D1, KV, TURN,
 *    Turnstile, Tunnels and friends.
 *
 * The copy differs because the required token permissions differ: Pages needs
 * `Pages:Edit` plus account read, while a resource needs Edit on whichever
 * service it uses, and the one-time Pages GitHub App is irrelevant to it.
 *
 * Two things this panel has to be explicit about, because both are one-time
 * steps the API cannot perform on the user's behalf:
 *
 *  1. A Pages token needs TWO permissions — Pages:Edit and Account:Read. A
 *     token with only the first connects and then fails at account listing.
 *  2. Cloudflare's Pages GitHub App must be installed once from their
 *     dashboard before it can clone a repository. Without it, project creation
 *     either fails or silently produces a project with no Git source that
 *     builds nothing.
 */
export default function CloudflareConnect({ onConnectedChange, purpose = 'pages' }: {
  onConnectedChange?: (connected: boolean) => void
  /** What the connection is for. Changes only copy, never behaviour. */
  purpose?: 'pages' | 'resources'
}) {
  const [connection, setConnection] = useState<CloudflareConnection | null>(null)
  const [loading, setLoading] = useState(true)
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onConnectedRef = useRef(onConnectedChange)
  onConnectedRef.current = onConnectedChange
  const forResources = purpose === 'resources'

  const load = useCallback(async () => {
    try {
      const r = await api.cloudflareConnection()
      const conn = (r.connection ?? null) as CloudflareConnection | null
      setConnection(conn)
      onConnectedRef.current?.(Boolean(conn))
    } catch (e) {
      // 404 CLOUDFLARE_NOT_CONNECTED is the normal empty state, not a failure.
      if (errCode(e) !== 'CLOUDFLARE_NOT_CONNECTED') {
        setError(errMessage(e, 'Could not check the Cloudflare connection'))
      }
      setConnection(null)
      onConnectedRef.current?.(false)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  async function connect() {
    setError(null)
    setBusy(true)
    try {
      await api.connectCloudflareToken(token.trim())
      setToken('')
      await load()
    } catch (e) {
      setError(errMessage(e, 'Cloudflare rejected that token'))
    } finally {
      setBusy(false)
    }
  }

  async function pickAccount(accountId: string) {
    setError(null)
    setBusy(true)
    try {
      await api.setCloudflareAccount(accountId)
      await load()
    } catch (e) {
      setError(errMessage(e, 'Could not switch account'))
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    try {
      await api.disconnectCloudflare()
      await load()
    } catch (e) {
      setError(errMessage(e, 'Could not disconnect'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <div className="flex items-center gap-2 py-6 text-xs text-faint"><Spinner /> Checking…</div>
  }

  if (!connection) {
    return (
      <div className="space-y-3">
        <p className="text-[12.5px] leading-relaxed text-muted">
          {forResources
            ? <>ShipYard creates and manages these in <strong className="font-semibold text-ink">your</strong>{' '}
                Cloudflare account. Nothing is provisioned until you press Create, and deleting a
                node never touches your account — only the explicit delete button does.</>
            : <>ShipYard deploys into <strong className="font-semibold text-ink">your</strong> Cloudflare
                account, so every Pages project it creates is yours to keep, manage or delete.
                Revoking ShipYard leaves them serving.</>}
        </p>

        <div className="rounded-xl border border-line bg-sunken p-3.5">
          <Field
            label="Cloudflare API token"
            hint={
              <>
                Create one at{' '}
                <a
                  className="text-muted underline underline-offset-2 hover:text-ink"
                  href="https://dash.cloudflare.com/profile/api-tokens"
                  target="_blank"
                  rel="noreferrer"
                >
                  dash.cloudflare.com → API Tokens
                </a>
                . Encrypted with AES-256-GCM server-side, never returned to the browser.
              </>
            }
          >
            <input
              className={`${inputCls} font-mono`}
              type="password"
              placeholder="••••••••••••••••••••"
              value={token}
              onChange={(e) => setToken(e.target.value)}
            />
          </Field>
          <div className="mt-3">
            <Button full disabled={busy || token.trim().length < 20} onClick={connect}>
              {busy ? <><Spinner /> Verifying…</> : <><CloudflareMark /> Connect Cloudflare</>}
            </Button>
          </div>
          <p className="mt-2.5 text-[11px] leading-relaxed text-faint">
            {forResources ? (
              <>
                The token needs <strong className="font-medium text-muted">Edit</strong> on each
                service you provision — e.g. <em>Workers R2 Storage → Edit</em> for a bucket,
                <em> D1 → Edit</em> for a database — and{' '}
                <strong className="font-medium text-muted">Account Settings → Read</strong> so your
                account can be listed. A read-only token connects and then answers 403 on every
                create or delete.
              </>
            ) : (
              <>
                The token needs <strong className="font-medium text-muted">two</strong>{' '}
                permissions: <strong className="font-medium text-muted">Cloudflare Pages → Edit</strong>{' '}
                and <strong className="font-medium text-muted">Account → Account Settings → Read</strong>.
                With only the first it connects but cannot list your accounts. A
                <em> Global API Key</em> is not used here.
              </>
            )}
          </p>
        </div>

        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>}
      </div>
    )
  }

  const accounts = connection.accounts ?? []
  const needsAccount = !connection.cloudflareAccountId && accounts.length > 1
  const active = accounts.find((a) => a.id === connection.cloudflareAccountId) ?? null

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-line bg-sunken p-3.5">
        <div className="flex items-center gap-2">
          <span className={`size-2 rounded-[2px] ${connection.error ? 'bg-danger' : 'bg-nominal'}`} />
          <span className="text-[13px] font-semibold text-ink">
            {connection.error ? 'Needs attention' : 'Connected'}
          </span>
          <span className="ml-auto font-mono text-[10.5px] text-faint">
            account
          </span>
        </div>

        {connection.error ? (
          <p className="mt-2 text-[11px] leading-relaxed text-danger">{connection.error.message}</p>
        ) : (
          <>
            <p className="mt-2 truncate text-[12px] text-ink">
              {active?.name ?? connection.accountName ?? '—'}
            </p>
            {active && (
              <p className="truncate font-mono text-[11px] text-faint">{active.id}</p>
            )}
            <p className="mt-2 text-[11px] leading-relaxed text-faint">
              {forResources
                ? 'These resources are created in this account. Disconnecting here leaves every one of them in place.'
                : 'Pages projects are created in this account. You stay the owner — disconnecting here leaves everything already deployed serving on Cloudflare.'}
            </p>
          </>
        )}

        <div className="mt-3 flex gap-2">
          <Button variant="ghost" size="sm" onClick={disconnect} disabled={busy}>Disconnect</Button>
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={busy}>Re-check</Button>
        </div>
      </div>

      {needsAccount && (
        <div className="rounded-xl border border-danger/30 bg-danger-soft p-3.5">
          <p className="text-[12.5px] font-semibold text-danger">Choose an account</p>
          <p className="mt-1.5 text-[11px] leading-relaxed text-danger">
            This token can reach {accounts.length} Cloudflare accounts. Pick the one to{' '}
            {forResources ? 'create resources in' : 'deploy into'} — nothing is created until you do,
            rather than putting it in an unrelated account.
          </p>
        </div>
      )}

      {accounts.length > 1 && (
        <Field
          label="Cloudflare account"
          hint={forResources
            ? 'Switching does not move resources already created in the previous account; new ones are created here.'
            : 'Switching does not move Pages projects already created in the previous account; their next deploy creates a fresh project here.'}
        >
          <select
            className={inputCls}
            value={connection.cloudflareAccountId ?? ''}
            disabled={busy}
            onChange={(e) => { if (e.target.value) void pickAccount(e.target.value) }}
          >
            <option value="">— select an account —</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </Field>
      )}

      {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>}

      {!forResources && <GithubNote />}
    </div>
  )
}

/**
 * The one-time step the API genuinely cannot do, so it has to be said plainly.
 *
 * Cloudflare can only clone a repository once its Pages GitHub App is
 * installed on the account. Project creation via API works *after* that, but
 * not before — and the failure mode without it is quiet: a project is created
 * with no Git source and builds nothing.
 */
function GithubNote(): ReactNode {
  return (
    <p className="rounded-lg border border-line-strong bg-sunken px-3 py-2.5 text-[11px] leading-relaxed text-muted">
      <strong className="font-medium text-ink">One-time setup:</strong> Cloudflare must be
      authorised on your GitHub account before it can clone a repository, and that cannot be
      done through the API. In the Cloudflare dashboard go to{' '}
      <a
        className="text-muted underline underline-offset-2 hover:text-ink"
        href="https://dash.cloudflare.com/?to=/:account/pages"
        target="_blank"
        rel="noreferrer"
      >
        Workers &amp; Pages
      </a>{' '}
      → <em>Create</em> → <em>Pages</em> → <em>Connect to Git</em> and install the Cloudflare
      Pages GitHub App once. After that, ShipYard creates and deploys projects on its own.
    </p>
  )
}
