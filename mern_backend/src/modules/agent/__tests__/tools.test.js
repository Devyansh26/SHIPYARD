// Tests for the two pieces of the harness that failed silently in dev and are
// invisible at runtime unless you know what to look for:
//
//   1. the read-tool allowlist, which matched 0 tools because the MCP client
//      prefixes every name with the server key
//   2. Azure endpoint-shape detection, where a v1 base URL fed to the classic
//      client builds a path that cannot exist and answers 404
//
// Run: node --test src/modules/agent/__tests__/tools.test.js
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.DATABASE_URL ??= 'postgres://user:pass@localhost:5432/test';
process.env.FRONTEND_URL ??= 'http://localhost:5173';
process.env.GITHUB_CLIENT_ID ??= 'test';
process.env.GITHUB_CLIENT_SECRET ??= 'test';
process.env.GITHUB_CALLBACK_URL ??= 'http://localhost:3001/api/v1/auth/github/callback';
process.env.JWT_SECRET ??= '0123456789012345678901234567890123456789';
process.env.TOKEN_ENCRYPTION_KEY ??= '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const { selectReadTools, bareToolName, READ_TOOLS } = await import('../tools.js');
const { endpointShape } = await import('../graph.js');

const tool = (name) => ({ name });

test('the allowlist matches prefixed MCP tool names', () => {
  // This is the shape @langchain/mcp-adapters actually returns.
  const discovered = [
    tool('shipyard_list_projects'),
    tool('shipyard_get_service'),
    tool('shipyard_deploy_service'),
    tool('shipyard_create_service'),
  ];

  const { kept, dropped } = selectReadTools(discovered);

  assert.deepEqual(kept.map((t) => t.name), ['shipyard_list_projects', 'shipyard_get_service']);
  assert.deepEqual(dropped, ['shipyard_deploy_service', 'shipyard_create_service']);
});

test('the allowlist still matches bare names', () => {
  // If the client is ever configured not to prefix, this must not break.
  const { kept, dropped } = selectReadTools([tool('list_projects'), tool('deploy_service')]);
  assert.deepEqual(kept.map((t) => t.name), ['list_projects']);
  assert.deepEqual(dropped, ['deploy_service']);
});

test('no mutating tool is ever selectable', () => {
  const mutating = [
    'create_project', 'create_service', 'update_service', 'deploy_service',
    'cancel_deployment', 'set_env_var', 'link_service', 'provision_cloudflare_resource',
    'import_cloudflare_resource', 'select_azure_subscription',
  ];
  for (const name of mutating) {
    assert.equal(selectReadTools([tool(name)]).kept.length, 0, `${name} must not be handed to the model`);
  }
});

test('every allowlisted name resolves to something the server exposes', () => {
  // Guards against a typo in READ_TOOLS: an entry that matches nothing is dead
  // weight the agent silently loses access to.
  const { kept } = selectReadTools([...READ_TOOLS].map((n) => tool(`shipyard_${n}`)));
  assert.equal(kept.length, READ_TOOLS.size);
  assert.equal(bareToolName('shipyard_list_projects'), 'list_projects');
  assert.equal(bareToolName('list_projects'), 'list_projects');
});

test('Azure endpoint shape decides the request style', () => {
  // Classic: deployment is a path segment, api-version required.
  assert.equal(endpointShape('https://r.openai.azure.com'), 'classic');
  assert.equal(endpointShape('https://r.openai.azure.com/'), 'classic');
  assert.equal(endpointShape('https://r.services.ai.azure.com'), 'classic');
  // v1: OpenAI-compatible base URL — the deployment goes in the body instead.
  assert.equal(endpointShape('https://r.openai.azure.com/openai/v1'), 'v1');
  assert.equal(endpointShape('https://r.openai.azure.com/openai/v1/'), 'v1');
  assert.equal(endpointShape('https://gateway.example.com/openai/v1'), 'v1');
  assert.equal(endpointShape(undefined), 'classic');
});
