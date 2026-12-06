import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { api, OAUTH } from '../api'
import { backendUrl } from '../lib/backend'
import { useReveal } from '../lib/hooks'
import { useTheme } from '../lib/theme'
import type { User } from '../lib/types'
import { Button, Logo, Spinner, ThemeToggle } from '../components/ui'
import {
  CloudflareMark,
  GithubMark,
  MoonIcon,
  RailwayMark,
  RenderMark,
  SunIcon,
  VercelMark,
} from '../components/icons'
import LivingHarborCanvas, {
  PHASE_TARGETS,
  formatHarborClock,
  phaseFromTime,
  type HarborPhase,
} from '../components/LivingHarborCanvas'

const STEPS = [
  {
    n: '01.',
    title: 'Connect your repository',
    body: 'Discover branches and resolve commit SHAs directly from GitHub without granting write access.',
  },
  {
    n: '02.',
    title: 'Wire the service graph',
    body: 'Arrange frontend, backend, and database nodes on a 2D canvas. Drawing edges injects URLs and encrypted credentials.',
  },
  {
    n: '03.',
    title: 'Bring your own cloud',
    body: 'Deploy into Vercel, Cloudflare Pages, Render, Railway, Azure, or your own Docker host under your own billing.',
  },
  {
    n: '04.',
    title: 'Inspect in 2D or 3D',
    body: 'Stream build status, pin every deployment to an exact commit SHA, and orbit your topology in warm 3D studio space.',
  },
]

const PROVIDERS = [
  { name: 'Vercel', role: 'Frontends & Next.js', icon: <VercelMark size={14} /> },
  { name: 'Cloudflare Pages', role: 'Edge static & SPA', icon: <CloudflareMark size={15} /> },
  { name: 'Render', role: 'Managed web services', icon: <RenderMark size={14} /> },
  { name: 'Railway', role: 'Auto-detected services', icon: <RailwayMark size={14} /> },
  {
    name: 'Microsoft Azure',
    role: 'App Service & Container Apps',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
        <path d="M13.05 3.2 4.3 18.6h5.15l4.42-8.22 3.16 5.47H10.6l-1.56 2.75H20.8L13.05 3.2Z" />
      </svg>
    ),
  },
  {
    name: 'Self-hosted Docker',
    role: 'Zero-downtime container worker',
    icon: (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
        <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
        <path d="M8 9.5h8M8 14.5h5" strokeLinecap="round" />
      </svg>
    ),
  },
]

function SunriseIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2v4M4.93 10.93l1.41 1.41M2 18h2M20 18h2M19.07 10.93l-1.41 1.41M22 22H2M8 6l4-4 4 4M16 18a4 4 0 0 0-8 0" />
    </svg>
  )
}

function SunsetIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 10V2M4.93 10.93l1.41 1.41M2 18h2M20 18h2M19.07 10.93l-1.41 1.41M22 22H2M16 6l-4 4-4-4M16 18a4 4 0 0 0-8 0" />
    </svg>
  )
}

const PHASES: { id: HarborPhase; label: string; icon: ReactNode }[] = [
  { id: 'dawn', label: 'Dawn', icon: <SunriseIcon size={14} /> },
  { id: 'day', label: 'Day', icon: <SunIcon size={14} /> },
  { id: 'dusk', label: 'Dusk', icon: <SunsetIcon size={14} /> },
  { id: 'night', label: 'Night', icon: <MoonIcon size={14} /> },
]

export default function Landing({ user, loading }: { user: User | null; loading: boolean }) {
  const reveal = useReveal<HTMLDivElement>()
  const { theme } = useTheme()

  const [cycleTime, setCycleTime] = useState<number>(() => (theme === 'dark' ? PHASE_TARGETS.night : PHASE_TARGETS.day))
  const [targetTime, setTargetTime] = useState<number | null>(null)
  const [autoCycle, setAutoCycle] = useState<boolean>(true)
  const [mcpCopied, setMcpCopied] = useState<'cmd' | 'token' | null>(null)
  const [mintingMcp, setMintingMcp] = useState(false)

  const currentPhase = phaseFromTime(cycleTime)
  const isNightLike = cycleTime >= 0.48 && cycleTime <= 0.94

  const mcpInstallUrl =
    typeof window !== 'undefined'
      ? new URL(backendUrl('/mcp/install.sh'), window.location.origin).toString()
      : '/mcp/install.sh'
  const mcpInstallCmd = `curl -fsSL ${mcpInstallUrl} | bash`

  async function copyMcpCommand(withToken = false) {
    try {
      let cmd = mcpInstallCmd
      if (withToken && user) {
        setMintingMcp(true)
        const { token } = await api.mcpToken()
        cmd = `curl -fsSL ${mcpInstallUrl} | SHIPYARD_API_TOKEN=${token} bash`
      }
      await navigator.clipboard.writeText(cmd)
      setMcpCopied(withToken ? 'token' : 'cmd')
      window.setTimeout(() => setMcpCopied(null), 2000)
    } catch {
      // Clipboard blocked or token request failed; ignore silently
    } finally {
      setMintingMcp(false)
    }
  }

  function selectPhase(phase: HarborPhase) {
    setAutoCycle(false)
    setTargetTime(PHASE_TARGETS[phase])
  }

  return (
    <div ref={reveal} className="relative min-h-dvh bg-page text-ink">
      {/* Strict 3-zone airy top bar */}
      <header className="sticky top-0 z-40 bg-page/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-5">
          <Link to="/" className="shrink-0">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-7 text-sm font-medium text-muted md:flex">
            <a href="#workflow" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Workflow
            </a>
            <a href="#architecture" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Architecture
            </a>
            <a href="#providers" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Targets
            </a>
            <Link to="/debug" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              API Console
            </Link>
          </nav>

          <div className="shrink-0">
            {loading ? (
              <Spinner className="text-faint" />
            ) : user ? (
              <Link
                to="/projects"
                className="inline-flex shrink-0 items-center rounded-full bg-brand px-4 py-1.5 text-xs font-medium text-brand-fg whitespace-nowrap transition hover:opacity-90"
              >
                Open dashboard
              </Link>
            ) : (
              <a
                href={OAUTH.github}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-brand px-4 py-1.5 text-xs font-medium text-brand-fg whitespace-nowrap transition hover:opacity-90"
              >
                <GithubMark size={13} /> Continue with GitHub
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Full-bleed Painterly Living Harbor Hero framed with organic deckled edges */}
      <section className="relative flex min-h-[min(86dvh,780px)] flex-col justify-between overflow-hidden">
        <LivingHarborCanvas
          cycleTime={cycleTime}
          targetTime={targetTime}
          autoCycle={autoCycle}
          onTimeUpdate={setCycleTime}
          onTargetReached={() => setTargetTime(null)}
        />

        {/* Top torn-paper edge hanging gently from the header */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 28"
          preserveAspectRatio="none"
          className="pointer-events-none relative z-10 -mt-px block h-4 w-full sm:h-5"
        >
          <path
            d="M0,0 L1440,0 L1440,12 C1310,22 1190,6 1050,15 C910,24 760,8 610,16 C450,24 310,7 160,15 C80,19 30,11 0,14 Z"
            fill="var(--color-page)"
          />
        </svg>

        {/* Hero Editorial Column */}
        <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 pb-10 pt-8 pr-16 sm:pr-20">
          <div className="max-w-lg">
            <h1
              className={`font-display text-balance font-bold leading-[0.94] tracking-[-0.045em] transition-colors duration-700 ${
                isNightLike ? 'text-[#F6F0E6]' : 'text-[#181512]'
              }`}
              style={{ fontSize: 'clamp(3.25rem, 6.4vw, 5.2rem)' }}
            >
              Ship without
              <br />
              the lock-in.
            </h1>

            {/* Single primary hero CTA: Explore workflow when signed in, Continue with GitHub otherwise */}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {user ? (
                <a
                  href="#workflow"
                  className={`inline-flex items-stretch overflow-hidden rounded-xl border backdrop-blur-md transition duration-150 hover:-translate-y-0.5 ${
                    isNightLike
                      ? 'border-[#F7F3EC]/20 bg-[#FAF6EE]/94 text-[#181512] shadow-[0_14px_32px_-14px_rgba(0,0,0,0.72)] hover:bg-[#FFFFFF]'
                      : 'border-[#1C1917]/18 bg-[#1C1917]/92 text-[#FAF7F2] shadow-[0_10px_28px_-14px_rgba(28,25,23,0.55)] hover:bg-[#1C1917]'
                  }`}
                >
                  <span className="inline-flex items-center px-4 py-2.5 text-[13.5px] font-medium whitespace-nowrap">
                    Explore workflow
                  </span>
                  <span
                    className={`inline-flex items-center border-l px-3.5 py-2.5 font-mono text-[11.5px] whitespace-nowrap ${
                      isNightLike
                        ? 'border-[#1C1917]/10 bg-[#EDE5D6] text-[#A24808]'
                        : 'border-[#FAF7F2]/14 bg-[#2A2521]/92 text-[#F59E0B]'
                    }`}
                  >
                    2D · 3D
                  </span>
                </a>
              ) : (
                <a
                  href={OAUTH.github}
                  className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[13.5px] font-medium whitespace-nowrap backdrop-blur-sm transition duration-150 hover:-translate-y-0.5 ${
                    isNightLike
                      ? 'border-[#F7F3EC]/20 bg-[#FAF6EE]/94 text-[#181512] shadow-[0_14px_32px_-14px_rgba(0,0,0,0.72)] hover:bg-[#FFFFFF]'
                      : 'border-[#1C1917]/18 bg-[#1C1917]/92 text-[#FAF7F2] shadow-[0_10px_28px_-14px_rgba(28,25,23,0.55)] hover:bg-[#1C1917]'
                  }`}
                >
                  <GithubMark size={14} /> Continue with GitHub
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Slim icon-only Sun/Moon Phase Control docked at right-middle */}
        <div className="pointer-events-none absolute inset-y-0 right-3 z-20 flex items-center sm:right-5">
          <div
            className={`pointer-events-auto flex flex-col items-center gap-1 rounded-full border p-1 backdrop-blur-md transition-colors duration-500 ${
              isNightLike
                ? 'border-[#F7F3EC]/18 bg-[#171310]/78 text-[#F5EFE6] shadow-[0_14px_32px_-16px_rgba(0,0,0,0.75)]'
                : 'border-[#1C1917]/12 bg-[#FAF6EE]/86 text-[#1C1917] shadow-[0_12px_28px_-16px_rgba(28,25,23,0.28)]'
            }`}
          >
            {PHASES.map((phase) => {
              const active = currentPhase === phase.id
              return (
                <button
                  key={phase.id}
                  type="button"
                  title={`${phase.label} (${formatHarborClock(cycleTime)})`}
                  aria-label={phase.label}
                  onClick={() => selectPhase(phase.id)}
                  className={`grid size-8 place-items-center rounded-full transition ${
                    active
                      ? 'bg-accent text-accent-fg shadow-xs'
                      : isNightLike
                        ? 'text-[#D6CEC2] hover:bg-[#F7F3EC]/12 hover:text-[#FAF5EC]'
                        : 'text-[#57534E] hover:bg-[#1C1917]/8 hover:text-[#1C1917]'
                  }`}
                >
                  {phase.icon}
                </button>
              )
            })}

            <div className={`my-0.5 h-px w-4 ${isNightLike ? 'bg-[#F7F3EC]/14' : 'bg-[#1C1917]/10'}`} />

            <button
              type="button"
              onClick={() => {
                setTargetTime(null)
                setAutoCycle((a) => !a)
              }}
              title={
                autoCycle
                  ? `Pause cycle (${formatHarborClock(cycleTime)})`
                  : `Resume cycle (${formatHarborClock(cycleTime)})`
              }
              aria-label={autoCycle ? 'Pause day-night cycle' : 'Resume day-night cycle'}
              className={`grid size-8 place-items-center rounded-full transition ${
                autoCycle
                  ? isNightLike
                    ? 'bg-[#F59E0B]/18 text-[#FBBF24]'
                    : 'bg-[#C2590A]/12 text-[#9A4206]'
                  : isNightLike
                    ? 'text-[#A89F94] hover:bg-[#F7F3EC]/12 hover:text-[#FAF5EC]'
                    : 'text-[#78716C] hover:bg-[#1C1917]/8 hover:text-[#1C1917]'
              }`}
            >
              {autoCycle ? (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <rect x="6" y="5" width="4" height="14" rx="1" />
                  <rect x="14" y="5" width="4" height="14" rx="1" />
                </svg>
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M7 5.5v13l11-6.5-11-6.5Z" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* One-line MCP server curl installer centered at bottom-middle */}
        <div className="relative z-10 mx-auto flex w-full max-w-6xl justify-center px-5 pb-7">
          <div
            className={`flex w-full max-w-[560px] items-center gap-2 rounded-xl border px-3 py-2 backdrop-blur-md transition-colors duration-500 ${
              isNightLike
                ? 'border-[#F7F3EC]/16 bg-[#171310]/82 text-[#F5EFE6] shadow-[0_12px_28px_-16px_rgba(0,0,0,0.7)]'
                : 'border-[#1C1917]/12 bg-[#FAF6EE]/88 text-[#1C1917] shadow-[0_10px_26px_-16px_rgba(28,25,23,0.3)]'
            }`}
          >
            <span
              className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide uppercase ${
                isNightLike ? 'bg-[#F59E0B]/16 text-[#FBBF24]' : 'bg-[#C2590A]/12 text-[#A24808]'
              }`}
            >
              MCP
            </span>
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[11.5px] select-all [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <span className={isNightLike ? 'text-[#F59E0B]' : 'text-[#C2590A]'}>$ </span>
              {mcpInstallCmd}
            </code>
            {user && (
              <button
                type="button"
                disabled={mintingMcp}
                onClick={() => void copyMcpCommand(true)}
                title="Copy install command with a 30-day MCP token"
                className={`shrink-0 rounded-lg border px-2 py-1 font-mono text-[10.5px] font-medium whitespace-nowrap transition disabled:opacity-50 ${
                  isNightLike
                    ? 'border-[#F7F3EC]/14 bg-[#231E1A]/90 text-[#FBBF24] hover:bg-[#2F2823]'
                    : 'border-[#1C1917]/12 bg-[#EFE8DB]/85 text-[#9A4206] hover:bg-[#E7DEC9]'
                }`}
              >
                {mcpCopied === 'token' ? 'Token copied' : mintingMcp ? 'Minting…' : '+ Token'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void copyMcpCommand(false)}
              aria-label="Copy MCP install command"
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium whitespace-nowrap transition ${
                isNightLike
                  ? 'border-[#F7F3EC]/14 bg-[#231E1A]/90 text-[#F5EFE6] hover:bg-[#2F2823]'
                  : 'border-[#1C1917]/12 bg-[#EFE8DB]/85 text-[#1C1917] hover:bg-[#E7DEC9]'
              }`}
            >
              {mcpCopied === 'cmd' ? (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                  Copied
                </>
              ) : (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <rect x="9" y="9" width="13" height="13" rx="2" />
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        {/* Bottom deckled edge transitioning cleanly into the warm page */}
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 34"
          preserveAspectRatio="none"
          className="pointer-events-none relative z-10 -mb-px block h-5 w-full sm:h-7"
        >
          <path
            d="M0,20 C140,8 290,26 450,16 C610,6 790,25 970,13 C1150,2 1310,22 1440,12 L1440,34 L0,34 Z"
            fill="var(--color-page)"
          />
        </svg>
      </section>

      {/* 4-step workflow grid */}
      <section id="workflow" className="border-b border-line bg-page py-20">
        <div className="mx-auto max-w-6xl px-5">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <p data-reveal className="text-xs font-medium tracking-wide text-accent">
                Workflow
              </p>
              <h2
                data-reveal
                data-reveal-delay="50"
                className="font-display mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl"
              >
                From repository to live fleet in four steps.
              </h2>
            </div>
            <p data-reveal data-reveal-delay="90" className="max-w-sm text-sm text-muted">
              No YAML boilerplate. Every service node maps cleanly to a real cloud target or database binding.
            </p>
          </div>

          <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.n} data-reveal data-reveal-delay={i * 70} className="bg-surface p-6">
                <span className="font-mono text-xs font-semibold tabular-nums text-accent">{s.n}</span>
                <h3 className="font-display mt-3 text-lg font-semibold tracking-tight text-ink">
                  {s.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Asymmetric bento architecture */}
      <section id="architecture" className="bg-sunken py-20">
        <div className="mx-auto max-w-6xl px-5">
          <p data-reveal className="text-xs font-medium tracking-wide text-accent">
            Architecture
          </p>
          <h2
            data-reveal
            data-reveal-delay="50"
            className="font-display mt-2 max-w-2xl text-3xl font-semibold tracking-tight text-ink sm:text-4xl"
          >
            Built for infrastructure ownership.
          </h2>

          <div className="mt-12 grid gap-4 lg:grid-cols-3">
            <div
              data-reveal
              className="flex flex-col justify-between rounded-2xl border border-line bg-surface p-7 lg:col-span-2"
            >
              <div>
                <p className="font-mono text-xs text-accent">01. Zero Lock-In</p>
                <h3 className="font-display mt-3 text-2xl font-semibold tracking-tight text-ink">
                  Every deployment lives in your own account
                </h3>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
                  ShipYard never proxies your production traffic or holds your runtime hostage.
                  Projects, containers, and static sites are created directly inside your Vercel,
                  Render, Railway, Cloudflare, Azure, or private Docker host. Revoke ShipYard at any
                  time and everything stays online.
                </p>
              </div>
              <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-4 font-mono text-xs text-muted">
                <span>AES-256-GCM token vault</span>
                <span aria-hidden="true" className="text-line-strong">·</span>
                <span>Zero plaintext token egress</span>
                <span aria-hidden="true" className="text-line-strong">·</span>
                <span>Per-service target switching</span>
              </div>
            </div>

            <div
              data-reveal
              data-reveal-delay="70"
              className="flex flex-col justify-between rounded-2xl border border-line bg-surface p-7"
            >
              <div>
                <p className="font-mono text-xs text-accent">02. Typed Edges</p>
                <h3 className="font-display mt-3 text-xl font-semibold tracking-tight text-ink">
                  Draw a wire, inject the credential
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-muted">
                  Connecting a database to a backend writes its encrypted connection string as an
                  environment variable. Connecting a backend to a frontend injects its live URL.
                </p>
              </div>
              <p className="mt-6 font-mono text-xs text-faint">
                DATABASE_URL · VITE_API_URL · NEXT_PUBLIC_API_URL
              </p>
            </div>

            <div
              data-reveal
              data-reveal-delay="120"
              className="rounded-2xl border border-line bg-surface p-7"
            >
              <p className="font-mono text-xs text-accent">03. Dual Canvas</p>
              <h3 className="font-display mt-3 text-xl font-semibold tracking-tight text-ink">
                2D layout &amp; 3D topology
              </h3>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Wire services and inspect logs in the 2D graph, then switch to 3D topology to
                inspect live cluster state in warm studio space.
              </p>
            </div>

            <div
              data-reveal
              data-reveal-delay="160"
              className="rounded-2xl border border-line bg-surface p-7 lg:col-span-2"
            >
              <p className="font-mono text-xs text-accent">04. Commit Precision</p>
              <h3 className="font-display mt-3 text-xl font-semibold tracking-tight text-ink">
                Know what commit is live before you click deploy
              </h3>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
                Every deployable node resolves branch HEAD against its latest deployment SHA, shows
                commit metadata, and streams deployment status transitions until traffic switches
                over cleanly.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Supported targets */}
      <section id="providers" className="border-t border-line bg-page py-20">
        <div className="mx-auto max-w-6xl px-5">
          <p data-reveal className="text-xs font-medium tracking-wide text-accent">
            Supported targets
          </p>
          <h2
            data-reveal
            data-reveal-delay="50"
            className="font-display mt-2 text-3xl font-semibold tracking-tight text-ink"
          >
            One canvas across six deployment runtimes.
          </h2>

          <div className="mt-10 grid gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-3">
            {PROVIDERS.map((p, i) => (
              <div
                key={p.name}
                data-reveal
                data-reveal-delay={i * 50}
                className="flex items-center gap-3.5 bg-surface p-5"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-sunken text-ink">
                  {p.icon}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">{p.name}</p>
                  <p className="truncate text-xs text-muted">{p.role}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="border-t border-line bg-sunken py-20">
        <div data-reveal className="mx-auto max-w-6xl px-5">
          <div className="flex flex-col items-start justify-between gap-6 rounded-2xl border border-line bg-surface p-8 sm:flex-row sm:items-center sm:p-10">
            <div>
              <h2 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
                Put your first service on the canvas.
              </h2>
              <p className="mt-2 max-w-md text-sm text-muted">
                Open the workspace, pick a repository, drop your nodes, and deploy to your own account.
              </p>
            </div>
            <div className="shrink-0">
              {user ? (
                <Link to="/projects">
                  <Button>Open dashboard →</Button>
                </Link>
              ) : (
                <a href={OAUTH.github}>
                  <Button>
                    <GithubMark size={15} /> Continue with GitHub
                  </Button>
                </a>
              )}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-line bg-page py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 text-xs text-faint">
          <Logo size={16} />
          <span>Self-hosted deployment platform</span>
          <div className="ml-auto flex items-center gap-4">
            <Link to="/debug" className="transition hover:text-ink">
              API console
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </footer>
    </div>
  )
}
