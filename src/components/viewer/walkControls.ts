import { MathUtils } from 'three'
import type { WalkInput } from './walker'

const MOUSE_RADIANS_PER_PIXEL = 0.0022
/** Dragging turns further per pixel, since a drag is short. */
const DRAG_RADIANS_PER_PIXEL = 0.005
const KEY_TURN_RATE = MathUtils.degToRad(90)
/** Stops just short of straight up or down. */
export const MAX_PITCH = MathUtils.degToRad(85)
/** Browsers sometimes report a huge jump as the mouse is captured. */
const MAX_MOUSE_STEP = 200

/** `event.code` values, so the layout stays in place on AZERTY and other keyboards. */
const WALK_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight'
])

/** Where the visitor looks, in radians: yaw anticlockwise from -Z, pitch up from the horizon. */
export interface Look {
  yaw: number
  pitch: number
}

/** What the on-screen stick and Jump button hold down. */
export interface TouchInput {
  right: number
  forward: number
  jump: boolean
}

const NO_TOUCH: TouchInput = { right: 0, forward: 0, jump: false }

export interface WalkControls {
  readonly look: Look
  readonly input: WalkInput
  setTouchInput: (input: TouchInput) => void
  /** Turns the view for held arrow keys. Returns true if the view has turned since the last call. */
  update: (deltaSeconds: number) => boolean
  dispose: () => void
}

/**
 * First-person input: click to capture the mouse and look with it, or drag to look; WASD to walk,
 * Space to jump, Shift to run and arrow keys to look. Listens until disposed.
 */
export function createWalkControls(
  canvas: HTMLElement,
  start: Look,
  /** Called when the mouse is captured or let go. */
  onCapture: (captured: boolean) => void
): WalkControls {
  const look = { ...start }
  const held = new Set<string>()
  let touch = NO_TOUCH
  let turned = false
  let drag: { pointerId: number; x: number; y: number } | null = null
  let lastPointerType = 'mouse'

  const isCaptured = () => document.pointerLockElement === canvas

  const turn = (left: number, up: number) => {
    look.yaw += left
    look.pitch = MathUtils.clamp(look.pitch + up, -MAX_PITCH, MAX_PITCH)
    turned = true
  }

  const listeners = new AbortController()
  const { signal } = listeners

  canvas.addEventListener(
    'keydown',
    (event) => {
      // Modifiers leave browser shortcuts alone. Shift is one of the walking keys.
      if (event.ctrlKey || event.metaKey || event.altKey || !WALK_KEYS.has(event.code)) return
      // Space and the arrow keys would otherwise scroll the page.
      event.preventDefault()
      held.add(event.code)
    },
    { signal }
  )
  // On window, so a key released after focus moves away doesn't stay held.
  window.addEventListener('keyup', (event) => held.delete(event.code), { signal })
  window.addEventListener('blur', () => held.clear(), { signal })
  canvas.addEventListener('blur', () => held.clear(), { signal })

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      canvas.focus({ preventScroll: true })
      lastPointerType = event.pointerType
      if (drag || isCaptured()) return
      drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
      canvas.setPointerCapture?.(event.pointerId)
    },
    { signal }
  )
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (drag?.pointerId !== event.pointerId || isCaptured()) return
      // Dragging pulls the scene along, so the view turns the other way.
      turn(
        (event.clientX - drag.x) * DRAG_RADIANS_PER_PIXEL,
        (event.clientY - drag.y) * DRAG_RADIANS_PER_PIXEL
      )
      drag.x = event.clientX
      drag.y = event.clientY
    },
    { signal }
  )
  const endDrag = (event: PointerEvent) => {
    if (drag?.pointerId === event.pointerId) drag = null
  }
  canvas.addEventListener('pointerup', endDrag, { signal })
  canvas.addEventListener('pointercancel', endDrag, { signal })

  canvas.addEventListener(
    'click',
    () => {
      if (lastPointerType !== 'mouse' || isCaptured()) return
      // Refused in some browsers, or straight after Esc; dragging still works then. Older browsers
      // return nothing instead of a promise.
      const request = canvas.requestPointerLock?.() as Promise<void> | undefined
      request?.catch(() => {})
    },
    { signal }
  )
  document.addEventListener(
    'mousemove',
    ({ movementX, movementY }) => {
      if (!isCaptured()) return
      const limit = (pixels: number) => MathUtils.clamp(pixels, -MAX_MOUSE_STEP, MAX_MOUSE_STEP)
      turn(-limit(movementX) * MOUSE_RADIANS_PER_PIXEL, -limit(movementY) * MOUSE_RADIANS_PER_PIXEL)
    },
    { signal }
  )
  document.addEventListener(
    'pointerlockchange',
    () => {
      drag = null
      onCapture(isCaptured())
    },
    { signal }
  )

  const axis = (positive: string, negative: string) =>
    (held.has(positive) ? 1 : 0) - (held.has(negative) ? 1 : 0)

  return {
    look,
    get input() {
      return {
        right: MathUtils.clamp(axis('KeyD', 'KeyA') + touch.right, -1, 1),
        forward: MathUtils.clamp(axis('KeyW', 'KeyS') + touch.forward, -1, 1),
        run: held.has('ShiftLeft') || held.has('ShiftRight'),
        jump: held.has('Space') || touch.jump
      }
    },
    setTouchInput(input) {
      touch = input
    },
    update(deltaSeconds) {
      const step = KEY_TURN_RATE * deltaSeconds
      const left = axis('ArrowLeft', 'ArrowRight')
      const up = axis('ArrowUp', 'ArrowDown')
      if (left !== 0 || up !== 0) turn(left * step, up * step)
      const changed = turned
      turned = false
      return changed
    },
    dispose() {
      listeners.abort()
      if (isCaptured()) document.exitPointerLock()
    }
  }
}
