import { GlobeControls, TilesRenderer } from '3d-tiles-renderer'
import {
  TerrariumMeshPlugin,
  TileCompressionPlugin,
  TilesFadePlugin,
  XYZTilesOverlay
} from '3d-tiles-renderer/plugins'
import { MathUtils, Matrix4, Object3D, Quaternion, Vector2, Vector3, WebGLRenderer } from 'three'
import { fetchTerrainHeight } from './fetchTerrainHeight'
import { createGlobeFlight, FLIGHT_SECONDS } from './globeFlight'
import type { GlobePose } from './globeFlight'
import { createGlobePins } from './globePins'
import type { PinSite } from './globePins'
import { createGlobeSky } from './globeSky'
import { spinPose } from './globeSpin'
import { createKeyboardFlight } from './keyboardFlight'
import { placePin } from './pinProjection'
import { robustScanBase } from './scanBase'
import { dayOfYearFromDate } from './solarPosition'
import type { PinPlacement } from './pinProjection'
import { createPrefetchView } from './prefetchView'
import {
  accentColor,
  createSceneCore,
  createSplatTiles,
  DEBUG_LOOK_DISTANCE,
  KEYBOARD_HINT,
  prefersReducedMotion,
  tilesDebugInfo,
  toVec3,
  trackLoadStatus,
  WALK_HINT
} from './sceneShared'
import type { SplatSceneDebugInfo, SplatSceneStatus } from './sceneShared'
import type { SplatTileset } from './SplatTileset'
import { tagSides } from './tagSide'
import { loadVoxelGrid } from './voxelGrid'
import type { VoxelGrid } from './voxelGrid'
import { createWalk } from './walkMode'
import type { Walk, WalkHandle, WalkState } from './walkMode'

const ESRI_WORLD_IMAGERY =
  'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const ESRI_WORLD_IMAGERY_LEVELS = 18
/** AWS Open Data terrain tiles: free, keyless, global. About 30 m resolution around Crete. */
const AWS_TERRARIUM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const AWS_TERRARIUM_MAX_ZOOM = 15
/** Far enough to see the whole globe before the controls first adjust it. */
const GLOBE_FAR = 2e7
/**
 * The opening view: high above Europe, a little east of the scans. The globe turns eastward from
 * here, so both sites cross the disc and stay in view for the first half minute.
 */
const HOME = { latDeg: 40, lonDeg: 25, heightM: 1.3e7 }
/** The most of the viewer's narrower side the globe may span at home, so phones see all of it. */
const HOME_MAX_SPAN = 0.85
/**
 * Closest the globe camera may get, in metres: to the point it zooms towards, and above the
 * terrain. GlobeControls keeps the near plane at least 1 m, so going closer would clip the splats.
 */
const GLOBE_MIN_DISTANCE = 1
const GLOBE_LABEL = `3-D globe of the journal's scans. Drag to rotate, scroll to zoom. ${KEYBOARD_HINT}`

export interface GlobePin {
  latitude: number
  longitude: number
  /** Moved to the pin's place on screen every frame, and hidden while it can't be seen. */
  element: HTMLElement
}

export interface GlobeSceneOptions {
  container: HTMLElement
  /** Loading state of whatever is being shown: the globe at home, or the scan flown to. */
  onStatus: (status: SplatSceneStatus) => void
  /** Called as walking begins, as the mouse is captured or let go, and with null as it ends. */
  onWalk: (walk: WalkState | null) => void
}

export interface GlobeSceneHandle extends WalkHandle {
  setPins: (pins: readonly GlobePin[]) => void
  /** Loads a georeferenced scan, if it isn't already, and flies to its starting camera. */
  flyTo: (tileset: SplatTileset) => void
  /** Flies back to the opening view. */
  flyHome: () => void
  /** Jumps to the current view's starting camera: home, or the scan flown to. */
  resetView: () => void
  /** Stops drawing while another scene is shown in place of the globe. */
  pause: () => void
  resume: () => void
  getDebugInfo: () => SplatSceneDebugInfo
  dispose: () => void
}

/** `_getPointBelowCamera` is internal to EnvironmentControls (3d-tiles-renderer 0.5.3). */
interface ControlsInternals {
  _getPointBelowCamera: (point?: Vector3, up?: Vector3) => unknown
}

/**
 * Every frame the controls cast a ray straight down and lift the camera to `cameraRadius` above
 * the first hit. Over a splat scan that hit is a splat, often a stray one, and it changes as the
 * camera pans, so the camera bobs. This makes the height check see the terrain only. Drag and zoom
 * still pivot on whatever is under the cursor, splats included.
 */
function collideWithTerrainOnly(controls: GlobeControls, terrain: Object3D) {
  const internals = controls as unknown as ControlsInternals
  const pointBelowCamera = internals._getPointBelowCamera.bind(controls)
  internals._getPointBelowCamera = (point, up) => {
    const { scene } = controls
    controls.setScene(terrain)
    try {
      return pointBelowCamera(point, up)
    } finally {
      controls.setScene(scene)
    }
  }
}

/** A camera pose in a scan's local east-north-up frame (+Z up), placed on the globe. */
function scanPose({ camera }: SplatTileset, localToWorld: Matrix4): GlobePose {
  const position = new Vector3(...camera.position).applyMatrix4(localToWorld)
  const lookAt = new Vector3(...camera.lookAt).applyMatrix4(localToWorld)
  const up = new Vector3(0, 0, 1).transformDirection(localToWorld)
  const rotation = new Matrix4().lookAt(position, lookAt, up)
  return { position, quaternion: new Quaternion().setFromRotationMatrix(rotation) }
}

interface Scan {
  tiles: TilesRenderer
  getStatus: () => SplatSceneStatus
  /** The scan's local frame on the globe, once its root tileset has loaded and been pinned. */
  frame: Promise<Matrix4>
}

type View =
  | { kind: 'home' }
  | {
      kind: 'scan'
      tileset: SplatTileset
      frame: Matrix4
      /** For scans that are explored on foot. */
      walk: Walk | null
    }

/**
 * A satellite-imagery globe with terrain, the journal's georeferenced scans placed on it, and HTML
 * pins that follow their sites.
 *
 * Each scan is pinned to the terrain when it loads: its heights rarely match the terrain's (GNSS
 * heights are above the ellipsoid, Terrarium heights above sea level), so it is moved along the
 * local vertical until its base sits on the ground, plus `verticalOffset`. The base comes from the
 * leaf tiles, not the root box, so stray splats far from the scan don't throw it off.
 *
 * A scan with a voxel grid is explored on foot (see walkMode.ts): the flight ends at eye height, and
 * the walk then has the camera until the visitor leaves. Any other scan keeps the globe's controls.
 *
 * WebGLRenderer, not WebGPU: the terrain plugin raises the ground by patching GLSL in
 * `onBeforeCompile`, which WebGPURenderer never calls, so the terrain would render flat.
 */
export function createGlobeScene({
  container,
  onStatus,
  onWalk
}: GlobeSceneOptions): GlobeSceneHandle {
  // A reversed depth buffer keeps depth precise across planet-scale near/far ranges.
  const renderer = new WebGLRenderer({
    antialias: false,
    alpha: true,
    premultipliedAlpha: true,
    reversedDepthBuffer: true
  })

  // Assigned straight after the core is made; the first frame runs later, in an animation frame.
  let onFrame: (deltaSeconds: number) => boolean = () => false
  let beforeRender: () => void = () => {}
  const core = createSceneCore({
    container,
    renderer,
    onFrame: (deltaSeconds) => onFrame(deltaSeconds),
    beforeRender: () => beforeRender()
  })
  const { scene, camera, canvas, requestRender } = core
  canvas.setAttribute('aria-label', GLOBE_LABEL)

  const surface = new TilesRenderer()
  surface.registerPlugin(
    new TerrariumMeshPlugin({
      url: AWS_TERRARIUM,
      maxZoom: AWS_TERRARIUM_MAX_ZOOM,
      overlay: new XYZTilesOverlay({
        url: ESRI_WORLD_IMAGERY,
        levels: ESRI_WORLD_IMAGERY_LEVELS
      }),
      applyOverlayTexture: true,
      // The scene has no lights, and the imagery already carries natural shading.
      unlit: true
    })
  )
  surface.registerPlugin(new TilesFadePlugin())
  surface.registerPlugin(new TileCompressionPlugin())
  const { ellipsoid } = surface

  // Each status goes to the page only while its view is the one shown.
  let homeStatus: SplatSceneStatus = { kind: 'loading', progress: 0 }
  let shownScan: Scan | null = null
  trackLoadStatus(
    surface,
    (status) => {
      homeStatus = status
      if (!shownScan) onStatus(status)
    },
    'The globe could not be loaded.'
  )
  core.addTiles(surface)

  const controls = new GlobeControls(scene, camera, canvas)
  controls.setEllipsoid(ellipsoid, surface.group)
  collideWithTerrainOnly(controls, surface.group)
  controls.minDistance = GLOBE_MIN_DISTANCE
  controls.cameraRadius = GLOBE_MIN_DISTANCE
  controls.enableDamping = !prefersReducedMotion()
  controls.addEventListener('change', requestRender)

  camera.far = GLOBE_FAR
  camera.updateProjectionMatrix()

  /** The usual height, or higher where a narrow viewer would cut off the globe's sides. */
  const homeHeight = () => {
    const halfHeight = Math.tan(MathUtils.degToRad(camera.fov / 2))
    const halfAngle = Math.atan(halfHeight * Math.min(camera.aspect, 1))
    const radius = ellipsoid.radius.x
    return Math.max(HOME.heightM, radius / Math.sin(HOME_MAX_SPAN * halfAngle) - radius)
  }

  const homePose = (): GlobePose => {
    const position = ellipsoid.getCartographicToPosition(
      MathUtils.degToRad(HOME.latDeg),
      MathUtils.degToRad(HOME.lonDeg),
      homeHeight(),
      new Vector3()
    )
    // North up: the Earth's axis, seen from above the mid-latitudes.
    const rotation = new Matrix4().lookAt(position, new Vector3(), new Vector3(0, 0, 1))
    return { position, quaternion: new Quaternion().setFromRotationMatrix(rotation) }
  }

  let view: View = { kind: 'home' }
  const viewPose = () => {
    if (view.kind === 'home') return homePose()
    return view.walk?.startPose() ?? scanPose(view.tileset, view.frame)
  }

  // ── Walking ────────────────────────────────────────────────────
  const accent = accentColor(container)
  /** The walk that has the camera, once its flight has landed. */
  let walking: Walk | null = null

  const beginWalk = () => {
    if (view.kind !== 'scan' || !view.walk) return
    walking = view.walk
    // The walk drives the camera; the globe controls would fight it.
    controls.enabled = false
    walking.begin()
    onWalk({ captured: document.pointerLockElement === canvas })
    // The pin that opened the scan is gone, so the keys would otherwise go nowhere.
    if (document.activeElement === document.body) canvas.focus({ preventScroll: true })
  }

  /** Hands the camera back. The controls refit the clip planes when they next adjust it. */
  const leaveScan = () => {
    if (view.kind === 'scan') view.walk?.dispose()
    if (!walking) return
    walking = null
    controls.enabled = true
    controls.resetState()
    onWalk(null)
  }

  // ── Idle rotation ──────────────────────────────────────────────
  // The globe turns until the visitor first takes over, then stays still for the rest of the visit.
  let spinning = !prefersReducedMotion()
  const stopSpinning = () => {
    spinning = false
  }
  canvas.addEventListener('pointerdown', stopSpinning)
  canvas.addEventListener('wheel', stopSpinning, { passive: true })
  canvas.addEventListener('keydown', ({ key }) => {
    // Tab only moves focus past the globe.
    if (key !== 'Tab') stopSpinning()
  })

  // ── Camera flights ─────────────────────────────────────────────
  let flight: { poseAt: ReturnType<typeof createGlobeFlight>; elapsed: number } | null = null
  const flightPose: GlobePose = { position: new Vector3(), quaternion: new Quaternion() }

  const prefetch = createPrefetchView()
  const prefetchPose = (tiles: TilesRenderer, pose: GlobePose) => {
    prefetch.show(tiles, pose, camera, renderer.getSize(new Vector2()))
  }

  const placeCamera = ({ position, quaternion }: GlobePose) => {
    camera.position.copy(position)
    camera.quaternion.copy(quaternion)
    camera.updateMatrixWorld()
  }

  const endFlight = () => {
    flight = null
    prefetch.clear()
    controls.enabled = true
    controls.resetState()
  }

  const jumpTo = (pose: GlobePose) => {
    if (flight) endFlight()
    prefetch.clear()
    placeCamera(pose)
    controls.adjustCamera(camera)
    controls.resetState()
    requestRender()
  }

  const flyToPose = (pose: GlobePose) => {
    if (prefersReducedMotion()) {
      jumpTo(pose)
      beginWalk()
      return
    }
    const from = { position: camera.position.clone(), quaternion: camera.quaternion.clone() }
    flight = { poseAt: createGlobeFlight(ellipsoid, from, pose), elapsed: 0 }
    // The flight drives the camera; the controls would fight it.
    controls.enabled = false
    requestRender()
  }

  jumpTo(homePose())

  // ── Scans ──────────────────────────────────────────────────────
  const scans = new Map<SplatTileset, Scan>()
  const pinning = new AbortController()

  /** Moves the scan onto the terrain and resolves with its local frame on the globe. */
  async function pinToTerrain(tiles: TilesRenderer, tileset: SplatTileset): Promise<Matrix4> {
    const root = tiles.root
    const rootTransform = root?.transform ? new Matrix4().fromArray(root.transform) : new Matrix4()
    const base = robustScanBase(root)?.applyMatrix4(rootTransform)
    if (!base) return rootTransform
    const { lat, lon, height } = ellipsoid.getPositionToCartographic(base, {})

    // Hidden while pinning so the scan doesn't visibly drop into place.
    tiles.group.visible = false
    try {
      const groundM = await fetchTerrainHeight(
        AWS_TERRARIUM,
        MathUtils.radToDeg(lat),
        MathUtils.radToDeg(lon),
        AWS_TERRARIUM_MAX_ZOOM,
        pinning.signal
      )
      const up = ellipsoid.getPositionToNormal(base, new Vector3())
      tiles.group.position.copy(up).multiplyScalar(groundM - height + tileset.verticalOffset)
      tiles.group.updateMatrixWorld(true)
      // The camera pose is relative to the scan, so it moves with it.
      return new Matrix4().makeTranslation(tiles.group.position).multiply(rootTransform)
    } catch (error) {
      if (!pinning.signal.aborted) {
        console.warn('Could not pin the scene to the terrain; showing it at its own height.', error)
      }
      return rootTransform
    } finally {
      tiles.group.visible = true
      requestRender()
    }
  }

  function loadScan(tileset: SplatTileset): Scan {
    let resolveFrame: (frame: Matrix4) => void = () => {}
    let rejectFrame: (error: Error) => void = () => {}
    const frame = new Promise<Matrix4>((resolve, reject) => {
      resolveFrame = resolve
      rejectFrame = reject
    })
    // Failures are reported through the status; this only stops the rejection going unhandled.
    frame.catch(() => {})

    let status: SplatSceneStatus = { kind: 'loading', progress: 0 }
    // Null while createSplatTiles reports its first status, which it does synchronously.
    let scan: Scan | null = null
    const tiles = createSplatTiles(tileset.url, (next) => {
      status = next
      if (scan && shownScan === scan) onStatus(next)
    })
    scan = { tiles, frame, getStatus: () => status }
    tiles.addEventListener('load-root-tileset', () => {
      // Before the first tile is requested, so the scan isn't reported ready with only that one.
      if (shownScan === scan && tiles.root?.transform) {
        prefetchPose(tiles, scanPose(tileset, new Matrix4().fromArray(tiles.root.transform)))
      }
      void pinToTerrain(tiles, tileset).then(resolveFrame)
    })
    tiles.addEventListener('load-error', ({ tile }) => {
      if (tile === null || tile === tiles.root) rejectFrame(new Error('The scan did not load.'))
    })
    core.addTiles(tiles)
    scans.set(tileset, scan)
    return scan
  }

  const grids = new Map<SplatTileset, Promise<VoxelGrid | null>>()

  /** The scan's voxel grid, or null without one. Failing to load costs walking, not the scan. */
  const loadGrid = (tileset: SplatTileset) => {
    if (!tileset.mesh) return null
    let grid = grids.get(tileset)
    if (!grid) {
      grid = loadVoxelGrid(tileset.mesh, pinning.signal).catch((error: unknown) => {
        if (!pinning.signal.aborted) {
          console.warn('Could not load the voxel grid; showing the scan without walking.', error)
        }
        // Tried again the next time the scan is opened.
        grids.delete(tileset)
        return null
      })
      grids.set(tileset, grid)
    }
    return grid
  }

  // Bumped by every navigation, so a scan that finishes loading after the user has moved on
  // doesn't pull the camera back to it.
  let navigation = 0

  const flyTo = (tileset: SplatTileset) => {
    stopSpinning()
    const token = ++navigation
    prefetch.clear()
    const scan = scans.get(tileset) ?? loadScan(tileset)
    shownScan = scan
    onStatus(scan.getStatus())
    canvas.setAttribute(
      'aria-label',
      `3-D scene: ${tileset.title}. Drag to rotate, scroll to zoom. ${KEYBOARD_HINT}`
    )
    scan.frame
      .then((frame) => {
        // Pinning moved the scan, and the voxel grid may still be loading.
        if (token === navigation) prefetchPose(scan.tiles, scanPose(tileset, frame))
      })
      .catch(() => {})
    Promise.all([scan.frame, loadGrid(tileset)])
      .then(([frame, grid]) => {
        if (token !== navigation) return
        const walk =
          grid &&
          createWalk({
            scene,
            camera,
            canvas,
            tileset,
            grid,
            splats: scan.tiles.group,
            frame,
            wireframeColor: accent,
            onCapture: (captured) => onWalk({ captured }),
            requestRender
          })
        leaveScan()
        view = { kind: 'scan', tileset, frame, walk }
        if (walk) {
          canvas.setAttribute('aria-label', `3-D scene: ${tileset.title}. ${WALK_HINT}`)
        }
        const pose = viewPose()
        prefetchPose(scan.tiles, pose)
        flyToPose(pose)
      })
      .catch(() => {})
  }

  const flyHome = () => {
    navigation++
    prefetch.clear()
    leaveScan()
    shownScan = null
    view = { kind: 'home' }
    onStatus(homeStatus)
    canvas.setAttribute('aria-label', GLOBE_LABEL)
    flyToPose(homePose())
  }

  // ── Pins ───────────────────────────────────────────────────────
  const markers = createGlobePins(scene, accent)
  let pins: { element: HTMLElement; site: PinSite; placement: PinPlacement }[] = []

  const setPins = (next: readonly GlobePin[]) => {
    pins = next.map(({ latitude, longitude, element }) => {
      const lat = MathUtils.degToRad(latitude)
      const lon = MathUtils.degToRad(longitude)
      return {
        element,
        placement: { x: 0, y: 0, visible: false },
        site: {
          point: ellipsoid.getCartographicToPosition(lat, lon, 0, new Vector3()),
          normal: ellipsoid.getCartographicToNormal(lat, lon, new Vector3())
        }
      }
    })
    markers.setSites(pins.map(({ site }) => site))
    requestRender()
  }

  /** Fits the 3-D pins to this frame and keeps each button over its pin's head. */
  const placePins = () => {
    const heads = markers.update(camera)
    const { clientWidth, clientHeight } = container
    pins.forEach(({ site, placement }, index) => {
      const head = heads[index] ?? site.point
      placePin(head, site.normal, camera, clientWidth, clientHeight, placement)
    })
    const sides = tagSides(
      pins.map(({ placement }) => placement),
      clientWidth
    )
    pins.forEach(({ element, placement }, index) => {
      // The button is hidden with its pin's foot, once the site has turned past the horizon.
      element.hidden = !placement.visible
      element.style.translate = `${placement.x}px ${placement.y}px`
      element.dataset.side = sides[index]
      // Buttons stay hidden until first placed here, so they don't flash in the corner.
      element.dataset.placed = ''
    })
  }

  /** The globe holds still while a pin is pointed at or focused, so it doesn't slide away. */
  const isPinHeld = () => pins.some(({ element }) => element.matches(':hover, :focus-visible'))

  // ── Sky ────────────────────────────────────────────────────────
  // Near the ground, a daylight sky lit for the scan's month; from orbit, the dark of space.
  const sky = createGlobeSky(scene, ellipsoid)
  const skyDay = () => dayOfYearFromDate(view.kind === 'scan' ? view.tileset.date : '')

  beforeRender = () => {
    sky.update(camera, skyDay())
    placePins()
  }

  // ── Keyboard and frame loop ────────────────────────────────────
  const sceneOrigin = new Vector3()
  const cartographic = { lat: 0, lon: 0, height: 0 }

  const keyboard = createKeyboardFlight({
    canvas,
    camera,
    getUp: (target) => ellipsoid.getPositionToNormal(camera.position, target),
    getSpeed() {
      // About 5 m/s when 10 m from a scan, and fast enough to cross the globe from orbit.
      if (view.kind === 'scan') {
        sceneOrigin.setFromMatrixPosition(view.frame)
        return Math.max(1, 0.5 * camera.position.distanceTo(sceneOrigin))
      }
      ellipsoid.getPositionToCartographic(camera.position, cartographic)
      return Math.max(1, 0.5 * cartographic.height)
    },
    // GlobeControls reads the camera afresh every frame, and still keeps it above the terrain.
    onMove: () => {}
  })

  onFrame = (deltaSeconds) => {
    if (flight) {
      flight.elapsed += deltaSeconds
      const t = Math.min(flight.elapsed / FLIGHT_SECONDS, 1)
      placeCamera(flight.poseAt(t, flightPose))
      // Keeps the clip planes fitted and the camera above the terrain on the way.
      controls.adjustCamera(camera)
      if (t >= 1) {
        endFlight()
        beginWalk()
      }
      return true
    }
    if (walking) return walking.update(deltaSeconds)
    const spun = spinning && homeStatus.kind === 'ready' && !isPinHeld()
    if (spun) {
      spinPose(camera, deltaSeconds)
      camera.updateMatrixWorld()
    }
    const moved = keyboard.update(deltaSeconds)
    controls.update()
    return spun || moved
  }

  // ── Debug ──────────────────────────────────────────────────────
  const getDebugInfo = (): SplatSceneDebugInfo => {
    // Scan views report in the scan's frame, so the pose can be pasted into `SplatTileset.camera`.
    const worldToLocal = view.kind === 'scan' ? view.frame.clone().invert() : new Matrix4()
    const position = camera.position.clone().applyMatrix4(worldToLocal)
    const forward = camera.getWorldDirection(new Vector3()).transformDirection(worldToLocal)
    const lookAt = position.clone().addScaledVector(forward, DEBUG_LOOK_DISTANCE)
    ellipsoid.getPositionToCartographic(camera.position, cartographic)
    return {
      position: toVec3(position),
      lookAt: toVec3(lookAt),
      // East-north-up: +X east, +Y north, +Z up.
      headingDeg: (MathUtils.radToDeg(Math.atan2(forward.x, forward.y)) + 360) % 360,
      pitchDeg: MathUtils.radToDeg(Math.atan2(forward.z, Math.hypot(forward.x, forward.y))),
      geo: {
        latDeg: MathUtils.radToDeg(cartographic.lat),
        lonDeg: MathUtils.radToDeg(cartographic.lon),
        heightM: cartographic.height
      },
      ...tilesDebugInfo(shownScan?.tiles ?? surface)
    }
  }

  return {
    setPins,
    flyTo,
    flyHome,
    resetView() {
      stopSpinning()
      jumpTo(viewPose())
      beginWalk()
    },
    setWireframe(visible) {
      if (view.kind === 'scan') view.walk?.setWireframe(visible)
    },
    setCursor(visible) {
      if (view.kind === 'scan') view.walk?.setCursor(visible)
    },
    setTouchInput(input) {
      walking?.setTouchInput(input)
    },
    pause() {
      stopSpinning()
      core.stop()
    },
    resume: core.start,
    getDebugInfo,
    dispose() {
      navigation++
      prefetch.clear()
      pinning.abort()
      if (view.kind === 'scan') view.walk?.dispose()
      keyboard.dispose()
      controls.dispose()
      markers.dispose()
      sky.dispose()
      core.dispose()
    }
  }
}
