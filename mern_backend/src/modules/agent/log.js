// Logging for the harness.
//
// Shape: `[agent] level  event          key=value key=value`
//
// Why not a library: this process already logs with `console.error('[code]' …)`
// everywhere, and one dependency for ~40 lines would be out of character. What
// matters is that a single line answers "what happened, to whom, and what do I do
// next" without a stack trace, because the interesting failures here are auth and
// config, not exceptions.
//
// Levels come from AGENT_LOG_LEVEL (debug|info|warn|error, default info). Nothing
// in this file ever prints a secret: values whose field name looks sensitive are
// replaced, and keys are only ever shown as fingerprints.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 }

const threshold = LEVELS[String(process.env.AGENT_LOG_LEVEL ?? 'info').toLowerCase()] ?? LEVELS.info

const SENSITIVE = /(key|token|secret|password|authorization|credential)/i

// Fields whose names mention a secret but whose values are deliberately safe —
// a fingerprint is derived, and a shape classification is one word. Redacting
// these hides exactly the diagnostic you need.
const SAFE = new Set(['keyFingerprint', 'keyShape', 'keyLooksValid', 'withheld', 'tokensIn', 'tokensOut'])

function scrub(field, value) {
  if (SAFE.has(field)) return value
  if (SENSITIVE.test(field)) return '«redacted»'
  return value
}

function formatValue(value) {
  if (value === null || value === undefined) return String(value)
  if (typeof value === 'string') return /[\s"]/.test(value) ? JSON.stringify(value) : value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return JSON.stringify(value)
  if (value instanceof Error) return JSON.stringify(value.message?.split('\n')[0] ?? 'Error')
  return JSON.stringify(value)
}

function line(level, event, fields) {
  const parts = Object.entries(fields ?? {})
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${formatValue(scrub(k, v))}`)
  return `[agent] ${level.padEnd(5)} ${event.padEnd(22)} ${parts.join(' ')}`.trimEnd()
}

function emit(level, event, fields) {
  if (LEVELS[level] < threshold) return
  const out = line(level, event, fields)
  if (level === 'error' || level === 'warn') console.error(out)
  else console.log(out)
}

export const agentLog = {
  debug: (event, fields) => emit('debug', event, fields),
  info: (event, fields) => emit('info', event, fields),
  warn: (event, fields) => emit('warn', event, fields),
  error: (event, fields) => emit('error', event, fields),
}

/** Milliseconds as a compact duration for log lines. */
export function since(startedAt) {
  return `${Date.now() - startedAt}ms`
}

/**
 * Log a failure once, with the hint on its own line so it is readable in a
 * terminal that wraps at 80 columns.
 */
export function logFailure(event, described, fields = {}) {
  agentLog.error(event, { ...fields, code: described.code })
  if (described.hint) console.error(`[agent]        ↳ ${described.hint}`)
}
