import { VoxelGrid } from './voxelGrid'
import { createWalker } from './walker'
import type { WalkInput } from './walker'

const VOXEL = 0.05
const still: WalkInput = { right: 0, forward: 0, run: false, jump: false }
const forward = { ...still, forward: 1 }
/** Facing +X. */
const EAST = -Math.PI / 2

/** A grid 8 m along x and 2 m along z, with its ground height in cells set per column. */
function terrain(heightAt: (x: number, z: number) => number | null) {
  const size = { x: 160, y: 60, z: 40 }
  const bits = new Uint8Array((size.x * size.y * size.z) / 8)
  for (let z = 0; z < size.z; z++) {
    for (let x = 0; x < size.x; x++) {
      const height = heightAt(x, z)
      if (height === null) continue
      for (let y = 0; y < height; y++) {
        const index = y + size.y * (x + size.x * z)
        bits[index >> 3]! |= 1 << (index & 7)
      }
    }
  }
  return new VoxelGrid({ voxelSize: VOXEL, origin: { x: 0, y: 0, z: 0 }, size, bits })
}

function walk(
  walker: ReturnType<typeof createWalker>,
  seconds: number,
  input: WalkInput,
  yaw = EAST
) {
  let highest = -Infinity
  for (let t = 0; t < seconds; t += 1 / 60) {
    walker.update(1 / 60, input, yaw)
    highest = Math.max(highest, walker.feet.y)
  }
  return highest
}

const start = { x: 1, y: 0.1, z: 1 }

describe('createWalker', () => {
  it('walks at 3 m/s and runs at 5 m/s, no faster on the diagonal', () => {
    const flat = terrain(() => 2)
    const walker = createWalker(flat, start)
    walk(walker, 1, forward)
    expect(walker.feet.x).toBeCloseTo(4, 0)
    const runner = createWalker(flat, start)
    walk(runner, 1, { ...forward, run: true })
    expect(runner.feet.x).toBeCloseTo(6, 0)
    const diagonal = createWalker(flat, start)
    walk(diagonal, 0.2, { ...forward, right: 1 })
    expect(Math.hypot(diagonal.feet.x - 1, diagonal.feet.z - 1)).toBeLessThan(0.65)
  })

  it('falls to the ground and lands on it', () => {
    const walker = createWalker(
      terrain(() => 2),
      { ...start, y: 1 }
    )
    walk(walker, 1, still)
    expect(walker.feet.y).toBeCloseTo(0.1)
    expect(walker.grounded).toBe(true)
  })

  it('does not fall through a thin floor after a long frame', () => {
    const walker = createWalker(
      terrain(() => 1),
      { ...start, y: 2.5 }
    )
    walker.update(2, still, EAST)
    expect(walker.feet.y).toBeCloseTo(0.05)
  })

  it('steps up a 0.35 m ledge but is stopped by a taller one', () => {
    const low = createWalker(
      terrain((x) => (x < 60 ? 2 : 9)),
      start
    )
    walk(low, 1.5, forward)
    expect(low.feet.x).toBeGreaterThan(4)
    expect(low.feet.y).toBeCloseTo(0.45)

    const high = createWalker(
      terrain((x) => (x < 60 ? 2 : 10)),
      start
    )
    walk(high, 1.5, forward)
    expect(high.feet.x).toBeLessThanOrEqual(2.8)
    expect(high.feet.y).toBeCloseTo(0.1)
  })

  it('jumps about 1.1 m, enough for a ledge it cannot step up', () => {
    const flat = createWalker(
      terrain(() => 2),
      start
    )
    flat.update(1 / 60, { ...still, jump: true }, EAST)
    expect(walk(flat, 1, still) - 0.1).toBeCloseTo(1.1, 1)

    const ledge = createWalker(
      terrain((x) => (x < 60 ? 2 : 20)),
      start
    )
    walk(ledge, 2, { ...forward, jump: true })
    expect(ledge.feet.x).toBeGreaterThan(3.5)
    expect(ledge.feet.y).toBeGreaterThanOrEqual(1)
  })

  it('slides along a wall it walks into at an angle', () => {
    const walker = createWalker(
      terrain((x) => (x < 60 ? 2 : 50)),
      { x: 2.7, y: 0.1, z: 0.5 }
    )
    walk(walker, 0.4, { ...forward, right: 1 })
    expect(walker.feet.x).toBeLessThanOrEqual(2.8)
    expect(walker.feet.z).toBeGreaterThan(1)
  })

  it('cannot leave the surface, walking or jumping', () => {
    const island = terrain((x) => (x < 100 ? 2 : null))
    for (const jump of [false, true]) {
      const walker = createWalker(island, start)
      walk(walker, 4, { ...forward, run: true, jump })
      // No further than its body still overlapping the last column.
      expect(walker.feet.x).toBeLessThan(5.2)
      expect(walker.feet.y).toBeGreaterThanOrEqual(0.1 - 1e-6)
    }
  })

  it('crosses holes narrower than the body, and is stopped by wider ones', () => {
    const small = createWalker(
      terrain((x) => (x >= 50 && x < 56 ? null : 2)),
      start
    )
    walk(small, 1.5, forward)
    expect(small.feet.x).toBeGreaterThan(4)
    expect(small.feet.y).toBeCloseTo(0.1)

    const wide = createWalker(
      terrain((x) => (x >= 50 && x < 70 ? null : 2)),
      start
    )
    walk(wide, 1.5, forward)
    expect(wide.feet.x).toBeLessThan(2.75)
  })

  it('eases the eyes over a step, but not through a jump', () => {
    const walker = createWalker(
      terrain((x) => (x < 60 ? 2 : 9)),
      { ...start, x: 2.75 }
    )
    walker.update(0.05, forward, EAST)
    expect(walker.feet.y).toBeCloseTo(0.45)
    expect(walker.eyeY).toBeLessThan(0.4 + 1.6)
    walk(walker, 1, still)
    expect(walker.eyeY).toBeCloseTo(0.45 + 1.6)

    walker.update(0.1, { ...still, jump: true }, EAST)
    expect(walker.grounded).toBe(false)
    expect(walker.eyeY - walker.feet.y).toBeCloseTo(1.6)
  })

  it('returns to the start on respawn', () => {
    const walker = createWalker(
      terrain(() => 2),
      start
    )
    walk(walker, 0.5, forward)
    walker.respawn()
    expect(walker.feet).toEqual(start)
  })
})
