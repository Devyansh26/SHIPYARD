# ShipYard

A self-hosted deployment platform in the spirit of Railway and Render — except
nothing runs on our infrastructure. Connect a GitHub repo, lay your services out
on an infinite canvas, wire them together, and deploy into **the cloud and
database accounts you already own**, either from the web canvas or from any
**MCP-compatible AI agent**.

Revoke ShipYard and everything it created keeps running, because it was never
ours to hold.

---

## What it does

- **A canvas, not a form maze.** Services are nodes, dependencies are edges, and
  the layout persists per project.
- **Edges carry configuration.** Drag a database onto a service and its
  connection string becomes an environment variable. Drag a backend onto a
  frontend and the backend's live URL does the same.
- **Multi-cloud, decoupled integrations.**
  - `frontend` nodes deploy to **Vercel**, **Cloudflare Pages**, or **Microsoft Azure** (Static Web Apps / App Service).
  - `backend` nodes deploy to **Microsoft Azure** (App Service / Container Apps), **Render**, **Railway**, or a self-hosted **Docker** host you control via CMS/CDS.
  - `database` nodes reference a **Neon** (Postgres) or **MongoDB Atlas** store you already created — ShipYard never provisions or drops one.
- **Unified MCP Server.** `mcp_server/` exposes all deployment platforms,
  environment variables, service links, logs, and Azure subscription selection
  over the Model Context Protocol (`stdio`).
- **Secrets stay server-side.** Provider tokens, OAuth refresh tokens,
  connection strings, and env var values are AES-256-GCM encrypted at rest
  (`enc:v1:...`) and never returned to the browser or LLM context.

---

## Repository layout

A polyglot monorepo with no workspace tooling — each directory is installed and
run on its own.

| Directory | Role | Port / Transport | Runtime |
|---|---|---|---|
| `frontend/` | React SPA — landing page, project list, cloud providers, canvas editor | `5173` | React 19 + Vite + Tailwind v4 + `@xyflow/react` |
| `mern_backend/` | **Control API** — public REST backend + `src/integrations/` provider layer | `3001` | Node ESM (plain JS) + Express + `pg` |
| `mcp_server/` | **MCP Server** — unified AI agent interface over all deployment platforms | `stdio` | Node ESM + `@modelcontextprotocol/sdk` + `zod` |
| `container_management/` | **CMS** — enqueues container jobs onto Redis | `8000` | FastAPI, flat modules |
| `container_deploy/` | **CDS** — the worker that drives Docker | `8002` | FastAPI + asyncpg + redis-py |
| `docs/` | Design docs for the **target** system | — | design only |
| `schema.sql` | PostgreSQL DDL for the whole platform | — | PostgreSQL (Neon) |

> **`docs/` does not match the current implementation.** It describes MongoDB,
> Mongoose, and TypeScript; the reality is PostgreSQL with hand-written SQL in
> plain ESM JavaScript. Code is the source of truth. **[API.md](API.md)**
> documents what actually exists.

---

## Modular Cloud Integration Architecture

All cloud providers live inside `mern_backend/src/integrations/`, isolated from
SHIPYARD's core routes and deployment orchestration:

```text
mern_backend/src/integrations/
├── core/
│   ├── interfaces/   # Common ProviderAdapter contract (verify, ensureProject, deploy, status, logs, destroy, syncEnv, removeEnv)
│   ├── registry/     # Provider registration & service_type -> target resolution
│   └── shared/       # Shared HTTP client, error mapping, repo/slug helpers
├── providers/
│   ├── azure/        # Microsoft OAuth 2.0, ARM client, subscriptions, App Service, Container Apps, Static Web Apps
│   ├── vercel/       # Vercel REST adapter
│   ├── cloudflare/   # Cloudflare Pages adapter
│   ├── render/       # Render web service adapter
│   ├── railway/      # Railway GraphQL adapter
│   ├── container/    # Self-hosted CMS/Docker adapter
│   └── database/     # Neon & MongoDB Atlas credential descriptors
└── index.js
```

---

## Documentation

| Read this | For |
|---|---|
| **[API.md](API.md)** | Every endpoint, every external API, architecture flow, auth model, known gaps |
| **[mcp_server/README.md](mcp_server/README.md)** | MCP server setup, token minting, client config, and available tools |
| **[container_management/README.md](container_management/README.md)** | The CMS ↔ CDS integration contract |
| **[container_deploy/README.md](container_deploy/README.md)** | Worker internals |

---

## Running it

Processes are started independently. The **Control API** and **frontend** are
enough to work on everything except self-hosted container deploys.

### 1. Control API — `mern_backend/`

```bash
cd mern_backend
npm install
npm run dev          # node --watch src/server.js — watch is the DEFAULT
curl -i http://localhost:3001/api/v1/health   # {status:"ok"}
curl -i http://localhost:3001/api/v1/ready    # {status:"ready"} — runs SELECT 1
```

`.env` is **required** and validated by a Zod schema at boot — a missing or
malformed variable crashes immediately rather than failing later:
- `JWT_SECRET` must be ≥32 chars.
- `TOKEN_ENCRYPTION_KEY` is 64 hex chars (raw 32 bytes) or any string (SHA-256'd).
- Optional OAuth integrations:
  - **Microsoft Azure**: `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_REDIRECT_URI` (e.g. `http://localhost:3001/api/v1/integrations/azure/callback`), `AZURE_TENANT_ID` (defaults to `common`).
  - **Vercel**: `VERCEL_CLIENT_ID`, `VERCEL_CLIENT_SECRET`, `VERCEL_INTEGRATION_SLUG`, `VERCEL_REDIRECT_URI`.

### 2. Frontend — `frontend/`

```bash
cd frontend
npm install
npm run dev          # vite on :5173, proxies /api -> localhost:3001
npm run build        # tsc -b && vite build
npm run lint         # oxlint, NOT eslint
```

### 3. MCP Server — `mcp_server/`

```bash
cd mcp_server
npm install
npm test             # node --test tests/*.test.js
```

Sign in to SHIPYARD in the browser and mint a 30-day Bearer token via
`POST /api/v1/auth/mcp-token`, then configure `SHIPYARD_API_URL` and
`SHIPYARD_API_TOKEN` in your MCP client (see [mcp_server/README.md](mcp_server/README.md)).

### 4. CMS — `container_management/` (Python 3.12, flat imports)

```bash
cd container_management
python -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
.venv/bin/python -m uvicorn main:app --port 8000 --reload
.venv/bin/python -m pytest
```

`.env` is **required**: `INTERNAL_API_KEY` (≥16 chars) plus either `REDIS_URL`
or the Upstash REST pair.

### 5. CDS — `container_deploy/` (package imports, `pythonpath = .`)

```bash
cd container_deploy
python -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m uvicorn app.main:app --port 8002 --reload
.venv/bin/python -m pytest
```

`.env` is **optional** — every `Settings` field has a default, pointed at
`localhost` Redis/Postgres. Requires `docker` and `git` on `PATH`.

### Secrets that must line up

- Control API `CMS_INTERNAL_KEY` ↔ CMS `INTERNAL_API_KEY`
- Control API `INTERNAL_API_KEY` (defaults to `CMS_INTERNAL_KEY`) ↔ CMS `CONTROL_PLANE_KEY`

Control API ↔ CMS use the **`X-Internal-Key`** header; CDS's own REST endpoints
use **`X-API-Key`**. They are not interchangeable.

---

## Database

`schema.sql` is the committed DDL and is fully `IF NOT EXISTS`-guarded.
**There is no migration tool.** CDS applies it on first boot only when a
`deployments` table is absent; the Control API never applies it and assumes the
schema exists.

When adding a new `provider_type` (such as `'azure'`), update `schema.sql` and
apply the `ALTER TABLE provider_connections` `CHECK` constraint update to Neon
by hand.

---

## Testing

| Where | Command | Notes |
|---|---|---|
| `mern_backend/` | `node --test src/integrations/__tests__/integrations.test.js` | Integration registry, adapter contract, Azure OAuth/resource helpers (5 cases) |
| `mcp_server/` | `npm test` (`node --test tests/*.test.js`) | Client auth, mocked Control API & `InMemoryTransport` MCP protocol tests (2 cases) |
| `frontend/` | `npm run build && npm run lint` | `tsc -b` + `vite build` + `oxlint` |
| `container_management/` | `.venv/bin/python -m pytest` | FastAPI + queue unit tests |
| `container_deploy/` | `.venv/bin/python -m pytest` | Worker unit tests |

---

## A debugging note

**A stale server is the single most common false bug in this repo.** A stale
process answers `/health` perfectly well — probe a route your change actually
added: an existing route answers `401`/`403`/`501`, while a missing one answers
`404 No route`.

The Control API prints its deployment routing table on boot. If those
`deploy target` lines are missing from your terminal, restart it.
