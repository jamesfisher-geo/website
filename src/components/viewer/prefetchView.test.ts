import { TilesRenderer } from '3d-tiles-renderer'
import { PerspectiveCamera, Quaternion, Vector2, Vector3 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createPrefetchView } from './prefetchView'

const camera = new PerspectiveCamera(50, 1.5, 1e5, 2e7)
const resolution = new Vector2(1200, 800)
const poseAt = (x: number) => ({ position: new Vector3(x, 2, 3), quaternion: new Quaternion() })

describe('createPrefetchView', () => {
  it('adds one camera at the pose, with its own clip planes', () => {
    const tiles = new TilesRenderer()
    const setResolution = vi.spyOn(tiles, 'setResolution')
    createPrefetchView().show(tiles, poseAt(1), camera, resolution)

    expect(tiles.cameras).toHaveLength(1)
    const added = tiles.cameras[0] as PerspectiveCamera
    expect(added).not.toBe(camera)
    expect(new Vector3().setFromMatrixPosition(added.matrixWorld).toArray()).toEqual([1, 2, 3])
    expect([added.fov, added.aspect]).toEqual([50, 1.5])
    expect(added.far).toBe(1000)
    expect(setResolution).toHaveBeenCalledWith(added, resolution)
  })

  it('moves the same camera when shown again', () => {
    const tiles = new TilesRenderer()
    const prefetch = createPrefetchView()
    prefetch.show(tiles, poseAt(1), camera, resolution)
    prefetch.show(tiles, poseAt(9), camera, resolution)

    expect(tiles.cameras).toHaveLength(1)
    expect(tiles.cameras[0]?.position.x).toBe(9)
  })

  it('leaves the previous tileset when shown for another', () => {
    const [first, second] = [new TilesRenderer(), new TilesRenderer()]
    const prefetch = createPrefetchView()
    prefetch.show(first, poseAt(1), camera, resolution)
    prefetch.show(second, poseAt(1), camera, resolution)

    expect(first.cameras).toHaveLength(0)
    expect(second.cameras).toHaveLength(1)
  })

  it('removes only its own camera, and can be cleared repeatedly', () => {
    const tiles = new TilesRenderer()
    tiles.setCamera(camera)
    const prefetch = createPrefetchView()
    prefetch.clear()
    prefetch.show(tiles, poseAt(1), camera, resolution)
    prefetch.clear()
    prefetch.clear()

    expect(tiles.cameras).toEqual([camera])
  })
})
