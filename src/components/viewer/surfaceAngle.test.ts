import { MathUtils, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three'
import { combineNormals, fitNormal, sampleSplats, sampleVoxels } from './surfaceAngle'
import { VoxelGrid } from './voxelGrid'

const degrees = (a: Vector3, b: Vector3) => MathUtils.radToDeg(a.angleTo(b))

/** A slope of 5 cm voxels, 4 m square, rising towards +X. */
function slope(angle: number) {
  const size = { x: 80, y: 120, z: 80 }
  const bits = new Uint8Array((size.x * size.y * size.z) / 8)
  for (let z = 0; z < size.z; z++) {
    for (let x = 0; x < size.x; x++) {
      const height = 10 + Math.round((x + 0.5) * Math.tan(MathUtils.degToRad(angle)))
      for (let y = 0; y < Math.min(height, size.y); y++) {
        const index = y + size.y * (x + size.x * z)
        bits[index >> 3]! |= 1 << (index & 7)
      }
    }
  }
  return new VoxelGrid({ voxelSize: 0.05, origin: { x: 0, y: 0, z: 0 }, size, bits })
}

const slopeNormal = (angle: number) =>
  new Vector3(-Math.sin(MathUtils.degToRad(angle)), Math.cos(MathUtils.degToRad(angle)), 0)

const down = new Vector3(0, -1, 0)
const above = new Vector3(2.01, 5.9, 2.01)

describe('fitNormal', () => {
  it('finds the direction square to a plane, and none for points in a line', () => {
    const points = [
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: 0, y: 0, z: 1 },
      { x: 1, y: 1, z: 1 }
    ]
    const normal = fitNormal(points)!
    expect(Math.abs(normal.dot(new Vector3(1, -1, 0).normalize()))).toBeCloseTo(1)
    expect(fitNormal([0, 1, 2, 3].map((x) => ({ x, y: 0, z: 0 })))).toBeNull()
  })
})

describe('sampleVoxels', () => {
  it.each([0, 10, 25, 45, 60])('measures a %i° slope to within 4°', (angle) => {
    const sample = sampleVoxels(slope(angle), above, down)!
    expect(degrees(sample.normal, slopeNormal(angle))).toBeLessThan(4)
    expect(sample.point.y).toBeCloseTo(0.5 + 2.01 * Math.tan(MathUtils.degToRad(angle)), 0)
  })

  it('finds nothing when looking at the sky', () => {
    expect(sampleVoxels(slope(0), above, new Vector3(0, 1, 0))).toBeNull()
  })
})

describe('sampleSplats', () => {
  // A plane stands in for the splats: the measuring only needs something rays can hit.
  function surface(angle: number, height = 0.5) {
    const plane = new Mesh(new PlaneGeometry(20, 20), new MeshBasicMaterial())
    plane.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), slopeNormal(angle))
    plane.position.set(2, height + 2 * Math.tan(MathUtils.degToRad(angle)), 2)
    plane.updateMatrixWorld()
    return plane
  }
  const identity = new Matrix4()
  const measure = (plane: Mesh) =>
    sampleSplats(plane, identity, identity, above, sampleVoxels(slope(20), above, down)!)

  it('measures the slope of the splats on the surface', () => {
    expect(degrees(measure(surface(20))!, slopeNormal(20))).toBeLessThan(0.1)
  })

  it('ignores splats floating clear of the surface', () => {
    expect(measure(surface(20, 1.2))).toBeNull()
  })
})

describe('combineNormals', () => {
  it('leans towards the splats, and does without them', () => {
    const voxels = new Vector3(0, 1, 0)
    expect(combineNormals(voxels, null).angleTo(voxels)).toBeCloseTo(0)
    expect(degrees(combineNormals(voxels, slopeNormal(9)), voxels)).toBeCloseTo(6, 1)
  })
})
