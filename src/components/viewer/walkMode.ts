import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { ColorRepresentation, Object3D, PerspectiveCamera, Scene } from 'three'
import type { GlobePose } from './globeFlight'
import type { SplatTileset, Vec3 } from './SplatTileset'
import { createSurfaceCursor } from './surfaceCursor'
import type { SurfaceCursor } from './surfaceCursor'
import type { GridPoint, VoxelGrid } from './voxelGrid'
import { createVoxelWireframe } from './voxelWireframe'
import { createWalkControls } from './walkControls'
import type { Look, TouchInput, WalkControls } from './walkControls'
import { BODY, createWalker, EYE_HEIGHT } from './walker'

/** Close enough that ground and walls at arm's length aren't cut away, in metres. */
const WALK_NEAR = 0.05
/** How quickly the view settles from the scan's camera to the visitor's own eyes, per second. */
const SETTLE_RATE = 5
/** Settled once this close, in metres. */
const SETTLED = 0.001

/** Grids are +Y up, as in glTF. Scans on the globe are +Z up: east, north, up. */
const GLOBE_SCAN_FROM_GRID = new Matrix4().makeRotationX(Math.PI / 2)

/** Scans in a scene of their own are +Y up already, like the grid. */
function gridFromScan([x, y, z]: Vec3, globe: boolean): GridPoint {
  return globe ? { x, y: z, z: -y } : { x, y, z }
}

/** How a visitor on foot is looking around. */
export interface WalkState {
  /** The mouse is captured, and turns the view. */
  captured: boolean
}

/** What a scene with a walk in it offers the page. Each does nothing while nobody is walking. */
export interface WalkHandle {
  /** Draws the edges of the voxels underfoot. */
  setWireframe: (visible: boolean) => void
  /** Shows the circle that lies at the surface's angle in the middle of the view. */
  setCursor: (visible: boolean) => void
  /** Walks and jumps for the on-screen controls. */
  setTouchInput: (input: TouchInput) => void
}

/** Where a scan's starting camera looks, in the grid's frame. */
export function startLook({ camera, globe }: Pick<SplatTileset, 'camera' | 'globe'>): Look {
  const from = gridFromScan(camera.position, globe)
  const to = gridFromScan(camera.lookAt, globe)
  const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z]
  return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }
}

export interface WalkOptions {
  scene: Scene
  camera: PerspectiveCamera
  canvas: HTMLElement
  tileset: SplatTileset
  grid: VoxelGrid
  /** The scan's splats, for measuring the surface. */
  splats: Object3D
  /** The scan's local frame in the scene. */
  frame: Matrix4
  wireframeColor: ColorRepresentation
  onCapture: (captured: boolean) => void
  requestRender: () => void
}

export interface Walk {
  /** The view at the start, for the camera to fly to. */
  startPose: () => GlobePose
  /** Puts the visitor at the start and hands them the camera. */
  begin: () => void
  /** Moves the camera, once begun. Returns true if the view changed. */
  update: (deltaSeconds: number) => boolean
  setTouchInput: (input: TouchInput) => void
  setWireframe: (visible: boolean) => void
  /** Shows the circle that lies on the surface in the middle of the view. */
  setCursor: (visible: boolean) => void
  dispose: () => void
}

/**
 * Walking around inside a scan on foot. Null if its grid has nowhere to stand.
 *
 * It opens on exactly the scan's starting camera, though the nearest place to stand may put the eyes
 * a little elsewhere. The view settles there once the visitor first walks or jumps.
 */
export function createWalk({
  scene,
  camera,
  canvas,
  tileset,
  grid,
  splats,
  frame,
  wireframeColor,
  onCapture,
  requestRender
}: WalkOptions): Walk | null {
  const opening = gridFromScan(tileset.camera.position, tileset.globe)
  const spawn = grid.nearestStanding(opening, BODY)
  if (!spawn) return null

  const walker = createWalker(grid, spawn)
  const start = startLook(tileset)
  const worldFromGrid = frame.clone()
  if (tileset.globe) worldFromGrid.multiply(GLOBE_SCAN_FROM_GRID)
  const turnToWorld = new Quaternion().setFromRotationMatrix(worldFromGrid)
  const euler = new Euler(0, 0, 0, 'YXZ')

  const place = (
    target: { position: Vector3; quaternion: Quaternion },
    { x, y, z }: GridPoint,
    { yaw, pitch }: Look
  ) => {
    target.position.set(x, y, z).applyMatrix4(worldFromGrid)
    target.quaternion.setFromEuler(euler.set(pitch, yaw, 0)).premultiply(turnToWorld)
  }

  let controls: WalkControls | null = null
  let wireframe: ReturnType<typeof createVoxelWireframe> | null = null
  let cursor: SurfaceCursor | null = null
  const eye = new Vector3()
  const sight = new Vector3()

  /** From the visitor's eyes to the opening view, until they have settled. */
  const offset = new Vector3()
  let settling = false

  const follow = () => {
    if (!controls) return
    eye.set(walker.feet.x, walker.eyeY, walker.feet.z).add(offset)
    place(camera, eye, controls.look)
    camera.updateMatrixWorld()
  }

  return {
    startPose() {
      const pose = { position: new Vector3(), quaternion: new Quaternion() }
      place(pose, opening, start)
      return pose
    },
    begin() {
      walker.respawn()
      offset.set(opening.x - spawn.x, opening.y - spawn.y - EYE_HEIGHT, opening.z - spawn.z)
      settling = false
      if (controls) Object.assign(controls.look, start)
      else controls = createWalkControls(canvas, start, onCapture)
      camera.near = WALK_NEAR
      camera.updateProjectionMatrix()
      follow()
      requestRender()
    },
    update(deltaSeconds) {
      if (!controls) return false
      const turned = controls.update(deltaSeconds)
      const moved = walker.update(deltaSeconds, controls.input, controls.look.yaw)
      settling ||= moved && offset.lengthSq() > 0
      const changed = turned || moved || settling
      if (settling) {
        offset.multiplyScalar(Math.exp(-SETTLE_RATE * deltaSeconds))
        if (offset.length() < SETTLED) {
          offset.set(0, 0, 0)
          settling = false
        }
      }
      if (changed) follow()
      if (!cursor) return changed
      const { yaw, pitch } = controls.look
      sight.set(0, 0, -1).applyEuler(euler.set(pitch, yaw, 0))
      return cursor.update(deltaSeconds, eye, sight, changed) || changed
    },
    setTouchInput(input) {
      controls?.setTouchInput(input)
    },
    setWireframe(visible) {
      if (visible && !wireframe) {
        wireframe = createVoxelWireframe(grid, wireframeColor)
        const { origin, voxelSize } = grid
        wireframe.group.matrixAutoUpdate = false
        wireframe.group.matrix
          .copy(worldFromGrid)
          .multiply(new Matrix4().makeTranslation(origin.x, origin.y, origin.z))
          .multiply(new Matrix4().makeScale(voxelSize, voxelSize, voxelSize))
        scene.add(wireframe.group)
      }
      if (wireframe) wireframe.group.visible = visible
      requestRender()
    },
    setCursor(visible) {
      if (visible) cursor ??= createSurfaceCursor({ scene, grid, splats, worldFromGrid })
      else {
        cursor?.dispose()
        cursor = null
      }
      requestRender()
    },
    dispose() {
      controls?.dispose()
      controls = null
      cursor?.dispose()
      cursor = null
      wireframe?.dispose()
      wireframe = null
    }
  }
}
