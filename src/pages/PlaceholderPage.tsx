import type { ReactNode } from 'react'
import styles from './PlaceholderPage.module.css'

export interface PlaceholderPageProps {
  title: string
  children?: ReactNode
}

export function PlaceholderPage({ title, children }: PlaceholderPageProps) {
  return (
    <section className={styles.page}>
      <h1>{title}</h1>
      <div className={styles.body}>{children}</div>
    </section>
  )
}
