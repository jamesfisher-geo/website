/**
 * Packs a voxel mesh into the small grid file the viewer walks on.
 *
 *   node scripts/build-voxel-grid.mjs model_voxels.glb public/voxels/my_scan.voxels
 *
 * The input is a GLB whose surface is made of equal, axis-aligned cubes (Y up, in metres). The
 * output is gzipped, little-endian: "VXG1", then as float64 the voxel size and the x, y, z of the
 * grid's lowest corner, then as uint32 the cells along x, y, z, then one bit per cell. Cells run up
 * each column first, then along x, then z. `src/components/viewer/voxelGrid.ts` reads it.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { argv } from 'node:process'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const HEADER_BYTES = 48
const JSON_CHUNK = 0x4e4f534a
const FLOAT = 5126
const TRIANGLES = 4
const INDEX_ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array }
/** How far a vertex may sit from the lattice, in voxels. */
const TOLERANCE = 0.02

function parseGlb(glb) {
  const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength)
  if (glb.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error('Not a GLB file.')
  }
  const jsonLength = view.getUint32(12, true)
  if (view.getUint32(16, true) !== JSON_CHUNK) throw new Error('The GLB has no JSON chunk.')
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength)))
  return { json, bin: glb.subarray(28 + jsonLength) }
}

function readAccessor({ json, bin }, index, ArrayType, components) {
  const { bufferView, byteOffset = 0, count } = json.accessors[index]
  const { byteOffset: viewOffset = 0, byteStride } = json.bufferViews[bufferView]
  const packed = components * ArrayType.BYTES_PER_ELEMENT
  if (byteStride && byteStride !== packed) throw new Error('Interleaved meshes are not supported.')
  const start = viewOffset + byteOffset
  // Copied, for alignment. A Node Buffer's own slice() would share the whole file's memory.
  return new ArrayType(Uint8Array.from(bin.subarray(start, start + count * packed)).buffer)
}

/** The mesh's one triangle list, as vertex positions and indices. */
function readMesh(glb) {
  const file = parseGlb(glb)
  const { meshes = [], nodes = [], accessors } = file.json
  const primitives = meshes.flatMap((mesh) => mesh.primitives)
  if (primitives.length !== 1) throw new Error('Expected one mesh with one primitive.')
  if (nodes.some((node) => node.matrix || node.translation || node.rotation || node.scale)) {
    throw new Error('Apply the mesh transforms before exporting: node transforms are not read.')
  }
  const [{ attributes, indices, mode = TRIANGLES, extensions }] = primitives
  if (mode !== TRIANGLES || indices === undefined || extensions) {
    throw new Error('Expected a plain, indexed, uncompressed triangle mesh.')
  }
  if (accessors[attributes.POSITION].componentType !== FLOAT) {
    throw new Error('Expected float positions.')
  }
  return {
    positions: readAccessor(file, attributes.POSITION, Float32Array, 3),
    indices: readAccessor(file, indices, INDEX_ARRAYS[accessors[indices].componentType], 1)
  }
}

/** The lattice the vertices sit on: its lowest corner, spacing and cell counts. */
function fitLattice(positions) {
  const axes = [0, 1, 2].map((axis) => {
    const values = new Set()
    for (let i = axis; i < positions.length; i += 3) values.add(positions[i])
    return Float64Array.from(values).sort()
  })
  const spans = axes.map((values) => values[values.length - 1] - values[0])
  // Float rounding splits one lattice plane into several values, so tiny gaps don't count.
  const noise = Math.max(...spans) * 1e-5
  let gap = Infinity
  for (const values of axes) {
    for (let i = 1; i < values.length; i++) {
      const step = values[i] - values[i - 1]
      if (step > noise) gap = Math.min(gap, step)
    }
  }
  if (!Number.isFinite(gap)) throw new Error('The mesh is empty.')
  // Measured over the longest side, where rounding matters least.
  const longest = Math.max(...spans)
  const voxelSize = Number((longest / Math.round(longest / gap)).toPrecision(6))
  return {
    voxelSize,
    origin: axes.map((values) => values[0]),
    size: spans.map((span) => Math.round(span / voxelSize))
  }
}

/** Converts GLB bytes to the uncompressed grid file. */
export function buildVoxelGrid(glb) {
  const { positions, indices } = readMesh(glb)
  const { voxelSize, origin, size } = fitLattice(positions)
  const [nx, ny, nz] = size

  const lattice = new Int32Array(positions.length)
  for (let i = 0; i < positions.length; i++) {
    const cell = (positions[i] - origin[i % 3]) / voxelSize
    lattice[i] = Math.round(cell)
    if (Math.abs(cell - lattice[i]) > TOLERANCE) {
      throw new Error('The mesh is not made of equal, axis-aligned cubes.')
    }
  }

  const bits = new Uint8Array(Math.ceil((nx * ny * nz) / 8))
  // Which cells have a bottom or a top face: where each solid run in a column starts and ends.
  const BOTTOM = 1
  const TOP = 2
  const ends = new Uint8Array(nx * ny * nz)
  const corner = (i, axis) => lattice[indices[i] * 3 + axis]
  for (let i = 0; i < indices.length; i += 3) {
    const u = [0, 1, 2].map((axis) => corner(i + 1, axis) - corner(i, axis))
    const v = [0, 1, 2].map((axis) => corner(i + 2, axis) - corner(i, axis))
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const axis = normal.findIndex((value) => value !== 0)
    // Half of one cube's face: a unit normal along one axis.
    if (Math.abs(normal[0]) + Math.abs(normal[1]) + Math.abs(normal[2]) !== 1) {
      throw new Error('The mesh is not made of equal, axis-aligned cubes.')
    }
    // The cube is behind the face.
    const cell = [0, 1, 2].map((a) => Math.min(corner(i, a), corner(i + 1, a), corner(i + 2, a)))
    if (normal[axis] > 0) cell[axis] -= 1
    if (cell.some((value, a) => value < 0 || value >= size[a])) {
      throw new Error('The mesh faces point inwards.')
    }
    const index = cell[1] + ny * (cell[0] + nx * cell[2])
    if (axis === 1) ends[index] |= normal[1] > 0 ? TOP : BOTTOM
  }

  // Fills the runs, so cubes buried inside, which have no faces of their own, are solid too.
  for (let column = 0; column < ends.length; column += ny) {
    let solid = false
    for (let index = column; index < column + ny; index++) {
      if (ends[index] & BOTTOM) solid = true
      if (solid) bits[index >> 3] |= 1 << (index & 7)
      if (ends[index] & TOP) {
        if (!solid) throw new Error('The mesh is not closed.')
        solid = false
      }
    }
    if (solid) throw new Error('The mesh is not closed.')
  }

  const file = new Uint8Array(HEADER_BYTES + bits.length)
  const view = new DataView(file.buffer)
  file.set(new TextEncoder().encode('VXG1'))
  ;[voxelSize, ...origin].forEach((value, i) => view.setFloat64(4 + 8 * i, value, true))
  size.forEach((value, i) => view.setUint32(36 + 4 * i, value, true))
  file.set(bits, HEADER_BYTES)
  return file
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  const [input, output] = argv.slice(2)
  if (!input || !output) {
    console.error('Usage: node scripts/build-voxel-grid.mjs <mesh.glb> <output.voxels>')
    process.exit(1)
  }
  const packed = gzipSync(buildVoxelGrid(await readFile(input)), { level: 9 })
  await writeFile(output, packed)
  console.log(`Wrote ${output} (${(packed.length / 1024).toFixed(0)} KB)`)
}
