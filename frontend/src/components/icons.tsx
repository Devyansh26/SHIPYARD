import type { ServiceType } from '../lib/types'

type IconProps = { size?: number; className?: string }

const base = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none' as const,
  stroke: 'currentColor' as const,
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true,
})

/* ------------------------------------------------------ service type glyphs */
/* These carry the meaning that colour used to in the old palette, so each
   silhouette has to be recognisable at 20px: a browser window, stacked server
   racks, a database cylinder. */

export function FrontendIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="2.75" y="4" width="18.5" height="16" rx="2.5" />
      <path d="M2.75 8.75h18.5" />
      <circle cx="5.9" cy="6.4" r="0.65" fill="currentColor" stroke="none" />
      <circle cx="8.2" cy="6.4" r="0.65" fill="currentColor" stroke="none" />
      <path d="M8.5 12.5 6.5 14.6l2 2.1M15.5 12.5l2 2.1-2 2.1M13 12.1l-2 5" />
    </svg>
  )
}

export function BackendIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="2.75" y="3.75" width="18.5" height="6.5" rx="2" />
      <rect x="2.75" y="13.75" width="18.5" height="6.5" rx="2" />
      <path d="M6.4 7h2.2M6.4 17h2.2" />
      <circle cx="17.6" cy="7" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="17.6" cy="17" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function DatabaseIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <ellipse cx="12" cy="5.75" rx="7.25" ry="2.75" />
      <path d="M4.75 5.75v12.5c0 1.52 3.25 2.75 7.25 2.75s7.25-1.23 7.25-2.75V5.75" />
      <path d="M19.25 12c0 1.52-3.25 2.75-7.25 2.75S4.75 13.52 4.75 12" />
    </svg>
  )
}

export function ResourceIcon({ size = 20, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" />
      <path d="M12 12 20 7.5M12 12v9M12 12 4 7.5" />
    </svg>
  )
}

export const TYPE_ICON: Record<ServiceType, (p: IconProps) => React.ReactElement> = {
  frontend: FrontendIcon,
  backend: BackendIcon,
  database: DatabaseIcon,
  resource: ResourceIcon,
}

/* ------------------------------------------------------------- ui affordances */

export function PlusIcon({ size = 16, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M12 5v14M5 12h14" /></svg>
}

export function ChevronDown({ size = 14, className }: IconProps) {
  return <svg {...base(size, className)}><path d="m6 9 6 6 6-6" /></svg>
}

export function CloseIcon({ size = 16, className }: IconProps) {
  return <svg {...base(size, className)}><path d="M18 6 6 18M6 6l12 12" /></svg>
}

export function ExternalIcon({ size = 13, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M14 4h6v6M20 4l-8.5 8.5" />
      <path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10" />
    </svg>
  )
}

export function EyeIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12S18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.75" />
    </svg>
  )
}

export function EyeOffIcon({ size = 14, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M9.9 5.9A8.5 8.5 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.2 3.1M6.4 7.4A17 17 0 0 0 2.5 12S6 18.5 12 18.5c.9 0 1.7-.1 2.5-.4" />
      <path d="M3 3l18 18" />
    </svg>
  )
}

export function TrashIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M4 7h16M10 4h4M6 7l.8 12.2A1.5 1.5 0 0 0 8.3 20.6h7.4a1.5 1.5 0 0 0 1.5-1.4L18 7" />
      <path d="M10.5 11v6M13.5 11v6" />
    </svg>
  )
}

export function SunIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
    </svg>
  )
}

export function MoonIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.5 8.5 0 1 0 10.2 10.2Z" />
    </svg>
  )
}

export function GithubMark({ size = 16, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
      <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
    </svg>
  )
}

export function VercelMark({ size = 13, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 2 23 21H1L12 2Z" />
    </svg>
  )
}

/** Cloudflare's mark, reduced to a monochrome glyph like the rest of this file. */
export function CloudflareMark({ size = 14, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M16.9 16.3c.15-.52.09-1-.16-1.35-.23-.32-.61-.5-1.08-.53l-8.9-.11a.18.18 0 0 1-.14-.08.18.18 0 0 1-.02-.16c.03-.08.1-.14.19-.15l8.98-.11c1.07-.05 2.22-.92 2.63-1.98l.51-1.33a.3.3 0 0 0 .02-.18 5.88 5.88 0 0 0-11.3-.6 2.65 2.65 0 0 0-4.15 2.78A3.76 3.76 0 0 0 .1 15.9c0 .18.02.36.04.54a.17.17 0 0 0 .17.15h16.33c.1 0 .18-.07.21-.16l.05-.13Zm2.8-5.9c-.08 0-.17 0-.25.02a.15.15 0 0 0-.12.1l-.35.92c-.15.52-.09 1 .16 1.35.23.32.61.5 1.08.53l1.9.11c.06 0 .11.03.14.08a.18.18 0 0 1 .02.16c-.03.08-.1.14-.19.15l-1.97.11c-1.08.05-2.23.92-2.63 1.98l-.14.37c-.03.07.02.14.1.14h6.78a.18.18 0 0 0 .17-.13 4.9 4.9 0 0 0 .18-1.32 4.33 4.33 0 0 0-4.33-4.33" />
    </svg>
  )
}

/** Railway's mark, reduced to a monochrome glyph like the rest of this file. */
export function RailwayMark({ size = 13, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M1.5 9.4h14.2a4.3 4.3 0 0 0-4.2-3.3H1.5v3.3Zm0 2.1v3.3h21v-3.3h-21Zm0 5.4v3.3h10a4.3 4.3 0 0 0 4.2-3.3H1.5Z" />
    </svg>
  )
}

/** Render's mark, reduced to a monochrome glyph like the rest of this file. */
export function RenderMark({ size = 13, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M3 3h7.5v4.2H3V3Zm0 6.9h7.5V21H3V9.9Zm10.5 0H21V21h-7.5V9.9Zm0-6.9H21v4.2h-7.5V3Z" />
    </svg>
  )
}

export function AzureMark({ size = 13, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M13.05 3.2 4.3 18.6h5.15l4.42-8.22 3.16 5.47H10.6l-1.56 2.75H20.8L13.05 3.2Z" />
    </svg>
  )
}

export function DockerMark({ size = 14, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M8 9.5h8M8 14.5h5" />
    </svg>
  )
}

export function LockIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="5" y="11" width="14" height="9.5" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </svg>
  )
}

export function UnlockIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="5" y="11" width="14" height="9.5" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 7.6-1.7" />
    </svg>
  )
}

export function HandIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M18 11V6a1.5 1.5 0 0 0-3 0v4" />
      <path d="M15 9.5V4.5a1.5 1.5 0 0 0-3 0V10" />
      <path d="M12 9.5V5.5a1.5 1.5 0 0 0-3 0v6.5" />
      <path d="M9 12.5 7.2 10.7a1.5 1.5 0 0 0-2.1 2.1l3.6 5.5A4.8 4.8 0 0 0 12.7 20.5h2.1a4.7 4.7 0 0 0 4.7-4.7V11a1.5 1.5 0 0 0-3 0" />
    </svg>
  )
}

export function PointerIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="m5.5 3.5 13 6.6-5.7 1.8-2.4 5.6-4.9-14Z" />
    </svg>
  )
}

export function WireArrowIcon({ size = 16, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M4.5 17.5C8.5 17.5 10 6.5 15 6.5h4.5" />
      <path d="m16 3.5 3.5 3-3.5 3" />
      <circle cx="4.5" cy="17.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function GripIcon({ size = 12, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
      <circle cx="5.5" cy="4" r="1.1" />
      <circle cx="10.5" cy="4" r="1.1" />
      <circle cx="5.5" cy="8" r="1.1" />
      <circle cx="10.5" cy="8" r="1.1" />
      <circle cx="5.5" cy="12" r="1.1" />
      <circle cx="10.5" cy="12" r="1.1" />
    </svg>
  )
}

export function SearchIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="11" cy="11" r="6.75" />
      <path d="m16 16 4.25 4.25" />
    </svg>
  )
}

export function BucketIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M5.5 7h13l-1.3 11.5a2 2 0 0 1-2 1.75H8.8a2 2 0 0 1-2-1.75L5.5 7Z" />
      <path d="M8.5 7V5.5a3.5 3.5 0 0 1 7 0V7" />
    </svg>
  )
}

export function CacheIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <path d="M13 2.5 5.5 13h6l-1 8.5L18.5 11h-6l.5-8.5Z" />
    </svg>
  )
}

export function EmailIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="m3.5 6.5 8.5 6 8.5-6" />
    </svg>
  )
}

export function WorkerIcon({ size = 15, className }: IconProps) {
  return (
    <svg {...base(size, className)}>
      <circle cx="12" cy="12" r="7.5" />
      <path d="M12 8v4.2l2.8 1.6" />
    </svg>
  )
}


