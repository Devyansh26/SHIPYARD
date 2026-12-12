import test from 'node:test';
import assert from 'node:assert/strict';

// github.js imports config/env.js, which validates at import and crashes the
// process on a missing var — so the boot env has to exist before the dynamic
// import below. Same preamble as src/integrations/__tests__.
Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://test:test@localhost:5432/testdb',
  FRONTEND_URL: 'http://localhost:5173',
  GITHUB_CLIENT_ID: 'gh_test_client',
  GITHUB_CLIENT_SECRET: 'gh_test_secret',
  GITHUB_CALLBACK_URL: 'http://localhost:3001/api/v1/auth/github/callback',
  JWT_SECRET: 'test-jwt-secret-that-is-at-least-32-characters-long',
  TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
});

const { github, readRepoFile } = await import('../github.js');

/**
 * Records every URL the client builds and replies with `reply`.
 *
 * Stubbing `fetch` rather than the client means these cover the real request
 * construction — the half the detection unit tests necessarily mock away.
 */
function stubFetch(reply) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    const { status = 200, body = {} } = typeof reply === 'function' ? reply(String(url)) : reply;
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('contents encodes each path segment but keeps the separators', async () => {
  const f = stubFetch({ body: [] });
  try {
    await github.contents('tok', 'acme', 'web', 'apps/my service/api', 'feature/new-ui');
  } finally {
    f.restore();
  }
  const url = new URL(f.calls[0]);
  assert.equal(url.pathname, '/repos/acme/web/contents/apps/my%20service/api');
  // A branch with a slash must survive as a query value, not as extra path.
  assert.equal(url.searchParams.get('ref'), 'feature/new-ui');
});

test('contents at the repository root sends no path and keeps the ref', async () => {
  const f = stubFetch({ body: [] });
  try {
    await github.contents('tok', 'acme', 'web', '', 'main');
  } finally {
    f.restore();
  }
  const url = new URL(f.calls[0]);
  assert.equal(url.pathname, '/repos/acme/web/contents/');
  assert.equal(url.searchParams.get('ref'), 'main');
});

test('contents treats "." and stray slashes as the root', async () => {
  const f = stubFetch({ body: [] });
  try {
    await github.contents('tok', 'acme', 'web', '/./', 'main');
  } finally {
    f.restore();
  }
  assert.equal(new URL(f.calls[0]).pathname, '/repos/acme/web/contents/');
});

test('readRepoFile decodes base64 content', async () => {
  const text = '{\n  "name": "api",\n  "scripts": { "build": "tsc" }\n}\n';
  const f = stubFetch({
    body: { type: 'file', encoding: 'base64', content: Buffer.from(text, 'utf8').toString('base64') },
  });
  try {
    assert.equal(await readRepoFile('tok', 'acme', 'web', 'package.json', 'main'), text);
  } finally {
    f.restore();
  }
});

test('readRepoFile returns null for a missing file rather than throwing', async () => {
  const f = stubFetch({ status: 404, body: { message: 'Not Found' } });
  try {
    assert.equal(await readRepoFile('tok', 'acme', 'web', 'go.mod', 'main'), null);
  } finally {
    f.restore();
  }
});

test('readRepoFile returns null for a directory and for an over-size file', async () => {
  // A directory comes back as an array.
  let f = stubFetch({ body: [{ name: 'index.js', type: 'file' }] });
  try {
    assert.equal(await readRepoFile('tok', 'acme', 'web', 'src', 'main'), null);
  } finally {
    f.restore();
  }
  // Over 1 MB: GitHub answers with encoding 'none' and an empty body.
  f = stubFetch({ body: { type: 'file', encoding: 'none', content: '' } });
  try {
    assert.equal(await readRepoFile('tok', 'acme', 'web', 'huge.json', 'main'), null);
  } finally {
    f.restore();
  }
});

test('readRepoFile propagates a rate limit instead of reporting "absent"', async () => {
  const f = stubFetch({ status: 429, body: { message: 'rate limited' } });
  try {
    await assert.rejects(
      () => readRepoFile('tok', 'acme', 'web', 'package.json', 'main'),
      (e) => e.code === 'GITHUB_RATE_LIMITED' && e.status === 429,
    );
  } finally {
    f.restore();
  }
});
