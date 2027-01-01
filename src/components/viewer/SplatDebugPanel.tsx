import { useCallback, useEffect, useState } from 'react'
import type { SplatSceneDebugInfo } from './createSplatScene'
import type { Vec3 } from './SplatTileset'
import styles from './SplatDebugPanel.module.css'

const REFRESH_MS = 250
/** How long the button says what happened. */
const NOTICE_MS = 2000

export interface SplatDebugPanelProps {
  /** Returns the current values, or null if the scene hasn't started. */
  getInfo: () => SplatSceneDebugInfo | null
}

/** Fixed decimals, so the panel doesn't jitter as the view moves. */
function formatVec3(vector: Vec3) {
  return `[${vector.map((value) => value.toFixed(2)).join(', ')}]`
}

/** The whole `camera` entry, to paste over a scan's own. No trailing zeros, as Prettier wants. */
function formatCamera({ position, lookAt }: SplatSceneDebugInfo) {
  const array = (vector: Vec3) => `[${vector.map((value) => Number(value.toFixed(2))).join(', ')}]`
  return `camera: {\n  position: ${array(position)},\n  lookAt: ${array(lookAt)}\n},`
}

/** Camera and tile values, with the camera ready to copy by button or the P key. */
export function SplatDebugPanel({ getInfo }: SplatDebugPanelProps) {
  const [info, setInfo] = useState(getInfo)
  const [notice, setNotice] = useState<{ text: string } | null>(null)

  const copyCamera = useCallback(async () => {
    // Read afresh, as the values shown may be a moment old.
    const current = getInfo()
    if (!current) return
    try {
      await navigator.clipboard.writeText(formatCamera(current))
      setNotice({ text: 'Copied' })
    } catch (error) {
      console.error('Could not copy the camera', error)
      setNotice({ text: 'Copy failed' })
    }
  }, [getInfo])

  useEffect(() => {
    if (!notice) return
    const timeout = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timeout)
  }, [notice])

  // A key as well, because the button can't be clicked while the mouse is captured.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'p' || event.repeat) return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.target instanceof HTMLElement && event.target.matches('input, select, textarea')) {
        return
      }
      void copyCamera()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [copyCamera])

  useEffect(() => {
    const interval = setInterval(() => setInfo(getInfo()), REFRESH_MS)
    return () => clearInterval(interval)
  }, [getInfo])

  if (!info) {
    return (
      <aside className={styles.panel} aria-label="Viewer debug info">
        <p>Waiting for scene…</p>
      </aside>
    )
  }

  const { tiles } = info
  const rows: [label: string, value: string][] = [
    ['Position', formatVec3(info.position)],
    ['Look at', formatVec3(info.lookAt)],
    ['Heading', `${info.headingDeg.toFixed(1)}°`],
    ['Pitch', `${info.pitchDeg.toFixed(1)}°`],
    ...(info.geo
      ? ([
          ['Lat', `${info.geo.latDeg.toFixed(6)}°`],
          ['Lon', `${info.geo.lonDeg.toFixed(6)}°`],
          ['Height', `${info.geo.heightM.toFixed(1)} m`]
        ] satisfies [string, string][])
      : []),
    ['Progress', `${Math.round(info.loadProgress * 100)}%`],
    ['Visible', String(tiles.visible)],
    ['Active', String(tiles.active)],
    ['Loaded', String(tiles.loaded)],
    ['Queued', String(tiles.queued)],
    ['Downloading', String(tiles.downloading)],
    ['Parsing', String(tiles.parsing)],
    ['Failed', String(tiles.failed)]
  ]

  return (
    <aside className={styles.panel} aria-label="Viewer debug info">
      <dl className={styles.rows}>
        {rows.map(([label, value]) => (
          <div key={label} className={styles.row}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className={styles.copy} onClick={() => void copyCamera()}>
        <span role="status">{notice?.text ?? 'Copy camera (P)'}</span>
      </button>
    </aside>
  )
}
