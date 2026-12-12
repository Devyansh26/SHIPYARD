// GitHub status codes must map to errors a person can act on.
//
// Observed failure: a deploy returned "GitHub API error (401)" because the stored
// OAuth token had been revoked. Nothing in that message suggested reconnecting
// the GitHub account, so the user (and the agent summarising for them) could only
// guess.
//
// Run: node --test src/modules/auth/__tests__/github-errors.test.js
import test from 'node:test'
import assert from 'node:assert/strict'

const { githubErrorFor } = await import('../github.js')

test('401 says the token was rejected and how to fix it', () => {
  const e = githubErrorFor(401)
  assert.equal(e.code, 'GITHUB_UNAUTHORIZED')
  assert.equal(e.status, 401)
  assert.match(e.message, /Reconnect GitHub/)
})

test('403 distinguishes a permission problem from a rate limit', () => {
  const e = githubErrorFor(403)
  assert.equal(e.code, 'GITHUB_FORBIDDEN')
  assert.match(e.message, /scope/)
})

test('404 and 429 keep their existing codes', () => {
  assert.equal(githubErrorFor(404).code, 'REPO_NOT_FOUND')
  assert.equal(githubErrorFor(429).code, 'GITHUB_RATE_LIMITED')
})

test('anything else falls back to a gateway-style error', () => {
  const e = githubErrorFor(500)
  assert.equal(e.code, 'GITHUB_API_ERROR')
  assert.equal(e.status, 502)
  assert.match(e.message, /500/)
})
