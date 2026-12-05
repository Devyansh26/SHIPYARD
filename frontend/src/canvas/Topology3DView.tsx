import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import type { Edge } from '@xyflow/react'
import { useTheme } from '../lib/theme'
import type { Deployment, Service } from '../lib/types'
import { createContactShadowTexture, createStudioEnvironment, type StudioEnvironment } from '../three/studioEngine'
import {
  buildConnectionArc,
  buildServiceModule,
  classifyStatusTone,
  updateModuleVisualState,
  type ConnectionArc,
  type ModuleRig,
} from '../three/serviceModules'

type Props = {
  services: Service[]
  edges: Edge[]
  latest: Record<string, Deployment | null>
  selectedId: string | null
  onSelectService: (id: string | null) => void
}

function computeServicePositions(services: Service[]): Map<string, THREE.Vector3> {
  const raw = services.map((s, idx) => {
    const cx = s.serviceConfig?.canvas?.x
    const cy = s.serviceConfig?.canvas?.y
    const x = typeof cx === 'number' && Number.isFinite(cx) ? cx : 120 + (idx % 4) * 190
    const y = typeof cy === 'number' && Number.isFinite(cy) ? cy : 110 + Math.floor(idx / 4) * 170
    return { id: s.id, x, y }
  })

  if (raw.length === 0) return new Map()

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const p of raw) {
    if (p.x < minX) minX = p.x
    if (p.x > maxX) maxX = p.x
    if (p.y < minY) minY = p.y
    if (p.y > maxY) maxY = p.y
  }

  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  const span = Math.max(maxX - minX, maxY - minY, 180)
  const scale = Math.min(0.022, 10 / span)

  const out = new Map<string, THREE.Vector3>()
  raw.forEach((p, idx) => {
    // Keep nodes cleanly separated even if 2D coordinates overlap closely
    const sx = (p.x - centerX) * scale
    const sz = (p.y - centerY) * scale
    if (raw.length > 1 && span < 40) {
      const col = idx % 3
      const row = Math.floor(idx / 3)
      out.set(p.id, new THREE.Vector3((col - 1) * 3.1, 0, (row - 0.5) * 3.1))
    } else {
      out.set(p.id, new THREE.Vector3(sx, 0, sz))
    }
  })
  return out
}

export default function Topology3DView({
  services,
  edges,
  latest,
  selectedId,
  onSelectService,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null)
  const studioRef = useRef<StudioEnvironment | null>(null)
  const clusterGroupRef = useRef<THREE.Group | null>(null)
  const rigsRef = useRef<Map<string, ModuleRig>>(new Map())
  const arcsRef = useRef<ConnectionArc[]>([])
  const hitboxesRef = useRef<THREE.Mesh[]>([])
  const shadowTexRef = useRef<THREE.CanvasTexture | null>(null)
  const packetGeoRef = useRef<THREE.SphereGeometry | null>(null)
  const labelElsRef = useRef<Map<string, HTMLDivElement>>(new Map())

  const { theme } = useTheme()
  const [autoOrbit, setAutoOrbit] = useState(false)
  const [controlsCollapsed, setControlsCollapsed] = useState(false)
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [cursorPointer, setCursorPointer] = useState(false)

  const autoOrbitRef = useRef(autoOrbit)
  autoOrbitRef.current = autoOrbit
  const selectedRef = useRef(selectedId)
  selectedRef.current = selectedId
  const hoveredRef = useRef(hoveredId)
  hoveredRef.current = hoveredId
  const latestRef = useRef(latest)
  latestRef.current = latest
  const onSelectRef = useRef(onSelectService)
  onSelectRef.current = onSelectService

  const resetView = useCallback(() => {
    const studio = studioRef.current
    if (!studio) return
    studio.camera.position.set(8.2, 6.2, 9.6)
    studio.controls.target.set(0, 0.7, 0)
    studio.controls.update()
  }, [])

  const focusSelected = useCallback(() => {
    const studio = studioRef.current
    const id = selectedRef.current
    if (!studio || !id) return
    const rig = rigsRef.current.get(id)
    if (!rig) return
    studio.controls.target.set(rig.root.position.x, 0.75, rig.root.position.z)
    studio.camera.position.set(
      rig.root.position.x + 4.4,
      3.8,
      rig.root.position.z + 5.2,
    )
    studio.controls.update()
  }, [])

  // Mount WebGL scene once
  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const studio = createStudioEnvironment(container, {
      theme,
      cameraPos: [8.2, 6.2, 9.6],
      target: [0, 0.7, 0],
      enableZoom: true,
      enablePan: true,
      minDistance: 3.8,
      maxDistance: 28,
      fov: 38,
    })
    studioRef.current = studio

    const clusterGroup = new THREE.Group()
    studio.scene.add(clusterGroup)
    clusterGroupRef.current = clusterGroup

    shadowTexRef.current = createContactShadowTexture()
    packetGeoRef.current = new THREE.SphereGeometry(0.06, 12, 12)

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const projVec = new THREE.Vector3()
    let downX = 0
    let downY = 0

    const updatePointer = (ev: PointerEvent) => {
      const rect = studio.renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
    }

    const onPointerMove = (ev: PointerEvent) => {
      updatePointer(ev)
      raycaster.setFromCamera(pointer, studio.camera)
      const hits = raycaster.intersectObjects(hitboxesRef.current, false)
      const next = (hits[0]?.object.userData.serviceId as string | undefined) ?? null
      if (hoveredRef.current !== next) {
        hoveredRef.current = next
        setHoveredId(next)
        setCursorPointer(Boolean(next))
      }
    }

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX
      downY = ev.clientY
    }

    const onPointerUp = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 6) return
      updatePointer(ev)
      raycaster.setFromCamera(pointer, studio.camera)
      const hits = raycaster.intersectObjects(hitboxesRef.current, false)
      const hitId = (hits[0]?.object.userData.serviceId as string | undefined) ?? null
      onSelectRef.current(hitId)
    }

    const dom = studio.renderer.domElement
    dom.addEventListener('pointermove', onPointerMove)
    dom.addEventListener('pointerdown', onPointerDown)
    dom.addEventListener('pointerup', onPointerUp)

    const ro = new ResizeObserver(() => studio.resize())
    ro.observe(container)

    const clock = new THREE.Clock()
    let rafId = 0
    let elapsed = 0

    const tick = () => {
      rafId = window.requestAnimationFrame(tick)
      const delta = Math.min(clock.getDelta(), 0.05)
      elapsed += delta

      studio.controls.autoRotate = autoOrbitRef.current && !studio.prefersReducedMotion && !studio.isSoftwareGl
      studio.controls.autoRotateSpeed = 0.65
      studio.controls.update()

      const w = container.clientWidth
      const h = container.clientHeight

      rigsRef.current.forEach((rig, id) => {
        const dep = latestRef.current[id] ?? null
        const isSelected = selectedRef.current === id
        const isHovered = hoveredRef.current === id
        updateModuleVisualState(rig, dep?.status ?? null, isSelected, isHovered)

        if (!studio.prefersReducedMotion) {
          const lift = isSelected ? 0.09 : 0
          const targetY = lift + Math.sin(elapsed * 1.4 + rig.phaseOffset) * 0.02
          rig.root.position.y = THREE.MathUtils.damp(rig.root.position.y, targetY, 6, delta)
        }

        // Update 2D projected nameplate directly via DOM transform
        const el = labelElsRef.current.get(id)
        if (el) {
          projVec.set(rig.root.position.x, rig.root.position.y + 1.65, rig.root.position.z)
          projVec.project(studio.camera)
          if (projVec.z > 1 || projVec.z < -1) {
            el.style.opacity = '0'
          } else {
            const px = (projVec.x * 0.5 + 0.5) * w
            const py = (-projVec.y * 0.5 + 0.5) * h
            el.style.opacity = '1'
            el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -100%)`
          }
        }
      })

      for (let i = 0; i < arcsRef.current.length; i += 1) {
        const arc = arcsRef.current[i]
        if (!studio.prefersReducedMotion) {
          arc.offset = (arc.offset + delta * (arc.busy ? 0.48 : 0.2)) % 1
          arc.curve.getPointAt(arc.offset, arc.packet.position)
        }
      }

      studio.renderer.render(studio.scene, studio.camera)
    }

    tick()

    return () => {
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
      dom.removeEventListener('pointermove', onPointerMove)
      dom.removeEventListener('pointerdown', onPointerDown)
      dom.removeEventListener('pointerup', onPointerUp)
      shadowTexRef.current?.dispose()
      packetGeoRef.current?.dispose()
      rigsRef.current.clear()
      arcsRef.current = []
      hitboxesRef.current = []
      studio.dispose()
      studioRef.current = null
    }
  }, [])

  // Sync theme changes without recreating WebGL
  useEffect(() => {
    studioRef.current?.applyTheme(theme)
  }, [theme])

  // Sync live services & edges into the 3D scene
  useEffect(() => {
    const cluster = clusterGroupRef.current
    const shadowTex = shadowTexRef.current
    const packetGeo = packetGeoRef.current
    if (!cluster || !shadowTex || !packetGeo) return

    // Dispose previous cluster children
    while (cluster.children.length > 0) {
      const child = cluster.children[0]
      cluster.remove(child)
      child.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry !== packetGeo) obj.geometry?.dispose()
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
          for (const m of mats) {
            if (m && 'map' in m && m.map && m.map !== shadowTex) {
              (m.map as THREE.Texture).dispose()
            }
            m?.dispose()
          }
        }
      })
    }

    const rigs = new Map<string, ModuleRig>()
    const hitboxes: THREE.Mesh[] = []
    const positions = computeServicePositions(services)

    services.forEach((svc, idx) => {
      const rig = buildServiceModule(svc.serviceType, svc.id, shadowTex, idx * 1.1)
      const pos = positions.get(svc.id) ?? new THREE.Vector3(0, 0, 0)
      rig.root.position.copy(pos)
      updateModuleVisualState(
        rig,
        latestRef.current[svc.id]?.status ?? null,
        selectedRef.current === svc.id,
        hoveredRef.current === svc.id,
      )
      cluster.add(rig.root)
      rigs.set(svc.id, rig)
      hitboxes.push(rig.hitbox)
    })

    const arcs: ConnectionArc[] = []
    edges.forEach((e, idx) => {
      const fromPos = positions.get(e.source)
      const toPos = positions.get(e.target)
      if (!fromPos || !toPos) return
      const busy = Boolean(e.animated)
      const arc = buildConnectionArc(fromPos, toPos, busy, (idx * 0.31) % 1, packetGeo)
      cluster.add(arc.tube)
      cluster.add(arc.packet)
      arcs.push(arc)
    })

    rigsRef.current = rigs
    hitboxesRef.current = hitboxes
    arcsRef.current = arcs
  }, [services, edges])

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* Isolated WebGL canvas host */}
      <div
        ref={mountRef}
        className={`h-full w-full select-none ${cursorPointer ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
      />

      {/* Lightweight projected nameplates — pointer-events-none so canvas interaction stays unobstructed */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {services.map((svc) => {
          const dep = latest[svc.id] ?? null
          const tone = classifyStatusTone(dep?.status ?? null)
          const isSelected = selectedId === svc.id
          return (
            <div
              key={svc.id}
              ref={(el) => {
                if (el) labelElsRef.current.set(svc.id, el)
                else labelElsRef.current.delete(svc.id)
              }}
              style={{ opacity: 0, left: 0, top: 0 }}
              className="absolute will-change-transform"
            >
              <div
                className={`flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium shadow-sm ${
                  isSelected
                    ? 'border-accent bg-accent text-accent-fg'
                    : 'border-line bg-surface text-ink'
                }`}
              >
                <span
                  className={`size-1.5 rounded-sm ${
                    isSelected
                      ? 'bg-accent-fg'
                      : tone === 'live'
                        ? 'bg-nominal'
                        : tone === 'busy'
                          ? 'bg-accent'
                          : tone === 'bad'
                            ? 'bg-danger'
                            : 'bg-faint'
                  }`}
                />
                <span className="max-w-[120px] truncate">{svc.name}</span>
              </div>
            </div>
          )
        })}
      </div>

      {/* Collapsible 3D camera controls — top-right, solid surface, shifts left if inspector opens */}
      <div
        className={`absolute top-4 z-10 flex items-center gap-1.5 rounded-xl border border-line bg-surface p-1.5 shadow-[0_14px_34px_-18px_rgba(0,0,0,0.5)] transition-[right] duration-300 ${
          selectedId ? 'right-[min(416px,100vw)]' : 'right-4'
        }`}
      >
        <button
          type="button"
          onClick={() => setControlsCollapsed((c) => !c)}
          className="rounded-lg px-2.5 py-1.5 font-mono text-[11px] font-medium text-muted transition hover:bg-raised hover:text-ink"
        >
          {controlsCollapsed ? '3D Controls' : 'Hide'}
        </button>

        {!controlsCollapsed && (
          <>
            <span className="h-4 w-px bg-line" />
            <button
              type="button"
              onClick={resetView}
              className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-muted whitespace-nowrap transition hover:bg-raised hover:text-ink"
            >
              Reset View
            </button>
            <button
              type="button"
              onClick={() => setAutoOrbit((o) => !o)}
              className={`rounded-lg px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap transition ${
                autoOrbit
                  ? 'bg-accent text-accent-fg'
                  : 'text-muted hover:bg-raised hover:text-ink'
              }`}
            >
              Auto-Orbit
            </button>
            {selectedId && (
              <button
                type="button"
                onClick={focusSelected}
                className="rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-accent whitespace-nowrap transition hover:bg-accent-soft"
              >
                Focus Selected
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
