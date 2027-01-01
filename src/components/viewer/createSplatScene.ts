import { MathUtils, Matrix4, Sphere, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createKeyboardFlight } from './keyboardFlight'
import {
  accentColor,
  createSceneCore,
  createSplatTiles,
  DEBUG_LOOK_DISTANCE,
  KEYBOARD_HINT,
  prefersReducedMotion,
  tilesDebugInfo,
  toVec3,
  WALK_HINT
} from './sceneShared'
import type { SplatSceneDebugInfo, SplatSceneStatus } from './sceneShared'
import type { SplatTileset } from './SplatTileset'
import { loadVoxelGrid } from './voxelGrid'
import { createWalk } from './walkMode'
import type { Walk, WalkHandle, WalkState } from './walkMode'

export type { SplatSceneDebugInfo, SplatSceneStatus } from './sceneShared'

export interface SplatSceneOptions {
  container: HTMLElement
  tileset: SplatTileset
  onStatus: (status: SplatSceneStatus) => void
  /** Called as walking begins, and as the mouse is captured or let go. Never before this returns. */
  onWalk: (walk: WalkState) => void
}

export interface SplatSceneHandle extends WalkHandle {
  resetView: () => void
  getDebugInfo: () => SplatSceneDebugInfo
  dispose: () => void
}

/**
 * A scan that isn't georeferenced, such as an indoor one, shown on its own: the camera orbits a
 * fixed target in the tileset's own coordinates (+Y up). With a voxel grid it is explored on foot
 * instead, as on the globe (see walkMode.ts).
 *
 * WebGLRenderer, not WebGPU: the wireframe's shader is GLSL, which WebGPURenderer can't run.
 */
export function createSplatScene({
  container,
  tileset,
  onStatus,
  onWalk
}: SplatSceneOptions): SplatSceneHandle {
  // A reversed depth buffer keeps depth precise from arm's length out to stray, distant splats.
  const renderer = new WebGLRenderer({
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    reversedDepthBuffer: true
  })

  // Assigned straight after the core is made; the first frame runs later, in an animation frame.
  let flight: ReturnType<typeof createKeyboardFlight> | null = null
  let controls: OrbitControls | null = null
  /** Has the camera, once the voxel grid has loaded. */
  let walk: Walk | null = null
  /** Until then the view holds still, so the visitor isn't pulled back to the start. */
  let awaitingWalk = tileset.mesh !== ''
  const core = createSceneCore({
    container,
    renderer,
    onFrame(deltaSeconds) {
      if (walk) return walk.update(deltaSeconds)
      if (awaitingWalk) return false
      const moved = flight?.update(deltaSeconds) ?? false
      controls?.update()
      return moved
    }
  })
  const { scene, camera, canvas, requestRender } = core

  const orbit = new OrbitControls(camera, canvas)
  controls = orbit
  orbit.enabled = !awaitingWalk
  orbit.enableDamping = !prefersReducedMotion()
  orbit.addEventListener('change', requestRender)
  // Set from the bounding sphere once the tileset loads.
  let sceneRadius = 1
  const toTarget = new Vector3()

  const resetView = () => {
    if (walk) {
      walk.begin()
      return
    }
    camera.position.set(...tileset.camera.position)
    orbit.target.set(...tileset.camera.lookAt)
    orbit.update()
    requestRender()
  }
  resetView()

  canvas.setAttribute('aria-label', `3-D scene: ${tileset.title}. Drag to orbit. ${KEYBOARD_HINT}`)

  flight = createKeyboardFlight({
    canvas,
    camera,
    getUp: (target) => target.copy(camera.up),
    getSpeed: () => Math.max(0.5 * camera.position.distanceTo(orbit.target), 0.05 * sceneRadius),
    onMove(translation, rotation) {
      // Carry the orbit target along, so OrbitControls keeps the new view instead of snapping back.
      toTarget.subVectors(orbit.target, camera.position).add(translation)
      orbit.target.copy(camera.position).add(toTarget.applyQuaternion(rotation))
    }
  })

  const tiles = createSplatTiles(tileset.url, onStatus)
  tiles.addEventListener('load-root-tileset', () => {
    const sphere = new Sphere()
    if (!tiles.getBoundingSphere(sphere)) return
    sceneRadius = sphere.radius
    // Walking sets its own, much closer.
    if (!walk) camera.near = sphere.radius * 0.005
    camera.far = sphere.radius * 20
    camera.updateProjectionMatrix()
    orbit.maxDistance = sphere.radius * 6
    requestRender()
  })
  core.addTiles(tiles)

  const loading = new AbortController()
  const startWalking = async () => {
    try {
      const grid = await loadVoxelGrid(tileset.mesh, loading.signal)
      if (loading.signal.aborted) return
      walk = createWalk({
        scene,
        camera,
        canvas,
        tileset,
        grid,
        splats: tiles.group,
        frame: new Matrix4(),
        wireframeColor: accentColor(container),
        onCapture: (captured) => onWalk({ captured }),
        requestRender
      })
    } catch (error) {
      if (loading.signal.aborted) return
      // Costs walking, not the scan.
      console.warn('Could not load the voxel grid; showing the scan without walking.', error)
    }
    awaitingWalk = false
    if (!walk) {
      orbit.enabled = true
      return
    }
    walk.begin()
    canvas.setAttribute('aria-label', `3-D scene: ${tileset.title}. ${WALK_HINT}`)
    onWalk({ captured: false })
    // The pin that opened the scan is gone, so the keys would otherwise go nowhere.
    if (document.activeElement === document.body) canvas.focus({ preventScroll: true })
  }
  if (awaitingWalk) void startWalking()

  const getDebugInfo = (): SplatSceneDebugInfo => {
    const { position } = camera
    // On foot there is no orbit target, so the look-at is a point ahead.
    const target = walk
      ? camera.getWorldDirection(new Vector3()).multiplyScalar(DEBUG_LOOK_DISTANCE).add(position)
      : orbit.target
    const [dx, dy, dz] = [target.x - position.x, target.y - position.y, target.z - position.z]
    return {
      position: toVec3(position),
      lookAt: toVec3(target),
      headingDeg: (MathUtils.radToDeg(Math.atan2(dx, -dz)) + 360) % 360,
      pitchDeg: MathUtils.radToDeg(Math.atan2(dy, Math.hypot(dx, dz))),
      ...tilesDebugInfo(tiles)
    }
  }

  return {
    resetView,
    setWireframe(visible) {
      walk?.setWireframe(visible)
    },
    setCursor(visible) {
      walk?.setCursor(visible)
    },
    setTouchInput(input) {
      walk?.setTouchInput(input)
    },
    getDebugInfo,
    dispose() {
      loading.abort()
      walk?.dispose()
      flight?.dispose()
      orbit.dispose()
      core.dispose()
    }
  }
}
