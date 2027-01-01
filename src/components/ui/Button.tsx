import type { ReactNode } from 'react'
import styles from './Button.module.css'

export interface ButtonAnchorProps {
  /** An address outside the app, such as a mailto: or https: URL. */
  href: string
  children: ReactNode
}

export function ButtonAnchor({ href, children }: ButtonAnchorProps) {
  return (
    <a href={href} className={styles.button}>
      {children}
    </a>
  )
}
