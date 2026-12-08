import { Link } from 'react-router-dom'
import { TopBar } from '../components/TopBar'
import AppFooter from '../components/AppFooter'
import type { User } from '../lib/types'
import { Button } from '../components/ui'
import { BackendIcon, DatabaseIcon, FrontendIcon, WorkerIcon } from '../components/icons'

/**
 * `/agent` — agent-driven deployment.
 *
 * Deliberately a **static page**: the harness that would drive a deployment
 * from a prompt is not built. What this page describes that *does* exist is the
 * MCP server in `mcp_server/`, which already exposes the whole Control API to
 * an agent over stdio — so the honest framing is "the tools are here, the
 * conversational loop is not yet", not a fake chat box.
 *
 * Every claim below is about shipped behaviour or clearly marked as planned.
 * When the harness lands, this page becomes its home; until then it says what
 * it will do and points at the two things that work today (manual deploys, and
 * the MCP server for your own agent).
 */

function Step({ n, title, body }: { n: number; title: string; body: string }) {
  return (
    <li className="flex gap-4">
      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border border-line bg-sunken font-mono text-[11px] font-semibold text-muted">
        {n}
      </span>
      <div className="min-w-0">
        <p className="text-[13.5px] font-medium text-ink">{title}</p>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">{body}</p>
      </div>
    </li>
  )
}

const CAPABILITIES = [
  {
    icon: <FrontendIcon size={18} />,
    title: 'Create and wire services',
    body: 'Add frontend, backend, database and Cloudflare resource nodes to a project, and link them so one service’s URL or connection string lands in another’s environment.',
  },
  {
    icon: <BackendIcon size={18} />,
    title: 'Choose a deploy target',
    body: 'Pick Vercel, Cloudflare, Azure, Render, Railway or your own container host per service — the same registry the canvas reads, so the agent can never offer a target the server does not have.',
  },
  {
    icon: <WorkerIcon size={18} />,
    title: 'Deploy and read back status',
    body: 'Trigger a deployment, poll it to healthy or failed, and pull build logs — without leaving the conversation or opening a dashboard.',
  },
  {
    icon: <DatabaseIcon size={18} />,
    title: 'Set variables, never read secrets',
    body: 'Write environment variables and attach a database connection string. Values are encrypted server-side and are never returned, so nothing sensitive enters the model’s context.',
  },
]

export default function Agent({ user, onLogout }: { user: User; onLogout: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <TopBar user={user} onLogout={onLogout}>
        <span className="shrink-0 text-line-strong">/</span>
        <span className="text-sm font-medium text-ink">Agent</span>
      </TopBar>

      <main className="mx-auto w-full max-w-4xl flex-1 px-5 py-12">
        <span className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
          <span className="size-1.5 rounded-[2px] bg-amber" />
          Preview &mdash; not wired up yet
        </span>

        <h1 className="mt-5 font-display text-balance text-[clamp(1.9rem,4vw,2.9rem)] font-semibold leading-[1.04] tracking-[-0.035em] text-ink">
          Describe the deployment.
          <br />
          Let the agent do the wiring.
        </h1>

        <p className="mt-4 max-w-[58ch] text-[14.5px] leading-relaxed text-muted">
          Agent deployment is the second way into ShipYard. Instead of laying nodes out on the
          canvas yourself, you say what you want shipped &mdash; &ldquo;deploy the API in
          <code className="mx-1 rounded bg-sunken px-1.5 py-0.5 font-mono text-[12.5px] text-ink">services/api</code>
          to Render and point the web app at it&rdquo; &mdash; and the agent creates the services,
          wires the link, and runs the deploy against <em>your</em> provider accounts.
        </p>

        <div className="mt-7 flex flex-wrap items-center gap-3">
          <Link to="/projects">
            <Button>Deploy manually instead</Button>
          </Link>
          <Button variant="ghost" disabled title="The agent harness is not built yet">
            Start a session
          </Button>
        </div>

        {/* ------------------------------------------------------- what it will do */}
        <section className="mt-14">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">
            What the agent will be able to do
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            Each of these is already an endpoint on the Control API and a tool on the MCP server.
            The harness is the only missing piece.
          </p>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {CAPABILITIES.map((c) => (
              <div key={c.title} className="rounded-xl border border-line bg-surface p-4">
                <span className="text-muted">{c.icon}</span>
                <p className="mt-2.5 text-[13.5px] font-medium text-ink">{c.title}</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{c.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* -------------------------------------------------------------- the flow */}
        <section className="mt-12 rounded-2xl border border-line bg-surface p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">How a session will run</h2>
          <ol className="mt-5 space-y-5">
            <Step
              n={1}
              title="Connect your providers once"
              body="The agent deploys with the credentials you have already stored, so it can never reach an account you did not connect. Nothing is provisioned on ShipYard's own infrastructure."
            />
            <Step
              n={2}
              title="Say what you want deployed"
              body="A repository, a directory, a target. Commands are detected from the repo rather than asked for, so the usual back-and-forth about build and start commands does not happen."
            />
            <Step
              n={3}
              title="Approve the plan"
              body="The agent proposes the services, the links between them and the targets, and waits. Nothing is created or deployed before you accept it."
            />
            <Step
              n={4}
              title="Watch it on the same canvas"
              body="An agent-created project is an ordinary project. It appears on the canvas, and you can take over by hand at any point — there is no separate agent-only mode to get stuck in."
            />
          </ol>
        </section>

        {/* ------------------------------------------------------- available today */}
        <section className="mt-12 rounded-2xl border border-line bg-sunken p-6">
          <h2 className="font-display text-lg font-semibold tracking-tight text-ink">
            Available today: bring your own agent
          </h2>
          <p className="mt-2 max-w-[62ch] text-[13.5px] leading-relaxed text-muted">
            You do not have to wait for the hosted harness. ShipYard ships an MCP server that
            exposes projects, services, environment variables, links, deployments and logs as
            tools, so Claude Code, Claude Desktop, Cursor or any MCP client can drive a deployment
            now. Mint a 30-day token and run the installer &mdash; the one-liner is on the
            landing page, under the hero.
          </p>
          <p className="mt-3 text-[12.5px] leading-relaxed text-faint">
            The token carries your session scope and nothing more: the same ownership checks apply,
            and stored secrets are still never returned.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link to="/connections">
              <Button size="sm" variant="ghost">Connect providers</Button>
            </Link>
            <Link to="/">
              <Button size="sm" variant="ghost">Get the MCP install command</Button>
            </Link>
          </div>
        </section>
      </main>

      <AppFooter />
    </div>
  )
}
