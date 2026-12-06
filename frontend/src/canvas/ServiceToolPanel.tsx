import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../api'
import type { CloudflareCatalogItem, DeployTarget, DeployTargetOption, ServiceType } from '../lib/types'
import { TYPE_META, inputCls } from '../lib/meta'
import {
  AzureMark,
  BackendIcon,
  BucketIcon,
  CacheIcon,
  CloseIcon,
  CloudflareMark,
  DatabaseIcon,
  DockerMark,
  EmailIcon,
  FrontendIcon,
  GripIcon,
  PlusIcon,
  RailwayMark,
  RenderMark,
  TYPE_ICON,
  VercelMark,
  WorkerIcon,
} from '../components/icons'
import { Spinner } from '../components/ui'
import { SERVICE_PRESETS, type PresetIconKey, type ServicePreset } from './presets'

export const DRAG_NODE_MIME = 'application/x-shipyard-node'

export type DragNodePayload = {
  serviceType: ServiceType
  deployTarget: DeployTarget | null
  presetId: string
  customName: string
}

export function TargetGlyph({ target }: { target: string }) {
  switch (target) {
    case 'vercel':
      return <VercelMark size={13} />
    case 'cloudflare':
      return <CloudflareMark size={14} />
    case 'render':
      return <RenderMark size={13} />
    case 'railway':
      return <RailwayMark size={13} />
    case 'azure':
      return <AzureMark size={13} />
    default:
      return <DockerMark size={14} />
  }
}

export function PresetGlyph({ iconKey }: { iconKey: PresetIconKey }) {
  switch (iconKey) {
    case 'vercel':
      return <VercelMark size={13} />
    case 'cloudflare':
      return <CloudflareMark size={14} />
    case 'render':
      return <RenderMark size={13} />
    case 'railway':
      return <RailwayMark size={13} />
    case 'azure':
      return <AzureMark size={13} />
    case 'docker':
      return <DockerMark size={14} />
    case 'storage':
      return <BucketIcon size={14} />
    case 'cache':
      return <CacheIcon size={14} />
    case 'email':
      return <EmailIcon size={14} />
    case 'worker':
      return <WorkerIcon size={14} />
    case 'backend':
      return <BackendIcon size={14} />
    case 'database':
      return <DatabaseIcon size={14} />
    default:
      return <FrontendIcon size={14} />
  }
}

export default function ServiceToolPanel({
  type,
  canDragToCanvas,
  busy,
  suggestName,
  onClose,
  onSpawn,
}: {
  type: ServiceType
  canDragToCanvas: boolean
  busy: boolean
  suggestName: (base: string) => string
  onClose: () => void
  onSpawn: (payload: DragNodePayload) => void
}) {
  const [targetsByType, setTargetsByType] = useState<Record<string, DeployTargetOption[]> | null>(null)
  const [loadingTargets, setLoadingTargets] = useState(false)
  const [cfCatalog, setCfCatalog] = useState<CloudflareCatalogItem[] | null>(null)
  const [clickedTarget, setClickedTarget] = useState<DeployTarget | null>(null)
  const [selectedPresetId, setSelectedPresetId] = useState<string>(SERVICE_PRESETS[type][0]?.id ?? '')
  const [customName, setCustomName] = useState('')

  const loadTargets = useCallback(async () => {
    setLoadingTargets(true)
    try {
      const r = await api.deployTargets()
      setTargetsByType((r.byServiceType ?? {}) as Record<string, DeployTargetOption[]>)
    } catch {
      setTargetsByType({})
    } finally {
      setLoadingTargets(false)
    }
  }, [])

  useEffect(() => {
    if (!targetsByType) void loadTargets()
  }, [targetsByType, loadTargets])

  useEffect(() => {
    if (type !== 'resource' || cfCatalog !== null) return
    void api.cloudflareCatalog()
      .then((r) => setCfCatalog((r.catalog ?? []) as CloudflareCatalogItem[]))
      .catch(() => setCfCatalog([]))
  }, [type, cfCatalog])

  // Reset per-tool selection cleanly when switching between Frontend / Backend / Database
  useEffect(() => {
    const firstPreset = SERVICE_PRESETS[type][0]
    setSelectedPresetId(firstPreset?.id ?? '')
    setCustomName('')
    setClickedTarget(null)
  }, [type])

  const targetOptions = useMemo(() => targetsByType?.[type] ?? [], [targetsByType, type])

  const effectiveTarget = useMemo(() => {
    if (clickedTarget) return clickedTarget
    if (targetOptions.length === 0) return null
    const usableConnected = targetOptions.find((t) => t.usable && t.connected === true)
    if (usableConnected) return usableConnected.deployTarget
    const def = targetOptions.find((t) => t.isDefault)
    return def?.deployTarget ?? targetOptions[0]?.deployTarget ?? null
  }, [clickedTarget, targetOptions])

  // Connection status appears only after the user explicitly clicks a target tile
  const inspectedTarget = useMemo(
    () => (clickedTarget ? targetOptions.find((t) => t.deployTarget === clickedTarget) ?? null : null),
    [targetOptions, clickedTarget],
  )

  const presets = useMemo(() => {
    if (type === 'resource' && cfCatalog && cfCatalog.length > 0) {
      return cfCatalog.map((item): ServicePreset => ({
        id: `cf-${item.kind}`,
        serviceType: 'resource',
        label: item.label,
        providerLabel: 'Cloudflare',
        category: item.category,
        iconKey: 'cloudflare',
        defaultName: item.kind.replace(/_/g, '-'),
        keywords: [item.kind, item.label.toLowerCase(), item.category],
        configPatch: { resourceProvider: 'cloudflare', resourceKind: item.kind },
      }))
    }
    return SERVICE_PRESETS[type]
  }, [type, cfCatalog])
  const activePreset = useMemo(
    () => presets.find((p) => p.id === selectedPresetId) ?? presets[0],
    [presets, selectedPresetId],
  )

  const meta = TYPE_META[type]
  const Icon = TYPE_ICON[type]
  const placeholderName = suggestName(activePreset?.defaultName ?? type)

  function spawnWithPreset(preset: ServicePreset) {
    if (busy) return
    const targetToUse = type === 'database' || type === 'resource' ? null : (clickedTarget ?? preset.preferredTarget ?? effectiveTarget)
    onSpawn({
      serviceType: type,
      deployTarget: targetToUse,
      presetId: preset.id,
      customName: customName.trim(),
    })
  }

  function handleDragStart(e: React.DragEvent, preset: ServicePreset) {
    if (!canDragToCanvas) return
    const payload: DragNodePayload = {
      serviceType: type,
      deployTarget: type === 'database' || type === 'resource' ? null : (clickedTarget ?? preset.preferredTarget ?? effectiveTarget),
      presetId: preset.id,
      customName: customName.trim(),
    }
    e.dataTransfer.setData(DRAG_NODE_MIME, JSON.stringify(payload))
    e.dataTransfer.effectAllowed = 'copy'
  }

  return (
    <aside
      aria-label={`${meta.label} tool panel`}
      className="animate-pop absolute left-4 top-4 z-20 flex max-h-[calc(100%-6.5rem)] w-[256px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_22px_54px_-24px_rgba(28,25,23,0.48)]"
    >
      {/* Compact Header — Icon + Title + Close */}
      <header className="flex items-center gap-2 border-b border-line px-3 py-2.5">
        <span className="grid size-6 shrink-0 place-items-center rounded-md border border-line bg-sunken text-accent">
          <Icon size={14} />
        </span>
        <h2 className="font-display min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
          {meta.label}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close tool panel"
          className="grid size-6 shrink-0 place-items-center rounded-md text-faint transition hover:bg-raised hover:text-ink"
        >
          <CloseIcon size={13} />
        </button>
      </header>

      {/* Scrollable Compact Grids */}
      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-3 py-3">
        {meta.deployable && (
          <section>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted">Provider</span>
              {loadingTargets ? (
                <Spinner className="text-faint" />
              ) : inspectedTarget ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-muted whitespace-nowrap">
                  <span
                    className={`size-1.5 shrink-0 rounded-[2px] ${
                      inspectedTarget.connected === true || (!inspectedTarget.requiresConnection && inspectedTarget.usable)
                        ? 'bg-nominal'
                        : 'bg-amber'
                    }`}
                  />
                  {inspectedTarget.connected === true
                    ? 'Connected'
                    : !inspectedTarget.requiresConnection && inspectedTarget.usable
                      ? 'Local ready'
                      : 'Needs setup'}
                </span>
              ) : null}
            </div>

            <div className="grid max-h-[124px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
              {targetOptions.map((opt) => {
                const active = effectiveTarget === opt.deployTarget
                return (
                  <button
                    key={opt.deployTarget}
                    type="button"
                    onClick={() => setClickedTarget(opt.deployTarget)}
                    title={opt.label}
                    className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-left transition duration-150 ${
                      active
                        ? 'border-accent bg-accent/12 text-ink'
                        : 'border-line bg-sunken/70 text-muted hover:border-line-strong hover:bg-raised hover:text-ink'
                    }`}
                  >
                    <span
                      className={`grid size-5 shrink-0 place-items-center rounded-md ${
                        active ? 'text-accent' : 'text-muted'
                      }`}
                    >
                      <TargetGlyph target={opt.deployTarget} />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12px] font-medium whitespace-nowrap">
                      {opt.label}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        <section>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-muted">
              {type === 'database' || type === 'resource' ? 'Services' : 'Presets'}
            </span>
            <span className="font-mono text-[10px] text-faint">
              {canDragToCanvas ? 'click · drag' : 'click'}
            </span>
          </div>

          <div className="grid max-h-[208px] grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
            {presets.map((preset) => {
              const selected = activePreset?.id === preset.id
              return (
                <button
                  key={preset.id}
                  type="button"
                  draggable={canDragToCanvas && !busy}
                  onDragStart={(e) => handleDragStart(e, preset)}
                  onMouseEnter={() => setSelectedPresetId(preset.id)}
                  onClick={() => {
                    setSelectedPresetId(preset.id)
                    spawnWithPreset(preset)
                  }}
                  disabled={busy}
                  title={preset.label}
                  className={`group flex items-center gap-2 rounded-xl border px-2 py-2 text-left transition duration-150 disabled:opacity-50 ${
                    canDragToCanvas ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                  } ${
                    selected
                      ? 'border-accent/65 bg-raised text-ink'
                      : 'border-line bg-sunken/70 text-ink hover:border-accent/60 hover:bg-raised'
                  }`}
                >
                  <span className="grid size-5 shrink-0 place-items-center rounded-md text-muted transition group-hover:text-accent">
                    <PresetGlyph iconKey={preset.iconKey} />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] font-medium whitespace-nowrap">
                    {preset.label}
                  </span>
                  {canDragToCanvas && (
                    <GripIcon
                      size={10}
                      className="shrink-0 text-faint opacity-0 transition group-hover:opacity-75"
                    />
                  )}
                </button>
              )
            })}
          </div>
        </section>
      </div>

      {/* Compact Name + Drop Footer */}
      <footer className="border-t border-line bg-sunken/45 px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && activePreset) {
                e.preventDefault()
                spawnWithPreset(activePreset)
              }
            }}
            placeholder={placeholderName}
            aria-label="Service name"
            className={`${inputCls} min-w-0 flex-1 py-1.5 font-mono text-[12px]`}
          />
          <button
            type="button"
            disabled={busy || !activePreset}
            onClick={() => activePreset && spawnWithPreset(activePreset)}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-[12px] font-medium text-accent-fg whitespace-nowrap transition hover:bg-accent-hover disabled:opacity-45"
          >
            {busy ? <Spinner /> : <PlusIcon size={13} />}
            Add
          </button>
        </div>
      </footer>
    </aside>
  )
}
