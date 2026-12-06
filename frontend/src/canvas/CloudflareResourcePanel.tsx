import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type {
  CloudflareCapability,
  CloudflareCatalogItem,
  Service,
} from '../lib/types'
import { errMessage } from '../lib/types'
import { inputCls } from '../lib/meta'
import { Button, Notice, Row, Spinner } from '../components/ui'
import CloudflareConnect from './CloudflareConnect'

type DiscoveredItem = { id: string; name: string; meta?: Record<string, unknown> }

export default function CloudflareResourcePanel({
  projectId,
  service,
  onSaved,
}: {
  projectId: string
  service: Service
  onSaved: (s: Service) => void
}) {
  const [catalog, setCatalog] = useState<CloudflareCatalogItem[]>([])
  const [capabilities, setCapabilities] = useState<CloudflareCapability[]>([])
  const [cfConnected, setCfConnected] = useState<boolean>(false)
  const [loading, setLoading] = useState(true)
  const [selectedKind, setSelectedKind] = useState<string>(
    String((service.serviceConfig as Record<string, unknown> | undefined)?.resourceKind ?? 'r2'),
  )
  const [mode, setMode] = useState<'provision' | 'import'>('provision')
  const [fields, setFields] = useState<Record<string, unknown>>({})
  const [discovered, setDiscovered] = useState<DiscoveredItem[]>([])
  const [discovering, setDiscovering] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const existingResource = (
    service.serviceConfig as {
      cloudflareResource?: {
        kind: string
        externalId: string
        displayName: string
        endpoint?: string | null
        mode?: string
        hasSecrets?: boolean
      }
    } | undefined
  )?.cloudflareResource

  const loadCatalogAndCaps = useCallback(async () => {
    setLoading(true)
    try {
      const cat = await api.cloudflareCatalog()
      setCatalog(cat.catalog ?? [])
      try {
        const caps = await api.cloudflareCapabilities()
        setCapabilities(caps.capabilities ?? [])
        setCfConnected(true)
      } catch {
        setCfConnected(false)
        setCapabilities([])
      }
    } catch (e) {
      setError(errMessage(e, 'Could not load Cloudflare service catalog'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void loadCatalogAndCaps() }, [loadCatalogAndCaps])

  const selectedManifest = useMemo(
    () => catalog.find((c) => c.kind === selectedKind) ?? null,
    [catalog, selectedKind],
  )

  const capability = useMemo(
    () => capabilities.find((c) => c.kind === selectedKind) ?? null,
    [capabilities, selectedKind],
  )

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
    if (!selectedKind) return
    setDiscovering(true)
    setError(null)
    try {
      const r = await api.discoverCloudflareResources(selectedKind)
      setDiscovered(r.items ?? [])
    } catch (e) {
      setError(errMessage(e, `Could not list existing ${selectedKind} resources`))
      setDiscovered([])
    } finally {
      setDiscovering(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedManifest) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (mode === 'provision') {
        const res = await api.provisionCloudflareResource(projectId, service.id, {
          kind: selectedManifest.kind,
          config: fields,
        })
        onSaved(res.service as Service)
        setNotice(`Provisioned ${selectedManifest.label} (${res.resource?.displayName ?? 'ready'}).`)
      } else {
        const externalId = String(fields.externalId ?? '').trim()
        if (!externalId) {
          setError('Resource ID / Name is required to import.')
          setBusy(false)
          return
        }
        const res = await api.importCloudflareResource(projectId, service.id, {
          kind: selectedManifest.kind,
          externalId,
          config: fields,
        })
        onSaved(res.service as Service)
        setNotice(`Imported ${selectedManifest.label} (${res.resource?.displayName ?? externalId}).`)
      }
    } catch (err) {
      setError(errMessage(err, 'Cloudflare resource operation failed'))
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
      setError(errMessage(err, 'Could not delete Cloudflare resource'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center gap-2 py-6 text-xs text-muted">
        <Spinner /> Loading Cloudflare services…
      </div>
    )
  }

  const activeFields = mode === 'provision'
    ? (selectedManifest?.createFields ?? [])
    : (selectedManifest?.importFields ?? [])

  return (
    <div className="space-y-4">
      <CloudflareConnect onConnectedChange={() => void loadCatalogAndCaps()} />

      {error && <Notice tone="danger">{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}

      {existingResource && (
        <div className="rounded-xl border border-line bg-sunken p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[12.5px] font-semibold text-ink">
              Attached: {existingResource.displayName}
            </span>
            <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase text-muted border border-line">
              {existingResource.kind} · {existingResource.mode ?? 'active'}
            </span>
          </div>
          <Row label="Resource ID" value={existingResource.externalId} />
          {existingResource.endpoint && <Row label="Endpoint" value={existingResource.endpoint} />}
          <div className="pt-1 flex justify-end">
            <Button variant="danger" onClick={handleDeprovision} disabled={busy}>
              Deprovision from Cloudflare
            </Button>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-line bg-surface p-3.5">
        <div>
          <label className="block text-[11.5px] font-medium text-muted mb-1">
            Cloudflare Service
          </label>
          <select
            value={selectedKind}
            onChange={(e) => {
              setSelectedKind(e.target.value)
              setFields({})
              setDiscovered([])
            }}
            className={inputCls}
          >
            {categories.map(([cat, items]) => (
              <optgroup key={cat} label={cat.toUpperCase()}>
                {items.map((item) => (
                  <option key={item.kind} value={item.kind}>
                    {item.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {selectedManifest && (
            <p className="mt-1 text-[11.5px] text-muted">{selectedManifest.description}</p>
          )}
        </div>

        {cfConnected && capability?.status === 'missing_permission' && (
          <Notice tone="danger">
            Your Cloudflare token lacks permission(s):{' '}
            <span className="font-mono">{capability.requiredPermissions.join(', ')}</span>.
            Update your token at Cloudflare Dashboard → API Tokens.
          </Notice>
        )}

        {selectedManifest && (
          <div className="flex gap-1.5 rounded-lg bg-sunken p-1 border border-line">
            {selectedManifest.supportsProvision && (
              <button
                type="button"
                onClick={() => setMode('provision')}
                className={`flex-1 rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
                  mode === 'provision' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                Provision New
              </button>
            )}
            {selectedManifest.supportsImport && (
              <button
                type="button"
                onClick={() => setMode('import')}
                className={`flex-1 rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
                  mode === 'import' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                }`}
              >
                Import Existing
              </button>
            )}
          </div>
        )}

        {mode === 'import' && cfConnected && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-muted">Discover from your Cloudflare account</span>
              <Button type="button" variant="secondary" onClick={runDiscover} disabled={discovering}>
                {discovering ? <><Spinner /> Scanning…</> : 'Scan Account'}
              </Button>
            </div>
            {discovered.length > 0 && (
              <select
                value={String(fields.externalId ?? '')}
                onChange={(e) => setFields((f) => ({ ...f, externalId: e.target.value }))}
                className={inputCls}
              >
                <option value="">Select discovered resource…</option>
                {discovered.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.id})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {activeFields.map((field) => (
          <div key={field.name}>
            <label className="block text-[11.5px] font-medium text-muted mb-1">
              {field.label} {field.required && <span className="text-red-500">*</span>}
            </label>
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
              <input
                type="checkbox"
                checked={Boolean(fields[field.name])}
                onChange={(e) => setFields((f) => ({ ...f, [field.name]: e.target.checked }))}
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

        {selectedManifest && selectedManifest.envOutputs.length > 0 && (
          <div className="rounded-lg bg-sunken p-2.5 border border-line">
            <p className="text-[11px] font-medium text-muted mb-1">
              Env vars injected when linked to a service:
            </p>
            <div className="flex flex-wrap gap-1">
              {selectedManifest.envOutputs.map((o) => (
                <span key={o.key} className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10.5px] text-ink border border-line">
                  {o.key}
                </span>
              ))}
            </div>
          </div>
        )}

        <Button type="submit" disabled={busy || !cfConnected}>
          {busy ? <><Spinner /> Working…</> : mode === 'provision' ? 'Provision Resource' : 'Import Resource'}
        </Button>
      </form>
    </div>
  )
}
