import { Vector3 } from 'three'
import { VoxelGrid } from './voxelGrid'
import { voxelFaces } from './voxelWireframe'

function gridOf(cells: [number, number, number][]) {
  const size = { x: 8, y: 8, z: 8 }
  const bits = new Uint8Array(64)
  for (const [x, y, z] of cells) {
    const index = y + 8 * (x + 8 * z)
    bits[index >> 3]! |= 1 << (index & 7)
  }
  return new VoxelGrid({ voxelSize: 1, origin: { x: 0, y: 0, z: 0 }, size, bits })
}

describe('voxelFaces', () => {
  it('joins the faces of a row of voxels into strips', () => {
    const { indices } = voxelFaces(
      gridOf([
        [2, 3, 4],
        [3, 3, 4],
        [4, 3, 4]
      ])
    )
    // A box: six faces of two triangles, however long the row.
    expect(indices).toHaveLength(6 * 6)
  })

  it('winds every face to look outwards, covering the whole surface', () => {
    const { corners, indices } = voxelFaces(gridOf([[2, 3, 4]]))
    const centre = new Vector3(2.5, 3.5, 4.5)
    const at = (i: number) => new Vector3().fromArray(corners, indices[i]! * 4)
    let area = 0
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)]
      const normal = b.sub(a).cross(c.sub(a))
      expect(normal.dot(a.clone().sub(centre))).toBeGreaterThan(0)
      area += normal.length() / 2
    }
    expect(area).toBeCloseTo(6)
  })

  it('leaves out faces between touching voxels', () => {
    const cube: [number, number, number][] = []
    for (const x of [1, 2]) for (const y of [1, 2]) for (const z of [1, 2]) cube.push([x, y, z])
    // Two strips on each of six sides.
    expect(voxelFaces(gridOf(cube)).indices).toHaveLength(12 * 6)
  })
})
