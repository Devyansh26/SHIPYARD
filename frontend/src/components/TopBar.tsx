import { Link, useLocation } from 'react-router-dom'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { User } from '../lib/types'
import { SIGNED_IN_NAV } from '../lib/meta'
import { Button, Logo, ThemeToggle } from './ui'
import { ChevronDown } from './icons'

/**
 * The two signed-in destinations. Hidden below `sm` because the breadcrumb
 * children already compete for that space; both are still reachable from the
 * profile menu and the footer.
 */
function SignedInNav() {
  const { pathname } = useLocation()
  return (
    <nav className="hidden shrink-0 items-center gap-1 sm:flex">
      {SIGNED_IN_NAV.map((item) => {
        // `/projects/:id` is still "Manual deployment", so match the prefix
        // rather than the exact path — otherwise the canvas highlights nothing.
        const active = pathname === item.to || pathname.startsWith(`${item.to}/`)
        return (
          <Link
            key={item.to}
            to={item.to}
            title={item.hint}
            aria-current={active ? 'page' : undefined}
            className={`whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition ${
              active ? 'bg-raised text-ink' : 'text-muted hover:bg-raised hover:text-ink'
            }`}
          >
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}

function UserMenu({ user, onLogout }: { user: User; onLogout: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-lg border border-line bg-surface py-1 pl-1 pr-2.5 transition hover:border-line-strong hover:bg-raised"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        {user.github?.avatar_url ? (
          <img src={user.github.avatar_url} alt="" className="size-6 rounded-md" />
        ) : (
          <span className="grid size-6 place-items-center rounded-md bg-raised font-mono text-[10px] font-semibold text-ink">
            {user.username.slice(0, 2).toUpperCase()}
          </span>
        )}
        <span className="hidden text-xs font-medium text-ink sm:block">{user.username}</span>
        <ChevronDown className="text-faint" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-50 mt-1.5 w-56 animate-pop rounded-xl border border-line bg-surface p-1.5 shadow-[0_20px_48px_-24px_rgba(0,0,0,0.45)]"
        >
          <div className="px-2.5 py-2">
            <p className="truncate text-[13px] font-medium text-ink">{user.username}</p>
            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-faint">
              {user.noOfDeployments} {user.noOfDeployments === 1 ? 'deployment' : 'deployments'}
            </p>
          </div>
          <div className="my-1 h-px bg-line" />
          <Link
            to="/projects"
            onClick={() => setOpen(false)}
            className="block rounded-lg px-2.5 py-1.5 text-[13px] text-muted transition hover:bg-raised hover:text-ink"
          >
            Projects
          </Link>
          {/* Connections, not the API console: this is the menu a user opens
              when a deploy says a provider is not connected. The raw-API
              console moved to the footer — it is a debugging tool and does not
              belong one click from Sign out. */}
          <Link
            to="/connections"
            onClick={() => setOpen(false)}
            className="block rounded-lg px-2.5 py-1.5 text-[13px] text-muted transition hover:bg-raised hover:text-ink"
          >
            Connections
          </Link>
          <button
            onClick={() => { setOpen(false); onLogout() }}
            className="block w-full rounded-lg px-2.5 py-1.5 text-left text-[13px] text-muted transition hover:bg-raised hover:text-ink"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

export function TopBar({
  user, onLogout, children, tight,
}: { user: User | null; onLogout: () => void; children?: ReactNode; tight?: boolean }) {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface">
      <div className={`mx-auto flex h-14 items-center gap-3 px-5 ${tight ? 'max-w-none' : 'max-w-6xl'}`}>
        <Link to="/" className="shrink-0">
          <Logo />
        </Link>

        {children ? <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div> : <div className="flex-1" />}

        {/* The two ways in, once signed in: deploy it yourself, or have an
            agent do it. Mirrors the signed-in nav on the landing page, so the
            choice stays reachable from every page rather than only from the
            marketing site. */}
        {user && <SignedInNav />}

        <div className="flex shrink-0 items-center gap-2">
          <ThemeToggle />
          {user ? <UserMenu user={user} onLogout={onLogout} /> : <Link to="/"><Button size="sm">Sign in</Button></Link>}
        </div>
      </div>
    </header>
  )
}
