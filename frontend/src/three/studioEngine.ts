import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Theme } from '../lib/theme'

export type StudioEnvironment = {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  keyLight: THREE.DirectionalLight
  hemiLight: THREE.HemisphereLight
  rimLight: THREE.DirectionalLight
  gridHelper: THREE.GridHelper
  floorMesh: THREE.Mesh
  isSoftwareGl: boolean
  prefersReducedMotion: boolean
  applyTheme: (theme: Theme) => void
  resize: () => void
  dispose: () => void
}

const PALETTE = {
  dark: {
    bg: 0x12100e,
    floor: 0x161310,
    gridMajor: 0x3b3229,
    gridMinor: 0x221d18,
    hemiSky: 0xfde6c4,
    hemiGround: 0x181410,
    rimColor: 0xf59e0b,
    rimIntensity: 0.95,
    fogDensity: 0.028,
  },
  light: {
    bg: 0xf6f1e7,
    floor: 0xefe8db,
    gridMajor: 0xd4cab8,
    gridMinor: 0xe6decb,
    hemiSky: 0xfff8eb,
    hemiGround: 0xd9cebc,
    rimColor: 0xd97706,
    rimIntensity: 0.72,
    fogDensity: 0.022,
  },
} as const

export function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext | null): boolean {
  if (!gl) return true
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    if (!ext) return false
    const rendererStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '').toLowerCase()
    return /swiftshader|llvmpipe|softpipe|mesa|software|warp/.test(rendererStr)
  } catch {
    return false
  }
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2)
    grad.addColorStop(0, 'rgba(18, 12, 8, 0.42)')
    grad.addColorStop(0.55, 'rgba(18, 12, 8, 0.14)')
    grad.addColorStop(1, 'rgba(18, 12, 8, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, size, size)
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

export function createStudioEnvironment(
  container: HTMLElement,
  opts: {
    theme: Theme
    cameraPos?: [number, number, number]
    target?: [number, number, number]
    enableZoom?: boolean
    enablePan?: boolean
    minDistance?: number
    maxDistance?: number
    fov?: number
  },
): StudioEnvironment {
  const width = Math.max(container.clientWidth, 1)
  const height = Math.max(container.clientHeight, 1)

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

  const probeCanvas = document.createElement('canvas')
  const probeGl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl')
  const isSoftwareGl = detectSoftwareGl(probeGl)

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    alpha: false,
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoftwareGl ? 1.5 : 2))
  renderer.setSize(width, height, false)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.shadowMap.enabled = !isSoftwareGl
  renderer.shadowMap.type = THREE.PCFSoftShadowMap

  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  renderer.domElement.style.outline = 'none'
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const palette = PALETTE[opts.theme]
  scene.background = new THREE.Color(palette.bg)
  scene.fog = new THREE.FogExp2(palette.bg, palette.fogDensity)

  const pmrem = new THREE.PMREMGenerator(renderer)
  const roomEnv = new RoomEnvironment()
  const envTarget = pmrem.fromScene(roomEnv, 0.04)
  scene.environment = envTarget.texture
  roomEnv.dispose()
  pmrem.dispose()

  const camera = new THREE.PerspectiveCamera(opts.fov ?? 36, width / height, 0.1, 140)
  const [cx, cy, cz] = opts.cameraPos ?? [7.6, 5.4, 8.8]
  camera.position.set(cx, cy, cz)

  const controls = new OrbitControls(camera, renderer.domElement)
  const [tx, ty, tz] = opts.target ?? [0, 0.75, 0]
  controls.target.set(tx, ty, tz)
  controls.enableDamping = !isSoftwareGl && !prefersReducedMotion
  controls.dampingFactor = 0.065
  controls.enableZoom = opts.enableZoom ?? true
  controls.enablePan = opts.enablePan ?? false
  controls.minDistance = opts.minDistance ?? 4.5
  controls.maxDistance = opts.maxDistance ?? 26
  controls.maxPolarAngle = Math.PI * 0.465
  controls.minPolarAngle = 0.25
  controls.update()

  // 3-point warm/cool studio lighting
  const hemiLight = new THREE.HemisphereLight(palette.hemiSky, palette.hemiGround, 0.85)
  scene.add(hemiLight)

  const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.2)
  keyLight.position.set(7.5, 11.5, 6.5)
  keyLight.castShadow = !isSoftwareGl
  if (keyLight.castShadow) {
    keyLight.shadow.mapSize.set(1024, 1024)
    keyLight.shadow.camera.near = 1
    keyLight.shadow.camera.far = 36
    keyLight.shadow.camera.left = -10
    keyLight.shadow.camera.right = 10
    keyLight.shadow.camera.top = 10
    keyLight.shadow.camera.bottom = -10
    keyLight.shadow.bias = -0.0005
    keyLight.shadow.normalBias = 0.02
  }
  scene.add(keyLight)

  const rimLight = new THREE.DirectionalLight(palette.rimColor, palette.rimIntensity)
  rimLight.position.set(-7.5, 5.5, -6.5)
  scene.add(rimLight)

  // Grounded studio floor
  const floorGeo = new THREE.CircleGeometry(38, 64)
  floorGeo.rotateX(-Math.PI / 2)
  const floorMat = new THREE.MeshStandardMaterial({
    color: palette.floor,
    roughness: 0.92,
    metalness: 0.05,
  })
  const floorMesh = new THREE.Mesh(floorGeo, floorMat)
  floorMesh.position.y = -0.006
  floorMesh.receiveShadow = !isSoftwareGl
  scene.add(floorMesh)

  let gridHelper = new THREE.GridHelper(36, 36, palette.gridMajor, palette.gridMinor)
  gridHelper.position.y = 0.0
  const gridMaterials = Array.isArray(gridHelper.material)
    ? gridHelper.material
    : [gridHelper.material]
  for (const m of gridMaterials) {
    m.transparent = true
    m.opacity = 0.52
  }
  scene.add(gridHelper)

  const applyTheme = (nextTheme: Theme) => {
    const p = PALETTE[nextTheme]
    if (scene.background instanceof THREE.Color) scene.background.setHex(p.bg)
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.setHex(p.bg)
      scene.fog.density = p.fogDensity
    }
    floorMat.color.setHex(p.floor)
    hemiLight.color.setHex(p.hemiSky)
    hemiLight.groundColor.setHex(p.hemiGround)
    rimLight.color.setHex(p.rimColor)
    rimLight.intensity = p.rimIntensity

    scene.remove(gridHelper)
    gridHelper.geometry.dispose()
    const oldMats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material]
    for (const m of oldMats) m.dispose()

    gridHelper = new THREE.GridHelper(36, 36, p.gridMajor, p.gridMinor)
    gridHelper.position.y = 0.0
    const nextMats = Array.isArray(gridHelper.material)
      ? gridHelper.material
      : [gridHelper.material]
    for (const m of nextMats) {
      m.transparent = true
      m.opacity = nextTheme === 'dark' ? 0.52 : 0.65
    }
    scene.add(gridHelper)
  }

  const resize = () => {
    const w = Math.max(container.clientWidth, 1)
    const h = Math.max(container.clientHeight, 1)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
  }

  const dispose = () => {
    controls.dispose()
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        obj.geometry?.dispose()
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const m of mats) {
          if (!m) continue
          m.map?.dispose?.()
          m.dispose()
        }
      }
    })
    envTarget.dispose()
    renderer.dispose()
    if (renderer.domElement.parentNode === container) {
      container.removeChild(renderer.domElement)
    }
  }

  return {
    renderer,
    scene,
    camera,
    controls,
    keyLight,
    hemiLight,
    rimLight,
    gridHelper,
    floorMesh,
    isSoftwareGl,
    prefersReducedMotion,
    applyTheme,
    resize,
    dispose,
  }
}
