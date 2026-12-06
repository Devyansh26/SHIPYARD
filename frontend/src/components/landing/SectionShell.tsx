import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { formatHarborClock, type HarborPhase } from '../LivingHarborCanvas'

/**
 * The same instrument cluster in every section margin: plate number, a
 * graduated rule, the plate name, and the harbor clock the hero is running.
 *
 * Repeating it is the point. A chart's plates are numbered in the same corner
 * in the same hand, and that repetition is what makes a stack of drawings read
 * as one document. The clock is live, so the page below the hero is visibly
 * still part of the same 24-hour world: set the hero to dusk and the margins
 * say dusk.
 */
export function SectionShell({
  id,
  index,
  label,
  phase,
  cycleTime,
  tone = 'page',
  /** Off for the first section, which follows the hero's torn paper edge. */
  topRule = true,
  children,
}: {
  id: string
  index: string
  label: string
  phase: HarborPhase
  cycleTime: number
  tone?: 'page' | 'sunken'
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
          <PlateInstrument index={index} label={label} phase={phase} cycleTime={cycleTime} />
        </aside>

        <div className="min-w-0">{children}</div>
      </div>
    </section>
  )
}

function PlateInstrument({
  index,
  label,
  phase,
  cycleTime,
}: {
  index: string
  label: string
  phase: HarborPhase
  cycleTime: number
}) {
  return (
    <div className="flex flex-col items-start">
      <span className="font-display block text-[2.35rem] font-semibold leading-none tracking-tight text-line-strong tabular-nums">
        {index}
      </span>

      {/* Graduated rule: the chart's edge, scaled down to a margin. */}
      <span className="mt-2.5 flex flex-col gap-[3px]">
        {[10, 6, 6, 6, 10, 6, 6, 6, 10].map((w, i) => (
          <span
            key={i}
            className={`block h-px ${w === 10 ? 'bg-line-strong' : 'bg-line'}`}
            style={{ width: w + 8 }}
          />
        ))}
      </span>

      <span className="mt-2.5 block font-mono text-[10px] uppercase leading-none tracking-[0.22em] text-faint">
        {label}
      </span>

      <span className="mt-3 flex items-center gap-1.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-muted">
        <PhaseDot phase={phase} />
        {phase} {formatHarborClock(cycleTime)}
      </span>
    </div>
  )
}

/** A dot whose colour follows the harbor's current light. */export function PhaseDot({ phase, size = 5 }: { phase: HarborPhase; size?: number }) {
  const color =
    phase === 'night' ? '#8b95b8'
      : phase === 'dusk' ? '#c2590a'
        : phase === 'dawn' ? '#d99a5b'
          : '#d97706'
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, background: color, boxShadow: `0 0 0 2px ${color}22` }}
    />
  )
}

/**
 * The graduated edge of the whole chart, pinned to the left of the viewport
 * once the hero has left.
 *
 * It is the one piece of the page with no content in it: latitude ticks that
 * scroll past a fixed marker, the way the edge of a chart does while you move
 * over it. Only shown where there is real margin to put it (xl and up), so it
 * never crowds the column.
 */
export function ChartRuler() {
  const [y, setY] = useState(0)

  const read = useCallback(() => {
    setY(window.scrollY)
  }, [])

  useEffect(() => {
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => { frame = 0; read() })
    }
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      window.removeEventListener('scroll', schedule)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [read])

  // Latitude reads south down the edge: decorative, but with a direction, so the
  // numbers move instead of flickering. Derived from the marker's own position
  // so the readout always agrees with the tick it is sitting next to.
  const scrollable = Math.max(1, document.documentElement.scrollHeight - window.innerHeight)
  const progress = Math.min(100, (y / scrollable) * 100)
  const degrees = 54 - (progress / 100) * 30
  // Only once the hero has gone: the hero is the one surface this page must not
  // draw on top of.
  const active = y > window.innerHeight * 0.85

  return (
    <div
      aria-hidden
      className={`pointer-events-none fixed left-4 top-0 z-10 hidden h-dvh w-6 select-none transition-opacity duration-500 xl:block ${
        active ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div className="absolute inset-y-0 left-0 w-px bg-line" />
      {Array.from({ length: 26 }, (_, i) => {
        const major = i % 5 === 0
        return (
          <span key={i}>
            <span
              className={`absolute left-0 h-px ${major ? 'w-3 bg-line-strong' : 'w-1.5 bg-line'}`}
              style={{ top: `${(i / 25) * 100}%` }}
            />
            {major && i < 25 && (
              <span
                className="absolute left-4 font-mono text-[8.5px] tabular-nums text-faint"
                style={{ top: `calc(${(i / 25) * 100}% - 4px)` }}
              >
                {54 - (i / 5) * 6}°
              </span>
            )}
          </span>
        )
      })}
      <span
        className="absolute left-0 flex items-center gap-1.5"
        style={{ top: `${progress}%`, transition: 'top 120ms linear' }}
      >
        <span className="block h-px w-4 bg-accent" />
        <span className="block size-1.5 -translate-x-3 rounded-full bg-accent" />
        <span className="ml-1 whitespace-nowrap font-mono text-[8.5px] uppercase tracking-[0.1em] text-muted">
          {degrees.toFixed(0)}°
        </span>
      </span>
    </div>
  )
}

/**
 * Section heading, with the plate's own small compass rose beside it.
 *
 * The mask reveal lifts the line out of its baseline instead of sliding it,
 * which is the difference between typesetting and a template. The rose is the
 * only ornament allowed above the rule, and it earns its place by being the
 * same instrument the chart plate uses at full size further down.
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
          <h2 data-reveal="mask" className="font-display">
            <span className="font-display text-balance text-[clamp(1.85rem,3.6vw,2.85rem)] font-semibold leading-[1.03] tracking-[-0.03em] text-ink">
              {title}
            </span>
          </h2>
        </div>
        {aside && (
          <p
            data-reveal
            data-reveal-delay="80"
            className="max-w-[34ch] shrink-0 text-[13.5px] leading-relaxed text-muted sm:text-right"
          >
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
