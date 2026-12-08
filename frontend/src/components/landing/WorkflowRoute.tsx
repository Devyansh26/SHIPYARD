import { useEffect, useRef, useState } from 'react'
import { usePrefersReducedMotion, useScrollProgress } from '../../lib/hooks'
import type { HarborPhase } from '../LivingHarborCanvas'

const LEGS = [
  {
    n: '01',
    title: 'Connect your repository',
    body: 'Point ShipYard at a GitHub repo. It reads branches and resolves commit SHAs with read-only access; nothing is ever pushed on your behalf.',
    bearing: '018°',
    meta: 'scope · read-only',
  },
  {
    n: '02',
    title: 'Wire the service graph',
    body: 'Drop frontend, backend and database nodes on the canvas, then draw the edges. A wire carries the URL or the encrypted connection string of the node it starts from.',
    bearing: '046°',
    meta: 'edges · typed',
  },
  {
    n: '03',
    title: 'Deploy into your own accounts',
    body: 'Vercel, Cloudflare, Render, Railway, Azure or a Docker host you run. Every project, container and bucket is created on your billing, in your account.',
    bearing: '089°',
    meta: 'billing · yours',
  },
  {
    n: '04',
    title: 'Watch it settle',
    body: 'Status streams until traffic switches over. Orbit the topology in 3D, or open any deployment to see the exact commit it was built from.',
    bearing: '127°',
    meta: 'view · 2D / 3D',
  },
]

/** Soundings, scattered like a chart's depth marks. Decorative by design. */
const SOUNDINGS = [
  { depth: '12', top: '14%', right: '-1.6rem' },
  { depth: '5', top: '52%', right: '-2.7rem' },
  { depth: '17', top: '84%', right: '-1.9rem' },
]

/** Where along the plotted course the vessel has reached, 0 → 1. */
function drawn(progress: number): number {
  // The raw viewport progress only reaches 1 once the section has left the top
  // of the screen, which would leave the course unfinished while it is still
  // the thing being looked at. Finishing it around the point the section is
  // fully in view reads as "the scroll draws it".
  return Math.min(1, Math.max(0, (progress - 0.06) / 0.46))
}

/**
 * The four steps as a plotted course on a chart, not as a list with a bar.
 *
 * A ruler-marked spine, a dashed bearing line, a waypoint ring per leg, and a
 * vessel marker riding the drawing. The bearings are real notation (degrees
 * from north) so the column reads as a course laid off by hand, which is the
 * same story the harbor hero is telling.
 */
export default function WorkflowRoute({ phase }: { phase: HarborPhase }) {
  const [ref, progress] = useScrollProgress<HTMLDivElement>()
  const reduced = usePrefersReducedMotion()
  const p = reduced ? 1 : drawn(progress)

  // Where the course has to stop: the last station's dot, not the bottom of the
  // column. Legs differ in height, so this is measured rather than assumed.
  const lastLeg = useRef<HTMLLIElement | null>(null)
  const [endInset, setEndInset] = useState(40)
  useEffect(() => {
    const el = lastLeg.current
    if (!el) return
    const measure = () => setEndInset(Math.max(10, el.offsetHeight - 10))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div ref={ref} className="relative mt-12">
      {/* Soundings live in the outer margin, faint enough to read as texture.
          Anchored to the column's right edge with negative offsets so the marks
          sit in the page gutter instead of on top of the leg copy. */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 hidden xl:block">
        {SOUNDINGS.map((s) => (
          <span
            key={s.depth}
            className="absolute font-mono text-[9px] tracking-[0.1em] text-faint/70"
            style={{ top: s.top, right: s.right }}
          >
            {s.depth}
          </span>
        ))}
      </div>

      <ol className="relative">
        {/* The course: dashed bearing line underneath, inked part on top. */}
        <span
          aria-hidden
          className="absolute left-2.5 top-2 w-px"
          style={{ bottom: endInset }}
        >
          <span className="absolute inset-0 bg-line-strong/60 [mask-image:repeating-linear-gradient(to_bottom,black_0_3px,transparent_3px_9px)]" />
          <span
            className="absolute inset-x-0 top-0 bg-accent"
            style={{ height: `${p * 100}%`, transition: reduced ? undefined : 'height 120ms linear' }}
          />
          {p > 0.01 && p < 0.999 && (
            <span
              aria-hidden
              className="absolute left-1/2 -translate-x-1/2"
              style={{ top: `${p * 100}%`, transition: reduced ? undefined : 'top 120ms linear' }}
            >
              {/* The marker: a small lit vessel, not a progress dot. */}
              <svg width="13" height="13" viewBox="0 0 13 13" className="-translate-y-1/2">
                <path d="M6.5 1 11 6.5 6.5 12 2 6.5Z" fill="var(--color-accent)" />
                <path d="M6.5 3.4 9 6.5 6.5 9.6 4 6.5Z" fill="var(--color-page)" />
              </svg>
            </span>
          )}
        </span>

        {LEGS.map((leg, i) => (
          <li
            key={leg.n}
            ref={i === LEGS.length - 1 ? lastLeg : undefined}
            data-reveal
            data-reveal-delay={i * 60}
            className="relative grid gap-2 pb-11 pl-10 last:pb-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-baseline md:gap-x-10"
          >
            {/* Waypoint ring, with the bearing tick pointing the way. */}
            <span aria-hidden className="absolute left-2.5 top-2 -translate-x-1/2">
              <span className="block size-[9px] rounded-full border border-line-strong bg-page" />
            </span>
            <span
              aria-hidden
              className="absolute left-2.5 top-2 h-px w-2.5 origin-left -translate-y-1/2 bg-line-strong/70"
            />

            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono text-[11px] tabular-nums text-accent">{leg.n}</span>
                <h3 className="font-display text-[1.32rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
                  {leg.title}
                </h3>
                <span className="font-mono text-[9px] uppercase tracking-[0.16em] text-muted">
                  {leg.bearing}
                </span>
              </div>
              <p className="mt-2 max-w-[56ch] text-[14px] leading-[1.65] text-muted">{leg.body}</p>
            </div>
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-muted md:pt-1 md:justify-end">
              <span className="md:hidden">·</span>
              {leg.meta}
              {i === LEGS.length - 1 && (
                <span
                  className="ml-1 inline-block size-1 rounded-full"
                  style={{ background: phase === 'night' ? '#8b95b8' : '#c2590a' }}
                />
              )}
            </p>
          </li>
        ))}
      </ol>
    </div>
  )
}
