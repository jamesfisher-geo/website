/** "VXG1" and the fields after it: see scripts/build-voxel-grid.mjs, which writes these files. */
const MAGIC = 'VXG1'
const HEADER_BYTES = 48
/** Slack for boxes that rest exactly on a voxel face, in voxels. */
const EDGE = 1e-4

const AXES = ['x', 'y', 'z'] as const

/** A position in the grid's own frame: metres, +Y up. */
export interface GridPoint {
  x: number
  y: number
  z: number
}

export interface VoxelGridData {
  voxelSize: number
  /** The grid's lowest corner. */
  origin: GridPoint
  /** Cells along each axis. */
  size: GridPoint
  /** One bit per cell, running up each column first, then along x, then z. */
  bits: Uint8Array
}

/** The width of a body, and its height: an upright box standing on `y`, centred on `x` and `z`. */
export interface BodySize {
  width: number
  height: number
}

/** A scan's surface as solid cubes, with the questions a walking body asks of it. */
export class VoxelGrid {
  readonly voxelSize: number
  readonly origin: GridPoint
  readonly size: GridPoint
  private readonly bits: Uint8Array

  constructor({ voxelSize, origin, size, bits }: VoxelGridData) {
    this.voxelSize = voxelSize
    this.origin = origin
    this.size = size
    this.bits = bits
  }

  /** Whether the cell is solid. Cells outside the grid are empty. */
  has(x: number, y: number, z: number): boolean {
    const { size } = this
    if (x < 0 || y < 0 || z < 0 || x >= size.x || y >= size.y || z >= size.z) return false
    const index = y + size.y * (x + size.x * z)
    return ((this.bits[index >> 3] ?? 0) & (1 << (index & 7))) !== 0
  }

  private cell(value: number, axis: keyof GridPoint) {
    return (value - this.origin[axis]) / this.voxelSize
  }

  /** The first and last cells a span covers, touching faces not included. */
  private cells(from: number, to: number, axis: keyof GridPoint): [first: number, last: number] {
    return [
      Math.max(Math.floor(this.cell(from, axis) + EDGE), 0),
      Math.min(Math.ceil(this.cell(to, axis) - EDGE), this.size[axis]) - 1
    ]
  }

  /** Whether a body standing at `feet` touches no voxel. */
  isFree({ x, y, z }: GridPoint, { width, height }: BodySize): boolean {
    const [x0, x1] = this.cells(x - width / 2, x + width / 2, 'x')
    const [y0, y1] = this.cells(y, y + height, 'y')
    const [z0, z1] = this.cells(z - width / 2, z + width / 2, 'z')
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) if (this.has(cx, cy, cz)) return false
      }
    }
    return true
  }

  /** The highest surface at or below `y` under a body of this width, or null with none there. */
  groundBelow({ x, y, z }: GridPoint, width: number): number | null {
    const [x0, x1] = this.cells(x - width / 2, x + width / 2, 'x')
    const [z0, z1] = this.cells(z - width / 2, z + width / 2, 'z')
    const top = Math.min(Math.floor(this.cell(y, 'y') + EDGE), this.size.y) - 1
    for (let cy = top; cy >= 0; cy--) {
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          if (this.has(cx, cy, cz)) return this.origin.y + (cy + 1) * this.voxelSize
        }
      }
    }
    return null
  }

  /**
   * Where a ray first meets a voxel, or null if it meets none within `maxDistance`. `direction` is
   * a unit vector. Steps from cell to cell, so no voxel on the way is missed.
   */
  raycast(from: GridPoint, direction: GridPoint, maxDistance: number): number | null {
    const { voxelSize, size } = this
    // The part of the ray inside the grid's box.
    let enter = 0
    let leave = maxDistance
    for (const axis of AXES) {
      const start = from[axis] - this.origin[axis]
      const span = size[axis] * voxelSize
      if (direction[axis] === 0) {
        if (start < 0 || start >= span) return null
        continue
      }
      const a = -start / direction[axis]
      const b = (span - start) / direction[axis]
      enter = Math.max(enter, Math.min(a, b))
      leave = Math.min(leave, Math.max(a, b))
    }
    if (enter > leave) return null

    const cell = { x: 0, y: 0, z: 0 }
    const step = { x: 0, y: 0, z: 0 }
    /** Distance along the ray to the next cell on each axis, and between cells. */
    const next = { x: Infinity, y: Infinity, z: Infinity }
    const between = { x: Infinity, y: Infinity, z: Infinity }
    for (const axis of AXES) {
      const at = this.cell(from[axis] + direction[axis] * enter, axis)
      cell[axis] = Math.min(Math.max(Math.floor(at), 0), size[axis] - 1)
      if (direction[axis] === 0) continue
      step[axis] = Math.sign(direction[axis])
      between[axis] = voxelSize / Math.abs(direction[axis])
      const edge = cell[axis] + (step[axis] > 0 ? 1 : 0)
      next[axis] = enter + ((edge - at) * voxelSize) / direction[axis]
    }

    let distance = enter
    while (distance <= leave) {
      if (this.has(cell.x, cell.y, cell.z)) return distance
      const axis = next.x < next.y ? (next.x < next.z ? 'x' : 'z') : next.y < next.z ? 'y' : 'z'
      distance = next[axis]
      cell[axis] += step[axis]
      next[axis] += between[axis]
    }
    return null
  }

  /**
   * The middles of the voxels within `radius` of a point that have a side open towards `eye`: the
   * surface as seen from there, without the far side of thin parts.
   */
  surfaceNear(point: GridPoint, radius: number, eye: GridPoint): GridPoint[] {
    const [x0, x1] = this.cells(point.x - radius, point.x + radius, 'x')
    const [y0, y1] = this.cells(point.y - radius, point.y + radius, 'y')
    const [z0, z1] = this.cells(point.z - radius, point.z + radius, 'z')
    const sx = eye.x > point.x ? 1 : -1
    const sy = eye.y > point.y ? 1 : -1
    const sz = eye.z > point.z ? 1 : -1
    const found: GridPoint[] = []
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        for (let cy = y0; cy <= y1; cy++) {
          if (!this.has(cx, cy, cz)) continue
          if (this.has(cx + sx, cy, cz) && this.has(cx, cy + sy, cz) && this.has(cx, cy, cz + sz)) {
            continue
          }
          const x = this.origin.x + (cx + 0.5) * this.voxelSize
          const y = this.origin.y + (cy + 0.5) * this.voxelSize
          const z = this.origin.z + (cz + 0.5) * this.voxelSize
          if (Math.hypot(x - point.x, y - point.y, z - point.z) <= radius) found.push({ x, y, z })
        }
      }
    }
    return found
  }

  /**
   * The nearest place to stand, measured across the ground from `point`, on the highest surface
   * below it (or below the grid's top, where `point` is under the ground). There must be ground
   * under the body's middle, not only its edge. Null if the body fits nowhere.
   */
  nearestStanding(point: GridPoint, body: BodySize): GridPoint | null {
    const { voxelSize, origin, size } = this
    const clampCell = (axis: 'x' | 'z') =>
      Math.min(Math.max(Math.floor(this.cell(point[axis], axis)), 0), size[axis] - 1)
    const startX = clampCell('x')
    const startZ = clampCell('z')
    const top = origin.y + size.y * voxelSize

    const standAt = (cx: number, cz: number): GridPoint | null => {
      if (cx < 0 || cz < 0 || cx >= size.x || cz >= size.z) return null
      const x = origin.x + (cx + 0.5) * voxelSize
      const z = origin.z + (cz + 0.5) * voxelSize
      for (const from of [point.y, top]) {
        if (this.groundBelow({ x, y: from, z }, voxelSize / 2) === null) continue
        const y = this.groundBelow({ x, y: from, z }, body.width)
        if (y !== null && this.isFree({ x, y, z }, body)) return { x, y, z }
      }
      return null
    }

    let best: GridPoint | null = null
    let bestDistance = Infinity
    // Square rings outward. A ring's cells are at least its radius away, which ends the search.
    for (let ring = 0; ring <= Math.max(size.x, size.z) && ring < bestDistance; ring++) {
      for (let i = -ring; i <= ring; i++) {
        const edge: [number, number][] = [
          [i, -ring],
          [i, ring],
          [-ring, i],
          [ring, i]
        ]
        for (const [dx, dz] of edge) {
          const distance = Math.hypot(dx, dz)
          if (distance >= bestDistance) continue
          const spot = standAt(startX + dx, startZ + dz)
          if (!spot) continue
          best = spot
          bestDistance = distance
        }
      }
    }
    return best
  }
}

/** Reads an unzipped grid file. */
export function decodeVoxelGrid(file: Uint8Array): VoxelGrid {
  const magic = String.fromCharCode(...file.subarray(0, MAGIC.length))
  if (file.length < HEADER_BYTES || magic !== MAGIC) throw new Error('Not a voxel grid file.')
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  const float = (index: number) => view.getFloat64(4 + 8 * index, true)
  const count = (index: number) => view.getUint32(36 + 4 * index, true)
  const size = { x: count(0), y: count(1), z: count(2) }
  const bits = file.subarray(HEADER_BYTES)
  if (!(float(0) > 0) || bits.length !== Math.ceil((size.x * size.y * size.z) / 8)) {
    throw new Error('The voxel grid file is damaged.')
  }
  return new VoxelGrid({
    voxelSize: float(0),
    origin: { x: float(1), y: float(2), z: float(3) },
    size,
    bits
  })
}

export async function loadVoxelGrid(url: string, signal?: AbortSignal): Promise<VoxelGrid> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`The voxel grid did not load (${response.status}).`)
  const blob = await response.blob()
  const start = new Uint8Array(await blob.slice(0, 2).arrayBuffer())
  // Some servers mark the file as compressed, and the browser has then already unzipped it.
  const zipped = start[0] === 0x1f && start[1] === 0x8b
  const file = zipped
    ? await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : await blob.arrayBuffer()
  return decodeVoxelGrid(new Uint8Array(file))
}
