import { PriorityQueue } from '3d-tiles-renderer'
import { describe, expect, it } from 'vitest'
import { coarseFirst } from './sceneShared'

interface TestTile {
  internal: { depth: number }
  error: number
}

describe('coarseFirst', () => {
  it('loads coarser levels first, then keeps the given order within a level', async () => {
    const tile = (depth: number, error: number): TestTile => ({ internal: { depth }, error })
    const tiles = [tile(2, Infinity), tile(1, 3), tile(0, 1), tile(1, 9)]
    const queue = new PriorityQueue()
    queue.maxJobs = 1
    queue.priorityCallback = coarseFirst((a: TestTile, b: TestTile) => a.error - b.error)

    const loaded: number[][] = []
    await Promise.all(
      tiles.map((item) =>
        queue.add(item, ({ internal, error }: TestTile) => {
          loaded.push([internal.depth, error])
        })
      )
    )

    expect(loaded).toEqual([
      [0, 1],
      [1, 9],
      [1, 3],
      [2, Infinity]
    ])
  })
})
