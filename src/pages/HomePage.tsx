import { useState } from 'react'
import { NavBar } from '@/components/ui/NavBar'
import type { SplatTileset } from '@/components/viewer/SplatTileset'
import { SplatViewer } from '@/components/viewer/SplatViewer'
import styles from './HomePage.module.css'
import { JOURNAL_TILESETS } from './journalTilesets'

/** The landing page: the 3-D journal's globe, filling the window under a floating header. */
export function HomePage() {
  const [selected, setSelected] = useState<SplatTileset | null>(null)

  return (
    <>
      <NavBar overlay />
      <main className={styles.page}>
        <h1 className="visually-hidden">James A. Fisher: 3-D Journal</h1>
        <SplatViewer tilesets={JOURNAL_TILESETS} selected={selected} onSelect={setSelected} />
      </main>
    </>
  )
}
