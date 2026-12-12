import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Background, BackgroundVariant, Controls, MiniMap, ReactFlow, ReactFlowProvider,
  addEdge, useEdgesState, useNodesState, useReactFlow,
  type Connection as FlowConnection, type Edge, type NodeChange, type NodeTypes,
} from '@xyflow/react'
import { api } from '../api'
import {
  errCode, errMessage,
  type DatabaseProvider, type Deployment, type Project, type Service,
  type ServiceType, type User,
} from '../lib/types'
import { TopBar } from '../components/TopBar'
import { Button, Spinner } from '../components/ui'
import { TYPE_META } from '../lib/meta'
import ServiceNode, { type ServiceFlowNode } from '../canvas/ServiceNode'
import ServicePanel from '../canvas/ServicePanel'
import CanvasStudioDock, { type StudioTool, type ViewMode } from '../canvas/CanvasStudioDock'
import ServiceToolPanel, { DRAG_NODE_MIME, type DragNodePayload } from '../canvas/ServiceToolPanel'
import AgentDock from '../canvas/AgentDock'
import CanvasCommandSearch from '../canvas/CanvasCommandSearch'
import { SERVICE_PRESETS, buildPresetServiceConfig } from '../canvas/presets'
import LinkDatabaseDialog from '../canvas/LinkDatabaseDialog'
import { classifyEdge, type PendingLink } from '../lib/links'

const Topology3DView = lazy(() => import('../canvas/Topology3DView'))

const nodeTypes: NodeTypes = { service: ServiceNode }

const DEFAULT_NAME: Record<ServiceType, string> = {
  frontend: 'web',
  backend: 'api',
  database: 'db',
  resource: 'cf-resource',
}

function fallbackPosition(index: number) {
  return { x: 120 + (index % 4) * 190, y: 110 + Math.floor(index / 4) * 170 }
}

function toFlowNode(service: Service, index: number, latest: Deployment | null): ServiceFlowNode {
  const canvas = service.serviceConfig?.canvas
  return {
    id: service.id,
    type: 'service',
    position: canvas && Number.isFinite(canvas.x) ? { x: canvas.x, y: canvas.y } : fallbackPosition(index),
    data: { service, latest },
    deletable: false,
  }
}

function toEdges(services: Service[]): Edge[] {
  const ids = new Set(services.map((s) => s.id))
  const edges: Edge[] = []
  for (const s of services) {
    for (const from of s.serviceConfig?.canvas?.dependsOn ?? []) {
      if (!ids.has(from)) continue
      edges.push({ id: `${from}->${s.id}`, source: from, target: s.id, type: 'smoothstep' })
    }
  }
  return edges
}

function Canvas({ user, onLogout }: { user: User; onLogout: () => void }) {
  const { projectId = '' } = useParams()
  const { screenToFlowPosition, fitView } = useReactFlow()
  const wrapper = useRef<HTMLDivElement>(null)

  const [viewMode, setViewMode] = useState<ViewMode>('2d')
  const [activeTool, setActiveTool] = useState<StudioTool>('select')
  const [canvasLocked, setCanvasLocked] = useState(false)
  const [spacePan, setSpacePan] = useState(false)
  const [wireSourceId, setWireSourceId] = useState<string | null>(null)
  const [dropPreview, setDropPreview] = useState<{ x: number; y: number } | null>(null)

  const [project, setProject] = useState<Project | null>(null)
  const [services, setServices] = useState<Service[]>([])
  const [latest, setLatest] = useState<Record<string, Deployment | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [adding, setAdding] = useState<ServiceType | null>(null)

  const [pendingLink, setPendingLink] = useState<PendingLink | null>(null)
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)
  const [dbProviders, setDbProviders] = useState<DatabaseProvider[]>([])

  const [nodes, setNodes, onNodesChange] = useNodesState<ServiceFlowNode>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])

  /* ------------------------------------------------------------------ load */

  // Callable, not just an effect: the agent writes to the same API, so after an
  // approved plan the only trustworthy view of the graph is a re-read from the
  // server. Patching local state from the plan would let the canvas claim
  // something the API never stored.
  const reload = useCallback(async () => {
    const [p, s] = await Promise.all([api.project(projectId), api.services(projectId)])
    const list = (s.services ?? []) as Service[]
    setProject(p.project as Project)
    setServices(list)
    setNodes(list.map((svc, i) => toFlowNode(svc, i, null)))
    setEdges(toEdges(list))
  }, [projectId, setNodes, setEdges])

  useEffect(() => {
    let alive = true
    // Initial fetch on mount: this effect exists to synchronise with the server,
    // there is no render-time value to derive the project from.
    // oxlint-disable-next-line react/set-state-in-effect
    reload()
      .catch((e) => { if (alive) setError(errMessage(e, 'Could not load this project')) })
      .finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [reload])

  useEffect(() => {
    let alive = true
    api.databaseProviders()
      .then((r) => { if (alive) setDbProviders((r.providers ?? []) as DatabaseProvider[]) })
      .catch(() => { /* dialog falls back to empty default */ })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const deployable = services.filter((s) => TYPE_META[s.serviceType].deployable)
    if (deployable.length === 0) return
    let alive = true
    Promise.all(
      deployable.map((s) =>
        api.deployments(projectId, s.id)
          .then((r) => [s.id, (r.deployments ?? [])[0] ?? null] as const)
          .catch(() => [s.id, null] as const),
      ),
    ).then((pairs) => { if (alive) setLatest(Object.fromEntries(pairs)) })
    return () => { alive = false }
  }, [projectId, services])

  useEffect(() => {
    setNodes((current) =>
      current.map((n) => {
        const svc = services.find((s) => s.id === n.id)
        return svc
          ? { ...n, data: { service: svc, latest: latest[svc.id] ?? null, isWireSource: wireSourceId === svc.id } }
          : n
      }),
    )
  }, [services, latest, wireSourceId, setNodes])

  useEffect(() => {
    const busy = new Set(
      Object.entries(latest).filter(([, d]) => d && !d.isTerminal).map(([id]) => id),
    )
    setEdges((current) =>
      current.map((e) => {
        const animated = busy.has(e.source) || busy.has(e.target)
        return e.animated === animated ? e : { ...e, animated }
      }),
    )
  }, [latest, setEdges])

  /* --------------------------------------------------------------- mutate */

  const persistPosition = useCallback(
    (serviceId: string, x: number, y: number) => {
      api.saveCanvas(projectId, serviceId, { x, y })
        .catch(() => { /* retries on next drag */ })
    },
    [projectId],
  )

  const handleNodesChange = useCallback(
    (changes: NodeChange<ServiceFlowNode>[]) => {
      onNodesChange(changes)
      for (const c of changes) {
        if (c.type === 'position' && c.dragging === false && c.position) {
          persistPosition(c.id, c.position.x, c.position.y)
        }
      }
    },
    [onNodesChange, persistPosition],
  )

  const persistDependsOn = useCallback(
    async (targetId: string, dependsOn: string[]) => {
      const node = nodes.find((n) => n.id === targetId)
      try {
        const r = await api.saveCanvas(projectId, targetId, {
          x: node?.position.x ?? 0,
          y: node?.position.y ?? 0,
          dependsOn,
        })
        setServices((prev) => prev.map((s) => (s.id === targetId ? (r.service as Service) : s)))
      } catch { /* reload reconciles */ }
    },
    [projectId, nodes],
  )

  const isValidConnection = useCallback(
    (c: FlowConnection | Edge) => {
      if (!c.source || !c.target || c.source === c.target) return false
      return !edges.some((e) => e.source === c.source && e.target === c.target)
    },
    [edges],
  )

  const asServiceLink = useCallback(
    (c: FlowConnection): PendingLink | null => classifyEdge(
      services.find((s) => s.id === c.source),
      services.find((s) => s.id === c.target),
      { dbProviders, urlFor: (id) => latest[id]?.url ?? null },
    ),
    [services, dbProviders, latest],
  )

  const onConnect = useCallback(
    (c: FlowConnection) => {
      if (!isValidConnection(c)) return

      const link = asServiceLink(c)
      if (link) {
        setLinkError(null)
        setPendingLink(link)
        return
      }

      setEdges((eds) => addEdge({ ...c, id: `${c.source}->${c.target}`, type: 'smoothstep' }, eds))
      const existing = services.find((s) => s.id === c.target)?.serviceConfig?.canvas?.dependsOn ?? []
      if (!existing.includes(c.source)) {
        void persistDependsOn(c.target, [...existing, c.source])
      }
    },
    [isValidConnection, setEdges, services, persistDependsOn, asServiceLink],
  )

  const confirmLink = useCallback(
    async (varName: string) => {
      if (!pendingLink) return
      setLinkBusy(true)
      setLinkError(null)
      try {
        const r = await api.createLink(projectId, pendingLink.consumerServiceId, {
          providerServiceId: pendingLink.providerServiceId,
          varName,
        })
        const updated = r.service as Service
        setServices((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
        setEdges((eds) => {
          const id = `${pendingLink.providerServiceId}->${pendingLink.consumerServiceId}`
          if (eds.some((e) => e.id === id)) return eds
          return [...eds, {
            id,
            source: pendingLink.providerServiceId,
            target: pendingLink.consumerServiceId,
            type: 'smoothstep',
          }]
        })
        setPendingLink(null)
      } catch (e) {
        const code = errCode(e)
        if (code === 'DATABASE_NOT_CONNECTED' || code === 'SERVICE_NOT_DEPLOYED') {
          setLinkError(
            `${errMessage(e, 'That node has nothing to inject yet.')} `
            + (code === 'SERVICE_NOT_DEPLOYED'
              ? 'Opening it now — deploy it first, then wire the edge again.'
              : 'Opening it now — attach a connection string on its Connection tab, then wire the edge again.'),
          )
          const dbId = pendingLink.providerServiceId
          setTimeout(() => { setPendingLink(null); setSelectedId(dbId) }, 2200)
        } else {
          setLinkError(`${errCode(e) ?? 'Error'} — ${errMessage(e, 'Could not link that database')}`)
        }
      } finally {
        setLinkBusy(false)
      }
    },
    [pendingLink, projectId, setEdges],
  )

  const drawPlainEdge = useCallback(() => {
    if (!pendingLink) return
    const { providerServiceId: from, consumerServiceId: to } = pendingLink
    setEdges((eds) => {
      const id = `${from}->${to}`
      if (eds.some((e) => e.id === id)) return eds
      return [...eds, { id, source: from, target: to, type: 'smoothstep' }]
    })
    const existing = services.find((s) => s.id === to)?.serviceConfig?.canvas?.dependsOn ?? []
    if (!existing.includes(from)) void persistDependsOn(to, [...existing, from])
    setPendingLink(null)
    setLinkError(null)
  }, [pendingLink, services, persistDependsOn, setEdges])

  const onEdgesDelete = useCallback(
    (removed: Edge[]) => {
      for (const e of removed) {
        const consumer = services.find((s) => s.id === e.target)
        const link = consumer?.serviceConfig?.links?.[e.source]

        if (consumer && link) {
          const ok = window.confirm(
            `Unlink this from "${consumer.name}"?\n\n`
            + `${link.varName} will be deleted from its environment variables. `
            + 'The node it points at is untouched. Redeploy to apply.',
          )
          if (!ok) {
            setEdges((eds) => (eds.some((x) => x.id === e.id) ? eds : [...eds, e]))
            continue
          }
          void api.deleteLink(projectId, consumer.id, e.source)
            .then((r) => {
              if (r.service) {
                setServices((prev) => prev.map((s) => (s.id === consumer.id ? (r.service as Service) : s)))
              }
            })
            .catch(() => { setError('Could not remove that database link — reload to see its real state.') })
          continue
        }

        const existing = consumer?.serviceConfig?.canvas?.dependsOn ?? []
        void persistDependsOn(e.target, existing.filter((id) => id !== e.source))
      }
    },
    [services, persistDependsOn, projectId, setEdges],
  )

  const uniqueName = useCallback(
    (base: string) => {
      const taken = new Set(services.map((s) => s.name))
      if (!taken.has(base)) return base
      for (let i = 2; i < 100; i += 1) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`
      return `${base}-${Date.now()}`
    },
    [services],
  )

  const addNode = useCallback(
    async (
      payload: DragNodePayload,
      exactPosition?: { x: number; y: number },
    ) => {
      if (!project) return
      const { serviceType: type, deployTarget, presetId, customName } = payload
      setAdding(type)
      setError(null)

      const box = wrapper.current?.getBoundingClientRect()
      const center = viewMode === '2d' && box
        ? screenToFlowPosition({ x: box.left + box.width / 2, y: box.top + box.height / 2 })
        : fallbackPosition(services.length)

      const position = exactPosition
        ? { x: Math.round(exactPosition.x), y: Math.round(exactPosition.y) }
        : {
          x: Math.round(center.x - 32 + (services.length % 3) * 44),
          y: Math.round(center.y - 32 + (services.length % 4) * 34),
        }

      const preset = SERVICE_PRESETS[type].find((p) => p.id === presetId) ?? SERVICE_PRESETS[type][0]
      const baseName = customName.trim() || preset?.defaultName || DEFAULT_NAME[type]
      const resolvedName = uniqueName(baseName)

      const repository = (project.githubUrl ?? '')
        .replace(/^https?:\/\/(www\.)?github\.com\//, '')
        .replace(/\.git$/, '')

      try {
        const r = await api.createService(projectId, {
          name: resolvedName,
          serviceType: type,
          repository: repository || 'owner/repo',
          branch: 'main',
          rootDirectory: '.',
          serviceConfig: buildPresetServiceConfig(type, deployTarget, presetId, position),
        })
        const svc = r.service as Service
        setServices((prev) => [svc, ...prev])
        setNodes((prev) => [
          ...prev,
          { id: svc.id, type: 'service', position, data: { service: svc, latest: null }, deletable: false },
        ])
        setSelectedId(svc.id)
      } catch (e) {
        setError(
          errCode(e) === 'SERVICE_NAME_CONFLICT'
            ? 'A service with that name already exists — try again.'
            : errMessage(e, 'Could not add that node'),
        )
      } finally {
        setAdding(null)
      }
    },
    [project, projectId, screenToFlowPosition, services.length, uniqueName, setNodes, viewMode],
  )

  const selectTool = useCallback(
    (tool: StudioTool) => {
      setWireSourceId(null)
      if (tool === 'wire' && viewMode === '3d') setViewMode('2d')
      setActiveTool((prev) => {
        if ((tool === 'frontend' || tool === 'backend' || tool === 'database' || tool === 'wire') && prev === tool) {
          return 'select'
        }
        return tool
      })
    },
    [viewMode],
  )

  // Excalidraw-style keyboard shortcuts
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.code === 'Space') {
        setSpacePan(true)
        return
      }
      const k = e.key.toLowerCase()
      if (k === 'v' || k === '1') selectTool('select')
      else if (k === 'h') selectTool('pan')
      else if (k === 'f') selectTool('frontend')
      else if (k === 'b') selectTool('backend')
      else if (k === 'd') selectTool('database')
      else if (k === 'c') selectTool('resource')
      else if (k === 'w') selectTool('wire')
      else if (k === 'l') setCanvasLocked((prev) => !prev)
      else if (e.key === 'Escape') {
        if (wireSourceId) setWireSourceId(null)
        else if (!selectedId && activeTool !== 'select') setActiveTool('select')
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePan(false)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [activeTool, selectedId, wireSourceId, selectTool])

  const handleCanvasDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (viewMode !== '2d') return
      const hasNodeMime = Array.from(e.dataTransfer.types).some((t) => t.toLowerCase() === DRAG_NODE_MIME)
      if (!hasNodeMime) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      const rect = wrapper.current?.getBoundingClientRect()
      if (rect) setDropPreview({ x: e.clientX - rect.left, y: e.clientY - rect.top })
    },
    [viewMode],
  )

  const handleCanvasDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDropPreview(null)
    }
  }, [])

  const handleCanvasDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      setDropPreview(null)
      if (viewMode !== '2d') return
      const raw = e.dataTransfer.getData(DRAG_NODE_MIME)
      if (!raw) return
      e.preventDefault()
      try {
        const parsed = JSON.parse(raw) as DragNodePayload
        const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
        void addNode(parsed, { x: flowPos.x - 32, y: flowPos.y - 32 })
      } catch {
        /* ignore invalid drag payload */
      }
    },
    [viewMode, screenToFlowPosition, addNode],
  )

  const selected = useMemo(
    () => services.find((s) => s.id === selectedId) ?? null,
    [services, selectedId],
  )

  const wireSourceName = useMemo(
    () => (wireSourceId ? services.find((s) => s.id === wireSourceId)?.name ?? null : null),
    [services, wireSourceId],
  )

  const creationToolType: ServiceType | null =
    activeTool === 'frontend' || activeTool === 'backend' || activeTool === 'database' || activeTool === 'resource'
      ? activeTool
      : null

  /* ---------------------------------------------------------------- render */

  if (loading) {
    return (
      <div className="min-h-dvh bg-page">
        <TopBar user={user} onLogout={onLogout} />
        <div className="flex items-center justify-center gap-2 py-32 text-sm text-faint">
          <Spinner /> Loading canvas…
        </div>
      </div>
    )
  }

  if (error && !project) {
    return (
      <div className="min-h-dvh bg-page">
        <TopBar user={user} onLogout={onLogout} />
        <div className="mx-auto max-w-md px-5 py-28 text-center">
          <p className="text-sm font-medium text-ink">{error}</p>
          <Link to="/projects" className="mt-4 inline-block">
            <Button variant="ghost" size="sm">← All projects</Button>
          </Link>
        </div>
      </div>
    )
  }

  const panActive = activeTool === 'pan' || spacePan

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-page">
      <TopBar user={user} onLogout={onLogout} tight>
        <Link to="/projects" className="shrink-0 text-xs text-faint transition hover:text-muted">Projects</Link>
        <span className="shrink-0 text-line-strong">/</span>
        <span className="font-display truncate text-sm font-semibold tracking-tight text-ink">
          {project?.name}
        </span>
        {project?.githubUrl && (
          <a
            href={project.githubUrl}
            target="_blank"
            rel="noreferrer"
            className="hidden shrink-0 truncate font-mono text-[11px] text-faint transition hover:text-ink md:block"
          >
            · {project.githubUrl.replace(/^https?:\/\/(www\.)?github\.com\//, '')}
          </a>
        )}
      </TopBar>

      <div
        ref={wrapper}
        onDragOver={handleCanvasDragOver}
        onDragLeave={handleCanvasDragLeave}
        onDrop={handleCanvasDrop}
        className={`relative min-h-0 flex-1 bg-page ${
          panActive ? 'cursor-grab active:cursor-grabbing' : activeTool === 'wire' ? 'cursor-crosshair' : ''
        }`}
      >
        {viewMode === '2d' ? (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            onNodesChange={handleNodesChange}
            onEdgesChange={onEdgesChange}
            onEdgesDelete={onEdgesDelete}
            onConnect={onConnect}
            isValidConnection={isValidConnection}
            nodesDraggable={!canvasLocked && !panActive}
            nodesConnectable={!canvasLocked}
            panOnDrag={panActive ? true : [0, 1, 2]}
            selectionOnDrag={false}
            onNodeClick={(_, node) => {
              if (activeTool === 'wire') {
                if (!wireSourceId) {
                  setWireSourceId(node.id)
                  return
                }
                if (wireSourceId !== node.id) {
                  onConnect({
                    source: wireSourceId,
                    target: node.id,
                    sourceHandle: null,
                    targetHandle: null,
                  })
                  setWireSourceId(null)
                  setActiveTool('select')
                  return
                }
                setWireSourceId(null)
                return
              }
              setSelectedId(node.id)
            }}
            onPaneClick={() => {
              setWireSourceId(null)
              setSelectedId(null)
            }}
            onEdgeDoubleClick={(_, edge) => {
              if (canvasLocked) return
              setEdges((eds) => eds.filter((e) => e.id !== edge.id))
              onEdgesDelete([edge])
            }}
            deleteKeyCode={canvasLocked ? null : ['Delete', 'Backspace']}
            connectionLineType={'smoothstep' as never}
            defaultEdgeOptions={{ type: 'smoothstep' }}
            fitView
            fitViewOptions={{ padding: 0.35, maxZoom: 1 }}
            minZoom={0.3}
            maxZoom={1.75}
            proOptions={{ hideAttribution: true }}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
            <Controls showInteractive={false} position="bottom-left" orientation="vertical" />
            {!selected && (
              <MiniMap
                position="bottom-right"
                pannable
                zoomable
                nodeStrokeWidth={0}
                nodeColor="var(--color-line-strong)"
                maskColor="transparent"
                style={{ width: 150, height: 104 }}
              />
            )}
          </ReactFlow>
        ) : (
          <Suspense
            fallback={
              <div className="grid h-full place-items-center text-sm text-faint">
                <span className="inline-flex items-center gap-2">
                  <Spinner /> Loading 3D topology…
                </span>
              </div>
            }
          >
            <Topology3DView
              services={services}
              edges={edges}
              latest={latest}
              selectedId={selectedId}
              onSelectService={setSelectedId}
            />
          </Suspense>
        )}

        {/* Drag-to-canvas drop reticle */}
        {dropPreview && viewMode === '2d' && (
          <div
            aria-hidden="true"
            style={{ transform: `translate3d(${dropPreview.x - 32}px, ${dropPreview.y - 32}px, 0)` }}
            className="pointer-events-none absolute left-0 top-0 z-10 grid size-16 place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent/10 shadow-[0_0_0_6px_color-mix(in_oklab,var(--color-accent)_12%,transparent)]"
          >
            <span className="size-2 rounded-full bg-accent" />
          </div>
        )}

        {/* Agent harness: proposes canvas changes, applies them only on accept. */}
        <AgentDock projectId={projectId} onApplied={reload} />

        {/* Top-middle semantic service & resource command search */}
        <CanvasCommandSearch
          services={services}
          busy={adding !== null}
          onSpawn={(payload) => void addNode(payload)}
          onSelectExisting={(serviceId) => {
            setSelectedId(serviceId)
            if (viewMode === '2d') {
              void fitView({ nodes: [{ id: serviceId }], duration: 280, padding: 0.45, maxZoom: 1.15 })
            }
          }}
        />

        {/* Excalidraw-style floating contextual left creation panel */}
        {creationToolType && (
          <ServiceToolPanel
            type={creationToolType}
            canDragToCanvas={viewMode === '2d'}
            busy={adding !== null}
            suggestName={uniqueName}
            onClose={() => setActiveTool('select')}
            onSpawn={(payload) => void addNode(payload)}
          />
        )}

        {/* Excalidraw-style floating bottom-center studio dock */}
        <CanvasStudioDock
          activeTool={spacePan ? 'pan' : activeTool}
          viewMode={viewMode}
          locked={canvasLocked}
          adding={adding}
          wireSourceName={wireSourceName}
          serviceCount={services.length}
          onSelectTool={selectTool}
          onToggleLock={() => setCanvasLocked((l) => !l)}
          onChangeViewMode={(mode) => {
            setWireSourceId(null)
            setViewMode(mode)
          }}
        />

        {services.length === 0 && !creationToolType && (
          <div className="pointer-events-none absolute inset-0 z-[5] grid place-items-center">
            <div className="max-w-xs rounded-2xl border border-dashed border-line bg-surface px-6 py-7 text-center shadow-sm">
              <p className="font-display text-sm font-semibold text-ink">Empty canvas</p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">
                Search above or pick <span className="font-medium text-ink">Frontend</span>,{' '}
                <span className="font-medium text-ink">Backend</span>, or{' '}
                <span className="font-medium text-ink">Database</span> below to drop nodes here.
              </p>
            </div>
          </div>
        )}

        {error && project && (
          <div className="pointer-events-none absolute inset-x-0 top-16 z-20 flex justify-center px-4">
            <p className="pointer-events-auto rounded-lg border border-danger/30 bg-danger-soft px-3 py-1.5 text-xs text-danger shadow-sm">
              {error}
            </p>
          </div>
        )}

        <LinkDatabaseDialog
          pending={pendingLink}
          busy={linkBusy}
          error={linkError}
          onCancel={() => { setPendingLink(null); setLinkError(null) }}
          onConfirm={(varName) => void confirmLink(varName)}
          onPlainEdge={drawPlainEdge}
        />

        <ServicePanel
          projectId={projectId}
          service={selected}
          onClose={() => setSelectedId(null)}
          onSaved={(svc) => setServices((prev) => prev.map((s) => (s.id === svc.id ? svc : s)))}
          onDeleted={(id) => {
            setServices((prev) => prev.filter((s) => s.id !== id))
            setNodes((prev) => prev.filter((n) => n.id !== id))
            setEdges((prev) => prev.filter((e) => e.source !== id && e.target !== id))
            setSelectedId(null)
          }}
          onDeploymentChange={(serviceId, dep) =>
            setLatest((prev) => (prev[serviceId]?.id === dep?.id && prev[serviceId]?.status === dep?.status
              ? prev
              : { ...prev, [serviceId]: dep }))
          }
        />
      </div>
    </div>
  )
}

export default function ProjectCanvas(props: { user: User; onLogout: () => void }) {
  return (
    <ReactFlowProvider>
      <Canvas {...props} />
    </ReactFlowProvider>
  )
}
