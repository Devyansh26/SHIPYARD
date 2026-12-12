// Tests for the harness graph's control flow: propose → interrupt → resume → apply.
//
// No model key, no MCP server, no database. A scripted model stands in for the
// LLM and a recording function stands in for the op executor, which is exactly
// enough to prove the three things that are easy to get wrong:
//
//   1. a proposal pauses the run instead of executing it
//   2. approving executes the ops exactly once
//   3. declining executes nothing
//
// Run: node --test src/modules/agent/__tests__/graph.test.js
import test from 'node:test';
import assert from 'node:assert/strict';

// env.js validates at import, so satisfy it before anything reads it.
process.env.DATABASE_URL ??= 'postgres://user:pass@localhost:5432/test';
process.env.FRONTEND_URL ??= 'http://localhost:5173';
process.env.GITHUB_CLIENT_ID ??= 'test';
process.env.GITHUB_CLIENT_SECRET ??= 'test';
process.env.GITHUB_CALLBACK_URL ??= 'http://localhost:3001/api/v1/auth/github/callback';
process.env.JWT_SECRET ??= '0123456789012345678901234567890123456789';
process.env.TOKEN_ENCRYPTION_KEY ??= '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { AIMessage, HumanMessage } = await import('@langchain/core/messages');
const { Command, MemorySaver } = await import('@langchain/langgraph');
const { makeGraphWith } = await import('../graph.js');
const { makeProposePlanTool } = await import('../tools.js');

const OPS = [
  { op: 'add_node', name: 'db', serviceType: 'database', target: 'neon' },
  { op: 'add_node', name: 'web', serviceType: 'frontend', target: 'vercel' },
  { op: 'add_edge', from: 'db', to: 'web', varName: 'DATABASE_URL' },
];

/** A model that proposes once, then answers in prose. */
function scriptedModel() {
  let turn = 0;
  return {
    async invoke() {
      turn += 1;
      if (turn === 1) {
        return new AIMessage({
          content: '',
          tool_calls: [{ name: 'propose_plan', args: { summary: 'Add a database and wire it', ops: OPS }, id: 'call_1' }],
        });
      }
      return new AIMessage('Applied. Your frontend now reads DATABASE_URL.');
    },
  };
}

// Same modes the production run uses: [mode, payload] tuples from 'updates'
// (node transitions, __interrupt__) and 'messages' (token deltas).
const CONFIG = {
  configurable: { thread_id: 'thr_test', userId: 'usr_test' },
  recursionLimit: 30,
  streamMode: ['updates', 'messages'],
};

/** Collect a whole run so the assertions can look at the transcript. */
async function drain(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

const interrupts = (chunks) =>
  chunks.filter(([mode, p]) => mode === 'updates' && p?.__interrupt__).map(([, p]) => p.__interrupt__[0].value);

test('a proposal pauses for approval and does not apply anything', async () => {
  const calls = [];
  const graph = makeGraphWith({
    tools: [makeProposePlanTool()],
    llm: scriptedModel(),
    executor: async (args) => { calls.push(args); return []; },
  }).compile({ checkpointer: new MemorySaver() });

  const chunks = await drain(await graph.stream({ messages: [new HumanMessage('add a postgres and wire my frontend')], projectId: 'prj_test' }, CONFIG));

  assert.equal(calls.length, 0, 'executor must not run before approval');
  const pending = interrupts(chunks);
  assert.equal(pending.length, 1, 'exactly one interrupt');
  assert.equal(pending[0].type, 'plan_approval');
  assert.equal(pending[0].ops.length, 3);
  assert.match(pending[0].lines.join('\n'), /Create database node “db”/);
  assert.match(pending[0].lines.join('\n'), /Wire db → web as DATABASE_URL/);
});

test('approving applies the approved ops exactly once', async () => {
  const calls = [];
  const graph = makeGraphWith({
    tools: [makeProposePlanTool()],
    llm: scriptedModel(),
    executor: async (args) => {
      calls.push(args);
      return args.ops.map((o) => ({ op: o.op, ok: true, detail: 'ok' }));
    },
  }).compile({ checkpointer: new MemorySaver() });

  const config = { ...CONFIG, configurable: { ...CONFIG.configurable, thread_id: 'thr_approve' } };
  await drain(await graph.stream({ messages: [new HumanMessage('wire it up')], projectId: 'prj_test' }, config));

  await drain(await graph.stream(new Command({ resume: { approved: true } }), config));

  assert.equal(calls.length, 1, 'apply must run once, not once per resume');
  assert.deepEqual(calls[0].ops.map((o) => o.op), ['add_node', 'add_node', 'add_edge']);
  assert.equal(calls[0].projectId, 'prj_test', 'projectId must reach apply from graph state');
});

test('declining applies nothing', async () => {
  const calls = [];
  const graph = makeGraphWith({
    tools: [makeProposePlanTool()],
    llm: scriptedModel(),
    executor: async (args) => { calls.push(args); return []; },
  }).compile({ checkpointer: new MemorySaver() });

  const config = { ...CONFIG, configurable: { ...CONFIG.configurable, thread_id: 'thr_decline' } };
  await drain(await graph.stream({ messages: [new HumanMessage('wire it up')], projectId: 'prj_test' }, config));
  const chunks = await drain(await graph.stream(new Command({ resume: { approved: false, note: 'not yet' } }), config));

  assert.equal(calls.length, 0, 'nothing may be applied after a decline');
  assert.equal(interrupts(chunks).length, 0, 'the run continues rather than pausing again');
});

test('an invalid op is rejected before it can reach the approval gate', async () => {
  let turn = 0;
  const badModel = {
    async invoke() {
      turn += 1;
      if (turn === 1) {
        return new AIMessage({
          content: '',
          tool_calls: [{ name: 'propose_plan', args: { summary: 'oops', ops: [{ op: 'drop_everything' }] }, id: 'call_bad' }],
        });
      }
      return new AIMessage('Sorry — here is a corrected plan.');
    },
  };

  const graph = makeGraphWith({
    tools: [makeProposePlanTool()],
    llm: badModel,
    executor: async () => [],
  }).compile({ checkpointer: new MemorySaver() });

  const config = { ...CONFIG, configurable: { ...CONFIG.configurable, thread_id: 'thr_bad' } };
  const chunks = await drain(await graph.stream({ messages: [new HumanMessage('do something odd')], projectId: 'prj_test' }, config));

  assert.equal(interrupts(chunks).length, 0, 'a malformed plan never reaches the approval gate');

  // Two layers reject it: the tool's op enum refuses the call at the boundary and
  // hands the model a specific error, and validateOps() would catch anything that
  // slipped past. Either way the model is told what was wrong, in words it can act on.
  const toolMessages = chunks
    .filter(([mode]) => mode === 'updates')
    .flatMap(([, p]) => Object.values(p ?? {}))
    .flatMap((u) => (Array.isArray(u?.messages) ? u.messages : []))
    .filter((m) => m?.getType?.() === 'tool')
    .map((m) => String(m.content));
  assert.ok(
    toolMessages.some((c) => /Invalid enum value/.test(c) && /drop_everything/.test(c)),
    'the model receives the reason its plan was rejected',
  );
});
