import type { ReactNode } from 'react'
import type { ServiceType } from '../lib/types'
import {
  BackendIcon,
  CloudflareMark,
  DatabaseIcon,
  FrontendIcon,
  HandIcon,
  LockIcon,
  PointerIcon,
  UnlockIcon,
  WireArrowIcon,
} from '../components/icons'
import { Spinner } from '../components/ui'

export type StudioTool = 'select' | 'pan' | 'frontend' | 'backend' | 'database' | 'resource' | 'wire'
export type ViewMode = '2d' | '3d'

type Props = {
  activeTool: StudioTool
  viewMode: ViewMode
  locked: boolean
  adding: ServiceType | null
  wireSourceName: string | null
  serviceCount: number
  onSelectTool: (tool: StudioTool) => void
  onToggleLock: () => void
  onChangeViewMode: (mode: ViewMode) => void
}

function ToolButton({
  label,
  shortcut,
  active,
  busy,
  onClick,
  children,
}: {
  label: string
  shortcut: string
  active?: boolean
  busy?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${label} (${shortcut})`}
      aria-label={`${label} (${shortcut})`}
      aria-pressed={active}
      className={`group relative grid size-10 shrink-0 place-items-center rounded-xl transition duration-150 ${
        active
          ? 'bg-accent text-accent-fg shadow-xs'
          : 'text-muted hover:bg-raised hover:text-ink'
      }`}
    >
      {busy ? <Spinner /> : children}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-1 right-1.5 font-mono text-[9px] font-medium leading-none ${
          active ? 'text-accent-fg/80' : 'text-faint group-hover:text-muted'
        }`}
      >
        {shortcut}
      </span>
    </button>
  )
}

export default function CanvasStudioDock({
  activeTool,
  viewMode,
  locked,
  adding,
  wireSourceName,
  serviceCount,
  onSelectTool,
  onToggleLock,
  onChangeViewMode,
}: Props) {
  const isCreationTool = activeTool === 'frontend' || activeTool === 'backend' || activeTool === 'database' || activeTool === 'resource'

  return (
    <div className="pointer-events-none absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-2 px-3">
      {/* Main Excalidraw-style floating dock — solid bg-surface so 3D WebGL never hits compositing artifacts */}
      <div
        role="toolbar"
        aria-label="Canvas studio tools"
        className="pointer-events-auto flex items-center gap-1 rounded-2xl border border-line bg-surface p-1.5 shadow-[0_18px_46px_-22px_rgba(28,25,23,0.48)]"
      >
        {/* Canvas lock */}
        <button
          type="button"
          onClick={onToggleLock}
          title={locked ? 'Unlock canvas (L)' : 'Lock canvas positions (L)'}
          aria-label={locked ? 'Unlock canvas (L)' : 'Lock canvas positions (L)'}
          aria-pressed={locked}
          className={`group relative grid size-10 shrink-0 place-items-center rounded-xl transition duration-150 ${
            locked
              ? 'bg-accent/14 text-accent'
              : 'text-muted hover:bg-raised hover:text-ink'
          }`}
        >
          {locked ? <LockIcon size={16} /> : <UnlockIcon size={16} />}
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute bottom-1 right-1.5 font-mono text-[9px] font-medium leading-none ${
              locked ? 'text-accent' : 'text-faint group-hover:text-muted'
            }`}
          >
            L
          </span>
        </button>

        <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line" />

        {/* Navigation tools */}
        <ToolButton
          label="Hand / Pan"
          shortcut="H"
          active={activeTool === 'pan'}
          onClick={() => onSelectTool('pan')}
        >
          <HandIcon size={17} />
        </ToolButton>

        <ToolButton
          label="Select"
          shortcut="V"
          active={activeTool === 'select'}
          onClick={() => onSelectTool('select')}
        >
          <PointerIcon size={17} />
        </ToolButton>

        <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line" />

        {/* Service shape tools (open contextual left panel) */}
        <ToolButton
          label="Frontend service"
          shortcut="F"
          active={activeTool === 'frontend'}
          busy={adding === 'frontend'}
          onClick={() => onSelectTool('frontend')}
        >
          <FrontendIcon size={18} />
        </ToolButton>

        <ToolButton
          label="Backend service"
          shortcut="B"
          active={activeTool === 'backend'}
          busy={adding === 'backend'}
          onClick={() => onSelectTool('backend')}
        >
          <BackendIcon size={18} />
        </ToolButton>

        <ToolButton
          label="Database node"
          shortcut="D"
          active={activeTool === 'database'}
          busy={adding === 'database'}
          onClick={() => onSelectTool('database')}
        >
          <DatabaseIcon size={18} />
        </ToolButton>

        <ToolButton
          label="Cloudflare Resource"
          shortcut="C"
          active={activeTool === 'resource'}
          busy={adding === 'resource'}
          onClick={() => onSelectTool('resource')}
        >
          <CloudflareMark size={18} />
        </ToolButton>

        <ToolButton
          label="Wire connection"
          shortcut="W"
          active={activeTool === 'wire'}
          onClick={() => onSelectTool('wire')}
        >
          <WireArrowIcon size={17} />
        </ToolButton>

        <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-line" />

        {/* 2D / 3D Switch */}
        <div className="inline-flex shrink-0 items-center rounded-xl bg-sunken p-0.5">
          <button
            type="button"
            onClick={() => onChangeViewMode('2d')}
            className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition ${
              viewMode === '2d'
                ? 'bg-accent text-accent-fg shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            2D
          </button>
          <button
            type="button"
            onClick={() => onChangeViewMode('3d')}
            className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition ${
              viewMode === '3d'
                ? 'bg-accent text-accent-fg shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            3D
          </button>
        </div>

        <span className="hidden px-2 font-mono text-[11px] tabular-nums text-faint whitespace-nowrap sm:inline">
          {serviceCount}
        </span>
      </div>

      {/* Quiet Excalidraw-style micro hint beneath the dock */}
      <div className="hidden items-center gap-1.5 text-[11px] text-faint whitespace-nowrap md:flex">
        {activeTool === 'wire' ? (
          wireSourceName ? (
            <span>
              Wiring from <strong className="font-medium text-ink">{wireSourceName}</strong> — click target node or press{' '}
              <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">Esc</kbd>
            </span>
          ) : (
            <span>
              Click a source node, then a target node to inject credentials or URLs
            </span>
          )
        ) : isCreationTool ? (
          <span>
            Click a preset on the left to add, or drag onto the canvas ·{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">Esc</kbd>{' '}
            to close
          </span>
        ) : locked ? (
          <span>
            Canvas locked — press{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">L</kbd>{' '}
            to unlock node dragging
          </span>
        ) : viewMode === '3d' ? (
          <span>
            Drag to orbit · Scroll to zoom · Press{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">F</kbd>{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">B</kbd>{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">D</kbd>{' '}
            to add services
          </span>
        ) : (
          <span>
            Hold{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">Space</kbd>{' '}
            to pan ·{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">/</kbd>{' '}
            to search ·{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">F</kbd>{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">B</kbd>{' '}
            <kbd className="rounded border border-line bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">D</kbd>{' '}
            to open palettes
          </span>
        )}
      </div>
    </div>
  )
}
