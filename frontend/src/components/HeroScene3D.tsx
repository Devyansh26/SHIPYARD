import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { useTheme } from '../lib/theme'
import type { ServiceType } from '../lib/types'
import { createContactShadowTexture, createStudioEnvironment, type StudioEnvironment } from '../three/studioEngine'
import {
  buildConnectionArc,
  buildServiceModule,
  updateModuleVisualState,
  type ConnectionArc,
  type ModuleRig,
} from '../three/serviceModules'

type DemoNode = {
  id: string
  name: string
  type: ServiceType
  target: string
  summary: string
  pos: [number, number, number]
}

const DEMO_NODES: DemoNode[] = [
  {
    id: 'web',
    name: 'web',
    type: 'frontend',
    target: 'Vercel / Cloudflare Pages',
    summary: 'Edge SPA wired to API_URL from your backend service',
    pos: [-2.45, 0, -1.05],
  },
  {
    id: 'api',
    name: 'api',
    type: 'backend',
    target: 'Render / Railway / Docker',
    summary: 'API server reading encrypted DATABASE_URL on deploy',
    pos: [-0.05, 0, 1.35],
  },
  {
    id: 'postgres',
    name: 'postgres',
    type: 'database',
    target: 'Neon / MongoDB Atlas',
    summary: 'Your external database credential stored encrypted at rest',
    pos: [2.5, 0, -0.55],
  },
]

const DEMO_LINKS: [string, string, boolean][] = [
  ['web', 'api', true],
  ['api', 'postgres', false],
]

export default function HeroScene3D() {
  const mountRef = useRef<HTMLDivElement>(null)
  const studioRef = useRef<StudioEnvironment | null>(null)
  const rigsRef = useRef<Map<string, ModuleRig>>(new Map())
  const { theme } = useTheme()

  const [selectedId, setSelectedId] = useState<string>('api')
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [cursorPointer, setCursorPointer] = useState(false)

  const selectedRef = useRef(selectedId)
  const hoveredRef = useRef(hoveredId)
  selectedRef.current = selectedId
  hoveredRef.current = hoveredId

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const studio = createStudioEnvironment(container, {
      theme,
      cameraPos: [6.4, 4.7, 7.6],
      target: [0, 0.72, 0.05],
      enableZoom: false,
      enablePan: false,
      minDistance: 5.5,
      maxDistance: 14,
      fov: 35,
    })
    studioRef.current = studio

    const shadowTex = createContactShadowTexture()
    const packetGeo = new THREE.SphereGeometry(0.055, 12, 12)
    const rigs = new Map<string, ModuleRig>()
    const hitboxes: THREE.Mesh[] = []

    DEMO_NODES.forEach((node, idx) => {
      const rig = buildServiceModule(node.type, node.id, shadowTex, idx * 1.4)
      rig.root.position.set(node.pos[0], node.pos[1], node.pos[2])
      updateModuleVisualState(rig, 'healthy', node.id === selectedRef.current, false)
      studio.scene.add(rig.root)
      rigs.set(node.id, rig)
      hitboxes.push(rig.hitbox)
    })
    rigsRef.current = rigs

    const arcs: ConnectionArc[] = []
    for (const [fromId, toId, busy] of DEMO_LINKS) {
      const fromNode = DEMO_NODES.find((n) => n.id === fromId)
      const toNode = DEMO_NODES.find((n) => n.id === toId)
      if (!fromNode || !toNode) continue
      const arc = buildConnectionArc(
        new THREE.Vector3(...fromNode.pos),
        new THREE.Vector3(...toNode.pos),
        busy,
        arcs.length * 0.42,
        packetGeo,
      )
      studio.scene.add(arc.tube)
      studio.scene.add(arc.packet)
      arcs.push(arc)
    }

    // Raycast interaction
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0
    let interacting = false

    const updatePointer = (ev: PointerEvent) => {
      const rect = studio.renderer.domElement.getBoundingClientRect()
      pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1
    }

    const onPointerMove = (ev: PointerEvent) => {
      updatePointer(ev)
      raycaster.setFromCamera(pointer, studio.camera)
      const hits = raycaster.intersectObjects(hitboxes, false)
      const nextHover = hits[0]?.object.userData.serviceId as string | undefined
      const id = nextHover ?? null
      if (hoveredRef.current !== id) {
        hoveredRef.current = id
        setHoveredId(id)
        setCursorPointer(Boolean(id))
      }
    }

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX
      downY = ev.clientY
      interacting = true
    }

    const onPointerUp = (ev: PointerEvent) => {
      interacting = false
      const moved = Math.hypot(ev.clientX - downX, ev.clientY - downY)
      if (moved > 6) return
      updatePointer(ev)
      raycaster.setFromCamera(pointer, studio.camera)
      const hits = raycaster.intersectObjects(hitboxes, false)
      const hitId = hits[0]?.object.userData.serviceId as string | undefined
      if (hitId) {
        selectedRef.current = hitId
        setSelectedId(hitId)
      }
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

      if (!studio.prefersReducedMotion && !interacting) {
        // Gentle deterministic turntable motion
        studio.controls.autoRotate = !studio.isSoftwareGl
        studio.controls.autoRotateSpeed = 0.55
      } else {
        studio.controls.autoRotate = false
      }

      rigs.forEach((rig, id) => {
        const isSelected = selectedRef.current === id
        const isHovered = hoveredRef.current === id
        updateModuleVisualState(rig, 'healthy', isSelected, isHovered)

        if (!studio.prefersReducedMotion) {
          const targetY = (isSelected ? 0.08 : 0) + Math.sin(elapsed * 1.45 + rig.phaseOffset) * 0.025
          rig.root.position.y = THREE.MathUtils.damp(rig.root.position.y, targetY, 6, delta)
        }
      })

      for (let i = 0; i < arcs.length; i += 1) {
        const arc = arcs[i]
        if (!studio.prefersReducedMotion) {
          arc.offset = (arc.offset + delta * (arc.busy ? 0.42 : 0.24)) % 1
          arc.curve.getPointAt(arc.offset, arc.packet.position)
        }
      }

      studio.controls.update()
      studio.renderer.render(studio.scene, studio.camera)
    }

    tick()

    return () => {
      window.cancelAnimationFrame(rafId)
      ro.disconnect()
      dom.removeEventListener('pointermove', onPointerMove)
      dom.removeEventListener('pointerdown', onPointerDown)
      dom.removeEventListener('pointerup', onPointerUp)
      shadowTex.dispose()
      packetGeo.dispose()
      rigsRef.current.clear()
      studio.dispose()
      studioRef.current = null
    }
  }, [])

  // Theme updates without recreating WebGL context
  useEffect(() => {
    studioRef.current?.applyTheme(theme)
  }, [theme])

  const activeNode = DEMO_NODES.find((n) => n.id === (hoveredId ?? selectedId)) ?? DEMO_NODES[1]

  return (
    <div className="flex h-full min-h-[380px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_24px_60px_-34px_rgba(28,25,23,0.35)]">
      {/* Top chrome strip */}
      <div className="flex items-center justify-between border-b border-line bg-sunken px-3.5 py-2.5">
        <div className="flex items-center gap-2 font-mono text-[11px] text-muted">
          <span className="size-2 rounded-sm bg-accent" />
          <span>my-saas / topology</span>
        </div>
        <div className="flex items-center gap-2 font-mono text-[10.5px] text-faint">
          <span>drag to orbit · click node</span>
        </div>
      </div>

      {/* Isolated WebGL viewport */}
      <div
        ref={mountRef}
        className={`relative min-h-[290px] flex-1 select-none ${cursorPointer ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
      />

      {/* Solid inspection footer below the WebGL canvas (no backdrop-blur over WebGL) */}
      <div className="flex flex-wrap items-center gap-3 border-t border-line bg-surface px-4 py-3">
        <div className="flex items-center gap-1.5">
          {DEMO_NODES.map((node) => {
            const active = node.id === activeNode.id
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setSelectedId(node.id)}
                className={`rounded-md px-2 py-1 font-mono text-[11px] transition ${
                  active
                    ? 'bg-accent text-accent-fg'
                    : 'bg-sunken text-muted hover:bg-raised hover:text-ink'
                }`}
              >
                {node.name}
              </button>
            )
          })}
        </div>
        <div className="min-w-0 flex-1 text-right sm:text-left">
          <p className="truncate font-mono text-[11px] font-medium text-ink">
            {activeNode.target}
          </p>
          <p className="truncate text-[11px] text-faint">{activeNode.summary}</p>
        </div>
      </div>
    </div>
  )
}
