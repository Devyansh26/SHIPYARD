# ShipYard — Documentation Index

> **Platform summary:** ShipYard is a self-hosted deployment platform. You connect
> a GitHub repository, lay your services out on an infinite canvas, wire them
> together, and deploy into **cloud and database accounts you already own**.
> Providers (Vercel, Cloudflare, Azure, Render, Railway, and a self-hosted Docker
> host) plug in through one adapter registry, and every canvas edge becomes an
> environment variable at deploy time.
>
> The product and engineering narrative lives in **[the README](../README.md)**.
> This index is the map of the documents themselves.

---

## What is current, and what is not

Two generations of documentation sit in this folder, and they disagree in places.
The difference is worth knowing before you read either.

| Generation | Files | State |
|---|---|---|
| **Current** | `README.md` (root), `API.md`, `00-index.md` (this file), `02-database-schema.md`, `06-command-detection.md`, `07-global-agent.md`, `runbook.md`, per-module READMEs | Describes the code as it runs today |
| **Design target** | `01-architecture.md`, `03-control-api.md`, `04-container-management-service.md`, `05-container-deployer-service.md`, `api-docs/` | An earlier plan: MongoDB, Mongoose, TypeScript, a `packages/` monorepo |

The design-target documents are kept because the reasoning still holds — the
boundaries, the state machine and the internal contracts are the same ones the
code implements. What changed is the storage and the language:

| Design target says | Reality |
|---|---|
| MongoDB with Mongoose models | PostgreSQL with hand-written SQL (`schema.sql`) |
| TypeScript in the Control API | plain ESM JavaScript |
| `packages/` workspace monorepo | five independent directories, no workspace tooling |
| Control API on `:3000` | Control API on `:3001` |
| CMS on `:8001` | CMS on `:8000` |

Where they conflict, **[API.md](../API.md)** and the source tree win.

---

## Tech stack

| Layer | Technology | Notes |
|---|---|---|
| Frontend | React 19, Vite, TypeScript, Tailwind v4, `@xyflow/react` | SPA, canvas, 3D topology view |
| Control API | Node.js ESM (plain JS), Express, `pg` | Auth, topology, env vars, links, deployments, provider adapters, Cloudflare catalog · **:3001** |
| MCP server | Node.js ESM, `@modelcontextprotocol/sdk`, `zod` | 25 tools over `stdio` |
| Container Management | FastAPI, Python 3.12 | Docker build, run, inspect, log capture · **:8000** |
| Container Deployer | FastAPI, Python, Redis worker | Consumes the deploy queue, drives the state machine · **:8002** |
| Database | PostgreSQL | System of record; [`schema.sql`](../schema.sql) is the DDL |
| Queue and logs | Redis | Container deploy jobs, live log channel |
| Reverse proxy | Nginx | TLS termination; routes public traffic to frontend and Control API only |

---

## Service map

```mermaid
flowchart LR
    subgraph PUB["Public internet"]
        BR["Browser"]
        AG["AI agent<br/>MCP stdio"]
    end

    subgraph EDGE["Edge"]
        NGX["Nginx<br/>TLS"]
    end

    subgraph APP["Application"]
        WEB["Frontend<br/>:5173 dev / :80 prod"]
        API["Control API<br/>:3001"]
        MCP["MCP server<br/>stdio"]
    end

    subgraph DATA["State"]
        PG[("PostgreSQL")]
        RD[("Redis")]
    end

    subgraph INT["Internal"]
        CMS["CMS<br/>:8000"]
        CDS["CDS<br/>:8002"]
    end

    subgraph EXT["User-owned providers"]
        VCL["Vercel"]
        CFR["Cloudflare"]
        AZR["Azure"]
        RND["Render"]
        RLY["Railway"]
    end

    BR --> NGX
    NGX --> WEB
    NGX --> API
    AG --> MCP --> API
    API --> PG
    API --> RD
    API --> CMS
    RD --> CDS
    CDS --> CMS
    CMS -->|Docker socket| HOST["Container host"]
    API --> VCL
    API --> CFR
    API --> AZR
    API --> RND
    API --> RLY

    classDef pub fill:#DBEAFE,stroke:#2563EB,stroke-width:2px,color:#1E3A8A
    classDef edge fill:#E7E5E4,stroke:#57534C,stroke-width:2px,color:#292524
    classDef app fill:#F5D5D0,stroke:#6D0E00,stroke-width:2px,color:#4A0D00
    classDef data fill:#DCFCE7,stroke:#15803D,stroke-width:2px,color:#14532D
    classDef ext fill:#EDE9FE,stroke:#6D28D9,stroke-width:2px,color:#3B1470
    class BR,AG pub
    class NGX edge
    class WEB,API,MCP app
    class PG,RD data
    class CMS,CDS,HOST,VCL,CFR,AZR,RND,RLY ext
```

| # | Service | Directory | Port | Reachable from |
|---|---|---|---|---|
| 1 | Control API | `mern_backend/` | 3001 | Public, via the proxy |
| 2 | Frontend | `frontend/` | 5173 dev, 80 prod | Public, via the proxy |
| 3 | MCP server | `mcp_server/` | `stdio` | The local agent process only |
| 4 | Container Management | `container_management/` | 8000 | Control API only |
| 5 | Container Deployer | `container_deploy/` | 8002 | Redis (jobs), CMS (Docker) |

Only the proxy is exposed in production. The database, the queue, the two
container services and the Docker socket stay on the private network.

---

## Documentation directory

```
docs/
├── 00-index.md                          ← this file: current stack, service map, reading guide
├── 01-architecture.md                   ← design target: C4 responsibilities, data flow, ADRs
├── 02-database-schema.md                ← current: PostgreSQL tables, constraints, state machines
├── 03-control-api.md                    ← design target: Express modules, routes, services
├── 04-container-management-service.md   ← design target: Docker SDK engine, sandboxing, stats
├── 05-container-deployer-service.md     ← design target: Redis consumer, deploy state machine
├── 06-command-detection.md              ← current: detecting install/build/start commands from a repo
├── 07-global-agent.md                   ← current: the /agent chat, create_project, and the approval gate
├── runbook.md                           ← current: what to check when something misbehaves
├── reference_raw.md                     ← research notes, not maintained
├── hld_and_schema_excali.png            ← sketched high-level design (image)
└── api-docs/                            ← design target: endpoint specs by area
    ├── A-auth.md                        ← OAuth, session, tokens, repositories, branches
    ├── B-projects-and-services.md       ← projects, services, node configuration
    ├── C-deployments.md                 ← start, cancel, rollback, logs, status
    ├── D-E-internal-services.md         ← CMS and CDS endpoints
    ├── F-env-vars.md                    ← variables, encryption, masking
    ├── G-domains-and-routes.md          ← domains, DNS verification, ingress routes
    ├── H-I-connections-resources.md     ← provider connections and project resources
    └── K-webhooks-misc.md               ← webhooks, health, ready, events
```

| Document | Covers |
|---|---|
| [README](../README.md) | Product and engineering narrative: the loop, providers, edges, pipelines, threat model |
| [API.md](../API.md) | Every endpoint that exists today, external APIs consumed, auth model, known gaps |
| [02-database-schema.md](02-database-schema.md) | Every table, generated from `schema.sql`, with constraints and state machines |
| [06-command-detection.md](06-command-detection.md) | The *Confirm & detect commands* button: `GET …/detect`, the rule tables, and how a detection maps onto each provider's form fields |
| [07-global-agent.md](07-global-agent.md) | The global agent at `/agent`: nullable thread projects, the `create_project` op, the pre-flight that stops a half-applied plan, and why the model cannot deploy on its own |
| [runbook.md](runbook.md) | Symptoms and checks: stale processes, unapplied DDL, secret mismatches |
| [01-architecture.md](01-architecture.md) | Design target: service responsibilities, data flow, architecture decision records |
| [03-control-api.md](03-control-api.md) | Design target: Control API internals and module layout |
| [04-container-management-service.md](04-container-management-service.md) | Design target: CMS internals |
| [05-container-deployer-service.md](05-container-deployer-service.md) | Design target: CDS internals and the deploy state machine |
| [api-docs/](api-docs) | Design target: per-area endpoint specifications |
| [mcp_server/README.md](../mcp_server/README.md) | MCP setup, token minting, client configuration, tool list |
| [cloudflare README](../mern_backend/src/modules/cloudflare/README.md) | Pages deploys and the resource catalog |
| [container_management/README.md](../container_management/README.md) | The CMS ↔ CDS integration contract |
| [container_deploy/README.md](../container_deploy/README.md) | Worker internals |

---

## Reading order

1. **README, Part I** — what the product is and how the loop works. Half an hour,
   no code.
2. **README, Part II** — architecture, data model, pipelines, security. This is
   the piece that replaces `01-architecture.md` for current behaviour.
3. **`02-database-schema.md`** — the tables everything else reads from. Read it
   before any per-service document; most confusion about field names dies here.
4. **`API.md`** — the endpoint surface, grouped by domain, with the auth model
   and an honest list of known gaps.
5. **Per-service documents** — `03`, `04`, `05` in that order; they mirror the
   runtime call chain (Control API orchestrates, CDS consumes, CMS executes).
6. **`runbook.md`** — keep it open when something breaks rather than reading it
   front to back.

> [!NOTE]
> Code snippets in the design-target documents are illustrative — they show
> signatures and shape, not the shipped implementation. Every snippet names the
> service it belongs to. For the current implementation, read the source; every
> non-obvious decision in this codebase is explained in a comment next to it.

> [!TIP]
> Each architecture decision record in `01-architecture.md` follows **Decision →
> Why → Trade-off**. The trade-offs are still accurate even where the
> implementation moved, which is why the file is kept.

---

## Where the truth lives

There is no build step that could make documentation drift silently, so the rule
is explicit:

| Question | Authoritative answer |
|---|---|
| What does the database look like? | [`schema.sql`](../schema.sql) |
| What endpoints exist? | [`API.md`](../API.md) and `mern_backend/src/modules/*/routes.js` |
| What providers can a service use? | `mern_backend/src/integrations/index.js` (the registry) |
| What does an agent see? | `mcp_server/src/tools/*.js` |
| Why does this code look like this? | The comment above it |
