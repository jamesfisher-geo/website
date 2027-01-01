// @vitest-environment node
import { readFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadVoxelGrid } from '../src/components/viewer/voxelGrid'
import { BODY, createWalker } from '../src/components/viewer/walker'
import { buildVoxelGrid } from './build-voxel-grid.mjs'

const FACES = [
  // Corner indices are bit masks: 1 = +x, 2 = +y, 4 = +z. Wound to face outwards.
  { step: [1, 0, 0], corners: [1, 3, 7, 5] },
  { step: [-1, 0, 0], corners: [0, 4, 6, 2] },
  { step: [0, 1, 0], corners: [2, 6, 7, 3] },
  { step: [0, -1, 0], corners: [0, 1, 5, 4] },
  { step: [0, 0, 1], corners: [4, 5, 7, 6] },
  { step: [0, 0, -1], corners: [0, 2, 3, 1] }
]

/** A GLB of the surface of some cubes, given by cell. */
function voxelGlb(cells, { size = 0.05, origin = [-1.025, 2, 0.3], stretch = 1 } = {}) {
  const solid = new Set(cells.map(String))
  const positions = []
  const indices = []
  for (const cell of cells) {
    for (const { step, corners } of FACES) {
      if (solid.has(String(cell.map((value, axis) => value + step[axis])))) continue
      const first = positions.length / 3
      for (const corner of corners) {
        cell.forEach((value, axis) => {
          const at = (value + ((corner >> axis) & 1)) * size
          positions.push(origin[axis] + (axis === 1 ? at * stretch : at))
        })
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  }
  const bin = Buffer.concat([
    Buffer.from(new Float32Array(positions).buffer),
    Buffer.from(new Uint32Array(indices).buffer)
  ])
  const positionBytes = positions.length * 4
  let json = JSON.stringify({
    asset: { version: '2.0' },
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' }
    ],
    bufferViews: [
      { buffer: 0, byteLength: positionBytes },
      { buffer: 0, byteOffset: positionBytes, byteLength: indices.length * 4 }
    ],
    buffers: [{ byteLength: bin.length }]
  })
  json += ' '.repeat((4 - (json.length % 4)) % 4)
  const words = (...values) => Buffer.from(new Uint32Array(values).buffer)
  return Buffer.concat([
    words(0x46546c67, 2, 28 + json.length + bin.length, json.length, 0x4e4f534a),
    Buffer.from(json),
    words(bin.length, 0x004e4942),
    bin
  ])
}

afterEach(() => vi.unstubAllGlobals())

describe('buildVoxelGrid', () => {
  const cells = [
    [0, 0, 0],
    [1, 0, 0],
    [1, 1, 0],
    [4, 2, 3]
  ]

  it('packs a voxel mesh that loads back with the same cells', async () => {
    const zipped = gzipSync(buildVoxelGrid(voxelGlb(cells)))
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(zipped)))
    const grid = await loadVoxelGrid('/test.voxels')

    expect(grid.voxelSize).toBeCloseTo(0.05, 6)
    expect(grid.origin.x).toBeCloseTo(-1.025, 5)
    expect(grid.size).toEqual({ x: 5, y: 3, z: 4 })
    const found = []
    for (let x = 0; x < 5; x++) {
      for (let y = 0; y < 3; y++) {
        for (let z = 0; z < 4; z++) if (grid.has(x, y, z)) found.push([x, y, z])
      }
    }
    expect(found).toEqual(cells)
  })

  it('fills in cubes buried inside, which have no faces', async () => {
    const block = []
    for (let i = 0; i < 27; i++) block.push([i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)])
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(buildVoxelGrid(voxelGlb(block)))))
    const grid = await loadVoxelGrid('/test.voxels')
    expect(grid.has(1, 1, 1)).toBe(true)
  })

  it('refuses meshes that are not cubes, and files that are not GLB', () => {
    expect(() => buildVoxelGrid(voxelGlb(cells, { stretch: 1.3 }))).toThrow(/cubes/)
    expect(() => buildVoxelGrid(Buffer.from('not a mesh, whatever its name'))).toThrow('Not a GLB')
  })
})

describe('agios_pavlos.voxels', () => {
  it('has a place to stand near the starting camera, and stays under a wandering visitor', async () => {
    const zipped = await readFile(new URL('../public/voxels/agios_pavlos.voxels', import.meta.url))
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(zipped)))
    const grid = await loadVoxelGrid('/agios_pavlos.voxels')
    // SplatTileset.camera [-3.76, 6.19, 2.08], turned from Z-up to Y-up.
    const camera = { x: -3.76, y: 2.08, z: -6.19 }
    const spawn = grid.nearestStanding(camera, BODY)
    expect(Math.hypot(spawn.x - camera.x, spawn.z - camera.z)).toBeLessThan(1.2)

    const walker = createWalker(grid, spawn)
    let farthest = 0
    // Two minutes of running and jumping about, turning a little all the time.
    for (let i = 0; i < 7200; i++) {
      const yaw = 2.5 * Math.sin(i / 500) + i / 900
      walker.update(1 / 60, { right: 0, forward: 1, run: true, jump: i % 90 < 5 }, yaw)
      const { x, y, z } = walker.feet
      expect(y).toBeGreaterThanOrEqual(grid.origin.y)
      expect(grid.isFree(walker.feet, BODY)).toBe(true)
      expect(grid.groundBelow({ x, y: y + 1e-6, z }, BODY.width)).not.toBeNull()
      farthest = Math.max(farthest, Math.hypot(x - spawn.x, z - spawn.z))
    }
    expect(farthest).toBeGreaterThan(8)
  })
})
