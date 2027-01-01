import type { PinPlacement } from './pinProjection'

export type TagSide = 'left' | 'right'

/** Below this viewer width, tags wrap to a narrower box (see `.tag` in SplatViewer.module.css). */
const NARROW_VIEWER = 640
/** Room a tag needs beside its pin's centre, in pixels, including the gap. */
const TAG_ROOM = 200
const TAG_ROOM_NARROW = 120
/** Pins closer than this in height would have their tags or heads collide. */
const ROW_HEIGHT = 44

/**
 * The side of its pin each tag goes on: the right, unless the left is clearer. Covering another pin
 * is worse than running off the edge of the viewer.
 */
export function tagSides(pins: readonly PinPlacement[], width: number): TagSide[] {
  const room = width < NARROW_VIEWER ? TAG_ROOM_NARROW : TAG_ROOM

  return pins.map((pin) => {
    let left = pin.x < room ? 1 : 0
    let right = pin.x > width - room ? 1 : 0
    for (const other of pins) {
      if (other === pin || !other.visible) continue
      const dx = other.x - pin.x
      if (Math.abs(other.y - pin.y) > ROW_HEIGHT || Math.abs(dx) > room) continue
      if (dx < 0) left += 2
      else right += 2
    }
    return left < right ? 'left' : 'right'
  })
}
