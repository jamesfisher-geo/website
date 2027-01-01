import {
  AmbientLight,
  Color,
  ConeGeometry,
  DirectionalLight,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshLambertMaterial,
  Vector3
} from 'three'
import type { Camera, ColorRepresentation, Scene } from 'three'

/** Pin height as a share of its distance from the camera, so it keeps one size on screen. */
const PIN_SCALE = 0.022
/** The head's radius and the height of its centre, in pin heights. */
const HEAD_RADIUS = 0.3
const HEAD_HEIGHT = 0.7
const SPIKE_RADIUS = 0.22
const SPIKE_SIDES = 6
/** The spike is a shade darker than the head, so the two read apart. */
const SPIKE_SHADE = 0.7
/** How far a pin leans towards the top of the screen: the tangent of the angle, about 50°. */
const LEAN = 1.2

export interface PinSite {
  /** On the ellipsoid surface, in globe coordinates. */
  point: Vector3
  /** The surface normal there. */
  normal: Vector3
}

const yAxis = new Vector3(0, 1, 0)
const right = new Vector3()
const up = new Vector3()
const back = new Vector3()

/**
 * The way a pin points: up from the ground, leaning towards the top of the screen. Upright, a pin
 * near the middle of the globe would point at the camera and show only its head. The lean is along
 * the ground, so the pin stays above it, and fades out as the view nears the horizontal.
 */
export function leanPin(normal: Vector3, screenUp: Vector3, target: Vector3): Vector3 {
  return target
    .copy(screenUp)
    .addScaledVector(normal, -screenUp.dot(normal))
    .multiplyScalar(LEAN)
    .add(normal)
    .normalize()
}

/**
 * Low-poly map pins standing on the globe: a faceted head on a six-sided spike, its tip on the
 * site. They are resized and turned every frame to keep one size and shape on screen at any zoom,
 * and the globe itself hides the ones past the horizon.
 *
 * Only the pins are lit: the terrain is unlit and the splats ignore scene lights.
 */
export function createGlobePins(scene: Scene, color: ColorRepresentation) {
  const group = new Group()
  group.name = 'globe pins'
  scene.add(group)

  const ambient = new AmbientLight(0xffffff, 1.1)
  const light = new DirectionalLight(0xffffff, 2.6)
  scene.add(ambient, light, light.target)

  // A unit pin: the spike's tip at the origin, the head's centre above it on +Y.
  const spike = new ConeGeometry(SPIKE_RADIUS, HEAD_HEIGHT, SPIKE_SIDES)
    .rotateX(Math.PI)
    .translate(0, HEAD_HEIGHT / 2, 0)
  const head = new IcosahedronGeometry(HEAD_RADIUS, 0).translate(0, HEAD_HEIGHT, 0)
  const headMaterial = new MeshLambertMaterial({ color, flatShading: true })
  const spikeMaterial = new MeshLambertMaterial({
    color: new Color(color).multiplyScalar(SPIKE_SHADE),
    flatShading: true
  })

  let pins: { site: PinSite; object: Group; direction: Vector3; head: Vector3 }[] = []

  return {
    setSites(sites: readonly PinSite[]) {
      group.clear()
      pins = sites.map((site) => {
        const object = new Group()
        const parts = [new Mesh(spike, spikeMaterial), new Mesh(head, headMaterial)]
        // Not a surface to drag or zoom on: the controls' raycasts pass through.
        for (const part of parts) part.raycast = () => {}
        object.add(...parts)
        object.position.copy(site.point)
        group.add(object)
        return { site, object, direction: new Vector3(), head: site.point.clone() }
      })
    },

    /** Fits the pins to the camera, and returns where each head is, in site order. */
    update(camera: Camera): readonly Vector3[] {
      camera.matrixWorld.extractBasis(right, up, back)
      // From the viewer's upper left, well off the line of sight, so neighbouring facets differ.
      light.position.copy(back).multiplyScalar(0.6).add(up).addScaledVector(right, -0.8)

      for (const { site, object, direction, head: headPoint } of pins) {
        const height = PIN_SCALE * camera.position.distanceTo(site.point)
        leanPin(site.normal, up, direction)
        object.quaternion.setFromUnitVectors(yAxis, direction)
        object.scale.setScalar(height)
        object.updateMatrixWorld()
        headPoint
          .copy(direction)
          .multiplyScalar(HEAD_HEIGHT * height)
          .add(site.point)
      }
      return pins.map((pin) => pin.head)
    },

    dispose() {
      scene.remove(group, ambient, light, light.target)
      spike.dispose()
      head.dispose()
      headMaterial.dispose()
      spikeMaterial.dispose()
    }
  }
}
