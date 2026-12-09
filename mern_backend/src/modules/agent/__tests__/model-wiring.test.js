// Tests for the model wiring: the options that are easy to set and silently
// ignore.
//
// The failure this guards against was real: `reasoning_effort` passed to the
// ChatOpenAI constructor is accepted and then dropped from the request body, so
// a "fix" for a 400 looked applied but changed nothing. Only `modelKwargs`
// reaches the wire.
//
// Run: node --test src/modules/agent/__tests__/model-wiring.test.js
import test from 'node:test'
import assert from 'node:assert/strict'

process.env.DATABASE_URL ??= 'postgres://user:pass@localhost:5432/test'
process.env.FRONTEND_URL ??= 'http://localhost:5173'
process.env.GITHUB_CLIENT_ID ??= 'test'
process.env.GITHUB_CLIENT_SECRET ??= 'test'
process.env.GITHUB_CALLBACK_URL ??= 'http://localhost:3001/api/v1/auth/github/callback'
process.env.JWT_SECRET ??= '0123456789012345678901234567890123456789'
process.env.TOKEN_ENCRYPTION_KEY ??= '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'

const { ChatOpenAI } = await import('@langchain/openai')
const { endpointShape } = await import('../graph.js')
const { describeAgentError, looksLikeResourceKey } = await import('../errors.js')

const tools = [{ name: 'noop', description: 'x', schema: { type: 'object', properties: {} } }]

/** Build a client, invoke it, and capture the real outbound request. */
async function capture(overrides) {
  let seen = null
  const fetchSpy = async (input, init) => {
    const raw = init?.body ?? (input instanceof Request ? await input.clone().text() : '{}')
    const url = typeof input === 'string' ? input : input.url
    let body = {}
    try { body = JSON.parse(raw) } catch { /* non-JSON */ }
    seen = { url, body }
    throw new Error('stopped before the network')
  }
  const model = new ChatOpenAI({
    model: 'gpt-6-luna',
    apiKey: 'fake',
    temperature: 0,
    // Without this the SDK retries the thrown fetch with backoff and each test
    // takes ~100s. Nothing here depends on retry behaviour.
    maxRetries: 0,
    configuration: { baseURL: 'https://x.openai.azure.com/openai/v1', fetch: fetchSpy },
    ...overrides,
  }).bindTools(tools)
  try { await model.invoke('hi') } catch { /* expected */ }
  return seen
}

test('reasoning_effort reaches the request body through modelKwargs', async () => {
  const seen = await capture({ modelKwargs: { reasoning_effort: 'none' } })
  assert.equal(seen.body.reasoning_effort, 'none')
  assert.equal(seen.body.tools.length, 1, 'tools must still be sent')
})

test('reasoning_effort as a constructor field does not reach the body', async () => {
  // Documents the trap this wiring avoids. If a future client version starts
  // forwarding it, this test fails and the comment in graph.js can be updated.
  const seen = await capture({ reasoning_effort: 'none' })
  assert.equal(seen.body.reasoning_effort, undefined)
})

test('useResponsesApi routes to /responses instead of chat/completions', async () => {
  const seen = await capture({ useResponsesApi: true })
  assert.match(seen.url, /\/responses$/)
  assert.ok(Array.isArray(seen.body.tools), 'responses api carries tools too')
})

test('the reasoning_effort conflict is decoded with both fixes', async () => {
  const described = describeAgentError({
    status: 400,
    message: 'Function tools with reasoning_effort are not supported for gpt-3.5-turbo in /v1/chat/completions.',
  })
  assert.equal(described.code, 'REASONING_EFFORT_CONFLICT')
  assert.match(described.hint, /AZURE_OPENAI_REASONING_EFFORT=none/)
  assert.match(described.hint, /AZURE_OPENAI_USE_RESPONSES_API=true/)
})

test('a 32-hex key is recognised as a resource key, anything else is flagged', () => {
  assert.equal(looksLikeResourceKey('0123456789abcdef0123456789abcdef'), true)
  assert.equal(looksLikeResourceKey('abc'), false)
  assert.equal(looksLikeResourceKey(undefined), false)
  // And the hint says so, which is how the 83-char key was caught.
  const described = describeAgentError(
    { status: 401, message: 'Access denied due to invalid subscription key' },
    { endpoint: 'https://x.openai.azure.com', keyLooksValid: false },
  )
  assert.equal(described.code, 'AZURE_UNAUTHORIZED')
  assert.match(described.hint, /not 32 hex/)
})

test('endpoint shape still routes the two Azure surfaces correctly', () => {
  assert.equal(endpointShape('https://x.openai.azure.com'), 'classic')
  assert.equal(endpointShape('https://x.openai.azure.com/openai/v1'), 'v1')
})
