import { WGS84_ELLIPSOID } from '3d-tiles-renderer'
import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { spinPose } from './globeSpin'

describe('spinPose', () => {
  it('moves the camera west at the same height and latitude, still facing the globe', () => {
    const lat = MathUtils.degToRad(40)
    const lon = MathUtils.degToRad(25)
    const position = WGS84_ELLIPSOID.getCartographicToPosition(lat, lon, 1.3e7, new Vector3())
    const rotation = new Matrix4().lookAt(position, new Vector3(), new Vector3(0, 0, 1))
    const quaternion = new Quaternion().setFromRotationMatrix(rotation)

    spinPose({ position, quaternion }, 10)

    const after = WGS84_ELLIPSOID.getPositionToCartographic(position, {})
    expect(MathUtils.radToDeg(after.lat)).toBeCloseTo(40, 6)
    expect(MathUtils.radToDeg(after.lon)).toBeCloseTo(5, 6)
    expect(after.height).toBeCloseTo(1.3e7, 0)
    const forward = new Vector3(0, 0, -1).applyQuaternion(quaternion)
    expect(forward.angleTo(position.clone().negate())).toBeCloseTo(0, 6)
  })
})
