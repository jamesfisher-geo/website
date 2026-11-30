import { Matrix4, Vector3 } from 'three'

/** The parts of a 3D Tiles tile that `robustScanBase` reads. */
export interface TileLike {
  boundingVolume: { box?: readonly number[] }
  children?: readonly TileLike[]
  transform?: readonly number[]
}

/** Below this many leaf tiles, the medians are no steadier than the root box. */
const MIN_LEAVES = 5
/** Share of leaf bottoms allowed below the base: low enough for the ground, above stray splats. */
const BOTTOM_PERCENTILE = 0.1

/**
 * The middle of an oriented box's lowest face, in the box's own frame (+Z up). Each half-axis can
 * reach downwards, so the lowest point drops by all three z components.
 */
export function boxBottomCentre(box: readonly number[] | undefined): Vector3 | null {
  if (!box || box.length < 12) return null
  const [cx = 0, cy = 0, cz = 0] = box
  const depth = Math.abs(box[5] ?? 0) + Math.abs(box[8] ?? 0) + Math.abs(box[11] ?? 0)
  return new Vector3(cx, cy, cz - depth)
}

/** Centre and lowest z of a box after `matrix`, checking all eight corners. */
function placedBox(box: readonly number[], matrix: Matrix4) {
  const [cx = 0, cy = 0, cz = 0] = box
  const centre = new Vector3(cx, cy, cz)
  const axes = [0, 1, 2].map(
    (i) => new Vector3(box[3 + i * 3] ?? 0, box[4 + i * 3] ?? 0, box[5 + i * 3] ?? 0)
  )
  let bottom = Infinity
  const corner = new Vector3()
  for (let mask = 0; mask < 8; mask++) {
    corner.copy(centre)
    axes.forEach((axis, i) => corner.addScaledVector(axis, mask & (1 << i) ? 1 : -1))
    bottom = Math.min(bottom, corner.applyMatrix4(matrix).z)
  }
  return { centre: centre.applyMatrix4(matrix), bottom }
}

function quantile(values: number[], q: number) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
}

/**
 * The base of a scan in its root tile's frame (before the root transform, +Z up): the point that
 * is set on the terrain.
 *
 * Splat scans often keep stray splats hundreds of metres or more from the subject, which stretch
 * the root bounding box far past the scan. So this uses the leaf tiles: the median of their
 * centres across the ground, and a low percentile of their bottoms for the height. A few outlying
 * tiles move neither. Falls back to the root box's bottom centre for shallow tilesets.
 */
export function robustScanBase(root: TileLike | null | undefined): Vector3 | null {
  if (!root) return null
  const leaves: ReturnType<typeof placedBox>[] = []

  const walk = (tile: TileLike, matrix: Matrix4) => {
    const children = tile.children ?? []
    if (children.length === 0) {
      if (tile.boundingVolume.box && tile.boundingVolume.box.length >= 12) {
        leaves.push(placedBox(tile.boundingVolume.box, matrix))
      }
      return
    }
    for (const child of children) {
      const childMatrix = child.transform
        ? matrix.clone().multiply(new Matrix4().fromArray(child.transform))
        : matrix
      walk(child, childMatrix)
    }
  }
  // The root's own transform is applied by the caller.
  walk(root, new Matrix4())

  if (leaves.length < MIN_LEAVES) return boxBottomCentre(root.boundingVolume.box)
  return new Vector3(
    quantile(
      leaves.map(({ centre }) => centre.x),
      0.5
    ),
    quantile(
      leaves.map(({ centre }) => centre.y),
      0.5
    ),
    quantile(
      leaves.map(({ bottom }) => bottom),
      BOTTOM_PERCENTILE
    )
  )
}
