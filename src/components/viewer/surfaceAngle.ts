import { MathUtils, Matrix3, Matrix4, Raycaster, Vector3 } from 'three'
import type { Object3D } from 'three'
import type { GridPoint, VoxelGrid } from './voxelGrid'

/** How far away a surface can still be measured, in metres. */
const MAX_DISTANCE = 60
/** The patch measured is about the size of the cursor's circle, within these limits in metres. */
const PATCH_PER_METRE = 0.03
/** Wide enough to cross a few voxel steps, even on a gentle slope. */
const MIN_PATCH = 0.3
const MIN_PATCH_VOXELS = 4
const MAX_PATCH = 0.6
const MIN_VOXELS = 6

/** Splat samples: the middle of the patch, and a ring around it. */
const RING_SAMPLES = 8
const RING_SHARE = 0.7
const MIN_SPLATS = 5
/** Splats further than this from the voxels' plane are strays, in metres. */
const SPLAT_REACH = 0.12
/** A splat angle further than this from the voxels' is not believed. */
const MAX_DISAGREEMENT = MathUtils.degToRad(35)
/** The splats follow the surface more finely than 5 cm voxels can. */
const SPLAT_WEIGHT = 2

const covariance = new Matrix3()
const spread = new Vector3()

/**
 * The direction square to the plane that best fits some points, or null if they don't spread out
 * into a plane. Its sign is arbitrary.
 */
export function fitNormal(points: readonly GridPoint[]): Vector3 | null {
  if (points.length < 3) return null
  const middle = new Vector3()
  for (const point of points) middle.add(spread.copy(point))
  middle.divideScalar(points.length)

  let [xx, xy, xz, yy, yz, zz] = [0, 0, 0, 0, 0, 0]
  for (const point of points) {
    const { x, y, z } = spread.copy(point).sub(middle)
    xx += x * x
    xy += x * y
    xz += x * z
    yy += y * y
    yz += y * z
    zz += z * z
  }
  const trace = xx + yy + zz
  if (trace === 0) return null
  // Points in a line would fit any plane through it.
  const minors = xx * yy - xy * xy + (xx * zz - xz * xz) + (yy * zz - yz * yz)
  if (minors < 1e-4 * trace * trace) return null

  // The least spread-out direction of the points is the most spread-out one of (trace - spread).
  // Squaring that matrix over and over leaves only that direction in its columns.
  covariance.set(trace - xx, -xy, -xz, -xy, trace - yy, -yz, -xz, -yz, trace - zz)
  for (let i = 0; i < 10; i++) {
    covariance.multiplyScalar(1 / Math.max(...covariance.elements.map(Math.abs)))
    covariance.multiply(covariance.clone())
  }
  const columns = [0, 1, 2].map((i) => new Vector3().setFromMatrix3Column(covariance, i))
  columns.sort((a, b) => b.lengthSq() - a.lengthSq())
  return columns[0]!.normalize()
}

export interface SurfaceSample {
  /** Where the line of sight meets the voxels, in the grid's frame. */
  point: Vector3
  distance: number
  /** Square to the surface there, towards the viewer. */
  normal: Vector3
  /** Radius of the patch the angle was measured over, in metres. */
  patch: number
}

/** The surface in the line of sight, as the voxels have it. Null where there is none. */
export function sampleVoxels(
  grid: VoxelGrid,
  eye: Vector3,
  direction: Vector3
): SurfaceSample | null {
  const distance = grid.raycast(eye, direction, MAX_DISTANCE)
  if (distance === null) return null
  const point = eye.clone().addScaledVector(direction, distance)
  const patch = Math.max(
    MathUtils.clamp(distance * PATCH_PER_METRE, MIN_PATCH, MAX_PATCH),
    MIN_PATCH_VOXELS * grid.voxelSize
  )
  const voxels = grid.surfaceNear(point, patch, eye)
  const normal = voxels.length >= MIN_VOXELS ? fitNormal(voxels) : null
  if (!normal) return null
  if (normal.dot(direction) > 0) normal.negate()
  return { point, distance, normal, patch }
}

const raycaster = new Raycaster()
const worldEye = new Vector3()
const target = new Vector3()

/**
 * The surface's normal as the splats have it, measured around a voxel sample by looking at a few
 * spots on the patch. Null where too few splats lie on the surface, or they disagree with the
 * voxels too much to be the same surface.
 */
export function sampleSplats(
  splats: Object3D,
  worldFromGrid: Matrix4,
  gridFromWorld: Matrix4,
  eye: Vector3,
  { point, normal, patch }: SurfaceSample
): Vector3 | null {
  const across = new Vector3(Math.abs(normal.y) < 0.9 ? 0 : 1, Math.abs(normal.y) < 0.9 ? 1 : 0, 0)
    .cross(normal)
    .normalize()
  const along = new Vector3().crossVectors(normal, across)
  worldEye.copy(eye).applyMatrix4(worldFromGrid)

  const found: Vector3[] = []
  for (let i = 0; i <= RING_SAMPLES; i++) {
    const reach = i === RING_SAMPLES ? 0 : patch * RING_SHARE
    const angle = (i / RING_SAMPLES) * 2 * Math.PI
    target
      .copy(point)
      .addScaledVector(across, Math.cos(angle) * reach)
      .addScaledVector(along, Math.sin(angle) * reach)
      .applyMatrix4(worldFromGrid)
    raycaster.ray.origin.copy(worldEye)
    raycaster.ray.direction.subVectors(target, worldEye).normalize()
    // Hits come nearest first; the first on the surface is what the viewer sees there.
    for (const hit of raycaster.intersectObject(splats, true)) {
      const spot = hit.point.clone().applyMatrix4(gridFromWorld)
      if (Math.abs(spot.clone().sub(point).dot(normal)) > SPLAT_REACH) continue
      found.push(spot)
      break
    }
  }
  if (found.length < MIN_SPLATS) return null
  const fitted = fitNormal(found)
  if (!fitted) return null
  if (fitted.dot(normal) < 0) fitted.negate()
  return fitted.angleTo(normal) <= MAX_DISAGREEMENT ? fitted : null
}

/** The voxels' and splats' estimates taken together. */
export function combineNormals(voxels: Vector3, splats: Vector3 | null): Vector3 {
  const normal = voxels.clone()
  if (splats) normal.addScaledVector(splats, SPLAT_WEIGHT)
  return normal.normalize()
}
