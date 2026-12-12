import type { ReactNode } from 'react'
import { CloudflareMark, RailwayMark, RenderMark, VercelMark } from '../icons'

const AzureMark = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M13.05 3.2 4.3 18.6h5.15l4.42-8.22 3.16 5.47H10.6l-1.56 2.75H20.8L13.05 3.2Z" />
  </svg>
)

const DockerMark = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
    <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path d="M8 9.5h8M8 14.5h5" strokeLinecap="round" />
  </svg>
)

const TARGETS: {
  name: string
  role: string
  tag: string
  icon: ReactNode
}[] = [
  { name: 'Vercel', role: 'Frontends and Next.js', tag: 'static · ssr', icon: <VercelMark size={15} /> },
  { name: 'Cloudflare', role: 'Pages, Workers, R2, D1 and KV', tag: 'edge · resources', icon: <CloudflareMark size={16} /> },
  { name: 'Render', role: 'Managed web services', tag: 'web service', icon: <RenderMark size={15} /> },
  { name: 'Railway', role: 'Auto-detected services', tag: 'graphql', icon: <RailwayMark size={15} /> },
  { name: 'Microsoft Azure', role: 'App Service and Container Apps', tag: 'your subscription', icon: AzureMark },
  { name: 'Self-hosted Docker', role: 'Zero-downtime container worker', tag: 'your host', icon: DockerMark },
]

/**
 * Deployment targets as a ledger rather than six identical tiles.
 *
 * The tiles said "six logos" and nothing else; a roster with a surface column
 * says what each one is actually asked to do, and reads like the ship's
 * manifest the harbor hero implies.
 */
export default function ProviderLedger() {
  return (
    <div className="relative mt-10">
      <div className="hidden grid-cols-[2rem_1.5rem_minmax(0,1fr)_11rem] items-center gap-4 border-y border-line py-2 font-mono text-[9.5px] uppercase tracking-[0.18em] text-muted sm:grid">
        <span>#</span>
        <span aria-hidden />
        <span>runtime</span>
        <span className="text-right">surface</span>
      </div>

      <ul className="divide-y divide-line sm:border-b sm:border-line">
        {TARGETS.map((t, i) => (
          <li
            key={t.name}
            data-reveal
            data-reveal-delay={i * 55}
            className="group grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-4 sm:grid-cols-[2rem_1.5rem_minmax(0,1fr)_11rem]"
          >
            <span className="font-mono text-[10.5px] tabular-nums text-faint transition-colors group-hover:text-accent">
              {String(i + 1).padStart(2, '0')}
            </span>
            <span className="hidden text-muted transition-colors group-hover:text-ink sm:block">{t.icon}</span>
            <div className="min-w-0">
              <p className="text-[14.5px] font-medium leading-tight text-ink">
                <span className="mr-2 inline-block align-middle text-muted sm:hidden">{t.icon}</span>
                {t.name}
              </p>
              <p className="mt-0.5 text-[12.5px] text-muted">{t.role}</p>
            </div>
            <p className="justify-self-end font-mono text-[10px] uppercase tracking-[0.14em] text-muted sm:text-right">
              {t.tag}
            </p>
          </li>
        ))}
      </ul>

      {/* A customs stamp on the manifest, below the last entry and turned a few
          degrees, the way a clearance mark lands on a real one. One instance in
          the whole page: a second would make it a texture. */}
      <div className="mt-6 flex justify-end" data-reveal data-reveal-delay="120">
        <div
          aria-hidden="true"
          className="pointer-events-none -rotate-6 select-none rounded-md border border-accent/40 px-3 py-2 text-center [border-double]"
          style={{ borderWidth: 3 }}
        >
          <span className="block font-mono text-[10px] uppercase leading-tight tracking-[0.22em] text-accent/85">
            Cleared
          </span>
          <span className="mt-1.5 block font-mono text-[7.5px] uppercase leading-tight tracking-[0.16em] text-accent/60">
            your accounts
          </span>
        </div>
      </div>
    </div>
  )
}
