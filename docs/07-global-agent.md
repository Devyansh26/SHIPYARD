# 07 — The Global Agent

> [!IMPORTANT]
> **Describes shipped code**, like `02` and `06` and unlike `01`/`03`/`04`/`05`.
> Covers `mern_backend/src/modules/agent/` and `frontend/src/pages/Agent.tsx`.
> If this file and the code disagree, the code wins.

---

## 1. Two agents, one harness

ShipYard now has two ways to talk to the deployment agent:

| | Canvas dock | Global agent |
|---|---|---|
| Where | `frontend/src/canvas/AgentDock.tsx`, a panel on the canvas | `frontend/src/pages/Agent.tsx`, the `/agent` page |
| Scope | one project, already open | all your projects, or none yet |
| Can create a project | no | **yes** |
| Thread's `project_id` | always set | starts `NULL`, bound later |

They are the **same LangGraph harness**, the same approval gate and the same op
executor. Exactly one thing differs, and everything else follows from it:

> `agent_threads.project_id` is nullable.

That is what lets a conversation open with *"ship github.com/me/shop"* — there
is no project to put it in yet, so the plan creates one.

The MCP server remains the third way in, for people who want to drive ShipYard
from Claude Code or Cursor. The global agent exists so that **not** integrating
MCP is a reasonable choice: the same operations are reachable from the app.

---

## 2. The request path

```
 /agent  (chat)                      POST /api/v1/agent/threads      { }        ← no projectId
    │                                                                            = global thread
    ├─ user types a message ───────► POST …/threads/:id/message      SSE stream
    │                                   │
    │                                   ├─ agent node   → Azure OpenAI (+ bound tools)
    │                                   ├─ tools node   → MCP read tools, detect_commands
    │                                   ├─ extractPlan  → validate + order the ops
    │                                   └─ review       → interrupt()  ══► event: interrupt
    │
    ├─ approval card shown, nothing applied
    │
    └─ Accept ─────────────────────► POST …/threads/:id/resume        SSE stream
                                        └─ apply node   → applyOps()  ← the ONLY mutating node
                                              │
                                              ├─ create_project → POST /api/v1/projects
                                              │      └─ onProjectCreated → bindThreadProject()
                                              └─ every later op targets that project
```

Two properties are load-bearing and both predate this work:

1. **Nothing mutates before `apply`.** `review` calls `interrupt()`, and
   LangGraph re-runs a node from its first line on resume — so `review` must
   stay side-effect free.
2. **The checkpointer is Postgres**, so a pending approval survives a restart.

---

## 3. Resolving "which project"

This is the whole of the change. `applyOps` resolves a target **per op**:

1. `op.project` — an id *or* a name, for acting on a project you name
2. the project a `create_project` op earlier in the same plan just made
3. the thread's own `project_id`

### The pre-flight

Before the first write, `applyOps` walks the ordered ops and checks that each
one resolves a project. If any does not, **the whole plan is rejected and
nothing is applied**:

```js
[
  { op: 'preflight', ok: false, code: 'PROJECT_NOT_RESOLVED',
    detail: 'op 1 (add_node): no project in scope — either put a create_project op first, …' },
  { op: 'add_node', ok: false, skipped: true,
    detail: 'not attempted: the plan does not say which project to act on' },
]
```

Why a pre-flight rather than failing on the op that breaks: discovering on op 4
that there is no project would leave three ops applied and a plan the user
cannot re-approve. A plan is approved as a unit, so it has to fail as one.

The message names what *does* exist (`available: shop (prj_…), blog (prj_…)`),
because `no project named "x"` gives the model nothing to correct with — it
retries the same guess.

### Ordering

`orderOps` ranks `create_project` at **-1**, ahead of `add_node` at 0.
Everything else in a plan needs the project to exist first.

```
create_project(-1) → add_node(0) → update_service(1) → set_env_var(2)
  → deploy-as-provider(3) → add_edge(4) → deploy-as-consumer(5)
```

The split deploy rank is older than this work and still right: a provider must
be live *before* an edge reads its URL, while a consumer needs the variable
*before* it builds (a Vite frontend bakes `VITE_API_URL` into the bundle).

### Binding the thread

When `create_project` succeeds, `onProjectCreated` fires and
`bindThreadProject(threadId, projectId)` fills in the row:

```sql
UPDATE agent_threads SET project_id = $2
 WHERE thread_id = $1 AND project_id IS NULL
```

`AND project_id IS NULL` is the safety of it: the call can only ever fill a
blank, never move a thread from one project to another. It is also best-effort
— the project exists either way, and failing an apply over a bookkeeping
`UPDATE` would be worse than an unbound thread.

The `apply` node *also* returns `{ projectId }` into graph state, so later ops
in the same plan and every later turn target it without re-reading the row.

> **`resumeTurn` must forward `onProjectCreated`.** The `apply` node only runs
> on a resume, so that is the turn in which `create_project` actually executes.
> Dropping the callback there leaves a global thread unbound from the project it
> just made.

---

## 4. The op set

Six ops. The five that existed are unchanged except for the optional `project`
field; `create_project` is new.

| Op | Fields | Endpoint it replays |
|---|---|---|
| `create_project` | `name`, `githubUrl` | `POST /api/v1/projects` |
| `add_node` | `name`, `serviceType`, `target?`, `repository?`, … | `POST …/services` |
| `update_service` | `service`, `patch{…}` | `PATCH …/services/:id` |
| `set_env_var` | `service`, `key`, `value`, `sensitive?` | `POST …/env` |
| `add_edge` | `providerService`, `consumerService`, `varName?` | `POST …/links` |
| `deploy` | `service`, `branch?` | `POST …/deployments` |

Every op except `create_project` also takes `project` (name or id).

**`githubUrl` accepts what a user types.** `projects.github_url` is NOT NULL and
the route validates `.url()`, so `normalizeGithubUrl` expands `me/shop` →
`https://github.com/me/shop`, and handles `git@github.com:a/b.git` and a
trailing `.git`.

**Nothing destructive.** There is no `delete_service`, no `delete_project`, no
`cancel_deployment`. An approved-by-mistake plan cannot destroy a project — and
`ON DELETE CASCADE` means it would take the deployment history with it.

---

## 5. Why the model cannot deploy on its own

The safety model is enforced in code, not asked for in the prompt. Of the **25
tools** the MCP server exposes, the harness binds **15** — the read half — plus
two local ones:

```
bound:    list_projects, get_project, list_services, get_service,
          list_deployments, get_deployment_status, get_deployment_logs,
          get_latest_commit, list_env_vars, list_service_links,
          list_providers, list_azure_subscriptions, list_cloudflare_catalog,
          check_cloudflare_capabilities, discover_cloudflare_resources
          + detect_commands (local)   + propose_plan (local, writes nothing)

withheld: create_project, create_service, update_service, deploy_service,
          cancel_deployment, set_env_var, link_service,
          provision_cloudflare_resource, import_cloudflare_resource,
          select_azure_subscription
```

Note that MCP's own `create_project` is withheld. The agent gets the
**op**, which goes through approval — not the tool, which would not.

`READ_TOOLS` in `tools.js` is a positive allowlist, not a `/^list_/` regex, so a
tool added to `mcp_server` next month is not silently handed to the model
because of its name. `selectReadTools` is pure and tested: a zero-match there
looks exactly like "the agent misbehaved", and the harness logs
`mcp.allowlist-empty` when it happens.

With no MCP server reachable the harness **degrades rather than 500s**: the
model keeps `propose_plan` and `detect_commands`, and the prompt switches to its
`blind` variant which forbids inventing service names. That branch exists
because of a real failure — an agent that could not see the canvas proposed an
edge to a service called "api" that had never existed.

---

## 6. HTTP surface

All session-authenticated (or an MCP bearer). `501 AGENT_NOT_CONFIGURED` when
Azure OpenAI is unset — everything else on ShipYard keeps working.

| Method | Path | Notes |
|---|---|---|
| `POST` | `/api/v1/agent/threads` | `{projectId?}`. **Omit it for a global thread.** Verifies ownership when given. |
| `GET` | `/api/v1/agent/threads` | `?projectId=` to narrow. Returns `projectName` for the sidebar badge. |
| `GET` | `/api/v1/agent/threads/:id/messages` | The transcript. **Not** gated on `requireAgent`. |
| `DELETE` | `/api/v1/agent/threads/:id` | Removes the row; LangGraph checkpoints are left alone. |
| `POST` | `/api/v1/agent/threads/:id/message` | SSE. One message in, one turn out. |
| `POST` | `/api/v1/agent/threads/:id/resume` | SSE. `{approved, note?}`. **This is where a plan applies.** |

### History comes from the checkpointer

`agent_threads` deliberately stores **no messages** — conversation state is
LangGraph's, and a second copy would be a second source of truth. So
`GET …/messages` calls `getThreadState()`, which reads the checkpoint:

- system messages are **dropped**, the same filter `stream.js` applies to the
  live stream. The graph writes operator instructions as system messages
  ("Summarise this for the user in one short paragraph") and showing them reads
  as if the model had said them.
- AI messages carrying only tool calls are dropped — no text to show.
- `pending` carries the interrupt off `snapshot.tasks[].interrupts`, so
  reopening a thread left mid-approval shows the card again instead of a
  conversation that dead-ends on a proposal.

### SSE vocabulary (unchanged)

```
meta {threadId, projectId}   token {text}   node {name}   tool {name,status}
interrupt {summary, lines, ops, needsAttention}   done {ok}   error {code,message}
```

`projectId` on `meta` is **nullable** now. `EventSource` cannot POST or be
aborted, which is why `lib/agentStream.ts` reads the body itself.

---

## 7. The database change

```sql
ALTER TABLE agent_threads ALTER COLUMN project_id DROP NOT NULL;
```

There is no migration tool in this repo, and `schema.sql` is `IF NOT EXISTS`
guarded — re-running it does nothing to a table that already exists. So this
statement lives in **two** places, as the Railway migration precedent does:

- `schema.sql` §13, for a fresh database
- `AGENT_THREADS_DDL` in `modules/agent/repository.js`, run by `ensureTable()`
  on first agent use, so an existing database heals itself

`DROP NOT NULL` is a no-op on an already-nullable column, which is what makes
it safe to run on every process start. Without it, every global thread fails
with `23502 null value in column "project_id"`.

`ON DELETE CASCADE` still applies once a thread is bound, so deleting a project
takes its agent threads with it.

---

## 8. The frontend

`frontend/src/pages/Agent.tsx` — a full-height chat page, not a dock.

- **Sidebar**: threads newest-first, each with its project name (or *No
  project*) and a relative timestamp. New chat, and per-row delete.
- **Lazy threads**: "New chat" only clears state. The row is created on the
  first message, so an open page with no question leaves nothing behind.
- **Enter sends, Shift+Enter is a newline** — which is why the composer is a
  `textarea`.
- **Stop** aborts the fetch mid-turn; the server treats a closed connection as
  "stop streaming", not as an error.
- **The approval card** is rendered from the server's own `lines`, so the UI
  cannot describe a plan differently from what would run.
- Once a thread is bound, the top bar shows a link to its canvas.

Two React traps, both already commented in the source and both real:

- the streamed answer is held in a **ref** as well as state. Folding the draft
  into the transcript from inside `setDraft`'s updater called `setTurns` during
  an update, and React invokes updaters twice to surface impurity — so every
  reply appeared twice.
- switching threads or unmounting **aborts** the in-flight controller, or the
  browser keeps streaming into a page nobody is looking at.

---

## 9. Configuration

```bash
# mern_backend/.env
AZURE_OPENAI_ENDPOINT=https://<resource>.services.ai.azure.com/openai/v1
AZURE_OPENAI_DEPLOYMENT=<your-deployment-name>
AZURE_OPENAI_API_KEY=<resource key>
MCP_URL=http://127.0.0.1:3002/mcp
```

Then, in a second terminal:

```bash
cd mcp_server && npm run start:http     # 127.0.0.1:3002
```

**Two endpoint shapes, detected by `endpointShape()` in `graph.js`.** Getting it
wrong fails as `404 Resource not found`, not as a config error:

| Endpoint | Client | Deployment travels as | `api-version` |
|---|---|---|---|
| `…/openai/v1` | `ChatOpenAI` with `baseURL` | `model` in the body | not sent |
| `…openai.azure.com` | `AzureChatOpenAI` | a URL path segment | required |

Feeding a `/openai/v1` URL to the classic client produces
`/openai/v1/openai/deployments/…`, which Azure 404s.

`AZURE_OPENAI_AD_TOKEN` is accepted but is a **static** token — it expires in
about an hour and is not refreshed. Prefer the key. (Wiring
`@azure/identity`'s `getBearerTokenProvider` would fix that; it is not done.)

Leave `MCP_URL` unset and the harness spawns `mcp_server` over stdio with a
short-lived per-user token. Correct for development, but it starts a node
process per turn, which does not belong on a request path in production.

---

## 10. Testing

```bash
cd mern_backend && npm test        # 121 cases, no network and no model
```

`src/modules/agent/__tests__/global.test.js` (13 cases) covers this work:

| Area | What it pins |
|---|---|
| `normalizeGithubUrl` | `me/shop`, SSH, `.git`, already-a-URL |
| ordering | `create_project` sorts ahead of `add_node` and `deploy` |
| validation / describe | the op parses, and its approval line reads correctly |
| pre-flight | a plan with no project **writes nothing** (asserted on the recorded calls) |
| pre-flight | an unknown project name is caught before any write, and names what exists |
| create flow | `create_project` + `add_node` applies the node to the **new** project, fires the binding callback, and no URL contains a literal `null` |
| named project | an op resolves an existing project by name |
| no regression | a canvas thread with no `project` on any op still works, **and does not fetch the project list** |
| prompt | the global prompt teaches `create_project`; the scoped one still names its project; both keep the approval rule |

Everything is stubbed at `fetch`, so the executor is tested without a model, an
MCP server or a database.

### Verified live, once, against Neon

The DDL change and the new routes were exercised against the real database with
a throwaway script (not committed):

```
PASS  agent_threads.project_id is nullable          is_nullable=YES
PASS  POST /agent/threads with no projectId          201 {projectId: null}
PASS  GET …/messages on a fresh thread               200 {messages: [], pending: null}
PASS  the thread is listed with projectName: null
PASS  bindThreadProject fills in the blank
PASS  bindThreadProject refuses to re-point a bound thread
PASS  a different user gets 401, never the transcript
PASS  DELETE …/threads/:id
```

An actual model turn is **not** covered by either: it needs a live Azure key.

---

## 11. A debugging note

The usual one applies doubly here. `npm run dev` watches, so a saved file
reloads — but if the routing table is missing from the boot log, or a route you
just added answers `404 No route` instead of `401`, the process predates your
change. Probe a route the change added:

```bash
curl -s -o /dev/null -w '%{http_code}\n' localhost:3001/api/v1/agent/threads/x/messages   # 401 = mounted
curl -s -o /dev/null -w '%{http_code}\n' localhost:3001/api/v1/agent/threads/x/nope       # 404 = correct
```

Agent-specific failures and where they come from:

| Symptom | Cause |
|---|---|
| `501 AGENT_NOT_CONFIGURED` | the three `AZURE_OPENAI_*` vars are not all set |
| the agent answers but never reads anything | MCP unreachable — look for `mcp.unavailable` in the log; the prompt is in `blind` mode |
| `404 Resource not found` from Azure | endpoint shape vs client mismatch — see §9 |
| `23502 null value in column "project_id"` | the `ALTER` in §7 has not run |
| a plan is rejected with `PROJECT_NOT_RESOLVED` | working as designed: the plan named no project and created none |
