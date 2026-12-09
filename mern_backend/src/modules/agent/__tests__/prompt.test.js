// Tests for the system prompt's two modes.
//
// The blind mode exists because of an observed failure: with the MCP server down
// there were no read tools, the model invented a service called "api", and the
// approved plan died at apply time with "no service named or id'd api". A model
// that is told it cannot see the canvas asks instead of inventing.
import test from 'node:test'
import assert from 'node:assert/strict'

const { systemPrompt } = await import('../prompt.js')

test('normal prompt names the project and asks for reads before proposing', () => {
  const p = systemPrompt('prj_123')
  assert.match(p, /prj_123/)
  assert.match(p, /propose_plan/)
  assert.doesNotMatch(p, /CANVAS ACCESS/)
})

test('blind prompt forbids inventing names and admits it cannot look', () => {
  const p = systemPrompt('prj_123', { blind: true })
  assert.match(p, /CANVAS ACCESS/)
  assert.match(p, /Do not invent service names/)
  assert.match(p, /no read tools/)
})

test('both modes keep the approval rule intact', () => {
  for (const blind of [true, false]) {
    const p = systemPrompt('prj_1', { blind })
    assert.match(p, /propose_plan does not apply anything/)
    assert.match(p, /Never claim something was created/)
  }
})
