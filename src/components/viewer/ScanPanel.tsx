import { useId, useState } from 'react'
import styles from './ScanPanel.module.css'
import type { SplatTileset } from './SplatTileset'

export interface ScanPanelProps {
  tileset: SplatTileset
  /** Starts with only the title showing. */
  startCollapsed?: boolean
}

/** The open scan's title, place, date and description, over the viewer. It collapses to its title. */
export function ScanPanel({ tileset, startCollapsed = false }: ScanPanelProps) {
  const [open, setOpen] = useState(!startCollapsed)
  const headingId = useId()
  const bodyId = useId()
  const { title, location, date, description } = tileset

  return (
    <section className={styles.panel} aria-labelledby={headingId}>
      <header className={styles.header}>
        <h2 id={headingId} className={styles.title}>
          {title}
        </h2>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide' : 'Show'} <span className="visually-hidden">description</span>
        </button>
      </header>
      {/* Focusable, so the keyboard can scroll it. */}
      <div
        id={bodyId}
        className={styles.body}
        hidden={!open}
        tabIndex={0}
        role="group"
        aria-labelledby={headingId}
      >
        <p className={styles.meta}>
          {location} · {date}
        </p>
        {typeof description === 'string' ? <p>{description}</p> : description}
      </div>
    </section>
  )
}
