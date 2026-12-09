// Error decoding for the harness.
//
// Azure returns one 401 message for four different problems — wrong key, wrong
// host, revoked key, key from a different product — and LangChain wraps it in a
// MODEL_AUTHENTICATION error that drops the useful part. A bare "turn failed"
// costs an hour of guessing, so every failure is mapped to (a) what happened and
// (b) the next command to run.
//
// This file is pure: input an error, output a label and a hint. No logging, so it
// can be unit-tested and reused by both the log line and the SSE event.
import { createHash } from 'node:crypto'

/** Stable, non-reversible fingerprint so a key can be compared without printing it. */
export function fingerprint(value) {
  if (!value) return '(none)'
  return createHash('sha256').update(String(value)).digest('hex').slice(0, 8)
}

/**
 * Is this the 32-hex shape of a classic Azure OpenAI resource key?
 *
 * Deliberately narrow, and it stays narrow: `describeAgentError` uses it to tell
 * a 401 "your key is not 32 hex" — which is how a wrong 83-character key was
 * caught against an `*.openai.azure.com` endpoint. Widening it would retire that
 * diagnostic. Use `describeKeyShape` for the log label instead.
 */
export function looksLikeResourceKey(key) {
  return /^[0-9a-f]{32}$/i.test(String(key ?? '').trim())
}

/**
 * The key's shape, for the boot log only — never a verdict.
 *
 * Two shapes are in circulation and both are valid, on different endpoints:
 *   - `resource-key` — 32 hex, for a classic `*.openai.azure.com` resource
 *   - `foundry-key`  — longer, mixed-case, base64-ish, for an AI Foundry
 *                      `*.services.ai.azure.com` resource
 *
 * Reporting a working 84-character Foundry key as `unexpected` sends whoever is
 * reading the log after it, when the real fault is usually the endpoint or the
 * deployment name. Naming the shape says what was found without judging it.
 */
export function describeKeyShape(key) {
  const k = String(key ?? '').trim()
  if (k === '') return 'none'
  if (looksLikeResourceKey(k)) return 'resource-key'
  if (k.length >= 32 && /^[A-Za-z0-9_\-.:+/=]+$/.test(k)) return 'foundry-key'
  return 'unexpected'
}

const AZURE_401 = /invalid subscription key|wrong api endpoint|access denied/i
const MODEL_NOT_FOUND = /model_not_found|resource not found|deploymentnotfound/i
const RATE_LIMIT = /429|rate limit|too many requests|quota/i
const CONTEXT = /context_length|maximum context|too many tokens/i
const TOOL_CALL = /tool.?call|tool_use|function call/i
const REASONING_EFFORT = /reasoning_effort|function tools with reasoning/i

/**
 * Turn an error into machine code + a human hint.
 *
 * `hint` is written to be actionable on its own: it names the variable or the
 * command, not the concept.
 */
export function describeAgentError(err, ctx = {}) {
  const raw = String(err?.message ?? err ?? 'unknown error')
  const status = err?.status ?? err?.statusCode ?? err?.response?.status ?? null
  const deployment = ctx.deployment ?? 'the deployment'
  const endpoint = ctx.endpoint ?? 'the endpoint'
  const keyShapeNote = ctx.keyLooksValid === false
    ? ' The configured key is not 32 hex characters, which is what an Azure OpenAI resource key looks like.'
    : ''

  if (status === 401 || AZURE_401.test(raw)) {
    return {
      code: 'AZURE_UNAUTHORIZED',
      message: 'Azure OpenAI rejected the key for this endpoint.',
      hint:
        `${endpoint} did not accept the configured key.${keyShapeNote} `
        + 'The endpoint and key must come from the same resource — get both from '
        + 'Azure Portal → your OpenAI resource → Keys and Endpoint. '
        + 'Run `npm run check:azure` to test the pair without starting the app.',
    }
  }

  if (status === 404 || MODEL_NOT_FOUND.test(raw)) {
    return {
      code: 'MODEL_NOT_FOUND',
      message: `The deployment "${deployment}" was not found on this endpoint.`,
      hint:
        'Authentication succeeded, so this is a naming or path problem: '
        + 'AZURE_OPENAI_DEPLOYMENT must match the deployment name in the resource, '
        + 'and AZURE_OPENAI_API_VERSION must support that model. '
        + 'A v1 base URL (/openai/v1) is handled automatically.',
    }
  }

  if (status === 429 || RATE_LIMIT.test(raw)) {
    return {
      code: 'RATE_LIMITED',
      message: 'Azure OpenAI is rate limiting or out of quota for this deployment.',
      hint: 'Check the deployment\'s tokens-per-minute quota in the portal, or retry in a moment.',
    }
  }

  if (CONTEXT.test(raw)) {
    return {
      code: 'CONTEXT_EXCEEDED',
      message: 'The conversation outgrew the model\'s context window.',
      hint: 'Deployment logs are the usual culprit: ask for fewer lines, or start a new thread.',
    }
  }

  if (REASONING_EFFORT.test(raw)) {
    // The endpoint attaches `reasoning_effort` to every request, and the model
    // behind it refuses tool calling with that field set. Overriding it to 'none'
    // is the documented escape hatch.
    return {
      code: 'REASONING_EFFORT_CONFLICT',
      message: 'The endpoint sent reasoning_effort, which this model refuses to combine with tools.',
      hint:
        'Set AZURE_OPENAI_USE_RESPONSES_API=true in mern_backend/.env and restart — that routes '
        + 'through /v1/responses, which accepts tools and reasoning together. If you would rather '
        + 'stay on /v1/chat/completions, set AZURE_OPENAI_REASONING_EFFORT=none instead. '
        + 'Run `node scripts/probe-azure-tools.mjs` to see which shape this endpoint accepts.',
    }
  }

  if (TOOL_CALL.test(raw)) {
    return {
      code: 'TOOL_CALLING_UNSUPPORTED',
      message: 'This deployment cannot call tools, which the harness depends on.',
      hint: 'Deploy a model with function/tool calling enabled, then point AZURE_OPENAI_DEPLOYMENT at it.',
    }
  }

  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|socket hang up/i.test(raw)) {
    return {
      code: 'NETWORK',
      message: `Could not reach ${endpoint}.`,
      hint: 'Check the hostname and that this machine can reach it (proxy, VPN, or a typo in the endpoint).',
    }
  }

  return { code: 'AGENT_FAILED', message: raw.split('\n')[0].slice(0, 300), hint: null }
}
