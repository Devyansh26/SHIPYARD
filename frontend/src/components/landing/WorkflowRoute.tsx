import { usePrefersReducedMotion, useScrollProgress } from '../../lib/hooks'

const LEGS = [
  {
    n: '01',
    title: 'Connect your repository',
    body: 'Point ShipYard at a GitHub repo. It reads branches and resolves commit SHAs with read-only access; nothing is ever pushed on your behalf.',
    meta: 'scope · read-only',
  },
  {
    n: '02',
    title: 'Wire the service graph',
    body: 'Drop frontend, backend and database nodes on the canvas, then draw the edges. A wire carries the URL or the encrypted connection string of the node it starts from.',
    meta: 'edges · typed',
  },
  {
    n: '03',
    title: 'Deploy into your own accounts',
    body: 'Vercel, Cloudflare, Render, Railway, Azure or a Docker host you run. Every project, container and bucket is created on your billing, in your account.',
    meta: 'billing · yours',
  },
  {
    n: '04',
    title: 'Watch it settle',
    body: 'Status streams until traffic switches over. Orbit the topology in 3D, or open any deployment to see the exact commit it was built from.',
    meta: 'view · 2D / 3D',
  },
]

/** Where along the spine the drawn line has reached, 0 → 1. */
function drawn(progress: number): number {
  // The raw viewport progress only reaches 1 once the section has left the top
  // of the screen, which would leave the line unfinished while it is still the
  // thing being looked at. Finishing it around the point the section is fully
  // in view reads as "the scroll draws it".
  return Math.min(1, Math.max(0, (progress - 0.06) / 0.46))
}

/**
 * The four-step route, drawn as a chart track.
 *
 * Previously four bordered cards in a row, which is the shape every deployment
 * tool ships. Here the steps are legs of one route: a single hairline down the
 * margin that the scroll fills in amber, with each station marked on it. The
 * four cards became one line, which is both fewer boxes and more of an idea.
 */
export default function WorkflowRoute() {
  const [ref, progress] = useScrollProgress<HTMLDivElement>()
  const reduced = usePrefersReducedMotion()
  const p = reduced ? 1 : drawn(progress)

  return (
    <div ref={ref} className="mt-12">
      <ol className="relative">
        {/* Track: hairline the whole height, amber fill to the scroll position. */}
        <span
          aria-hidden
          className="absolute bottom-8 left-2.5 top-2 w-px bg-line"
        >
          <span
            className="absolute inset-x-0 top-0 bg-accent/80"
            style={{ height: `${p * 100}%`, transition: reduced ? undefined : 'height 120ms linear' }}
          />
          {p > 0.01 && p < 0.999 && (
            <span
              aria-hidden
              className="absolute left-1/2 size-1.5 -translate-x-1/2 rounded-full bg-accent shadow-[0_0_0_3px_var(--color-page)]"
              style={{ top: `${p * 100}%`, transition: reduced ? undefined : 'top 120ms linear' }}
            />
          )}
        </span>

        {LEGS.map((leg, i) => (
          <li
            key={leg.n}
            data-reveal
            data-reveal-delay={i * 60}
            className="relative grid gap-2 pb-11 pl-10 last:pb-0 md:grid-cols-[minmax(0,1fr)_auto] md:items-baseline md:gap-x-10"
          >
            <span
              aria-hidden
              className="absolute left-2.5 top-2 size-2 -translate-x-1/2 rounded-full border border-line-strong bg-page"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono text-[11px] tabular-nums text-accent">{leg.n}</span>
                <h3 className="font-display text-[1.32rem] font-semibold leading-tight tracking-[-0.02em] text-ink">
                  {leg.title}
                </h3>
              </div>
              <p className="mt-2 max-w-[56ch] text-[14px] leading-[1.65] text-muted">{leg.body}</p>
            </div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-faint md:pt-1 md:text-right">
              {leg.meta}
            </p>
          </li>
        ))}
      </ol>
    </div>
  )
}
