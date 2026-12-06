import * as THREE from 'three'
import type { DeploymentStatus, ServiceType } from '../lib/types'

export type ModuleRig = {
  root: THREE.Group
  hitbox: THREE.Mesh
  beaconMat: THREE.MeshStandardMaterial
  ringMat: THREE.MeshStandardMaterial
  ringMesh: THREE.Mesh
  baseY: number
  phaseOffset: number
}

const STATUS_COLORS: Record<'live' | 'busy' | 'bad' | 'idle', { hex: number; emissive: number }> = {
  live: { hex: 0x4ade80, emissive: 0x2d8a56 },
  busy: { hex: 0xf59e0b, emissive: 0xc2590a },
  bad: { hex: 0xef4444, emissive: 0xdc2626 },
  idle: { hex: 0x857c71, emissive: 0x413830 },
}

export function classifyStatusTone(status: DeploymentStatus | null): 'live' | 'busy' | 'bad' | 'idle' {
  if (!status) return 'idle'
  if (status === 'healthy') return 'live'
  if (status === 'failed') return 'bad'
  if (status === 'queued' || status === 'cancelled' || status === 'rolled_back') return 'idle'
  return 'busy'
}

function makeMaterials() {
  return {
    anodizedDark: new THREE.MeshStandardMaterial({
      color: 0x211c18,
      roughness: 0.44,
      metalness: 0.68,
    }),
    brushedSteel: new THREE.MeshStandardMaterial({
      color: 0xa69b8d,
      roughness: 0.36,
      metalness: 0.78,
    }),
    titanium: new THREE.MeshStandardMaterial({
      color: 0x443c35,
      roughness: 0.4,
      metalness: 0.72,
    }),
    obsidianGlass: new THREE.MeshPhysicalMaterial({
      color: 0x14110f,
      roughness: 0.14,
      metalness: 0.12,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    }),
    amberAccent: new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xc2590a,
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.42,
    }),
    uiStripMuted: new THREE.MeshStandardMaterial({
      color: 0x362f29,
      roughness: 0.45,
      metalness: 0.35,
    }),
  }
}

function createRoundedPlate(width: number, height: number, depth: number, radius: number): THREE.ExtrudeGeometry {
  const hw = width / 2 - radius
  const hh = height / 2 - radius
  const shape = new THREE.Shape()
  shape.moveTo(-hw, -height / 2)
  shape.lineTo(hw, -height / 2)
  shape.quadraticCurveTo(width / 2, -height / 2, width / 2, -hh)
  shape.lineTo(width / 2, hh)
  shape.quadraticCurveTo(width / 2, height / 2, hw, height / 2)
  shape.lineTo(-hw, height / 2)
  shape.quadraticCurveTo(-width / 2, height / 2, -width / 2, hh)
  shape.lineTo(-width / 2, -hh)
  shape.quadraticCurveTo(-width / 2, -height / 2, -hw, -height / 2)

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 2,
  })
  geo.center()
  return geo
}

function addContactShadow(root: THREE.Group, shadowTex: THREE.CanvasTexture, radius: number) {
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  )
  plane.rotation.x = -Math.PI / 2
  plane.position.y = 0.002
  root.add(plane)
}

function enableShadows(group: THREE.Object3D) {
  group.traverse((child) => {
    if (child instanceof THREE.Mesh && child.userData.isProxy !== true) {
      child.castShadow = true
      child.receiveShadow = true
    }
  })
}

export function buildServiceModule(
  serviceType: ServiceType,
  serviceId: string,
  shadowTex: THREE.CanvasTexture,
  phaseOffset: number,
): ModuleRig {
  const root = new THREE.Group()
  root.userData.serviceId = serviceId

  const mats = makeMaterials()
  const beaconMat = new THREE.MeshStandardMaterial({
    color: STATUS_COLORS.idle.hex,
    emissive: STATUS_COLORS.idle.emissive,
    emissiveIntensity: 0.9,
    roughness: 0.25,
    metalness: 0.2,
  })

  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xc2590a,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.5,
    transparent: true,
    opacity: 0,
  })
  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.024, 12, 48), ringMat)
  ringMesh.rotation.x = Math.PI / 2
  ringMesh.position.y = 0.026
  ringMesh.userData.isProxy = true
  root.add(ringMesh)

  addContactShadow(root, shadowTex, 1.15)

  const visualGroup = new THREE.Group()

  if (serviceType === 'frontend') {
    // Edge Browser / Viewport Rig
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 0.1, 32), mats.anodizedDark)
    pedestal.position.y = 0.05
    visualGroup.add(pedestal)

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.26, 20), mats.brushedSteel)
    collar.position.set(0, 0.22, -0.1)
    collar.rotation.x = 0.16
    visualGroup.add(collar)

    const displayGroup = new THREE.Group()
    displayGroup.position.set(0, 0.86, 0.02)
    displayGroup.rotation.x = -0.14

    const frame = new THREE.Mesh(createRoundedPlate(1.52, 1.06, 0.08, 0.09), mats.titanium)
    displayGroup.add(frame)

    const screen = new THREE.Mesh(createRoundedPlate(1.36, 0.88, 0.03, 0.05), mats.obsidianGlass)
    screen.position.z = 0.045
    displayGroup.add(screen)

    // Header chrome bar
    const headerBar = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.075, 0.02), mats.uiStripMuted)
    headerBar.position.set(0, 0.32, 0.068)
    displayGroup.add(headerBar)

    // Active hero card on screen
    const heroBlock = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.44, 0.02), mats.amberAccent)
    heroBlock.position.set(-0.24, -0.04, 0.068)
    displayGroup.add(heroBlock)

    // Sidebar stack
    const side1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.19, 0.02), mats.uiStripMuted)
    side1.position.set(0.36, 0.08, 0.068)
    displayGroup.add(side1)

    const side2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.19, 0.02), mats.uiStripMuted)
    side2.position.set(0.36, -0.16, 0.068)
    displayGroup.add(side2)

    // Top status beacon bar
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.035), beaconMat)
    beacon.position.set(0.44, 0.535, 0.02)
    displayGroup.add(beacon)

    visualGroup.add(displayGroup)
  } else if (serviceType === 'backend') {
    // Compute Rack Tower
    const plinth = new THREE.Mesh(createRoundedPlate(1.28, 1.12, 0.12, 0.1), mats.anodizedDark)
    plinth.rotation.x = Math.PI / 2
    plinth.position.y = 0.06
    visualGroup.add(plinth)

    // 3 stacked compute blades
    for (let i = 0; i < 3; i += 1) {
      const y = 0.29 + i * 0.34
      const blade = new THREE.Mesh(createRoundedPlate(1.16, 0.96, 0.24, 0.08), mats.titanium)
      blade.rotation.x = Math.PI / 2
      blade.position.y = y
      visualGroup.add(blade)

      // Front recessed louver plate
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.11, 0.04), mats.obsidianGlass)
      bezel.position.set(0, y, 0.5)
      visualGroup.add(bezel)

      // Brushed vent strip
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.024, 0.02), mats.brushedSteel)
      strip.position.set(-0.1, y, 0.525)
      visualGroup.add(strip)
    }

    // Amber vertical bus rail
    const busRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.96, 0.05), mats.amberAccent)
    busRail.position.set(0.39, 0.63, 0.51)
    visualGroup.add(busRail)

    // Top heatsink fins
    for (let f = -2; f <= 2; f += 1) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.72), mats.brushedSteel)
      fin.position.set(f * 0.18, 1.24, 0)
      visualGroup.add(fin)
    }

    // Top status beacon bar
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.08), beaconMat)
    beacon.position.set(0, 1.32, 0.36)
    visualGroup.add(beacon)
  } else {
    // Database Storage Vault Stack
    const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.1, 36), mats.anodizedDark)
    baseRing.position.y = 0.05
    visualGroup.add(baseRing)

    // Glowing translucent core column
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: 0xd97706,
      emissive: 0xb45309,
      emissiveIntensity: 0.38,
      roughness: 0.18,
      metalness: 0.1,
      transparent: true,
      opacity: 0.85,
    })
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.08, 28), coreMat)
    core.position.y = 0.64
    visualGroup.add(core)

    // 3 stacked storage platters + chamfered collars
    for (let i = 0; i < 3; i += 1) {
      const y = 0.28 + i * 0.36
      const platter = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.2, 36), mats.titanium)
      platter.position.y = y
      visualGroup.add(platter)

      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.022, 12, 42), mats.brushedSteel)
      collar.rotation.x = Math.PI / 2
      collar.position.y = y + 0.07
      visualGroup.add(collar)
    }

    // 3 vertical structural stanchions
    for (let s = 0; s < 3; s += 1) {
      const angle = (s * Math.PI * 2) / 3 + Math.PI / 6
      const stanchion = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.12, 14), mats.brushedSteel)
      stanchion.position.set(Math.cos(angle) * 0.62, 0.64, Math.sin(angle) * 0.62)
      visualGroup.add(stanchion)
    }

    // Top status beacon cap
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.08, 24), mats.anodizedDark)
    cap.position.y = 1.2
    visualGroup.add(cap)

    const beacon = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.026, 10, 32), beaconMat)
    beacon.rotation.x = Math.PI / 2
    beacon.position.y = 1.24
    visualGroup.add(beacon)
  }

  enableShadows(visualGroup)
  root.add(visualGroup)

  // Generous raycast hitbox for effortless picking
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 1.65, 1.75),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  )
  hitbox.position.y = 0.82
  hitbox.userData.serviceId = serviceId
  hitbox.userData.isProxy = true
  root.add(hitbox)

  return {
    root,
    hitbox,
    beaconMat,
    ringMat,
    ringMesh,
    baseY: 0,
    phaseOffset,
  }
}

export function updateModuleVisualState(
  rig: ModuleRig,
  status: DeploymentStatus | null,
  selected: boolean,
  hovered: boolean,
) {
  const tone = classifyStatusTone(status)
  const spec = STATUS_COLORS[tone]
  rig.beaconMat.color.setHex(spec.hex)
  rig.beaconMat.emissive.setHex(spec.emissive)
  rig.beaconMat.emissiveIntensity = tone === 'busy' ? 1.55 : tone === 'live' ? 1.1 : 0.75

  if (selected) {
    rig.ringMat.color.setHex(0xf59e0b)
    rig.ringMat.emissive.setHex(0xc2590a)
    rig.ringMat.opacity = 0.92
    rig.ringMesh.scale.setScalar(1.06)
  } else if (hovered) {
    rig.ringMat.color.setHex(0xfbbf24)
    rig.ringMat.emissive.setHex(0xd97706)
    rig.ringMat.opacity = 0.55
    rig.ringMesh.scale.setScalar(1.02)
  } else {
    rig.ringMat.opacity = 0
    rig.ringMesh.scale.setScalar(1)
  }
}

export type ConnectionArc = {
  curve: THREE.CatmullRomCurve3
  tube: THREE.Mesh
  packet: THREE.Mesh
  busy: boolean
  offset: number
}

export function buildConnectionArc(
  from: THREE.Vector3,
  to: THREE.Vector3,
  busy: boolean,
  offset: number,
  sharedPacketGeo: THREE.SphereGeometry,
): ConnectionArc {
  const start = new THREE.Vector3(from.x, 0.45, from.z)
  const end = new THREE.Vector3(to.x, 0.45, to.z)
  const dist = start.distanceTo(end)
  const mid = start.clone().lerp(end, 0.5)
  mid.y = Math.min(2.1, 0.68 + dist * 0.18)

  const curve = new THREE.CatmullRomCurve3([start, mid, end])
  const tubeGeo = new THREE.TubeGeometry(curve, 28, busy ? 0.024 : 0.017, 8, false)
  const tubeMat = new THREE.MeshStandardMaterial({
    color: busy ? 0xf59e0b : 0x857c71,
    emissive: busy ? 0xc2590a : 0x2d2722,
    emissiveIntensity: busy ? 0.75 : 0.25,
    roughness: 0.35,
    metalness: 0.45,
    transparent: true,
    opacity: busy ? 0.92 : 0.65,
  })
  const tube = new THREE.Mesh(tubeGeo, tubeMat)

  const packetMat = new THREE.MeshBasicMaterial({
    color: busy ? 0xfde68a : 0xf59e0b,
  })
  const packet = new THREE.Mesh(sharedPacketGeo, packetMat)
  curve.getPointAt(offset % 1, packet.position)

  return { curve, tube, packet, busy, offset }
}
