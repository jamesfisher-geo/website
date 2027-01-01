import { useCallback, useEffect, useRef, useState } from 'react'
import type { GlobeSceneHandle } from './createGlobeScene'
import type { SplatSceneHandle, SplatSceneStatus } from './createSplatScene'
import { ScanPanel } from './ScanPanel'
import { SplatDebugPanel } from './SplatDebugPanel'
import type { SplatTileset } from './SplatTileset'
import styles from './SplatViewer.module.css'
import { TouchControls } from './TouchControls'
import type { WalkState } from './walkMode'

export interface SplatViewerProps {
  /** Every scan, each shown as a pin on the globe. */
  tilesets: readonly SplatTileset[]
  /** The scan being shown, or null for the globe. */
  selected: SplatTileset | null
  /** Called with a scan when its pin is chosen, and with null to go back to the globe. */
  onSelect: (tileset: SplatTileset | null) => void
}

const START_ERROR: SplatSceneStatus = {
  kind: 'error',
  message: 'The 3-D viewer could not start in this browser.'
}

/** True when a key press belongs to a form control elsewhere on the page. */
function isFormControl(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName))
  )
}

/** The familiar four-corner glyph: corners point out to enter full screen, in to exit. */
function FullscreenIcon({ exit }: { exit: boolean }) {
  return (
    <svg className={styles.icon} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d={
          exit ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'
        }
      />
    </svg>
  )
}

/** Element full screen isn't available everywhere (e.g. iPhone Safari), so the control hides. */
function canFullscreen() {
  return typeof document !== 'undefined' && document.fullscreenEnabled === true
}

/** Phones and tablets: a finger to point with, and no mouse. */
function isTouchScreen() {
  // jsdom has no matchMedia.
  return window.matchMedia?.('(hover: none) and (pointer: coarse)').matches ?? false
}

/**
 * The journal's 3-D viewer. It opens on a globe with a pin at each scan's site. A georeferenced
 * scan is flown to on the globe; any other scan, such as an indoor one, opens in a scene of its
 * own while the globe waits, paused, behind it. An open scan is described in a panel, and a Back
 * control returns to the opening globe view.
 *
 * A scan that comes with a voxel grid is explored on foot, with a button to draw the voxels' edges,
 * another for a cursor that shows the angle of the surface, and a stick and Jump button on touch
 * screens.
 */
export function SplatViewer({ tilesets, selected, onSelect }: SplatViewerProps) {
  const viewerRef = useRef<HTMLDivElement>(null)
  const globeHostRef = useRef<HTMLDivElement>(null)
  const sceneHostRef = useRef<HTMLDivElement>(null)
  const pinRefs = useRef(new Map<SplatTileset, HTMLButtonElement>())
  const sceneRef = useRef<SplatSceneHandle | null>(null)
  const [globe, setGlobe] = useState<GlobeSceneHandle | null>(null)
  const [globeStatus, setGlobeStatus] = useState<SplatSceneStatus>({
    kind: 'loading',
    progress: 0
  })
  const [sceneStatus, setSceneStatus] = useState<SplatSceneStatus>({ kind: 'loading', progress: 0 })
  const [debugOpen, setDebugOpen] = useState(false)
  const [focused, setFocused] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [walk, setWalk] = useState<WalkState | null>(null)
  const [wireframe, setWireframe] = useState(false)
  /** Off from the start, and kept from one scan to the next. */
  const [cursor, setCursor] = useState(false)
  const [touchScreen] = useState(isTouchScreen)
  const walking = walk !== null

  /** A scan that opens in its own scene rather than on the globe. */
  const standalone = selected !== null && !selected.globe
  const status = standalone ? sceneStatus : globeStatus

  /** The scene on show. */
  const getScene = useCallback(() => (standalone ? sceneRef.current : globe), [standalone, globe])
  const getDebugInfo = useCallback(() => getScene()?.getDebugInfo() ?? null, [getScene])

  const onWalk = useCallback((next: WalkState | null) => {
    setWalk(next)
    // Each visit starts with the splats alone.
    if (!next) setWireframe(false)
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase()
      if (!['i', 'v', 'c'].includes(key) || event.repeat) return
      // Modifiers leave browser shortcuts such as Ctrl+Shift+I for dev tools alone.
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (isFormControl(event.target)) return
      if (key === 'i') setDebugOpen((open) => !open)
      else if (!walking) return
      else if (key === 'v') setWireframe((shown) => !shown)
      else setCursor((shown) => !shown)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [walking])

  useEffect(() => {
    if (walking) getScene()?.setWireframe(wireframe)
  }, [getScene, walking, wireframe])

  useEffect(() => {
    if (walking) getScene()?.setCursor(cursor)
  }, [getScene, walking, cursor])

  useEffect(() => {
    // Also catches Esc and the browser's own exit, which bypass the button.
    const onChange = () => setFullscreen(document.fullscreenElement === viewerRef.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const toggleFullscreen = () => {
    const request = fullscreen ? document.exitFullscreen() : viewerRef.current?.requestFullscreen()
    request?.catch((error: unknown) => console.error('Full screen request failed', error))
  }

  // The globe is made once and kept for the viewer's life.
  useEffect(() => {
    const container = globeHostRef.current
    if (!container) return

    let cancelled = false
    let handle: GlobeSceneHandle | null = null
    const onStatus = (next: SplatSceneStatus) => {
      if (!cancelled) setGlobeStatus(next)
    }

    // Dynamic import keeps three.js and the splat renderer out of the other pages' bundles.
    import('./createGlobeScene')
      .then(({ createGlobeScene }) => {
        if (cancelled) return
        handle = createGlobeScene({
          container,
          onStatus,
          onWalk: (next) => {
            if (!cancelled) onWalk(next)
          }
        })
        setGlobe(handle)
      })
      .catch((error: unknown) => {
        console.error('Failed to start the globe viewer', error)
        onStatus(START_ERROR)
      })

    return () => {
      cancelled = true
      handle?.dispose()
      setGlobe(null)
      onWalk(null)
    }
  }, [onWalk])

  // Moves the globe to follow the selection.
  const shownRef = useRef<SplatTileset | null>(null)
  useEffect(() => {
    if (!globe) return
    const previous = shownRef.current
    shownRef.current = selected
    if (previous === selected) return

    if (previous && !previous.globe) globe.resume()
    if (selected === null) {
      // From a scan on the globe, fly back out. From a standalone scan, the globe was left
      // waiting, perhaps turned, so it jumps straight to the opening view.
      if (previous?.globe) globe.flyHome()
      else globe.resetView()
    } else if (selected.globe) {
      globe.flyTo(selected)
    } else {
      globe.pause()
    }
  }, [globe, selected])

  // Pins show on the opening globe only.
  useEffect(() => {
    if (!globe) return
    if (selected !== null) {
      globe.setPins([])
      return
    }
    globe.setPins(
      tilesets.flatMap((tileset) => {
        const element = pinRefs.current.get(tileset)
        return element
          ? [{ latitude: tileset.latitude, longitude: tileset.longitude, element }]
          : []
      })
    )
  }, [globe, selected, tilesets])

  // A standalone scan gets its own scene, made fresh each time it opens.
  useEffect(() => {
    const container = sceneHostRef.current
    if (!container || !selected || selected.globe) return

    let cancelled = false
    setSceneStatus({ kind: 'loading', progress: 0 })
    const onStatus = (next: SplatSceneStatus) => {
      if (!cancelled) setSceneStatus(next)
    }

    import('./createSplatScene')
      .then(({ createSplatScene }) => {
        if (cancelled) return
        sceneRef.current = createSplatScene({
          container,
          tileset: selected,
          onStatus,
          onWalk: (next) => {
            if (!cancelled) onWalk(next)
          }
        })
      })
      .catch((error: unknown) => {
        console.error('Failed to start the splat viewer', error)
        onStatus(START_ERROR)
      })

    return () => {
      cancelled = true
      sceneRef.current?.dispose()
      sceneRef.current = null
      onWalk(null)
    }
  }, [selected, onWalk])

  const resetView = () => getScene()?.resetView()

  return (
    // Focus events bubble from the canvas and the overlays.
    <div
      ref={viewerRef}
      className={styles.viewer}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <div ref={globeHostRef} className={styles.host} hidden={standalone} />
      {standalone && <div ref={sceneHostRef} className={styles.host} />}

      {/* Over each 3-D pin's head: the scene moves them, and hides them beyond the horizon. */}
      {globe &&
        selected === null &&
        tilesets.map((tileset) => (
          <button
            key={`${tileset.url}|${tileset.title}`}
            ref={(element) => {
              if (element) pinRefs.current.set(tileset, element)
              else pinRefs.current.delete(tileset)
            }}
            type="button"
            className={styles.pin}
            aria-label={`Open ${tileset.title}, ${tileset.location}`}
            onClick={() => onSelect(tileset)}
          >
            {/* The button's own name already says this. */}
            <span className={styles.tag} aria-hidden="true">
              {tileset.title}
            </span>
          </button>
        ))}

      {/* The circle around it is drawn in the scene, lying on the surface. */}
      {walking && cursor && (
        <svg className={styles.crosshair} viewBox="0 0 17 17" aria-hidden="true" focusable="false">
          <path className={styles.crosshairEdge} d="M8.5 1v15M1 8.5h15" />
          <path d="M8.5 1v15M1 8.5h15" />
        </svg>
      )}

      {debugOpen && <SplatDebugPanel getInfo={getDebugInfo} />}

      {/* The canvas label already describes the keys to screen readers. */}
      {walk && !touchScreen && !debugOpen && (
        <p className={styles.keys} aria-hidden="true">
          {!walk.captured && (
            <>
              Click to look around
              <br />
            </>
          )}
          W A S D walk · Space jump · Shift run
          <br />V wireframe · C cursor{walk.captured && ' · Esc free the mouse'}
        </p>
      )}
      {focused && selected !== null && !walking && !debugOpen && (
        <p className={styles.keys} aria-hidden="true">
          W A S D move · E Q up/down · ← → ↑ ↓ look · Shift faster
        </p>
      )}

      {selected !== null && (
        <button
          type="button"
          className={`${styles.control} ${styles.back}`}
          aria-label="Back to globe"
          onClick={() => onSelect(null)}
        >
          ← Back
        </button>
      )}

      {selected !== null && (
        <ScanPanel
          key={`${selected.url}|${selected.title}`}
          tileset={selected}
          startCollapsed={touchScreen}
        />
      )}

      {walking && touchScreen && (
        <TouchControls onChange={(input) => getScene()?.setTouchInput(input)} />
      )}

      {!standalone && (
        <p className={styles.attribution}>
          Imagery © Esri, Maxar, Earthstar Geographics · Elevation: Mapzen, USGS SRTM &amp;
          GMTED2010, NOAA ETOPO1, Copernicus EU-DEM
        </p>
      )}

      {status.kind === 'loading' && (
        <p className={styles.loading} role="status">
          Loading tiles… {/* Hidden from screen readers, which would announce every percent. */}
          <span aria-hidden="true">{Math.round(status.progress * 100)}%</span>
        </p>
      )}

      {/* Inside the viewer, so the controls stay reachable while it fills the screen. */}
      {status.kind === 'ready' && (
        <div className={styles.controls}>
          <button type="button" className={styles.control} onClick={resetView}>
            Reset view
          </button>
          {walking && (
            <button
              type="button"
              className={styles.control}
              aria-pressed={wireframe}
              onClick={() => setWireframe(!wireframe)}
            >
              Wireframe
            </button>
          )}
          {walking && (
            <button
              type="button"
              className={styles.control}
              aria-pressed={cursor}
              onClick={() => setCursor(!cursor)}
            >
              Cursor
            </button>
          )}
          {(fullscreen || canFullscreen()) && (
            <button
              type="button"
              className={`${styles.control} ${styles.iconControl}`}
              aria-label={fullscreen ? 'Exit full screen' : 'Full screen'}
              title={fullscreen ? 'Exit full screen' : 'Full screen'}
              onClick={toggleFullscreen}
            >
              <FullscreenIcon exit={fullscreen} />
            </button>
          )}
        </div>
      )}

      {status.kind === 'error' && (
        <p className={styles.error} role="alert">
          {status.message}
        </p>
      )}
    </div>
  )
}
