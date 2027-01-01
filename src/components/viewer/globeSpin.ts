import { MathUtils, Quaternion, Vector3 } from 'three'
import type { GlobePose } from './globeFlight'

/** How fast the idle globe turns: one turn in three minutes. */
const SPIN_DEG_PER_SECOND = 2

const earthAxis = new Vector3(0, 0, 1)
const turn = new Quaternion()

/**
 * Turns a camera pose around the Earth's axis, in place. The camera moves west, so the globe seems
 * to turn eastward, as the Earth does. Height, latitude and the angle to the ground stay the same.
 */
export function spinPose({ position, quaternion }: GlobePose, deltaSeconds: number) {
  turn.setFromAxisAngle(earthAxis, -MathUtils.degToRad(SPIN_DEG_PER_SECOND) * deltaSeconds)
  position.applyQuaternion(turn)
  quaternion.premultiply(turn)
}
