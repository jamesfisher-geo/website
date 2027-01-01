import type { BodySize, GridPoint, VoxelGrid } from './voxelGrid'

export const BODY: BodySize = { width: 0.4, height: 1.7 }
export const EYE_HEIGHT = 1.6
/** The tallest ledge walked up without jumping. */
export const STEP_UP = 0.35
const WALK_SPEED = 3
const RUN_SPEED = 5
const GRAVITY = 20
/** Rises about 1.1 m. */
const JUMP_SPEED = 6.65
const MAX_FALL_SPEED = 20
/** Physics runs in fixed steps, so the frame rate changes nothing. */
const TICK = 1 / 120
/** How quickly the eyes catch up with a step up or down, per second. */
const EYE_CATCH_UP = 14
const SLACK = 1e-6

export interface WalkInput {
  /** -1 to 1 each. */
  right: number
  forward: number
  run: boolean
  jump: boolean
}

export interface Walker {
  /** Where the feet are. */
  readonly feet: Readonly<GridPoint>
  readonly grounded: boolean
  /** Eye height in the grid's frame, smoothed over steps. */
  readonly eyeY: number
  /** Moves the body, facing `yaw` (radians, anticlockwise from -Z). Returns true if it moved. */
  update: (deltaSeconds: number, input: WalkInput, yaw: number) => boolean
  respawn: () => void
}

/**
 * A body walking on a voxel grid: it is stopped by voxels taller than a step, falls, jumps, and
 * can't leave the grid's surface. A move is refused where no voxel lies below any part of the body,
 * so the surface's outline acts as a wall even in mid-jump, while gaps narrower than the body can
 * be crossed.
 */
export function createWalker(grid: VoxelGrid, spawn: GridPoint): Walker {
  const feet = { ...spawn }
  let fallSpeed = 0
  let grounded = true
  /** How far the eyes trail behind a step up (negative) or down. Jumps and falls add nothing. */
  let eyeLag = 0
  let unspent = 0

  const respawn = () => {
    Object.assign(feet, spawn)
    fallSpeed = 0
    grounded = true
    eyeLag = 0
    unspent = 0
  }

  const stepTo = (y: number) => {
    eyeLag = Math.min(Math.max(eyeLag + feet.y - y, -STEP_UP), STEP_UP)
    feet.y = y
  }

  /** Moves along one axis, stepping up onto low ledges, or not at all. */
  const slide = (axis: 'x' | 'z', distance: number) => {
    if (distance === 0) return
    const next = { ...feet, [axis]: feet[axis] + distance }
    const reach = grounded ? STEP_UP : 0
    const ground = grid.groundBelow({ ...next, y: next.y + reach + SLACK }, BODY.width)
    if (ground === null) return
    next.y = Math.max(next.y, ground)
    if (!grid.isFree(next, BODY)) return
    feet[axis] = next[axis]
    stepTo(next.y)
  }

  const tick = (input: WalkInput, yaw: number) => {
    // Diagonal moves are no faster, and a gently pushed stick walks slowly.
    const length = Math.max(Math.hypot(input.right, input.forward), 1)
    const distance = ((input.run ? RUN_SPEED : WALK_SPEED) * TICK) / length
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    slide('x', (input.right * cos - input.forward * sin) * distance)
    slide('z', (-input.right * sin - input.forward * cos) * distance)

    const ground = grid.groundBelow({ ...feet, y: feet.y + SLACK }, BODY.width)
    if (grounded && input.jump) {
      grounded = false
      fallSpeed = -JUMP_SPEED
    } else if (grounded && ground !== null && feet.y - ground <= STEP_UP) {
      // Keeps the feet down on the way downhill, instead of a string of tiny falls.
      stepTo(ground)
      return
    }

    grounded = false
    fallSpeed = Math.min(fallSpeed + GRAVITY * TICK, MAX_FALL_SPEED)
    const y = feet.y - fallSpeed * TICK
    if (fallSpeed < 0) {
      if (grid.isFree({ ...feet, y }, BODY)) feet.y = y
      else fallSpeed = 0
    } else if (ground !== null && y <= ground) {
      feet.y = ground
      fallSpeed = 0
      grounded = true
    } else {
      feet.y = y
    }
    // Should never happen, but nobody should fall forever.
    if (feet.y < grid.origin.y - BODY.height) respawn()
  }

  return {
    feet,
    get grounded() {
      return grounded
    },
    get eyeY() {
      return feet.y + EYE_HEIGHT + eyeLag
    },
    update(deltaSeconds, input, yaw) {
      const { x, y, z } = feet
      const lagBefore = eyeLag
      unspent += deltaSeconds
      while (unspent >= TICK) {
        unspent -= TICK
        tick(input, yaw)
      }
      eyeLag *= Math.exp(-EYE_CATCH_UP * deltaSeconds)
      if (Math.abs(eyeLag) < 1e-3) eyeLag = 0
      return feet.x !== x || feet.y !== y || feet.z !== z || eyeLag !== lagBefore
    },
    respawn
  }
}
