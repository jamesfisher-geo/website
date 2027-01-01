import { Group, Matrix4, Mesh, MeshBasicMaterial, Quaternion, TorusGeometry, Vector3 } from 'three'
import type { Object3D, Scene } from 'three'
import { combineNormals, sampleSplats, sampleVoxels } from './surfaceAngle'
import type { VoxelGrid } from './voxelGrid'

/** The circle's radius as a share of its distance, so it keeps one size on screen. */
const CIRCLE_SCALE = 0.03
/** Half the line's thickness, in circle radii, and that of the dark edge around it. */
const LINE = 0.065
const EDGE = 0.1
/** Above the splats and the wireframe. */
const RENDER_ORDER = 20
/** How quickly the circle turns to a new angle, per second. */
const TURN_RATE = 14
/** Settled once this close, in radians. */
const SETTLED = 0.002

/** Reading the splats is the slow part: at most this often in seconds while moving, or at rest. */
const SPLAT_INTERVAL = 0.1
const SPLAT_INTERVAL_AT_REST = 1
/** And never more than this share of the time, however slow the device. */
const SPLAT_TIME_SHARE = 0.1

export interface SurfaceCursorOptions {
  scene: Scene
  grid: VoxelGrid
  /** The scan's splats, as loaded so far. */
  splats: Object3D
  worldFromGrid: Matrix4
}

export interface SurfaceCursor {
  /**
   * Lays the circle on the surface in the line of sight, given in the grid's frame. `moved` says
   * whether the view has changed. Returns true if the circle has.
   */
  update: (deltaSeconds: number, eye: Vector3, direction: Vector3, moved: boolean) => boolean
  dispose: () => void
}

/**
 * A white circle lying flat on whatever is in the middle of the view, so its shape shows the
 * surface's angle: round when faced squarely, a narrow ellipse when seen along the surface. The
 * voxels give the place and a first angle every frame, and the splats refine it a few times a
 * second.
 */
export function createSurfaceCursor({
  scene,
  grid,
  splats,
  worldFromGrid
}: SurfaceCursorOptions): SurfaceCursor {
  const gridFromWorld = worldFromGrid.clone().invert()
  const turnToWorld = new Quaternion().setFromRotationMatrix(worldFromGrid)

  // Tubes rather than flat rings, so the circle doesn't vanish edge-on.
  const parts = [
    { tube: EDGE, color: 'black', opacity: 0.25 },
    { tube: LINE, color: 'white', opacity: 0.6 }
  ].map(({ tube, color, opacity }, index) => {
    const mesh = new Mesh(
      new TorusGeometry(1, tube, 8, 64),
      new MeshBasicMaterial({
        color,
        opacity,
        transparent: true,
        depthTest: false,
        depthWrite: false
      })
    )
    mesh.renderOrder = RENDER_ORDER + index
    mesh.raycast = () => {}
    return mesh
  })
  const circle = new Group()
  circle.name = 'surface cursor'
  circle.visible = false
  circle.add(...parts)
  scene.add(circle)

  /** The splats' latest angle, and where it was measured. */
  let refined: { point: Vector3; normal: Vector3 | null } | null = null
  let sinceSplats = Infinity
  let splatPause = 0
  let stale = true
  let turning = false

  const circleAxis = new Vector3(0, 0, 1)
  const turn = new Quaternion()

  return {
    update(deltaSeconds, eye, direction, moved) {
      sinceSplats += deltaSeconds
      stale ||= moved
      const wait = Math.max(stale ? SPLAT_INTERVAL : SPLAT_INTERVAL_AT_REST, splatPause)
      const readSplats = sinceSplats >= wait
      if (!moved && !readSplats && !turning) return false

      const wasVisible = circle.visible
      const sample = sampleVoxels(grid, eye, direction)
      circle.visible = sample !== null
      if (!sample) {
        turning = false
        return wasVisible
      }

      if (readSplats) {
        const start = performance.now()
        const normal = sampleSplats(splats, worldFromGrid, gridFromWorld, eye, sample)
        splatPause = (performance.now() - start) / 1000 / SPLAT_TIME_SHARE
        refined = { point: sample.point, normal }
        sinceSplats = 0
        stale = false
      }
      // A splat angle holds for the patch it was measured on.
      const nearby = refined && refined.point.distanceTo(sample.point) < sample.patch / 2
      const normal = combineNormals(sample.normal, nearby ? refined!.normal : null)

      circle.position.copy(sample.point).applyMatrix4(worldFromGrid)
      circle.scale.setScalar(CIRCLE_SCALE * sample.distance)
      turn.setFromUnitVectors(circleAxis, normal).premultiply(turnToWorld)
      // A circle that has just appeared has no earlier angle to turn from.
      const angle = wasVisible ? circle.quaternion.angleTo(turn) : 0
      turning = angle > SETTLED
      if (angle > SETTLED) circle.quaternion.slerp(turn, 1 - Math.exp(-TURN_RATE * deltaSeconds))
      else circle.quaternion.copy(turn)
      return moved || !wasVisible || angle > SETTLED
    },
    dispose() {
      circle.removeFromParent()
      for (const { geometry, material } of parts) {
        geometry.dispose()
        material.dispose()
      }
    }
  }
}
