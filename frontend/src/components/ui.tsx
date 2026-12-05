import type { ReactNode } from 'react'
import type { DeploymentStatus } from '../lib/types'
import { MoonIcon, SunIcon } from './icons'
import { useTheme } from '../lib/theme'

export type LogoVariant = 'bow' | 'gantry' | 'hull' | 'beacon'

/** Change this to lock in your favorite mark across the app, or test via ?logo=bow|gantry|hull|beacon */
export const ACTIVE_LOGO: LogoVariant = 'bow'

function resolveLogoVariant(explicit?: LogoVariant): LogoVariant {
  if (explicit) return explicit
  if (typeof window !== 'undefined') {
    const param = new URLSearchParams(window.location.search).get('logo')
    if (param === 'bow' || param === 'gantry' || param === 'hull' || param === 'beacon') {
      return param
    }
  }
  return ACTIVE_LOGO
}

export function LogoMark({ size = 20, variant }: { size?: number; variant?: LogoVariant }) {
  const active = resolveLogoVariant(variant)
  if (active === 'gantry') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M3.5 19.5v-2.4h1.4V5.4A1.4 1.4 0 0 1 6.3 4h13.5v2.7H7.9v10.4h3.6v2.4H3.5Z" fill="currentColor" />
        <path d="M16.75 6.5v4.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        <rect x="14" y="11" width="5.5" height="5.5" rx="1.2" fill="var(--color-accent)" />
      </svg>
    )
  }
  if (active === 'hull') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path d="M9.8 4.8h10l-2.2 3.6h-10l2.2-3.6Z" fill="var(--color-accent)" />
        <path d="M6.8 10.2h12l-2.2 3.6h-12l2.2-3.6Z" fill="currentColor" />
        <path d="M4.8 15.6h11l-2.2 3.6h-11l2.2-3.6Z" fill="currentColor" />
      </svg>
    )
  }
  if (active === 'beacon') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
        <path
          d="M13.6 6.2H9.2a3.1 3.1 0 0 0 0 6.2h5.6a3.1 3.1 0 0 1 0 6.2H7.2"
          stroke="currentColor"
          strokeWidth="2.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="18.6" cy="6.2" r="2.1" fill="var(--color-accent)" />
      </svg>
    )
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M14.2 3.2 3.2 17.6h4.4l6.5-8.6 3.2 6.2h3.5L14.2 3.2Z" fill="currentColor" />
      <path d="M9.2 19.4 14.1 12.8l4.3 6.6H9.2Z" fill="var(--color-accent)" />
    </svg>
  )
}

export function Logo({ size = 20, variant }: { size?: number; variant?: LogoVariant }) {
  return (
    <span className="font-display inline-flex shrink-0 items-center gap-2 text-[16px] font-semibold tracking-tight text-ink">
      <LogoMark size={size} variant={variant} />
      ShipYard
    </span>
  )
}

/* -------------------------------------------------------------------- status */

const STATUS_META: Record<DeploymentStatus, { label: string; tone: 'live' | 'busy' | 'idle' | 'bad' }> = {
  queued: { label: 'Queued', tone: 'idle' },
  validating: { label: 'Validating', tone: 'busy' },
  building: { label: 'Building', tone: 'busy' },
  deploying: { label: 'Deploying', tone: 'busy' },
  healthy: { label: 'Live', tone: 'live' },
  failed: { label: 'Failed', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'idle' },
  rolling_back: { label: 'Rolling back', tone: 'busy' },
  rolled_back: { label: 'Rolled back', tone: 'idle' },
}

const TONE_TEXT = {
  live: 'text-nominal',
  busy: 'text-accent',
  idle: 'text-muted',
  bad: 'text-danger',
}

const TONE_MARK = {
  live: 'bg-nominal',
  busy: 'bg-accent',
  idle: 'bg-faint',
  bad: 'bg-danger',
}

export function StatusBadge({ status, pulse }: { status: DeploymentStatus; pulse?: boolean }) {
  const meta = STATUS_META[status] ?? { label: status, tone: 'idle' as const }
  const isBusy = meta.tone === 'busy' || Boolean(pulse && meta.tone !== 'live' && meta.tone !== 'bad')
  return (
    <span className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-medium ${TONE_TEXT[meta.tone]}`}>
      {isBusy ? (
        <Spinner className="size-3" />
      ) : (
        <span className={`size-1.5 rounded-[2px] ${TONE_MARK[meta.tone]}`} />
      )}
      {meta.label}
    </span>
  )
}

/** The compact state marker drawn on a canvas node. */
export function StatusDot({ status, className = '' }: { status: DeploymentStatus | null; className?: string }) {
  if (!status) {
    return <span className={`block size-2.5 rounded-[3px] border border-line-strong bg-surface ${className}`} />
  }
  const tone = (STATUS_META[status] ?? { tone: 'idle' as const }).tone
  if (tone === 'busy') {
    return (
      <svg className={`size-3 animate-spin text-accent ${className}`} viewBox="0 0 16 16" fill="none" aria-hidden>
        <circle cx="8" cy="8" r="5.5" stroke="currentColor" strokeWidth="2" opacity="0.22" />
        <path d="M13.5 8A5.5 5.5 0 0 0 8 2.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    )
  }
  if (tone === 'bad') {
    return <span className={`block size-2.5 rounded-[3px] bg-danger ${className}`} />
  }
  if (tone === 'live') {
    return <span className={`block size-2.5 rounded-[3px] bg-nominal ${className}`} />
  }
  return <span className={`block size-2.5 rounded-[3px] border border-line-strong bg-raised ${className}`} />
}

/* ------------------------------------------------------------------- button */

type ButtonProps = {
  children: ReactNode
  onClick?: () => void
  variant?: 'primary' | 'ghost' | 'quiet' | 'danger'
  size?: 'sm' | 'md'
  disabled?: boolean
  full?: boolean
  type?: 'button' | 'submit'
  title?: string
}

const VARIANTS = {
  primary: 'bg-accent text-accent-fg hover:bg-accent-hover shadow-[0_1px_2px_rgba(0,0,0,0.12)]',
  ghost: 'border border-line bg-surface text-ink hover:bg-raised hover:border-line-strong',
  quiet: 'text-muted hover:bg-raised hover:text-ink',
  danger: 'border border-danger/30 bg-surface text-danger hover:bg-danger-soft',
}

export function Button({
  children, onClick, variant = 'primary', size = 'md', disabled, full, type = 'button', title,
}: ButtonProps) {
  return (
    <button
      type={type}
      title={title}
      onClick={onClick}
      disabled={disabled}
      className={[
        'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition duration-150',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        'disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-4 py-2 text-sm',
        VARIANTS[variant],
        full ? 'w-full' : '',
      ].join(' ')}
    >
      {children}
    </button>
  )
}

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { theme, toggle } = useTheme()
  const next = theme === 'dark' ? 'light' : 'dark'
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      className={`grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-surface text-muted transition hover:border-line-strong hover:bg-raised hover:text-ink ${className}`}
    >
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}

/* -------------------------------------------------------------------- forms */

export function Field({
  label, hint, children, htmlFor,
}: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <label className="block" htmlFor={htmlFor}>
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-faint">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[11px] leading-snug text-faint">{hint}</span>}
    </label>
  )
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <svg className={`size-4 animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-sunken px-6 py-14 text-center">
      <p className="font-display text-base font-semibold text-ink">{title}</p>
      <p className="mx-auto mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{body}</p>
      {action && <div className="mt-5 flex justify-center">{action}</div>}
    </div>
  )
}
