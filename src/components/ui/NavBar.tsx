import { Link, NavLink } from 'react-router-dom'
import styles from './NavBar.module.css'

export interface NavBarProps {
  /** Floats over the globe on the landing page, letting drags through between its links. */
  overlay?: boolean
}

export function NavBar({ overlay = false }: NavBarProps) {
  return (
    <header className={overlay ? `${styles.bar} ${styles.overlay}` : styles.bar}>
      <Link to="/" className={styles.wordmark}>
        James A. Fisher
      </Link>
      <nav aria-label="Primary" className={styles.links}>
        {!overlay && (
          <NavLink to="/" className={styles.link}>
            3-D Journal
          </NavLink>
        )}
        <NavLink to="/contact" className={styles.link}>
          Contact
        </NavLink>
      </nav>
    </header>
  )
}
