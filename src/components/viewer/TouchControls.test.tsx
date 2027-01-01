import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { TouchControls } from './TouchControls'

const onChange = vi.fn()

describe('TouchControls', () => {
  it('walks with the stick, and stops when it is let go', () => {
    render(<TouchControls onChange={onChange} />)
    const stick = screen.getByTestId('walk-stick')
    vi.spyOn(stick, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 100, 100))

    fireEvent.pointerDown(stick, { pointerId: 1, clientX: 50, clientY: 50 })
    fireEvent.pointerMove(stick, { pointerId: 1, clientX: 50, clientY: 25 })
    expect(onChange).toHaveBeenLastCalledWith({ right: 0, forward: 0.5, jump: false })
    // Past the rim still counts as a full push, no more.
    fireEvent.pointerMove(stick, { pointerId: 1, clientX: 400, clientY: 50 })
    expect(onChange).toHaveBeenLastCalledWith({ right: 1, forward: -0, jump: false })

    fireEvent.pointerUp(stick, { pointerId: 1 })
    expect(onChange).toHaveBeenLastCalledWith({ right: 0, forward: 0, jump: false })
  })

  it('jumps while the button is held', () => {
    render(<TouchControls onChange={onChange} />)
    const jump = screen.getByRole('button', { name: 'Jump' })
    fireEvent.pointerDown(jump)
    expect(onChange).toHaveBeenLastCalledWith({ right: 0, forward: 0, jump: true })
    fireEvent.pointerUp(jump)
    expect(onChange).toHaveBeenLastCalledWith({ right: 0, forward: 0, jump: false })
  })
})
