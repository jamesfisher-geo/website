import { useRef } from 'react'
import type { PointerEvent } from 'react'
import styles from './TouchControls.module.css'
import type { TouchInput } from './walkControls'

export interface TouchControlsProps {
  onChange: (input: TouchInput) => void
}

/** A stick to walk with and a Jump button, for touch screens. Dragging the scene looks around. */
export function TouchControls({ onChange }: TouchControlsProps) {
  const knobRef = useRef<HTMLSpanElement>(null)
  const stickPointer = useRef<number | null>(null)
  const input = useRef<TouchInput>({ right: 0, forward: 0, jump: false })

  const send = (change: Partial<TouchInput>) => {
    input.current = { ...input.current, ...change }
    onChange(input.current)
  }

  const moveStick = (event: PointerEvent<HTMLDivElement>) => {
    if (stickPointer.current !== event.pointerId) return
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - left - width / 2) / (width / 2)
    const y = (event.clientY - top - height / 2) / (height / 2)
    const length = Math.max(Math.hypot(x, y), 1)
    const [right, down] = [x / length, y / length]
    // The knob's middle reaches halfway out, so it stays on the stick.
    if (knobRef.current) {
      knobRef.current.style.translate = `${(right * width) / 4}px ${(down * height) / 4}px`
    }
    send({ right, forward: -down })
  }

  const releaseStick = (event: PointerEvent<HTMLDivElement>) => {
    if (stickPointer.current !== event.pointerId) return
    stickPointer.current = null
    if (knobRef.current) knobRef.current.style.translate = ''
    send({ right: 0, forward: 0 })
  }

  return (
    <>
      <div
        className={styles.stick}
        data-testid="walk-stick"
        aria-hidden="true"
        onPointerDown={(event) => {
          if (stickPointer.current !== null) return
          stickPointer.current = event.pointerId
          event.currentTarget.setPointerCapture?.(event.pointerId)
          moveStick(event)
        }}
        onPointerMove={moveStick}
        onPointerUp={releaseStick}
        onPointerCancel={releaseStick}
      >
        <span ref={knobRef} className={styles.knob} />
      </div>
      <button
        type="button"
        className={styles.jump}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture?.(event.pointerId)
          send({ jump: true })
        }}
        onPointerUp={() => send({ jump: false })}
        onPointerCancel={() => send({ jump: false })}
      >
        Jump
      </button>
    </>
  )
}
