import { useEffect, useRef, useState, type ReactNode } from 'react'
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
        {[10, 6, 6, 10, 6, 6, 10].map((w, i) => (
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
 * The graduated edge of the charted stretch.
 *
 * Absolute, not fixed, and a child of the block it measures: the rule therefore
 * begins at the first plate and stops at the last one, instead of running the
 * length of the viewport forever. Both ends carry a cap line, the way a ruled
 * edge on a chart closes at its last graduation.
 *
 * The marker sits at the viewport's centre line inside that span, so it travels
 * exactly once from end to end as the reader crosses the chart.
 */
export function ChartRuler() {
  const ref = useRef<HTMLDivElement | null>(null)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const el = ref.current
    const region = el?.parentElement
    if (!el || !region) return

    let frame = 0
    const measure = () => {
      frame = 0
      const rect = region.getBoundingClientRect()
      if (rect.height <= 0) return
      const travelled = window.innerHeight / 2 - rect.top
      setProgress(Math.min(1, Math.max(0, travelled / rect.height)))
    }
    const schedule = () => {
      if (frame === 0) frame = window.requestAnimationFrame(measure)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [])

  const visible = progress > 0.001 && progress < 0.999

  return (
    <div
      ref={ref}
      aria-hidden
      className="pointer-events-none absolute bottom-0 left-4 top-0 hidden w-6 select-none xl:block"
    >
      <div className="absolute inset-y-0 left-0 w-px bg-line" />
      {/* End caps: the rule closes at both ends rather than bleeding off. */}
      <span className="absolute -top-px left-0 h-px w-5 bg-line-strong" />
      <span className="absolute -bottom-px left-0 h-px w-5 bg-line-strong" />

      {Array.from({ length: 17 }, (_, i) => {
        const major = i % 4 === 0
        return (
          <span key={i}>
            <span
              className={`absolute left-0 h-px ${major ? 'w-2.5 bg-line-strong' : 'w-1.5 bg-line'}`}
              style={{ top: `${(i / 16) * 100}%` }}
            />
            {major && i > 0 && i < 16 && (
              <span
                className="absolute left-3.5 font-mono text-[8px] tabular-nums text-faint"
                style={{ top: `calc(${(i / 16) * 100}% - 4px)` }}
              >
                {Math.round(54 - (i / 16) * 30)}°
              </span>
            )}
          </span>
        )
      })}

      <span
        className="absolute left-0 flex items-center gap-1"
        style={{ top: `${progress * 100}%`, opacity: visible ? 1 : 0, transition: 'top 120ms linear, opacity 300ms ease' }}
      >
        <span className="block h-px w-3.5 bg-accent" />
        <span className="block size-1.5 rounded-full bg-accent" />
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
