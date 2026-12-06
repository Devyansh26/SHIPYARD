import { usePrefersReducedMotion, useScrollProgress } from '../../lib/hooks'
import type { HarborPhase } from '../LivingHarborCanvas'

const NOTES = [
  {
    n: '01',
    title: 'Zero lock-in',
    body: 'Every project, container and bucket is created inside an account you already own. Revoke ShipYard and the fleet keeps serving.',
  },
  {
    n: '02',
    title: 'Typed edges',
    body: 'A wire is configuration. Database to backend writes DATABASE_URL; backend to frontend writes the public URL. No .env hand-editing.',
  },
  {
    n: '03',
    title: 'Dual canvas',
    body: 'The same graph, twice: 2D for wiring, 3D for reading the shape of the fleet at a glance.',
  },
  {
    n: '04',
    title: 'Commit precision',
    body: 'Branch HEAD is resolved against the live deployment SHA before you deploy, so you always know what is about to ship.',
  },
]

/** Progress of one step inside a wider 0..1 run. */
function seg(p: number, from: number, to: number): number {
  return Math.min(1, Math.max(0, (p - from) / (to - from)))
}

/**
 * The architecture section as a survey plate.
 *
 * Four equally sized cards cannot say "these parts connect"; a drawing can. The
 * stack reads bottom-up the way the data flows (database, API, edge), the two
 * edges carry the exact variable each one writes, and the dashed frame is the
 * point of the whole section: it all sits inside accounts you own.
 *
 * The chart furniture is doing work, not decoration: the depth contours are the
 * private network the services talk over, the compass rose gives the plate its
 * orientation, and the beacon at the left is the same light the harbor hero
 * runs, so a visitor who left the hero at dusk finds a lit beacon down here.
 */
export default function ArchitecturePlate({ phase }: { phase: HarborPhase }) {
  const [ref, progress] = useScrollProgress<HTMLDivElement>()
  const reduced = usePrefersReducedMotion()
  const p = reduced ? 1 : Math.min(1, Math.max(0, (progress - 0.1) / 0.5))

  const dbEdge = seg(p, 0.08, 0.52)
  const apiEdge = seg(p, 0.42, 0.9)
  const lit = phase === 'dusk' || phase === 'night'

  return (
    <div ref={ref} className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)] lg:gap-12">
      <figure
        data-reveal
        className="relative overflow-hidden rounded-xl border border-line bg-surface p-5 sm:p-6"
      >
        {/* Chart paper: a faint dot grid, the only texture in the section. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(var(--color-grid)_0.6px,transparent_0.6px)] [background-size:15px_15px]"
        />
        <svg
          viewBox="0 0 520 398"
          role="img"
          aria-label="A frontend, backend and database inside one dashed account boundary, joined by two edges labelled VITE_API_URL and DATABASE_URL, drawn as a nautical survey plate."
          className="relative block w-full"
        >
          {/* Depth contours: the private network the three services speak over. */}
          <g className="stroke-line" fill="none" strokeWidth="0.9" opacity="0.85">
            <path d="M22 236 C84 214 118 268 176 246 C238 222 268 274 332 252 C396 230 436 268 498 244" />
            <path d="M22 264 C88 244 120 296 180 274 C242 250 272 300 336 278 C400 256 440 294 498 272" opacity="0.7" />
            <path d="M22 292 C92 274 124 322 184 302 C246 280 276 326 340 306 C404 286 444 318 498 300" opacity="0.45" />
          </g>

          {/* The frame is the argument: all three live in your account. */}
          <rect
            x="18"
            y="14"
            width="484"
            height="344"
            rx="16"
            className="fill-none stroke-line-strong"
            strokeWidth="1"
            strokeDasharray="5 5"
          />
          <text
            x="34"
            y="36"
            className="chart-frame-label fill-faint font-mono uppercase"
          >
            your cloud accounts
          </text>

          {/* Compass rose: north on the plate, so the drawing has an orientation. */}
          <g aria-hidden>
            <circle cx="456" cy="62" r="17" className="fill-none stroke-line" strokeWidth="0.8" />
            <circle cx="456" cy="62" r="11" className="fill-none stroke-line" strokeWidth="0.6" opacity="0.7" />
            {[0, 90, 180, 270].map((deg) => (
              <line
                key={deg}
                x1={456 + 17 * Math.sin((deg * Math.PI) / 180)}
                y1={62 - 17 * Math.cos((deg * Math.PI) / 180)}
                x2={456 + 21 * Math.sin((deg * Math.PI) / 180)}
                y2={62 - 21 * Math.cos((deg * Math.PI) / 180)}
                className="stroke-line-strong"
                strokeWidth="0.9"
              />
            ))}
            <path d="M456 50 461 62 456 74 451 62Z" className="fill-accent" opacity="0.6" />
            <text x="456" y="40" textAnchor="middle" className="chart-rose-label fill-faint font-mono">N</text>
          </g>

          {/* Beacon at the harbour mouth: it lights once the harbor is dark. */}
          <g aria-hidden>
            {lit && (
              <g className="fill-accent" opacity="0.16">
                <path d="M74 300 L28 258 L28 342 Z" />
                <path d="M74 300 L120 262 L120 338 Z" opacity="0.6" />
              </g>
            )}
            <path d="M70 300 h8 M72 300 v-10 h4 v10" className="stroke-line-strong" fill="none" strokeWidth="1.1" />
            <circle cx="74" cy="288" r="2.2" className={lit ? 'fill-accent' : 'fill-line-strong'} />
          </g>

          {/* web */}
          <g>
            <rect x="150" y="52" width="224" height="62" rx="9" className="fill-page stroke-line" strokeWidth="1" />
            <text x="166" y="76" className="chart-node-label fill-ink font-mono">web</text>
            <text x="166" y="95" className="chart-node-sub fill-faint font-mono">
              vercel · cloudflare · azure
            </text>
            <circle cx="352" cy="72" r="2.4" className="fill-nominal" />
            <text x="342" y="76" textAnchor="end" className="chart-node-sub fill-faint font-mono">live</text>
          </g>

          {/* api */}
          <g>
            <rect x="150" y="155" width="224" height="62" rx="9" className="fill-page stroke-line" strokeWidth="1" />
            <text x="166" y="179" className="chart-node-label fill-ink font-mono">api</text>
            <text x="166" y="198" className="chart-node-sub fill-faint font-mono">
              render · railway · container
            </text>
          </g>

          {/* db */}
          <g>
            <rect x="150" y="258" width="224" height="62" rx="9" className="fill-page stroke-line" strokeWidth="1" />
            <text x="166" y="282" className="chart-node-label fill-ink font-mono">db</text>
            <text x="166" y="301" className="chart-node-sub fill-faint font-mono">
              neon · atlas · d1
            </text>
          </g>

          {/* db -> api */}
          <g>
            <line
              x1="262" y1="258" x2="262" y2="217"
              className="stroke-accent"
              strokeWidth="1.4"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - dbEdge}
            />
            <circle cx="262" cy="237" r="2" className="fill-accent" opacity={dbEdge > 0.9 ? 1 : 0.25} />
            <text
              x="276" y="241"
              className="chart-wire-label fill-muted font-mono"
              opacity={dbEdge > 0.55 ? 1 : 0}
              style={{ transition: 'opacity 300ms ease' }}
            >
              DATABASE_URL
            </text>
          </g>

          {/* api -> web */}
          <g>
            <line
              x1="262" y1="155" x2="262" y2="114"
              className="stroke-accent"
              strokeWidth="1.4"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - apiEdge}
            />
            <circle cx="262" cy="134" r="2" className="fill-accent" opacity={apiEdge > 0.9 ? 1 : 0.25} />
            <text
              x="276" y="138"
              className="chart-wire-label fill-muted font-mono"
              opacity={apiEdge > 0.55 ? 1 : 0}
              style={{ transition: 'opacity 300ms ease' }}
            >
              VITE_API_URL
            </text>
          </g>

          {/* Key, in the plate's own corner, clear of the beacon's beam. */}
          <g className="chart-node-sub fill-faint font-mono">
            <circle cx="290" cy="338" r="2.4" className="fill-nominal" />
            <text x="300" y="341">in service</text>
            <line x1="378" y1="338" x2="394" y2="338" className="stroke-accent" strokeWidth="1.2" />
            <text x="400" y="341">typed edge</text>
          </g>

          <text x="26" y="390" className="chart-frame-label fill-faint font-mono">
            FIG. 1 — one graph, no vendor in the middle
          </text>
        </svg>
      </figure>

      <ol className="min-w-0 divide-y divide-line border-y border-line">
        {NOTES.map((note, i) => (
          <li key={note.n} data-reveal data-reveal-delay={i * 70} className="py-5 first:pt-4">
            <div className="flex items-baseline gap-3">
              <span className="font-mono text-[10.5px] tabular-nums text-accent">{note.n}</span>
              <h3 className="font-display text-[15.5px] font-semibold tracking-[-0.01em] text-ink">
                {note.title}
              </h3>
            </div>
            <p className="mt-1.5 pl-8 text-[13.5px] leading-[1.65] text-muted">{note.body}</p>
          </li>
        ))}
      </ol>
    </div>
  )
}
