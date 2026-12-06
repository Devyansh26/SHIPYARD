import type { ReactNode } from 'react'

/**
 * Shared shell for the sections below the harbor hero.
 *
 * The hero is a painterly maritime scene framed by deckled paper. The sections
 * under it borrow the same world's other half: a working chart. Every section
 * carries a plate number in the margin (the way a chart carries its plate and
 * sounding marks), and the heading sits in the main column rather than
 * centering under a repeated uppercase kicker.
 *
 * The margin is sticky, so the plate number stays with its content instead of
 * scrolling past it. That is the whole scroll behaviour here; the motion that
 * matters is in the route and the plate diagram.
 */
export function SectionShell({
  id,
  index,
  label,
  tone = 'page',
  topRule = true,
  children,
}: {
  id: string
  index: string
  label: string
  tone?: 'page' | 'sunken'
  /** Off for the first section, which follows the hero's torn paper edge. */
  topRule?: boolean
  children: ReactNode
}) {
  return (
    <section
      id={id}
      className={`relative scroll-mt-16 ${topRule ? 'border-t border-line' : ''} ${
        tone === 'sunken' ? 'bg-sunken' : 'bg-page'
      }`}
    >
      <div className="mx-auto grid max-w-6xl gap-x-12 gap-y-9 px-5 py-20 sm:py-24 lg:grid-cols-[84px_minmax(0,1fr)] lg:py-28">
        <aside aria-hidden className="hidden select-none lg:sticky lg:top-24 lg:block lg:self-start">
          <span className="font-display block text-[2.35rem] font-semibold leading-none tracking-tight text-line-strong tabular-nums">
            {index}
          </span>
          <span className="mt-2.5 block font-mono text-[10px] uppercase leading-none tracking-[0.22em] text-faint">
            {label}
          </span>
          <span className="mt-4 block h-14 w-px bg-line" />
        </aside>

        <div className="min-w-0">{children}</div>
      </div>
    </section>
  )
}

/**
 * Section heading. The mask reveal wipes the line up from its baseline instead
 * of sliding it, which is the difference between typesetting and a template.
 */
export function PlateHeading({
  index,
  label,
  title,
  lede,
  aside,
}: {
  index: string
  label: string
  title: ReactNode
  lede?: ReactNode
  aside?: ReactNode
}) {
  return (
    <header className="pb-8">
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {/* The margin plate is hidden below lg, so the number has to reappear
              once, here, or small screens lose the section's only structure. */}
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.22em] text-faint lg:hidden">
            {index} · {label}
          </p>
          <h2
            data-reveal="mask"
            className="font-display"
          >
            <span className="font-display text-balance text-[clamp(1.85rem,3.6vw,2.85rem)] font-semibold leading-[1.03] tracking-[-0.03em] text-ink">
              {title}
            </span>
          </h2>
        </div>
        {aside && (
          <p data-reveal data-reveal-delay="80" className="max-w-[34ch] shrink-0 text-[13.5px] leading-relaxed text-muted sm:text-right">
            {aside}
          </p>
        )}
      </div>
      {lede && (
        <p
          data-reveal
          data-reveal-delay="120"
          className="mt-5 max-w-[58ch] text-[15px] leading-relaxed text-muted"
        >
          {lede}
        </p>
      )}
      {/* Rule draws itself out from the left with the heading, the way a chart
          rules off a plate. One line, but it is the section's only chrome. */}
      <span data-reveal="rule" data-reveal-delay="60" className="mt-8 block h-px bg-line" />
    </header>
  )
}
