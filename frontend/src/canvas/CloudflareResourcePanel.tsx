import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type {
  CloudflareCapability,
  CloudflareCatalogField,
  CloudflareCatalogItem,
  Service,
} from '../lib/types'
import { errMessage } from '../lib/types'
import { inputCls } from '../lib/meta'
import { Button, Spinner } from '../components/ui'
import { CloudflareMark, ExternalIcon } from '../components/icons'
import CloudflareConnect from './CloudflareConnect'

type DiscoveredItem = { id: string; name: string; meta?: Record<string, unknown> }

type ExistingResource = {
  kind: string
  externalId: string
  displayName: string
  endpoint?: string | null
  mode?: string
  hasSecrets?: boolean
}

/**
 * Provision / attach / detach one Cloudflare resource for one canvas node.
 *
 * The node already knows what it is: `service_config.resourceKind` is written
 * when the node is created (R2, D1, KV, TURN, …), and its icon and label come
 * from it. So this panel is built around that single kind — it never offers the
 * full catalog as a dropdown, because switching kind under an existing node
 * would contradict the node's own name, icon and any link already wired to it.
 *
 * Everything shown here is per-kind: the noun ("bucket", "namespace"), the
 * button verbs, the fields, the permission it needs, and the docs link.
 * A legacy node with no stored kind keeps the picker so it can be set once.
 */
export default function CloudflareResourcePanel({
  projectId,
  service,
  onSaved,
}: {
  projectId: string
  service: Service
  onSaved: (s: Service) => void
}) {
  const config = (service.serviceConfig ?? {}) as Record<string, unknown>
  const storedKind = typeof config.resourceKind === 'string' ? config.resourceKind : ''

  const existingResource = (config as { cloudflareResource?: ExistingResource }).cloudflareResource

  const [catalog, setCatalog] = useState<CloudflareCatalogItem[]>([])
  const [capabilities, setCapabilities] = useState<CloudflareCapability[]>([])
  const [cfConnected, setCfConnected] = useState<boolean>(false)
  // Which account the resources land in, so a connected node can say so in one
  // line instead of repeating the whole connection card above the form.
  const [cfAccount, setCfAccount] = useState<{ name: string; id: string } | null>(null)
  const [showConnect, setShowConnect] = useState(false)
  const [loading, setLoading] = useState(true)
  // Only ever changes for a legacy node that has no stored kind; see above.
  const [kind, setKind] = useState<string>(storedKind)
  const [mode, setMode] = useState<'provision' | 'import'>('provision')
  const [fields, setFields] = useState<Record<string, unknown>>({})
  const [discovered, setDiscovered] = useState<DiscoveredItem[]>([])
  const [discovering, setDiscovering] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const loadCatalogAndCaps = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true)
    try {
      const cat = await api.cloudflareCatalog()
      setCatalog(cat.catalog ?? [])
      try {
        const [caps, conn] = await Promise.all([
          api.cloudflareCapabilities(),
          api.cloudflareConnection().catch(() => ({ connection: null })),
        ])
        setCapabilities(caps.capabilities ?? [])
        setCfConnected(true)
        const c = conn.connection as {
          accountName?: string | null
          cloudflareAccountId?: string | null
          accounts?: { id: string; name: string }[]
        } | null
        const pinned = c?.accounts?.find((a) => a.id === c.cloudflareAccountId) ?? null
        setCfAccount(
          pinned
            ? { name: pinned.name, id: pinned.id }
            : c?.accountName && c.cloudflareAccountId
              ? { name: c.accountName, id: c.cloudflareAccountId }
              : null,
        )
      } catch {
        setCfConnected(false)
        setCapabilities([])
        setCfAccount(null)
      }
    } catch (e) {
      setError(errMessage(e, 'Could not load the Cloudflare service catalog'))
    } finally {
      if (showSpinner) setLoading(false)
    }
  }, [])

  useEffect(() => { void loadCatalogAndCaps(true) }, [loadCatalogAndCaps])

  const handleConnectedChange = useCallback((connected: boolean) => {
    setCfConnected(connected)
    if (connected) {
      void api.cloudflareCapabilities()
        .then((caps) => setCapabilities(caps.capabilities ?? []))
        .catch(() => setCapabilities([]))
      void api.cloudflareConnection()
        .then((conn) => {
          const c = conn.connection as {
            accountName?: string | null
            cloudflareAccountId?: string | null
            accounts?: { id: string; name: string }[]
          } | null
          const pinned = c?.accounts?.find((a) => a.id === c.cloudflareAccountId) ?? null
          setCfAccount(
            pinned
              ? { name: pinned.name, id: pinned.id }
              : c?.accountName && c.cloudflareAccountId
                ? { name: c.accountName, id: c.cloudflareAccountId }
                : null,
          )
          if (pinned || c?.cloudflareAccountId) setShowConnect(false)
        })
        .catch(() => setCfAccount(null))
    } else {
      setCapabilities([])
      setCfAccount(null)
    }
  }, [])

  const manifest = useMemo(
    () => catalog.find((c) => c.kind === kind) ?? null,
    [catalog, kind],
  )
  const capability = useMemo(
    () => capabilities.find((c) => c.kind === kind) ?? null,
    [capabilities, kind],
  )

  // The picker only exists for a node created before kinds were stored.
  const needsKind = storedKind === ''

  // A kind that only supports one action must not start on the other one:
  // durable_objects cannot be created through this API (import only), so the
  // form would otherwise show create fields and then submit an import.
  const canProvision = manifest?.supportsProvision ?? false
  const canImport = manifest?.supportsImport ?? false
  const activeMode: 'provision' | 'import' = canProvision && canImport
    ? mode
    : canImport ? 'import' : 'provision'

  const categories = useMemo(() => {
    const map = new Map<string, CloudflareCatalogItem[]>()
    for (const item of catalog) {
      const list = map.get(item.category) ?? []
      list.push(item)
      map.set(item.category, list)
    }
    return [...map.entries()]
  }, [catalog])

  async function runDiscover() {
    if (!kind) return
    setDiscovering(true)
    setError(null)
    try {
      const r = await api.discoverCloudflareResources(kind)
      setDiscovered(r.items ?? [])
    } catch (e) {
      setError(errMessage(e, `Could not list existing ${nounOf(manifest)} in your account`))
      setDiscovered([])
    } finally {
      setDiscovering(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!manifest) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (activeMode === 'provision') {
        const res = await api.provisionCloudflareResource(projectId, service.id, {
          kind: manifest.kind,
          config: fields,
        })
        onSaved(res.service as Service)
        setNotice(`Created ${nounOf(manifest)} "${res.resource?.displayName ?? 'ready'}" in your Cloudflare account.`)
      } else {
        const externalId = String(fields.externalId ?? '').trim()
        if (!externalId) {
          setError(`Pick or paste the ${nounOf(manifest)} to attach.`)
          setBusy(false)
          return
        }
        const res = await api.importCloudflareResource(projectId, service.id, {
          kind: manifest.kind,
          externalId,
          config: fields,
        })
        onSaved(res.service as Service)
        setNotice(`Attached ${nounOf(manifest)} "${res.resource?.displayName ?? externalId}".`)
      }
    } catch (err) {
      setError(errMessage(err, `Could not ${activeMode === 'provision' ? 'create' : 'attach'} this ${nounOf(manifest)}`))
    } finally {
      setBusy(false)
    }
  }

  async function handleDeprovision() {
    if (!existingResource) return
    if (!window.confirm(`Delete "${existingResource.displayName}" from your Cloudflare account?`)) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const r = await api.deprovisionCloudflareResource(projectId, service.id)
      setNotice(r.deprovisioned ? 'Deleted from Cloudflare.' : (r.reason ?? 'No remote action taken.'))
    } catch (err) {
      setError(errMessage(err, 'Could not delete this Cloudflare resource'))
    } finally {
      setBusy(false)
    }
  }

  if (loading && catalog.length === 0) {
    return (
      <div className="flex items-center gap-2 py-6 text-xs text-muted">
        <Spinner /> Loading Cloudflare service…
      </div>
    )
  }

  const noun = nounOf(manifest)
  const activeFields: CloudflareCatalogField[] = activeMode === 'provision'
    ? (manifest?.createFields ?? [])
    : (manifest?.importFields ?? [])

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-400">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-400">
          {notice}
        </div>
      )}

      {/* What this node is. Not a dropdown — the node's kind is fixed at
          creation, and its name/icon/links already depend on it. */}
      {manifest && (
        <div className="rounded-xl border border-line bg-sunken p-3.5">
          <div className="flex items-start gap-2.5">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg border border-line bg-surface text-ink">
              <CloudflareMark size={13} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[12.5px] font-semibold text-ink">{manifest.label}</span>
                <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase text-faint border border-line">
                  {manifest.category}
                </span>
              </div>
              <p className="mt-1 text-[11.5px] leading-relaxed text-muted">{manifest.description}</p>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px]">
            {manifest.requiredPermissions.length > 0 && (
              <span className="text-faint">
                token needs{' '}
                <span className="font-mono text-muted">{manifest.requiredPermissions.join(', ')}</span>
              </span>
            )}
            {manifest.docsUrl && (
              <a
                href={manifest.docsUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-muted underline underline-offset-2 hover:text-ink"
              >
                Cloudflare docs <ExternalIcon size={9} />
              </a>
            )}
          </div>

          {capability?.status === 'missing_permission' && (
            <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-500">
              This token cannot manage {manifest.label}. Add{' '}
              <span className="font-mono">{capability.requiredPermissions.join(', ')}</span> at
              Cloudflare Dashboard → API Tokens, then re-check below.
            </p>
          )}
          {capability?.status === 'unpinned_account' && (
            <p className="mt-2 rounded-lg border border-line-strong bg-surface px-2.5 py-2 text-[11px] leading-relaxed text-muted">
              This token reaches more than one account. Pick one below before creating anything, so
              the {noun} does not land somewhere unexpected.
            </p>
          )}
        </div>
      )}

      {needsKind && (
        <div className="space-y-1.5 rounded-xl border border-line bg-surface p-3.5">
          <label className="block text-[11.5px] font-medium text-muted">
            Which Cloudflare service is this node?
          </label>
          <select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value)
              setFields({})
              setDiscovered([])
            }}
            className={inputCls}
          >
            <option value="">— choose a service —</option>
            {categories.map(([cat, items]) => (
              <optgroup key={cat} label={cat.toUpperCase()}>
                {items.map((item) => (
                  <option key={item.kind} value={item.kind}>{item.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <p className="text-[11px] leading-relaxed text-faint">
            Set once. It becomes this node's name, icon and the variables it hands to whatever you
            wire it to.
          </p>
        </div>
      )}

      {existingResource && (
        <div className="space-y-2 rounded-xl border border-line bg-sunken p-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-ink">
              Attached: {existingResource.displayName}
            </span>
            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted border border-line">
              {existingResource.mode ?? 'active'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 text-[12px]">
            <span className="text-muted">Resource ID</span>
            <span className="truncate font-mono text-ink">{existingResource.externalId}</span>
          </div>
          {existingResource.endpoint && (
            <div className="flex items-center justify-between gap-3 text-[12px]">
              <span className="text-muted">Endpoint</span>
              <span className="max-w-[200px] truncate font-mono text-ink">{existingResource.endpoint}</span>
            </div>
          )}
          {manifest?.supportsDeprovision && (
            <div className="flex justify-end pt-1">
              <Button variant="danger" onClick={handleDeprovision} disabled={busy}>
                Delete from Cloudflare
              </Button>
            </div>
          )}
        </div>
      )}

      {cfConnected && cfAccount && !showConnect ? (
        <div className="flex items-center gap-2 rounded-lg border border-line bg-sunken px-3 py-2 text-[11.5px]">
          <span className="size-2 shrink-0 rounded-[2px] bg-nominal" />
          <span className="truncate text-ink">{cfAccount.name}</span>
          <span className="truncate font-mono text-[10.5px] text-faint">{cfAccount.id}</span>
          <button
            type="button"
            onClick={() => setShowConnect(true)}
            className="ml-auto shrink-0 text-muted underline underline-offset-2 hover:text-ink"
          >
            Change
          </button>
        </div>
      ) : (
        <>
          {cfConnected && (
            <button
              type="button"
              onClick={() => setShowConnect(false)}
              className="text-[11px] text-muted underline underline-offset-2 hover:text-ink"
            >
              Done
            </button>
          )}
          <CloudflareConnect purpose="resources" onConnectedChange={handleConnectedChange} />
        </>
      )}
      {/* Only the actions this service actually supports: Workers AI has no
          remote object to import, TURN cannot be created without a key, etc. */}
      {manifest && (manifest.supportsProvision || manifest.supportsImport) && cfConnected && (
        <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
          {manifest.supportsProvision && manifest.supportsImport && (
            <div className="flex gap-1.5 rounded-lg bg-sunken p-1 border border-line">
              <button
                type="button"
                onClick={() => { setMode('provision'); setFields({}) }}
                className={`flex-1 rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
                  mode === 'provision' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                Create new {noun}
              </button>
              <button
                type="button"
                onClick={() => { setMode('import'); setFields({}) }}
                className={`flex-1 rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
                  mode === 'import' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                Attach existing
              </button>
            </div>
          )}

          {activeMode === 'import' && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-muted">
                  List the {pluralOf(noun)} already in your Cloudflare account
                </span>
                <Button type="button" variant="ghost" onClick={runDiscover} disabled={discovering}>
                  {discovering ? <><Spinner /> Scanning…</> : 'Scan account'}
                </Button>
              </div>
              {discovered.length > 0 && (
                <select
                  value={String(fields.externalId ?? '')}
                  onChange={(e) => setFields((f) => ({ ...f, externalId: e.target.value }))}
                  className={inputCls}
                >
                  <option value="">Select a {noun}…</option>
                  {discovered.map((d) => (
                    <option key={d.id} value={d.id}>{d.name} ({d.id})</option>
                  ))}
                </select>
              )}
              {discovered.length === 0 && (
                <p className="text-[11px] leading-relaxed text-faint">
                  Nothing listed yet — scan, or paste the ID below.
                </p>
              )}
            </div>
          )}

          {activeFields.map((field) => (
            <div key={field.name}>
              {field.type !== 'boolean' && (
                <label className="mb-1 block text-[11.5px] font-medium text-muted">
                  {field.label} {field.required && <span className="text-red-500">*</span>}
                </label>
              )}
              {field.type === 'select' ? (
                <select
                  value={String(fields[field.name] ?? '')}
                  onChange={(e) => setFields((f) => ({ ...f, [field.name]: e.target.value }))}
                  required={field.required}
                  className={inputCls}
                >
                  {(field.options ?? []).map((opt) => (
                    <option key={opt} value={opt}>{opt || 'Default'}</option>
                  ))}
                </select>
              ) : field.type === 'boolean' ? (
                <label className="flex items-center gap-2 text-[12px] text-muted">
                  <input
                    type="checkbox"
                    checked={Boolean(fields[field.name])}
                    onChange={(e) => setFields((f) => ({ ...f, [field.name]: e.target.checked }))}
                  />
                  {field.label}
                </label>
              ) : field.type === 'json' ? (
                <textarea
                  rows={3}
                  value={String(fields[field.name] ?? '')}
                  onChange={(e) => setFields((f) => ({ ...f, [field.name]: e.target.value }))}
                  placeholder={field.placeholder}
                  className={`${inputCls} font-mono text-[11.5px]`}
                />
              ) : (
                <input
                  type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}
                  value={String(fields[field.name] ?? '')}
                  onChange={(e) => setFields((f) => ({ ...f, [field.name]: e.target.value }))}
                  placeholder={field.placeholder}
                  required={field.required}
                  className={inputCls}
                />
              )}
            </div>
          ))}

          {manifest.envOutputs.length > 0 && (
            <div className="rounded-lg border border-line bg-sunken p-2.5">
              <p className="mb-1 text-[11px] font-medium text-muted">
                Variables injected when you wire this node to a service:
              </p>
              <div className="flex flex-wrap gap-1">
                {manifest.envOutputs.map((o) => (
                  <span
                    key={o.key}
                    title={o.description}
                    className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-ink"
                  >
                    {o.key}
                  </span>
                ))}
              </div>
            </div>
          )}

          <Button type="submit" disabled={busy || !cfConnected}>
            {busy
              ? <><Spinner /> Working…</>
              : activeMode === 'provision'
                ? `Create ${noun}`
                : `Attach ${noun}`}
          </Button>
        </form>
      )}

      {manifest && !manifest.supportsProvision && !manifest.supportsImport && (
        <p className="rounded-xl border border-dashed border-line bg-sunken px-3 py-4 text-[11.5px] leading-relaxed text-muted">
          {manifest.label} has nothing to create or attach — the node simply carries the variables
          below into whatever you wire it to.
        </p>
      )}
    </div>
  )
}

/** "bucket", "namespace", "DNS record" — Cloudflare's word, falling back to a generic one. */
function nounOf(manifest: CloudflareCatalogItem | null): string {
  return manifest?.resourceNoun || 'resource'
}

/**
 * Just enough English for the copy: "index" is not "indexs" and "video
 * library" is not "video librarys". Only two nouns need anything but +s.
 */
const IRREGULAR_PLURALS: Record<string, string> = {
  index: 'indexes',
}

function pluralOf(noun: string): string {
  const irregular = IRREGULAR_PLURALS[noun]
  if (irregular) return irregular
  if (/[^aeiou]y$/i.test(noun)) return `${noun.slice(0, -1)}ies`
  return `${noun}s`
}
