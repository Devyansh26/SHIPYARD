import { Link } from 'react-router-dom'
import { Logo, ThemeToggle } from './ui'

/**
 * The application footer, and the only entry point to the raw-API console.
 *
 * The console used to sit in the profile menu, which put a debugging tool one
 * click from Sign out. It is still worth keeping reachable — it is how you poke
 * the backend directly — but the footer is where a developer tool belongs, so
 * the profile menu now carries Connections instead.
 *
 * `Landing.tsx` has its own footer with the same links, because it is laid out
 * against the painterly hero rather than on the plain page background.
 */
export default function AppFooter() {
  return (
    <footer className="mt-auto border-t border-line bg-page py-8">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 text-xs text-faint">
        <Logo size={16} />
        <span>Self-hosted deployment platform</span>
        <div className="ml-auto flex items-center gap-4">
          <Link to="/connections" className="transition hover:text-ink">
            Connections
          </Link>
          <Link to="/debug" className="transition hover:text-ink">
            API console
          </Link>
          <ThemeToggle />
        </div>
      </div>
    </footer>
  )
}
