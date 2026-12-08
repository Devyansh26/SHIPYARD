import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { errCode, errMessage, type Project, type Repo, type User } from '../lib/types'
import { TopBar } from '../components/TopBar'
import AppFooter from '../components/AppFooter'
import { Button, EmptyState, Field, Spinner } from '../components/ui'
import { inputCls } from '../lib/meta'
import CloudProvidersCard from '../integrations/CloudProvidersCard'

export default function Projects({ user, onLogout }: { user: User; onLogout: () => void }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const vercelFlag = params.get('vercel')
  const azureFlag = params.get('azure')
  const [projects, setProjects] = useState<Project[]>([])
  const [repos, setRepos] = useState<Repo[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [githubUrl, setGithubUrl] = useState('')

  const load = useCallback(async () => {
    try {
      const r = await api.projects()
      setProjects(r.projects ?? [])
    } catch (e) {
      setError(errMessage(e, 'Could not load projects'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    api.repos().then((r) => setRepos(r.data ?? [])).catch(() => setRepos([]))
  }, [])

  async function create() {
    setError(null)
    setCreating(true)
    try {
      const r = await api.createProject({ name: name.trim(), githubUrl: githubUrl.trim() })
      navigate(`/projects/${r.project.id}`)
    } catch (e) {
      setError(
        errCode(e) === 'PROJECT_NAME_CONFLICT'
          ? `You already have a project called "${name.trim()}".`
          : errMessage(e, 'Could not create the project'),
      )
    } finally {
      setCreating(false)
    }
  }

  function pickRepo(fullName: string) {
    const repo = repos.find((r) => r.full_name === fullName)
    if (!repo) { setGithubUrl(''); return }
    setGithubUrl(repo.html_url)
    if (!name.trim()) setName(repo.name)
  }

  const canCreate = name.trim().length >= 2 && githubUrl.trim().length > 0 && !creating

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <TopBar user={user} onLogout={onLogout}>
        <span className="shrink-0 text-line-strong">/</span>
        <span className="text-sm font-medium text-ink">Projects</span>
      </TopBar>

      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-10">
        {vercelFlag && (
          <div
            className={`mb-6 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-[13px] ${
              vercelFlag === 'connected'
                ? 'border-line bg-surface text-ink'
                : 'border-danger/30 bg-danger-soft text-danger'
            }`}
          >
            <span className={`size-2 shrink-0 rounded-[2px] ${vercelFlag === 'connected' ? 'bg-nominal' : 'bg-danger'}`} />
            <span>
              {vercelFlag === 'connected'
                ? 'Vercel connected. Open a project and deploy a frontend node.'
                : 'Vercel authorization was cancelled.'}
            </span>
            <button
              onClick={() => { params.delete('vercel'); setParams(params, { replace: true }) }}
              className="ml-auto text-faint transition hover:text-ink"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        )}

        {azureFlag && (
          <div
            className={`mb-6 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-[13px] ${
              azureFlag === 'connected'
                ? 'border-line bg-surface text-ink'
                : 'border-danger/30 bg-danger-soft text-danger'
            }`}
          >
            <span className={`size-2 shrink-0 rounded-[2px] ${azureFlag === 'connected' ? 'bg-nominal' : 'bg-danger'}`} />
            <span>
              {azureFlag === 'connected'
                ? 'Microsoft Azure connected. Select your preferred subscription below.'
                : 'Microsoft Azure authorization was cancelled.'}
            </span>
            <button
              onClick={() => { params.delete('azure'); setParams(params, { replace: true }) }}
              className="ml-auto text-faint transition hover:text-ink"
              aria-label="Dismiss"
            >
              ✕
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">Projects</h1>
            <p className="mt-1 text-sm text-muted">
              A project binds a GitHub repository to a graph of deployable services and databases.
            </p>
          </div>
          {!loading && (
            <p className="font-mono text-xs tabular-nums text-faint">
              {projects.length} {projects.length === 1 ? 'project' : 'projects'}
            </p>
          )}
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[360px_1fr] lg:items-start">
          {/* Create project panel */}
          <section className="rounded-2xl border border-line bg-surface p-5">
            <h2 className="font-display text-base font-semibold tracking-tight text-ink">New project</h2>
            <p className="mt-0.5 text-xs text-faint">
              Select a repository to launch an empty topology canvas.
            </p>
            <div className="mt-5 space-y-4">
              <Field label="Repository" hint="Required — services in this project build from this repo.">
                <select
                  className={inputCls}
                  value={repos.find((r) => r.html_url === githubUrl)?.full_name ?? ''}
                  onChange={(e) => pickRepo(e.target.value)}
                >
                  <option value="">
                    {repos.length === 0 ? 'Loading your repositories…' : 'Choose a repository'}
                  </option>
                  {repos.map((r) => (
                    <option key={r.full_name} value={r.full_name}>
                      {r.full_name}{r.private ? ' · private' : ''}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="Or paste a GitHub URL">
                <input
                  className={`${inputCls} font-mono text-[13px]`}
                  placeholder="https://github.com/you/repo"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                />
              </Field>

              <Field label="Project name">
                <input
                  className={inputCls}
                  placeholder="my-saas"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && canCreate) void create() }}
                />
              </Field>

              {error && (
                <p className="rounded-lg bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p>
              )}

              <Button full disabled={!canCreate} onClick={create}>
                {creating ? <><Spinner /> Creating…</> : 'Create project'}
              </Button>
            </div>
          </section>

          {/* Project list */}
          <section>
            {loading ? (
              <div className="flex items-center gap-2 py-16 text-sm text-faint">
                <Spinner /> Loading projects…
              </div>
            ) : projects.length === 0 ? (
              <EmptyState
                title="No projects yet"
                body="Create one on the left. You'll land straight on its canvas, where you can add frontend, backend, and database nodes."
              />
            ) : (
              <ul className="grid gap-3.5 sm:grid-cols-2">
                {projects.map((p) => (
                  <li key={p.id}>
                    <Link
                      to={`/projects/${p.id}`}
                      className="group flex h-full flex-col justify-between rounded-2xl border border-line bg-surface p-5 transition duration-150 hover:-translate-y-0.5 hover:border-accent/70 hover:shadow-[0_18px_36px_-26px_rgba(194,89,10,0.28)]"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="size-2 shrink-0 rounded-[2px] bg-accent" />
                        <span className="font-display truncate text-base font-semibold tracking-tight text-ink">
                          {p.name}
                        </span>
                        <span className="ml-auto font-mono text-xs text-faint transition group-hover:translate-x-0.5 group-hover:text-accent">
                          →
                        </span>
                      </div>
                      <p className="mt-3 truncate font-mono text-[11.5px] text-faint">
                        {p.githubUrl?.replace(/^https?:\/\/(www\.)?github\.com\//, '') ?? 'no repository'}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="mt-10">
          <CloudProvidersCard />
        </div>
      </main>

      <AppFooter />
    </div>
  )
}
