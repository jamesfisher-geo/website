import type { TilesRenderer } from '3d-tiles-renderer'
import { PerspectiveCamera } from 'three'
import type { Vector2 } from 'three'
import type { GlobePose } from './globeFlight'

const PREFETCH_NEAR = 0.05
const PREFETCH_FAR = 1000

/**
 * Loads the tiles of a view before the camera gets there. Tiles are chosen for where the cameras
 * are, and from orbit a scan needs only its coarsest one, so without this its detail would start
 * loading as the flight lands. A second camera, never drawn with, waits at the destination.
 */
export function createPrefetchView() {
  // Not a clone of the viewer's camera: its clip planes are fitted to where it is now.
  const prefetchCamera = new PerspectiveCamera()
  prefetchCamera.near = PREFETCH_NEAR
  prefetchCamera.far = PREFETCH_FAR
  let current: TilesRenderer | null = null

  const clear = () => {
    current?.deleteCamera(prefetchCamera)
    current = null
  }

  return {
    /** Starts loading what `camera` will see from `pose`, in place of any earlier view. */
    show(
      tiles: TilesRenderer,
      { position, quaternion }: GlobePose,
      { fov, aspect }: PerspectiveCamera,
      resolution: Vector2
    ) {
      if (current !== tiles) clear()
      current = tiles
      prefetchCamera.fov = fov
      prefetchCamera.aspect = aspect
      prefetchCamera.updateProjectionMatrix()
      prefetchCamera.position.copy(position)
      prefetchCamera.quaternion.copy(quaternion)
      prefetchCamera.updateMatrixWorld()
      tiles.setCamera(prefetchCamera)
      tiles.setResolution(prefetchCamera, resolution)
    },
    clear
  }
}
