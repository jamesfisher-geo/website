import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LessEqualDepth,
  Mesh,
  ShaderMaterial
} from 'three'
import type { ColorRepresentation } from 'three'
import type { VoxelGrid } from './voxelGrid'

/** Draw order: after the terrain and the splats. */
const RENDER_ORDER = 10

type Axis = 0 | 1 | 2

export interface VoxelFaces {
  /** Four corners per face, each as x, y, z in cells and the axis the face looks along. */
  corners: Uint16Array
  indices: Uint32Array
}

/**
 * The outside of a grid's voxels as flat strips: neighbouring faces that look the same way are
 * joined along one axis, which leaves far fewer to draw than one per voxel.
 */
export function voxelFaces(grid: VoxelGrid): VoxelFaces {
  const size = [grid.size.x, grid.size.y, grid.size.z] as const
  const corners: number[] = []
  const indices: number[] = []
  const has = (cell: readonly number[]) => grid.has(cell[0]!, cell[1]!, cell[2]!)

  const cell = [0, 0, 0]
  const probe = [0, 0, 0]

  /** Whether the voxel `along` steps down the strip axis has an open face on this side. */
  const open = (axis: Axis, side: 1 | -1, strip: Axis, along: number) => {
    probe[0] = cell[0]!
    probe[1] = cell[1]!
    probe[2] = cell[2]!
    probe[strip]! += along
    if (!has(probe)) return false
    probe[axis]! += side
    return !has(probe)
  }

  const addStrip = (axis: Axis, side: 1 | -1, strip: Axis, length: number) => {
    const across = (3 - axis - strip) as Axis
    const first = corners.length / 4
    for (const [s, a] of [
      [0, 0],
      [length, 0],
      [length, 1],
      [0, 1]
    ] as const) {
      const corner = [cell[0]!, cell[1]!, cell[2]!]
      if (side === 1) corner[axis]! += 1
      corner[strip]! += s
      corner[across]! += a
      corners.push(corner[0]!, corner[1]!, corner[2]!, axis)
    }
    // Anticlockwise from outside: strip × across is +axis when they follow in cyclic order.
    const outward = (strip - axis + 3) % 3 === 1 ? 1 : -1
    if (outward === side) indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    else indices.push(first, first + 2, first + 1, first, first + 3, first + 2)
  }

  for (cell[2] = 0; cell[2] < size[2]; cell[2]++) {
    for (cell[0] = 0; cell[0] < size[0]; cell[0]++) {
      for (cell[1] = 0; cell[1] < size[1]; cell[1]++) {
        if (!has(cell)) continue
        for (const axis of [0, 1, 2] as const) {
          const strip: Axis = axis === 0 ? 2 : 0
          for (const side of [1, -1] as const) {
            if (!open(axis, side, strip, 0) || open(axis, side, strip, -1)) continue
            let length = 1
            while (open(axis, side, strip, length)) length++
            addStrip(axis, side, strip, length)
          }
        }
      }
    }
  }
  return { corners: new Uint16Array(corners), indices: new Uint32Array(indices) }
}

const vertexShader = /* glsl */ `
  attribute vec4 corner;
  varying vec3 vCell;
  varying vec3 vInPlane;

  void main() {
    vCell = corner.xyz;
    // 0 along the axis the face looks, where its position never changes; 1 along the other two.
    vInPlane = 1.0 - vec3(equal(vec3(corner.w), vec3(0.0, 1.0, 2.0)));
    gl_Position = projectionMatrix * modelViewMatrix * vec4(corner.xyz, 1.0);
  }
`

const fragmentShader = /* glsl */ `
  uniform vec3 color;
  uniform float opacity;
  varying vec3 vCell;
  varying vec3 vInPlane;

  // Lines every \`spacing\` cells, about a pixel wide, fading out before they crowd together.
  float lines(float spacing) {
    vec3 at = vCell / spacing;
    vec3 perPixel = max(fwidth(at), 1e-6);
    vec3 distance = abs(fract(at - 0.5) - 0.5) / perPixel;
    vec3 line = (1.0 - smoothstep(0.4, 1.2, distance)) * (1.0 - smoothstep(0.12, 0.4, perPixel));
    line *= vInPlane;
    return max(line.x, max(line.y, line.z));
  }

  void main() {
    // Each voxel up close, and every tenth line further away.
    float line = max(lines(1.0), 0.7 * lines(10.0));
    if (line < 0.02) discard;
    gl_FragColor = vec4(color, line * opacity);
    #include <colorspace_fragment>
  }
`

/**
 * The edges of a grid's voxels, drawn over the splats. Only the nearest surface shows its lines:
 * an invisible first pass fills the depth buffer, which the splats leave alone. The group is in
 * cells; place it with its matrix.
 */
export function createVoxelWireframe(grid: VoxelGrid, color: ColorRepresentation) {
  const { corners, indices } = voxelFaces(grid)
  const geometry = new BufferGeometry()
  geometry.setAttribute('corner', new BufferAttribute(corners, 4))
  geometry.setIndex(new BufferAttribute(indices, 1))

  // Both count as transparent, so that they are drawn in order, after the splats.
  const depthMaterial = new ShaderMaterial({
    name: 'VoxelDepth',
    vertexShader,
    fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
    transparent: true,
    colorWrite: false,
    depthWrite: true
  })
  const lineMaterial = new ShaderMaterial({
    name: 'VoxelLines',
    uniforms: { color: { value: new Color(color) }, opacity: { value: 0.85 } },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    depthFunc: LessEqualDepth
  })

  const group = new Group()
  group.name = 'voxel wireframe'
  for (const [index, material] of [depthMaterial, lineMaterial].entries()) {
    const mesh = new Mesh(geometry, material)
    mesh.renderOrder = RENDER_ORDER + index
    // The geometry has no `position` attribute to measure.
    mesh.frustumCulled = false
    mesh.raycast = () => {}
    group.add(mesh)
  }

  return {
    group,
    dispose() {
      group.removeFromParent()
      geometry.dispose()
      depthMaterial.dispose()
      lineMaterial.dispose()
    }
  }
}
