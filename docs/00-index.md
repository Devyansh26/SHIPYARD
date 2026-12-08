# ShipYard — Low-Level Design Documentation

> **Platform Summary:** ShipYard is a self-hosted developer deployment platform in the spirit of Railway and Render. Developers connect their GitHub repositories, lay their services out on an infinite canvas, and trigger deployments into **cloud and database accounts they already own** — ShipYard handles orchestration: build hand-off, containerisation on their own host, routing, secret injection, and log streaming. Cloud providers (Vercel, Cloudflare, Azure, Render, Railway, a self-hosted Docker host) plug in through one provider-adapter registry.

> [!WARNING]
> **These docs describe the target design; the code is the source of truth.**
> What actually runs today: PostgreSQL with hand-written SQL (not MongoDB /
> Mongoose), plain ESM JavaScript in the Control API (not TypeScript), React 19
> with Tailwind v4, and the Control API on **:3001** with CDS on **:8002**.
> [`API.md`](../API.md) documents the endpoints that exist, and each module's own
> README covers its internals — for Cloudflare (Pages deploys **and** the R2/D1/KV
> resource catalog) that is
> [`mern_backend/src/modules/cloudflare/README.md`](../mern_backend/src/modules/cloudflare/README.md).

---

## Tech Stack

| Layer | Technology | Notes |
|---|---|---|
| **Frontend** | React 19, Vite, TypeScript, Tailwind v4, `@xyflow/react` | SPA + canvas; talks only to the Control API |
| **Control API** | Node.js ESM (plain JS), Express, PostgreSQL (`pg`) | Auth, project/service CRUD, env vars, links, `src/integrations/` provider layer, `src/modules/cloudflare/` resource catalog · **:3001** |
| **Container Management Service** | FastAPI, Python | Wraps Docker SDK; build, run, stop, inspect containers · **:8000** |
| **Container Deployer Service** | FastAPI, Python, Redis worker | Redis consumer; pulls jobs, drives the deployment state machine · **:8002** |
| **MCP Server** | Node.js ESM, `@modelcontextprotocol/sdk` | Unified agent interface over every provider · `stdio` |
| **Database** | PostgreSQL | Primary store; `schema.sql` holds the DDL |
| **Queue / Cache** | Redis | Job queue (deployments), live log pub/sub channel |
| **Reverse Proxy** | Nginx | TLS termination, routes public traffic to Frontend + Control API only |

---

## Service Map

```
┌──────────────────────────────────────────────────────────┐
│                     PUBLIC INTERNET                       │
└──────────────────────┬───────────────────────────────────┘
                       │ HTTPS
              ┌────────▼────────┐
              │  Nginx / Proxy  │  (TLS termination)
              └──┬──────────┬───┘
                 │          │
      ┌──────────▼──┐   ┌───▼──────────────┐
      │  Frontend   │   │   Control API     │
      │ React+Vite  │   │ Node/Express/TS   │  :3000
      └─────────────┘   └───┬──────────┬───┘
                             │          │
                    ┌────────▼─┐  ┌─────▼──────┐
                    │ MongoDB  │  │   Redis     │
                    └──────────┘  └─────┬───────┘
                                        │ job queue
                         ┌──────────────▼──────────────┐
                         │  Container Deployer Service  │
                         │  FastAPI + Python worker     │  (internal)
                         └──────────────┬──────────────┘
                                        │ HTTP
                         ┌──────────────▼──────────────┐
                         │ Container Management Service │
                         │  FastAPI + Python            │  (internal)
                         └──────────────┬──────────────┘
                                        │
                                  Docker socket
```

| # | Service | Short Name | Port | Network |
|---|---|---|---|---|
| 1 | Control API | `control-api` | 3001 | Public (via Nginx) |
| 2 | Container Management Service | `cms` | 8000 | Private |
| 3 | Container Deployer Service | `cds` | 8002 | Private |
| 4 | Frontend | `frontend` | 5173 (dev) / 80 (prod) | Public (via Nginx) |
| 5 | MCP Server | `mcp_server` | `stdio` | Local process, Bearer token |

---

## LLD Document Directory

```
docs/
├── 00-index.md                          ← Master index, tech stack, service map & reading guide.
├── 01-architecture.md                   ← System architecture, data flow, ADRs, sequence & boundary diagrams.
├── 02-database-schema.md                ← MongoDB collections, Mongoose schemas (TS), indexes, FSM state machine.
├── 03-control-api.md                    ← Node/Express backend: auth, projects, services, deployments, providers, TDD.
├── 04-container-management-service.md   ← Internal FastAPI service (8001): Docker SDK engine, container sandbox, stats.
├── 05-container-deployer-service.md     ← Internal FastAPI worker (8002): Redis consumer, git build, deployment pipeline.
├── 06-command-detection.md              ← SHIPPED CODE, not design: reading a repo's root directory to fill in the install/build/start commands.
└── api-docs/                            ← Comprehensive REST API documentation by area
    ├── A-auth.md                        ← Auth & GitHub Integration (OAuth, session, tokens, repos, branches)
    ├── B-projects-and-services.md       ← Projects & Service Nodes CRUD and configuration
    ├── C-deployments.md                 ← Deployment Orchestration (start, cancel, rollback, logs, SSE stream)
    ├── D-E-internal-services.md         ← Internal Container Management (8001) & Deployer (8002) endpoints
    ├── F-env-vars.md                    ← Environment variables & secret handling (AES-256-GCM, masking)
    ├── G-domains-and-routes.md          ← Custom domains, DNS TXT verification, Traefik reverse proxy routes
    ├── H-I-connections-resources.md     ← Provider Connections (Vercel, Neon, Atlas, Homelab) & Project Resources
    └── K-webhooks-misc.md               ← Webhooks (GitHub HMAC, Vercel), health, ready, metrics, activity
```

| File | What it covers |
|---|---|
| [`00-index.md`](file:///Users/divy13ansh/Projects/SHIPYARD/docs/00-index.md) | Platform overview, tech stack, service map, and doc directory |
| [`01-architecture.md`](file:///Users/divy13ansh/Projects/SHIPYARD/docs/01-architecture.md) | C4-style responsibilities, data-flow, architecture decision records (ADRs), mermaid diagrams |
| [`02-database-schema.md`](file:///Users/divy13ansh/Projects/SHIPYARD/docs/02-database-schema.md) | Every MongoDB collection: TypeScript interface, Mongoose schema, indexes, relationships, FSM |
| [`03-control-api.md`](file:///Users/divy13ansh/Projects/SHIPYARD/docs/03-control-api.md) | All Express modules, routes, controllers, services, BullMQ outbox, provider adapters, TDD |
| [`04-container-management-service.md`](file:///Users/divy13ansh/Projects/SHIPYARD/docs/04-container-management-service.md) | FastAPI routes, DockerClient wrapper, resource sandboxing, secret redaction, stats, TDD |
| [`05-container-deployer-service.md`](file:///Users/divy13ansh/Projects/SHIPYARD/docs/05-container-deployer-service.md) | Redis worker consumer, deployment state machine, image builder, health convergence, TDD |
| [`06-command-detection.md`](06-command-detection.md) | **Describes code that actually ships**, unlike `01`–`05`: the *Confirm & detect commands* button, `GET …/detect`, the rule tables in `modules/detect/rules.js`, and how a detection maps onto each provider's form fields |
| [`api-docs/`](file:///Users/divy13ansh/Projects/SHIPYARD/docs/api-docs) | Complete endpoint specifications with schemas, examples, error codes, and side effects |

---

## How to Read These Docs

1. **Start with `01-architecture.md`** — understand the big picture before diving into individual services. The sequence diagram there is the single source of truth for the deployment happy path.

2. **Read `02-database-schema.md` next** — every service ultimately reads from or writes to these collections. Understanding the schema prevents confusion about field names and state transitions later.

3. **Then read per-service docs (`03` → `05`)** in order — Control API orchestrates, Container Deployer consumes, Container Management executes. Reading them in sequence mirrors the runtime call chain.

4. **Cross-cutting concerns** (`07-auth.md`, `08-secrets.md`, `09-provider-adapters.md`) can be read in any order after `01` and `02`.

5. **`10-api-contracts.md`** is a reference doc — keep it open as a tab while reading the per-service docs.

> [!NOTE]
> Code snippets in these docs are **illustrative** — they show the important signatures, types, and logic. Full implementations live in the source tree under `/packages/` (monorepo). Every snippet specifies which service it belongs to in a comment at the top.

> [!TIP]
> Each ADR (Architecture Decision Record) in `01-architecture.md` follows the format: **Decision → Why → Trade-off**. When you want to challenge or revisit a choice, that is the first place to look.
