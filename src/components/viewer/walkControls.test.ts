import { afterEach, beforeEach, vi } from 'vitest'
import { createWalkControls, MAX_PITCH } from './walkControls'
import type { WalkControls } from './walkControls'

let canvas: HTMLCanvasElement
let controls: WalkControls
const onCapture = vi.fn()

const press = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent(type, { code, bubbles: true, cancelable: true, ...init })
  canvas.dispatchEvent(event)
  return event
}

function setCaptured(element: Element | null) {
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: element })
  document.dispatchEvent(new Event('pointerlockchange'))
}

beforeEach(() => {
  vi.clearAllMocks()
  canvas = document.createElement('canvas')
  canvas.tabIndex = 0
  document.body.append(canvas)
  controls = createWalkControls(canvas, { yaw: 1, pitch: 0 }, onCapture)
})

afterEach(() => {
  controls.dispose()
  canvas.remove()
  Reflect.deleteProperty(document, 'pointerLockElement')
})

describe('createWalkControls', () => {
  it('reads held keys, and keeps Space from scrolling the page', () => {
    press('keydown', 'KeyW')
    press('keydown', 'KeyA')
    press('keydown', 'ShiftLeft')
    expect(press('keydown', 'Space').defaultPrevented).toBe(true)
    expect(controls.input).toEqual({ right: -1, forward: 1, run: true, jump: true })
    press('keyup', 'KeyW')
    press('keyup', 'Space')
    expect(controls.input).toEqual({ right: -1, forward: 0, run: true, jump: false })
  })

  it('leaves browser shortcuts alone, and lets go of keys when focus is lost', () => {
    expect(press('keydown', 'KeyW', { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(controls.input.forward).toBe(0)
    press('keydown', 'KeyW')
    canvas.dispatchEvent(new Event('blur'))
    expect(controls.input.forward).toBe(0)
  })

  it('turns with the arrow keys, stopping short of straight up', () => {
    press('keydown', 'ArrowLeft')
    press('keydown', 'ArrowUp')
    expect(controls.update(10)).toBe(true)
    expect(controls.look.yaw).toBeGreaterThan(1)
    expect(controls.look.pitch).toBeCloseTo(MAX_PITCH)
    press('keyup', 'ArrowLeft')
    press('keyup', 'ArrowUp')
    expect(controls.update(10)).toBe(false)
  })

  it('looks with the mouse only while it is captured', () => {
    const move = () => {
      const event = new MouseEvent('mousemove')
      // jsdom leaves these out of MouseEventInit.
      Object.defineProperties(event, { movementX: { value: 100 }, movementY: { value: 50 } })
      document.dispatchEvent(event)
    }
    move()
    expect(controls.look).toEqual({ yaw: 1, pitch: 0 })

    setCaptured(canvas)
    expect(onCapture).toHaveBeenLastCalledWith(true)
    move()
    expect(controls.look.yaw).toBeLessThan(1)
    expect(controls.look.pitch).toBeLessThan(0)

    setCaptured(null)
    expect(onCapture).toHaveBeenLastCalledWith(false)
  })

  it('adds the on-screen stick and Jump button', () => {
    controls.setTouchInput({ right: 0.5, forward: -0.25, jump: true })
    expect(controls.input).toEqual({ right: 0.5, forward: -0.25, run: false, jump: true })
  })

  it('stops listening once disposed', () => {
    controls.dispose()
    press('keydown', 'KeyW')
    expect(controls.input.forward).toBe(0)
  })
})
