import { describe, expect, it } from 'vitest'
import { robustScanBase } from './scanBase'
import type { TileLike } from './scanBase'

/** An axis-aligned box tile. */
function leaf(x: number, y: number, z: number, half = 2): TileLike {
  return { boundingVolume: { box: [x, y, z, half, 0, 0, 0, half, 0, 0, 0, half] } }
}

/** Twenty small tiles around the origin, their bottoms from -2 to -6. */
const cluster = Array.from({ length: 20 }, (_, i) =>
  leaf((i % 5) - 2, Math.floor(i / 5) - 2, -i / 5)
)

describe('robustScanBase', () => {
  it('ignores distant, large outlier tiles', () => {
    const root: TileLike = {
      // Stretched by the outliers, as a tileset with stray splats is.
      boundingVolume: { box: [700, 2100, 450, 3500, 0, 0, 0, 2900, 0, 0, 0, 850] },
      children: [...cluster, leaf(-150, 2900, 600, 2500), leaf(2400, 170, -30, 1900)]
    }
    const base = robustScanBase(root)
    expect(base).not.toBeNull()
    expect(Math.abs(base?.x ?? Infinity)).toBeLessThan(3)
    expect(Math.abs(base?.y ?? Infinity)).toBeLessThan(3)
    expect(base?.z).toBeGreaterThan(-10)
    expect(base?.z).toBeLessThan(-2)
  })

  it('falls back to the root box when there are few leaves', () => {
    const root: TileLike = {
      boundingVolume: { box: [1, 2, 3, 4, 0, 0, 0, 4, 0, 0, 0, 5] },
      children: [leaf(0, 0, 0)]
    }
    expect(robustScanBase(root)?.toArray()).toEqual([1, 2, -2])
  })

  it('applies child transforms', () => {
    // Moves its leaves 100 m east and 10 m up.
    const shifted: TileLike = {
      boundingVolume: {},
      transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 100, 0, 10, 1],
      children: cluster
    }
    const base = robustScanBase({ boundingVolume: {}, children: [shifted] })
    expect(base?.x).toBeCloseTo(100)
    expect(base?.z).toBeGreaterThan(3)
  })

  it('returns null without a root', () => {
    expect(robustScanBase(null)).toBeNull()
  })
})
