import { Group, Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { SplatTileset } from './SplatTileset'
import { VoxelGrid } from './voxelGrid'
import { createWalk } from './walkMode'

const tileset = new SplatTileset({
  url: 'https://example.com/tileset.json',
  title: 'Scan',
  description: '',
  date: '',
  location: '',
  latitude: 0,
  longitude: 0,
  // Scan frame: 4 m east, 6 m south, 3 m up, looking north and down.
  camera: { position: [4, -6, 3], lookAt: [4, 4, -2] },
  globe: true
})

function floor(filled: boolean) {
  const bits = new Uint8Array(250).fill(0)
  if (filled) {
    for (let x = 0; x < 20; x++) {
      for (let z = 0; z < 10; z++) {
        const index = 0 + 10 * (x + 20 * z)
        bits[index >> 3]! |= 1 << (index & 7)
      }
    }
  }
  return new VoxelGrid({
    voxelSize: 1,
    origin: { x: 0, y: 0, z: 0 },
    size: { x: 20, y: 10, z: 10 },
    bits
  })
}

const options = (grid: VoxelGrid, frame = new Matrix4()) => ({
  scene: new Scene(),
  camera: new PerspectiveCamera(),
  canvas: document.createElement('canvas'),
  tileset,
  grid,
  splats: new Group(),
  frame,
  wireframeColor: 'orange',
  onCapture: () => {},
  requestRender: () => {}
})

describe('createWalk', () => {
  it('opens on the scan camera, wherever the scan is on the globe', () => {
    // The scan's frame, moved and turned a quarter turn on the globe.
    const frame = new Matrix4()
      .makeTranslation(100, 0, 0)
      .multiply(new Matrix4().makeRotationZ(Math.PI / 2))
    const walk = createWalk(options(floor(true), frame))
    const { position, quaternion } = walk!.startPose()

    const inScan = position.clone().applyMatrix4(frame.clone().invert())
    expect(inScan.x).toBeCloseTo(4)
    expect(inScan.y).toBeCloseTo(-6)
    expect(inScan.z).toBeCloseTo(3)

    const forward = new Vector3(0, 0, -1).applyQuaternion(quaternion)
    const expected = new Vector3(0, 10, -5).normalize().transformDirection(frame)
    expect(forward.angleTo(expected)).toBeCloseTo(0, 5)
  })

  it('takes the camera as +Y up in a scan with a scene of its own', () => {
    const indoor = new SplatTileset({
      ...tileset,
      camera: { position: [4, 3, 6], lookAt: [4, -2, -4] },
      globe: false
    })
    const { position, quaternion } = createWalk({
      ...options(floor(true)),
      tileset: indoor
    })!.startPose()

    expect(position.toArray()).toEqual([4, 3, 6])
    const forward = new Vector3(0, 0, -1).applyQuaternion(quaternion)
    expect(forward.angleTo(new Vector3(0, -5, -10))).toBeCloseTo(0, 5)
  })

  it('holds the opening view until the visitor walks, then settles to eye height', () => {
    const setup = options(floor(true))
    const walk = createWalk(setup)!
    walk.begin()
    walk.update(0.5)
    expect(setup.camera.position.toArray()).toEqual([4, -6, 3].map((v) => expect.closeTo(v)))

    walk.setTouchInput({ right: 0, forward: 1, jump: false })
    walk.update(0.1)
    walk.setTouchInput({ right: 0, forward: 0, jump: false })
    for (let i = 0; i < 200; i++) walk.update(1 / 60)
    // Ground at 1 m, eyes 1.6 m above it.
    expect(setup.camera.position.z).toBeCloseTo(2.6)
    expect(walk.update(1 / 60)).toBe(false)

    walk.begin()
    expect(setup.camera.position.z).toBeCloseTo(3)
    walk.dispose()
  })

  it('lays a circle on the ground in the middle of the view, until turned off', () => {
    const setup = options(floor(true))
    const walk = createWalk(setup)!
    walk.begin()
    walk.setCursor(true)
    expect(walk.update(1 / 60)).toBe(true)

    const circle = setup.scene.getObjectByName('surface cursor')!
    expect(circle.visible).toBe(true)
    // On the floor's top, facing straight up, on the line of sight.
    expect(circle.position.z).toBeCloseTo(1)
    const facing = new Vector3(0, 0, 1).applyQuaternion(circle.quaternion)
    expect(facing.z).toBeCloseTo(1)
    const middle = circle.position.clone().project(setup.camera)
    expect(Math.hypot(middle.x, middle.y)).toBeLessThan(1e-6)

    walk.setCursor(false)
    expect(setup.scene.getObjectByName('surface cursor')).toBeUndefined()
    walk.dispose()
  })

  it('is not possible where there is nowhere to stand', () => {
    expect(createWalk(options(floor(false)))).toBeNull()
  })
})
