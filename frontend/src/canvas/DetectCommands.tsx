import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { errCode, errMessage, type StackDetection } from '../lib/types'
import { Button, Spinner } from '../components/ui'

/**
 * "Confirm root directory" — the button next to the root-directory input that
 * reads that one directory of the repository and fills in the commands it
 * implies.
 *
 * The panel owns the request and the result card. It does **not** own the
 * mapping onto form fields: which of `installCommand` / `outputDirectory` /
 * `renderRuntime` even exist depends on the service type and the chosen
 * provider, and that knowledge lives in `SettingsTab`. So the caller passes a
 * `plan(detection)` that turns one detection into the rows below, and an
 * `onApply(rows)` that writes them. This file stays presentational.
 *
 * Nothing is saved: applying only changes the form, and the user still presses
 * Save. Detection is a suggestion, which is exactly why it is allowed to be
 * wrong about an unusual repo.
 */

/**
 * One form field a detection wants to change.
 *
 * `key` is a `FormState` key, kept opaque here so this file does not import
 * the form's type and create a cycle with the tab that renders it.
 */
export type ApplyRow = {
  key: string
  label: string
  /** What detection suggests. Never empty — a row with nothing to set is dropped by `plan`. */
  next: string
  /** What the field holds right now. Empty string when blank. */
  current: string
}

type Props = {
  projectId: string
  serviceId: string
  /** Live form values, so detection reads the directory the user just typed. */
  repository: string
  branch: string
  rootDirectory: string
  plan: (detection: StackDetection) => ApplyRow[]
  onApply: (rows: ApplyRow[]) => void
  /**
   * Run once, unprompted, on mount. Set for a service that has no commands at
   * all yet — the point of the feature is that a new node arrives with its
   * commands already filled in, and making the user find a button first
   * defeats it. Never set when anything is already configured.
   */
  autoDetect?: boolean
}

const CONFIDENCE_NOTE: Record<StackDetection['confidence'], string> = {
  high: 'Read from the repository.',
  medium: 'Partly inferred — check it before deploying.',
  low: 'Mostly guessed. Treat it as a starting point.',
}

function Row({ row }: { row: ApplyRow }) {
  const replaces = row.current !== '' && row.current !== row.next
  return (
    <div className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-0.5 py-1">
      <span className="pt-px text-[11px] font-semibold uppercase tracking-wider text-faint">{row.label}</span>
      <div className="min-w-0">
        <code className="block break-all font-mono text-[11.5px] leading-snug text-ink">{row.next}</code>
        {replaces && (
          <code className="block break-all font-mono text-[11px] leading-snug text-faint line-through">
            {row.current}
          </code>
        )}
      </div>
    </div>
  )
}

export default function DetectCommands({
  projectId, serviceId, repository, branch, rootDirectory, plan, onApply, autoDetect,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [detection, setDetection] = useState<StackDetection | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)

  const detect = useCallback(async () => {
    setBusy(true)
    setError(null)
    setApplied(false)
    try {
      const r = await api.detectStack(projectId, serviceId, { rootDirectory, branch, repository })
      setDetection(r.detection)
    } catch (e) {
      setDetection(null)
      const code = errCode(e)
      setError(
        code === 'ROOT_DIRECTORY_NOT_FOUND' || code === 'BRANCH_NOT_FOUND' || code === 'REPO_NOT_FOUND'
          ? errMessage(e, 'That directory could not be read')
          : code === 'GITHUB_RATE_LIMITED'
            ? 'GitHub rate-limited this request. Try again in a minute.'
            : errMessage(e, 'Could not read the repository'),
      )
    } finally {
      setBusy(false)
    }
  }, [projectId, serviceId, rootDirectory, branch, repository])

  // One shot, guarded by a ref rather than by the dependency list: `detect`
  // changes whenever the user edits the root directory, and re-running on that
  // would overwrite fields mid-typing.
  const autoRan = useRef(false)
  useEffect(() => {
    if (!autoDetect || autoRan.current || repository.trim() === '') return
    autoRan.current = true
    void detect()
  }, [autoDetect, repository, detect])

  // Recomputed every render on purpose: `plan` reads the live form, so editing
  // a command field updates what this card says it would change, with no
  // second request to GitHub.
  const rows = detection ? plan(detection) : []
  const blank = rows.filter((r) => r.current === '')
  const differing = rows.filter((r) => r.current !== '' && r.current !== r.next)

  const dirLabel = rootDirectory.trim() === '' ? '.' : rootDirectory.trim()

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={() => void detect()} disabled={busy || repository.trim() === ''}>
          {busy ? <Spinner className="size-3.5" /> : null}
          {busy ? 'Reading…' : detection ? 'Read again' : 'Confirm & detect commands'}
        </Button>
        <span className="min-w-0 truncate text-[11px] text-faint">
          {repository.trim() === ''
            ? 'Set a repository first.'
            : <>Reads <code className="font-mono">{dirLabel}</code> on <code className="font-mono">{branch || 'main'}</code>.</>}
        </span>
      </div>

      {error && (
        <p className="rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-[11px] leading-relaxed text-danger">
          {error}
        </p>
      )}

      {detection && (
        <div className="space-y-2.5 rounded-lg border border-line bg-sunken px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="min-w-0 truncate text-[12px] font-medium text-ink">
              {detection.detected
                ? [detection.ecosystemLabel, detection.packageManager, detection.frameworkLabel]
                  .filter(Boolean).join(' · ')
                : 'Nothing recognised'}
            </p>
            {detection.detected && (
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-faint">
                {detection.confidence}
              </span>
            )}
          </div>

          {detection.detected && (
            <p className="text-[11px] leading-snug text-faint">{CONFIDENCE_NOTE[detection.confidence]}</p>
          )}

          {detection.warnings.map((w) => (
            <p key={w} className="rounded border border-line-strong bg-surface px-2.5 py-1.5 text-[11px] leading-relaxed text-muted">
              {w}
            </p>
          ))}

          {rows.length > 0 && (
            <div className="divide-y divide-line border-y border-line">
              {rows.map((r) => <Row key={r.key} row={r} />)}
            </div>
          )}

          {rows.length === 0 && detection.detected && (
            <p className="text-[11px] leading-snug text-muted">
              Nothing to change — this service's fields already match what the repository says.
            </p>
          )}

          {rows.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {blank.length > 0 && (
                <Button
                  size="sm"
                  variant={differing.length > 0 ? 'ghost' : 'primary'}
                  onClick={() => { onApply(blank); setApplied(true) }}
                >
                  {`Fill ${blank.length} empty field${blank.length === 1 ? '' : 's'}`}
                </Button>
              )}
              {differing.length > 0 && (
                <Button size="sm" onClick={() => { onApply(rows); setApplied(true) }}>
                  {`Replace all ${rows.length}`}
                </Button>
              )}
              {applied && <span className="text-[11px] text-muted">Applied — press Save to keep it.</span>}
            </div>
          )}

          {differing.length > 0 && !applied && (
            <p className="text-[11px] leading-snug text-faint">
              {differing.length === 1
                ? '1 field already holds a different value (struck through above).'
                : `${differing.length} fields already hold different values (struck through above).`}
            </p>
          )}

          {detection.signals.length > 0 && (
            <p className="text-[11px] leading-snug text-faint">
              <span className="font-semibold uppercase tracking-wider">Based on</span>{' '}
              {detection.signals.join(', ')}
            </p>
          )}

          {detection.dockerfile && detection.ecosystem !== 'docker' && (
            <p className="text-[11px] leading-snug text-faint">
              This directory also has a <code className="font-mono">{detection.dockerfile}</code> — switch the
              runtime to Docker to build from it instead of running the commands above.
            </p>
          )}
        </div>
      )}
    </div>
  )
}
