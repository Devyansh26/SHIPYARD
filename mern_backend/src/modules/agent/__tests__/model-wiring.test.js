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
const { describeAgentError, describeKeyShape, looksLikeResourceKey } = await import('../errors.js')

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

/* ------------------------------------------------------------- temperature */

// A reasoning deployment answers
//   400 Unsupported parameter: 'temperature' is not supported with this model.
// `temperature: 0` used to be hardcoded in all three client paths in
// `modelFor`, so the agent could not talk to one at all. The fix is to leave the
// field off the constructor entirely, which works only because the client
// forwards `undefined` and JSON.stringify drops it. These tests pin that
// behaviour: if a client version starts defaulting it, they fail here rather
// than as a 400 at the first real turn.

test('omitting temperature keeps it off the chat/completions body', async () => {
  const seen = await capture({ temperature: undefined })
  assert.equal('temperature' in seen.body, false, 'temperature must not be sent at all')
  assert.equal(seen.body.tools.length, 1, 'tools must still be sent')
})

test('omitting temperature keeps it off the /responses body too', async () => {
  // The branch that matters for an AI Foundry reasoning deployment.
  const seen = await capture({ temperature: undefined, useResponsesApi: true })
  assert.match(seen.url, /\/responses$/)
  assert.equal('temperature' in seen.body, false)
})

test('an explicit temperature still reaches the body, so the opt-in works', async () => {
  // AZURE_OPENAI_TEMPERATURE exists for deployments that accept it.
  const seen = await capture({ temperature: 0 })
  assert.equal(seen.body.temperature, 0)
})

/* --------------------------------------------------------------- key shape */

test('describeKeyShape names the shape instead of judging it', () => {
  assert.equal(describeKeyShape('0123456789abcdef0123456789abcdef'), 'resource-key')
  // An 84-char AI Foundry key: valid, and previously logged as "unexpected",
  // which sent the reader after the credential when the fault was elsewhere.
  assert.equal(describeKeyShape('A'.repeat(60) + '-_123456789abcdefghij1234'), 'foundry-key')
  assert.equal(describeKeyShape('short'), 'unexpected')
  assert.equal(describeKeyShape(''), 'none')
  assert.equal(describeKeyShape(undefined), 'none')
})

test('looksLikeResourceKey stays narrow, so the 401 hint keeps working', () => {
  // This one must NOT be widened: describeAgentError uses it to say "not 32 hex"
  // on a 401, which is how a wrong long key was caught on a classic endpoint.
  assert.equal(looksLikeResourceKey('A'.repeat(84)), false)
  assert.equal(looksLikeResourceKey('0123456789abcdef0123456789abcdef'), true)
})
