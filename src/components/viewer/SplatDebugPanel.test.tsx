import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { SplatSceneDebugInfo } from './createSplatScene'
import { SplatDebugPanel } from './SplatDebugPanel'

const info: SplatSceneDebugInfo = {
  position: [2.5, 1, 5],
  lookAt: [0.6, -0.7, 0.4],
  headingDeg: 22.46,
  pitchDeg: -18.2,
  loadProgress: 0.5,
  tiles: { visible: 12, active: 14, loaded: 30, queued: 4, downloading: 3, parsing: 2, failed: 1 }
}

describe('SplatDebugPanel', () => {
  it('shows the camera in the format the tileset catalog uses', () => {
    render(<SplatDebugPanel getInfo={() => info} />)
    expect(screen.getByText('[2.50, 1.00, 5.00]')).toBeInTheDocument()
    expect(screen.getByText('[0.60, -0.70, 0.40]')).toBeInTheDocument()
    expect(screen.getByText('22.5°')).toBeInTheDocument()
    expect(screen.getByText('-18.2°')).toBeInTheDocument()
  })

  it('shows the tile counts', () => {
    render(<SplatDebugPanel getInfo={() => info} />)
    expect(screen.getByText('Visible').nextSibling).toHaveTextContent('12')
    expect(screen.getByText('Loaded').nextSibling).toHaveTextContent('30')
    expect(screen.getByText('Failed').nextSibling).toHaveTextContent('1')
    expect(screen.getByText('50%')).toBeInTheDocument()
  })

  it('leaves out latitude and longitude for scenes not on a globe', () => {
    render(<SplatDebugPanel getInfo={() => info} />)
    expect(screen.queryByText('Lat')).toBeNull()
  })

  it('shows latitude, longitude and height for globe scenes', () => {
    const geo = { latDeg: 35.0912346, lonDeg: 24.5612346, heightM: 42.04 }
    render(<SplatDebugPanel getInfo={() => ({ ...info, geo })} />)
    expect(screen.getByText('Lat').nextSibling).toHaveTextContent('35.091235°')
    expect(screen.getByText('Lon').nextSibling).toHaveTextContent('24.561235°')
    expect(screen.getByText('Height').nextSibling).toHaveTextContent('42.0 m')
  })

  it('copies the camera entry with its button or the p key', async () => {
    const user = userEvent.setup()
    const entry = 'camera: {\n  position: [2.5, 1, 5],\n  lookAt: [0.6, -0.7, 0.4]\n},'
    render(<SplatDebugPanel getInfo={() => info} />)

    await user.click(screen.getByRole('button', { name: 'Copy camera (P)' }))
    expect(await navigator.clipboard.readText()).toBe(entry)
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()

    await navigator.clipboard.writeText('')
    await user.keyboard('p')
    expect(await navigator.clipboard.readText()).toBe(entry)
  })

  it('says when copying is not possible', async () => {
    const user = userEvent.setup()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    render(<SplatDebugPanel getInfo={() => info} />)
    await user.click(screen.getByRole('button', { name: 'Copy camera (P)' }))
    expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeInTheDocument()
    vi.restoreAllMocks()
  })

  it('shows a waiting note before the scene starts', () => {
    render(<SplatDebugPanel getInfo={() => null} />)
    expect(screen.getByText('Waiting for scene…')).toBeInTheDocument()
  })
})
