import { Vector3 } from 'three'
import { leanPin } from './globePins'

const normal = new Vector3(0, 0, 1)

describe('leanPin', () => {
  it('leans towards the top of the screen when seen from above', () => {
    const direction = leanPin(normal, new Vector3(0, 1, 0), new Vector3())
    expect(direction.length()).toBeCloseTo(1)
    expect(direction.y).toBeGreaterThan(0.5)
    expect(direction.z).toBeGreaterThan(0.5)
  })

  it('stands upright when seen along the ground', () => {
    const direction = leanPin(normal, normal, new Vector3())
    expect(direction.distanceTo(normal)).toBeCloseTo(0)
  })

  it('stays above the ground whichever way the screen is turned', () => {
    for (let degrees = 0; degrees < 360; degrees += 15) {
      const angle = (degrees * Math.PI) / 180
      const screenUp = new Vector3(0, Math.sin(angle), Math.cos(angle))
      expect(leanPin(normal, screenUp, new Vector3()).dot(normal)).toBeGreaterThan(0.5)
    }
  })
})
