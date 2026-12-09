// Tools for the harness: the read half of your MCP server, plus one proposal tool.
//
// The split is the whole safety model, so it is enforced here rather than asked
// for in a prompt:
//
//   READ     — proxied straight from `mcp_server`, so the agent and an external
//              MCP client see exactly the same tool definitions and results.
//   PROPOSE  — a single local tool the model uses instead of mutating anything.
//              It returns validated ops; a later node turns them into a
//              proposal the user approves.
//
// Every mutating tool the MCP server exposes (create_*, deploy_service,
// provision_cloudflare_resource, set_env_var, link_service, …) is deliberately
// dropped from the model's toolset. If it were present and the approval step
// were ever skipped, the agent could ship without consent.
import { tool } from '@langchain/core/tools';
import { MultiServerMCPClient } from '@langchain/mcp-adapters';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { env } from '../../config/env.js';
import { OP_KINDS, resolveServiceRef, serviceIdOf, serviceNameOf } from './ops.js';
import { agentLog } from './log.js';
import { since } from './log.js';

/**
 * The read-only surface. Listed positively rather than by regex on purpose: a
 * tool added to `mcp_server` next month is not silently handed to the model just
 * because its name happens to start with "list".
 */
export const READ_TOOLS = new Set([
  'list_projects',
  'get_project',
  'list_services',
  'get_service',
  'list_deployments',
  'get_deployment_status',
  'get_deployment_logs',
  'get_latest_commit',
  'list_env_vars',
  'list_service_links',
  'list_providers',
  'list_azure_subscriptions',
  'list_cloudflare_catalog',
  'check_cloudflare_capabilities',
  'discover_cloudflare_resources',
]);

/**
 * The MCP client prefixes every tool with the server key (`shipyard_list_projects`)
 * because a client may be connected to several servers. The allowlist is written in
 * the server's own vocabulary, so compare on the bare name — otherwise every tool
 * silently fails the check and the agent gets no read access at all.
 */
export function bareToolName(name) {
  return String(name).replace(/^shipyard_/, '');
}

/**
 * Pick the read-only tools out of a discovered tool list.
 *
 * Pure and exported so the allowlist can be tested without an MCP server: a
 * silent zero-match here looks exactly like "the agent misbehaved".
 */
export function selectReadTools(discovered) {
  const kept = [];
  const dropped = [];
  for (const t of discovered) {
    if (READ_TOOLS.has(bareToolName(t.name))) kept.push(t);
    else dropped.push(t.name);
  }
  return { kept, dropped };
}

const MCP_ENTRY = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../mcp_server/src/index.js');

/** A bearer the spawned MCP server uses to call back into this API as the user. */
function mintMcpToken(userId) {
  return jwt.sign({ uid: String(userId), scope: 'agent' }, env.JWT_SECRET, { expiresIn: '15m' });
}

/**
 * Build the model's toolset for one turn.
 *
 * Transport choice: `MCP_URL` (streamable HTTP) when configured, otherwise the
 * local stdio server is spawned with a short-lived token in its environment.
 * The stdio path exists so the harness works in development without deploying a
 * second transport; production should set MCP_URL, because spawning a node
 * process per turn does not belong on a request path.
 *
 * The client is stateless per tool call, so nothing here needs closing between
 * turns — `dispose` exists for the process handle to be released.
 */
export async function buildTools({ userId, projectId }) {
  const token = mintMcpToken(userId);
  const client = env.MCP_URL
    // The HTTP transport sees the caller's token, not a process-wide one, so a
    // shared MCP process cannot act as whoever started it.
    ? new MultiServerMCPClient({
      shipyard: {
        transport: 'http',
        url: env.MCP_URL,
        headers: { Authorization: `Bearer ${token}` },
      },
    })
    : new MultiServerMCPClient({
      shipyard: {
        transport: 'stdio',
        command: process.execPath,
        args: [MCP_ENTRY],
        env: {
          ...process.env,
          SHIPYARD_API_URL: `http://127.0.0.1:${env.PORT}`,
          SHIPYARD_API_TOKEN: token,
        },
        // A misbehaving server should be visible in this process's output, not
        // silently swallowed.
        stderr: 'pipe',
      },
    });

  let discovered = [];
  const started = Date.now();
  try {
    discovered = await client.listTools();
    agentLog.debug('mcp.discovered', { count: discovered.length, ms: since(started) });
  } catch (err) {
    // The harness degrades to "propose only" rather than answering 500: a user
    // can still get a plan, they just cannot have the current state read for them.
    agentLog.warn('mcp.unavailable', {
      transport: env.MCP_URL ? 'http' : 'stdio',
      target: env.MCP_URL ?? MCP_ENTRY,
      ms: since(started),
      error: String(err?.message ?? err).split('\n')[0].slice(0, 160),
    });
    if (env.MCP_URL) {
      console.error(
        '[agent] MCP_URL is set, so the harness expects a streamable-HTTP MCP server at that address.\n'
        + '        Start one with `npm run start:http` in mcp_server/, or unset MCP_URL to spawn it over stdio instead.',
      );
    } else {
      console.error(
        '[agent] the harness spawns mcp_server over stdio; check that mcp_server dependencies are installed (npm install).',
      );
    }
  }

  const readTools = discovered.filter((t) => READ_TOOLS.has(bareToolName(t.name)));
  const proposePlan = makeProposePlanTool();
  const detectCommands = makeDetectCommandsTool({ userId, projectId });
  const dropped = discovered.filter((t) => !READ_TOOLS.has(bareToolName(t.name))).map((t) => t.name);

  if (discovered.length > 0 && readTools.length === 0) {
    agentLog.warn('mcp.allowlist-empty', { discovered: discovered.length });
  }
  agentLog.info('tools.ready', {
    total: readTools.length + 2,
    read: readTools.length,
    withheld: dropped.length,
    degraded: readTools.length === 0,
  });
  agentLog.debug('tools.detail', { read: readTools.map((t) => t.name), withheld: dropped });

  return {
    // detect_commands is local rather than MCP: it is the canvas's own Detect
    // button, reached by HTTP so the agent and the UI share one implementation.
    tools: [...readTools, detectCommands, proposePlan],
    readToolNames: readTools.map((t) => t.name),
    droppedToolNames: dropped,
    dispose: async () => { await client.close?.(); },
    projectId,
  };
}

/**
 * Work out a service's install / build / start commands from its repository.
 *
 * The canvas already answers this question behind a Detect button. Without the
 * same tool the agent guesses `npm install`, and a repository that builds with
 * bun then fails in ERESOLVE long after everyone stopped looking.
 */
export function makeDetectCommandsTool({ userId, projectId }) {
  const token = mintMcpToken(userId);
  const base = `http://127.0.0.1:${env.PORT}`;
  const headers = { Authorization: `Bearer ${token}` };

  return tool(async ({ service, rootDirectory }) => {
    const listRes = await fetch(`${base}/api/v1/projects/${projectId}/services`, { headers });
    if (!listRes.ok) return JSON.stringify({ error: `could not list services (HTTP ${listRes.status})` });

    const services = (await listRes.json()).services ?? [];
    const target = resolveServiceRef(services, service);
    if (!target) {
      return JSON.stringify({
        error: `no service named or id’d “${service}”`,
        available: services.map((s) => `${serviceNameOf(s)} (${serviceIdOf(s)})`).join(', ') || 'none',
      });
    }

    const query = rootDirectory ? `?rootDirectory=${encodeURIComponent(rootDirectory)}` : '';
    const res = await fetch(
      `${base}/api/v1/projects/${projectId}/services/${serviceIdOf(target)}/detect${query}`,
      { headers },
    );
    const text = await res.text();
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try { message = JSON.parse(text)?.error?.message ?? message; } catch { /* keep the status */ }
      agentLog.warn('detect.failed', { service: serviceNameOf(target), status: res.status });
      return JSON.stringify({ error: message });
    }

    let detection = null;
    try { detection = JSON.parse(text).detection ?? null; } catch { /* fall through */ }
    if (!detection) return JSON.stringify({ error: 'detection returned no result' });

    agentLog.debug('detect.commands', {
      service: serviceNameOf(target),
      ecosystem: detection.ecosystem ?? null,
      confidence: detection.confidence ?? null,
    });

    // The detector reports `commands: { installCommand, buildCommand, … }`, while
    // update_service takes those fields flat. Flattening it here means the model
    // copies one object across instead of re-naming three keys, which is exactly
    // where a helpful answer turns into a wrong PATCH.
    const patch = {};
    for (const key of ['installCommand', 'buildCommand', 'startCommand']) {
      const value = detection.commands?.[key];
      if (value) patch[key] = value;
    }
    for (const key of ['outputDirectory', 'framework']) {
      const value = detection[key];
      if (value) patch[key] = value;
    }

    return JSON.stringify({ ...detection, suggestedPatch: patch });
  }, {
    name: 'detect_commands',
    description:
      'Work out the install, build and start commands for one service by reading its repository. '
      + 'Read-only: it writes nothing. Use it instead of guessing, because it reads the lockfile and '
      + 'framework config and so knows whether this repository wants bun, pnpm, yarn or npm. '
      + 'Pass rootDirectory to inspect a subdirectory of a monorepo.',
    schema: z.object({
      service: z.string().min(1).max(64).describe('Service name or id, from list_services.'),
      rootDirectory: z.string().max(255).optional()
        .describe('Subdirectory to inspect, e.g. apps/web. Defaults to the service\'s stored root directory.'),
    }),
  });
}

/**
 * The one mutating-looking tool the model gets.
 *
 * It writes nothing. It validates and echoes the ops back, and the graph lifts
 * them out of the tool result into state so the approval node can show them.
 */
export function makeProposePlanTool() {
  return tool(
    async ({ summary, ops }) => JSON.stringify({ summary, ops }),
    {
      name: 'propose_plan',
      description:
        'Propose a change to the canvas. This is the ONLY way to create nodes, wire edges, '
        + 'set environment variables or deploy. It does not apply anything: the user reviews the '
        + 'plan and approves it, and only then does it run. Call it once per turn with the complete plan.',
      schema: z.object({
        summary: z.string().min(1).max(600)
          .describe('One or two sentences, in the user\'s terms, describing what this plan does.'),
        ops: z.array(z.object({
          op: z.enum(OP_KINDS),
          // Described per-op rather than nested, so the model sees a small schema
          // while the executor still validates each op strictly.
        }).passthrough()).min(1).max(24)
          .describe(
            'The operations. Give the exact field names for each op:\n'
            + '- add_node {op, name, serviceType: "frontend"|"backend"|"database"|"resource", '
            + 'repository?, branch?, rootDirectory?, target? (provider id, e.g. vercel/render/cloudflare/azure), preset?}\n'
            + '- update_service {op, service: <name or id>, patch: {buildCommand?, startCommand?, rootDirectory?, branch?, deployTarget?, installCommand?, outputDirectory?, framework?}}\n'
            + '- set_env_var {op, service: <name or id>, key, value, sensitive?}\n'
            + '- deploy {op, service: <name or id>, branch?}\n'
            + '- add_edge {op, providerService: <the service that SUPPLIES the url or secret>, '
            + 'consumerService: <the service that RECEIVES it as an environment variable>, varName?} '
            + '— for "wire the frontend to the api", the api is the provider and the frontend is the consumer.\n'
            + 'Applied in dependency order (create, configure, deploy, then link), so a plan may deploy a '
            + 'provider before linking to it.',
          ),
      }),
    },
  );
}
