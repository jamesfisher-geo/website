// @vitest-environment node
import { afterEach, vi } from 'vitest'
import { decodeVoxelGrid, loadVoxelGrid, VoxelGrid } from './voxelGrid'

const size = { x: 20, y: 20, z: 10 }

/** 1 m cells: a floor on every column from x = 8 on, except where a ceiling hangs low. */
function grid() {
  const bits = new Uint8Array((size.x * size.y * size.z) / 8)
  const add = (x: number, y: number, z: number) => {
    const index = y + size.y * (x + size.x * z)
    bits[index >> 3]! |= 1 << (index & 7)
  }
  for (let x = 8; x < size.x; x++) {
    for (let z = 0; z < size.z; z++) {
      add(x, 2, z)
      if (x < 10) add(x, 4, z)
    }
  }
  return new VoxelGrid({ voxelSize: 1, origin: { x: -5, y: 0, z: 0 }, size, bits })
}

const body = { width: 0.5, height: 1.7 }

afterEach(() => vi.unstubAllGlobals())

describe('VoxelGrid', () => {
  it('knows which boxes touch a voxel, not counting faces that only meet', () => {
    expect(grid().isFree({ x: 10, y: 3, z: 5 }, body)).toBe(true)
    expect(grid().isFree({ x: 10, y: 2.9, z: 5 }, body)).toBe(false)
    // Under the low ceiling.
    expect(grid().isFree({ x: 4, y: 3, z: 5 }, body)).toBe(false)
  })

  it('finds the ground below, or none past the edge', () => {
    expect(grid().groundBelow({ x: 10, y: 9, z: 5 }, 0.5)).toBe(3)
    expect(grid().groundBelow({ x: 10, y: 3, z: 5 }, 0.5)).toBe(3)
    expect(grid().groundBelow({ x: 10, y: 1, z: 5 }, 0.5)).toBeNull()
    expect(grid().groundBelow({ x: 0, y: 9, z: 5 }, 0.5)).toBeNull()
  })

  it('finds the nearest place with ground and headroom', () => {
    // Below the ceiling's top, so the space above it is out of reach until the search looks there.
    expect(grid().nearestStanding({ x: 12.5, y: 4, z: 5.5 }, body)).toEqual({
      x: 12.5,
      y: 3,
      z: 5.5
    })
    const spot = grid().nearestStanding({ x: -20, y: 10, z: 5.5 }, body)
    expect(spot).toEqual({ x: 3.5, y: 5, z: 5.5 })
  })
})

describe('voxel grid files', () => {
  it('rejects anything else, such as a page served for a missing file', async () => {
    expect(() => decodeVoxelGrid(new TextEncoder().encode('<!doctype html>'.repeat(9)))).toThrow(
      'Not a voxel grid file.'
    )
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 404 })))
    await expect(loadVoxelGrid('/missing.voxels')).rejects.toThrow('404')
  })
})
