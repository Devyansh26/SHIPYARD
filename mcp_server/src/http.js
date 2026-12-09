#!/usr/bin/env node
// Streamable-HTTP transport for the SHIPYARD MCP server.
//
// `src/index.js` speaks stdio, which is right for a local client but cannot be
// reached by the control plane's agent harness in production (and cannot be
// deployed at all). This serves the *same* tool set over HTTP so there is still
// one implementation of every tool:
//
//   MCP_URL=http://127.0.0.1:3002/mcp   →  the harness discovers tools here
//   stdio (default, unset MCP_URL)      →  spawned as a subprocess in development
//
// Auth is per request, not per process: the incoming ShipYard bearer token is
// what the tool handlers use to call the control API. A shared process token
// would let any caller act as whoever started the server.
import http from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createShipyardMcpServer } from './server.js';
import { createShipyardClient } from './client.js';

const PORT = Number(process.env.MCP_PORT ?? 3002);
const HOST = process.env.MCP_HOST ?? '127.0.0.1';
// Where the tool handlers call back to. Defaults to the local control plane.
const API_URL = process.env.SHIPYARD_API_URL ?? 'http://127.0.0.1:3001';

const MAX_BODY = 4 * 1024 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Request body too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(undefined);
      try { resolve(JSON.parse(raw)); } catch { resolve(undefined); }
    });
    req.on('error', reject);
  });
}

function bearer(req) {
  const header = req.headers.authorization;
  return typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);

  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', tools: 'shipyard', transport: 'streamable-http' }));
    return;
  }

  if (url.pathname !== '/mcp') {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Use POST /mcp' } }));
    return;
  }

  // Discovery is local to this process, but any tool *call* needs a token to reach
  // the control API. Rejecting early with a clear code beats a 401 from deeper in.
  const token = bearer(req);
  if (req.method === 'POST' && !token) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'Authorization: Bearer <shipyard token> required' } }));
    return;
  }

  if (req.method !== 'POST') {
    // Stateless mode has no standalone SSE stream and nothing to delete.
    res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
    res.end(JSON.stringify({ error: { code: 'METHOD_NOT_ALLOWED', message: 'POST /mcp only' } }));
    return;
  }

  let body;
  try {
    body = await readJson(req);
  } catch (err) {
    res.writeHead(err.status ?? 400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'BAD_REQUEST', message: err.message } }));
    return;
  }

  // A fresh server + transport per request: stateless, and the token cannot leak
  // between callers because no state survives the response.
  const mcp = createShipyardMcpServer(createShipyardClient({ baseUrl: API_URL, token }));
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });

  res.on('close', () => { void transport.close(); void mcp.close(); });

  try {
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (err) {
    console.error('[mcp-http] request failed:', err?.message ?? err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'INTERNAL_ERROR', message: 'MCP request failed' } }));
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`ShipYard MCP server (streamable HTTP) on http://${HOST}:${PORT}/mcp`);
  console.log(`  tool calls proxy to ${API_URL}`);
});
