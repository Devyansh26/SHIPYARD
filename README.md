# ShipYard — Lay it out. Wire it up. Ship it.

**A self-hosted deployment platform where the infrastructure is drawn, not typed — and every environment variable is a line on the chart.**

ShipYard is a canvas for shipping software into cloud accounts you already own. You connect a GitHub repository, place your services as nodes on an infinite canvas, drag an edge from a database to a service to hand it its connection string, and deploy. The application, the container, the bucket and the DNS record are all created in accounts you control — Vercel, Cloudflare, Azure, Render, Railway, Neon, Atlas, or a Docker host of your own. Revoke ShipYard and the fleet keeps serving, because it was never ours to hold.

The first half of this document describes the product and what it is like to use. The second half documents the engineering: architecture, data model, deployment pipelines, the provider layer, the agent interface, and how secrets are handled.

**Contents**

**Product:** [The Problem](#1-the-problem) · [What ShipYard Is](#2-what-shipyard-is) · [The Deployment Loop](#3-the-shipyard-deployment-loop) · [A Developer's Journey](#4-a-developers-journey) · [Product Experience](#5-the-product-experience) · [Services and Providers](#6-services-and-providers) · [Edges as Configuration](#7-edges-as-configuration) · [The Agent Interface](#8-the-agent-interface) · [Why ShipYard](#9-why-shipyard)

**Engineering:** [Overview](#10-technical-overview) · [High-Level Design](#11-high-level-design) · [Topology](#12-runtime-and-deployment-topology) · [Data](#13-data-architecture) · [Deploy Pipeline](#14-the-deployment-pipeline) · [Links and Secrets](#15-links-and-secret-injection) · [Agent and API Contracts](#16-agent-and-api-contracts) · [Reliability](#17-reliability-and-idempotency) · [Security](#18-security-and-privacy) · [Operations](#19-operations-and-observability) · [Repository](#20-repository-and-documentation) · [Tradeoffs](#21-design-tradeoffs-and-future-direction)

---

## At a Glance

| Dimension | ShipYard |
|---|---|
| Audience | Developers who want a PaaS workflow without a PaaS owning their infrastructure |
| Interface | Infinite canvas (2D and 3D), plus a command palette, plus an MCP server for AI agents |
| Service types | `frontend`, `backend`, `database` (reference only) and `resource` (18 Cloudflare services) |
| Providers | Vercel, Cloudflare Pages, Azure, Render, Railway, and a self-hosted Docker host via CMS/CDS |
| Databases | Neon, MongoDB Atlas, Supabase, and any store whose connection string you already have |
| Handover mechanism | Typed canvas edges that write environment variables at deploy time |
| Secrets | AES-256-GCM at rest (`enc:v1:…`), never returned to the browser or to an LLM |
| Agent surface | 25 MCP tools over `stdio`, bearer-token authenticated |
| Stack | React 19 + Vite, Node ESM + Express, PostgreSQL, Redis, FastAPI workers |

---

# Part I — The Product

## 1. The Problem

Hosting a small application has become a choice between two disappointments.

The managed platforms are genuinely pleasant. You connect a repository, they build it, they give you a URL, and you never think about a server. The price is that the platform holds everything: the project, the environment variables, the bucket, the domain, the account relationship. Leaving is not a migration you perform, it is a reconstruction you owe. The credentials live in someone else's vault, the names were chosen by someone else's naming rules, and when the invoice changes or the product pivots, the work of unwinding it falls on you.

The infrastructure path is the honest opposite. Everything is yours: the account, the resource, the bill, the blame. It is also a wall of consoles. A single web application becomes five browser tabs — a Vercel project, a Neon database, a bucket, a DNS record, an email service — plus a `.env` file that has to be kept in sync with all of them by hand. Every connection between two services is a string copied from one console and pasted into another, and nothing records that the paste happened. Rename a database, and you find out in production.

Three gaps remain. **The relationship between services is invisible** — an environment variable is the only artifact of a dependency, and it carries no memory of where its value came from. **Configuration is unverifiable** — nothing checks that the variable your frontend reads is the variable your backend publishes. **The work is not addressable by an agent** — an assistant can write the code, but it cannot lay out the deployment, wire the database, or read the build log, because none of that is exposed as anything but a web form.

ShipYard is built on a different premise: the deployment topology is the artifact. Draw the services and their relationships once, in your own accounts, and let the platform enforce the configuration that the drawing implies.

---

## 2. What ShipYard Is

ShipYard is a deployment control plane with a canvas for a UI and an MCP server for a second interface. The canvas is the map; the control API is the engine that turns the map into provider API calls; the MCP server exposes the same engine to any AI agent that can speak the Model Context Protocol.

The product is built around four commitments:

- **Ownership over convenience.** ShipYard creates resources in accounts you authorize and holds no infrastructure of its own beyond the control plane. Revoking it leaves everything running.
- **Topology over forms.** Services are nodes, dependencies are edges, and the edge is the mechanism — not a diagram of a mechanism. Dragging an edge writes the environment variable.
- **One source of truth per fact.** A provider is authoritative about its own deployment status; ShipYard's database is a cache with a schema. A link is written in three places at once, never in two stores that can disagree.
- **Agent parity.** Anything the canvas can do, the MCP server can do, because both call the same control API with the same bearer token and the same permission checks.

ShipYard does not replace Vercel, Cloudflare, Azure, Render, Railway, or your Docker host. It is the layer that decides what to create in them, in what order, with which variables, and then records that it happened.

---

## 3. The ShipYard Deployment Loop

Every project follows the same four-stage loop. It is short enough to do in one sitting and complete enough that the result is a running URL you actually own.

```mermaid
flowchart TD
    subgraph MODEL["1. Model"]
        A["Connect a GitHub repository"] --> B["Place service nodes on the canvas"]
        B --> C["Choose a provider per node"]
    end

    subgraph WIRE["2. Wire"]
        C --> D["Drag an edge: database to service"]
        C --> E["Drag an edge: backend to frontend"]
        D --> F["Connection string becomes an env var"]
        E --> G["Live backend URL becomes an env var"]
    end

    subgraph SHIP["3. Ship"]
        F --> H["Deploy the service"]
        G --> H
        H --> I["ShipYard ensures the provider project"]
        I --> J["Injects env vars, starts the build"]
        J --> K["Status is synced from the provider"]
    end

    subgraph LIVE["4. Live"]
        K --> L{"Healthy?"}
        L -- "Yes" --> M["URL recorded, dependents refreshed"]
        L -- "No" --> N["Logs, events, retry with a new commit"]
        M --> O["Edges re-resolve downstream"]
        N --> H
    end

    classDef model fill:#DBEAFE,stroke:#2563EB,stroke-width:2px,color:#1E3A8A
    classDef wire fill:#FCE7F3,stroke:#BE185D,stroke-width:2px,color:#831843
    classDef ship fill:#FEF3C7,stroke:#B45309,stroke-width:2px,color:#78350F
    classDef live fill:#DCFCE7,stroke:#15803D,stroke-width:2px,color:#14532D
    class A,B,C model
    class D,E,F,G wire
    class H,I,J,K ship
    class L,M,N,O live
```

**Model.** A project starts from a repository. Services are placed as nodes and each node is given a type — `frontend`, `backend`, `database` — and a target, which is the provider account that will actually hold it. A node is a declaration, not yet a deployment.

**Wire.** Edges are typed by what they carry. A database node has a connection string; a deployed backend has a URL. Dragging either onto a service writes an environment variable on the consumer, records the link in the consumer's service config, and renders the dependency on the canvas. The user never copies a connection string.

**Ship.** Deploying resolves the target from the node's own configuration, ensures the provider-side project exists using the credential the user connected, assembles the environment from the environment variable table, and starts the build. Provider tokens, refresh tokens, connection strings and secret values are decrypted server-side at the moment of use and never travel to the browser.

**Live.** Status is not guessed: ShipYard reads it from the provider. Terminal states are `healthy`, `failed`, `cancelled` and `rolled_back`. When a deployment becomes healthy, its URL is recorded and every link that depends on that service is refreshed, so a frontend picks up a backend's new address without a redeploy.

## 4. A Developer's Journey

The first session is deliberately short. Sign in with GitHub, create a project from a repository, and the canvas opens empty with a service palette and a command palette one keystroke away. Place a frontend node, choose Vercel or Cloudflare Pages, and ShipYard tells you before you deploy whether that account is connected yet. Place a database node, attach the Neon connection string you already created, draw the edge to your frontend, and watch a `DATABASE_URL`-style variable appear in the environment table.

The journey is designed to leave a real artifact in every session: a node on the canvas, an edge with a name, an environment variable with a provenance, and a deployment with a URL and a log. Nothing in the flow is a placeholder — a project created in a session is a project that can ship.

---

## 5. The Product Experience

The interface is built around two ideas. The canvas is where topology lives, so it must stay legible at ten nodes and at fifty. Configuration is where mistakes live, so it must show where every value came from.

### 5.1 Landing

The landing page is a painted harbour rather than a product tour: a canvas scene that runs a full 24-hour cycle, with the phase (dawn, day, dusk, night) selectable from a dock and carried through the rest of the page as chart-instrument chrome. An optional, opt-in harbour soundscape is synthesised in the browser with WebAudio — gulls at dawn, a bell at dusk, a foghorn at night — and starts only on an explicit click, never on load.

### 5.2 Projects

The project list shows every project you own, its repository, and a service count. A project is the unit of ownership: it holds the GitHub URL, the services, and the deployments.

### 5.3 The Canvas

Services are nodes on an infinite canvas with persisted positions. Each node shows its type icon, its provider, its latest deployment state, and the name of whatever it depends on. Edges are drawn by dragging from one node's handle to another, and they are validated — a link is refused when the pair makes no sense, which keeps the graph honest rather than merely pretty.

The canvas toggles between a **2D wiring view** for editing and a **3D topology view** for reading the shape of a fleet at a glance. The layering is deliberate: 2D for input, 3D for comprehension.

### 5.4 The Command Palette

The palette searches the full service catalog — frameworks, managed backends, databases, and all 18 Cloudflare resource kinds — as well as services already on the canvas. Selecting a result either jumps to an existing node or places a new one, so a project can be built without hunting through menus.

### 5.5 The Service Panel

Selecting a node opens a panel with three tabs. **Settings** holds the repository, branch, root directory, build and start commands, the deploy target, and provider-specific configuration (framework presets, port mappings, health checks). **Environment variables** lists every variable with its scope, its sensitivity, and where it came from — set by hand or written by a link — with values masked until explicitly revealed. **Deployments** lists history for the node: commit, status, duration, URL, and the build log stream.

### 5.6 Resources

A resource node is one Cloudflare service — R2, D1, KV, Queues, Vectorize, Hyperdrive, TURN, Calls, Tunnels, DNS, Workers AI, AI Gateway, Turnstile, Stream, Images, Durable Objects, Email Routing, or a custom API call. The node knows its own kind from the moment it is created, so its copy reads "Create bucket" or "Attach existing namespace" rather than a generic "Provision resource", and the environment variables it publishes are the ones that service actually has.

### 5.7 Console and Feedback

Deployment logs and lifecycle events are recorded per deployment, not streamed into a shared console. Failures surface where the decision was made: an unreachable provider says so in the target picker, a failed build says so on the node, and an unusable target explains itself in words rather than disappearing from the list.

---

## 6. Services and Providers

Three service types are deployable and one is descriptive. The distinction that matters is whether a provider needs a per-user credential: **keyed** providers act in an account you authorized, **keyless** providers use infrastructure this ShipYard server already manages.

| Service type | Target | Kind | What ShipYard does in it |
|---|---|---|---|
| `frontend` | Vercel | keyed | Creates the project, deploys the commit, records the production URL |
| `frontend` | Cloudflare Pages | keyed | Creates or attaches the Pages project, deploys the build |
| `frontend` | Azure (Static Web Apps / App Service) | keyed | Creates the resource in your subscription |
| `backend` | Self-hosted container (CMS/CDS) | keyless | Builds an image on the host this server manages, runs it as a container |
| `backend` | Render | keyed | Creates a web service from your repository |
| `backend` | Railway | keyed | Creates a service in your Railway project |
| `backend` | Azure (App Service / Container Apps) | keyed | Creates the resource in your subscription |
| `backend` | Cloudflare Workers | keyed | Deploys a Worker to your account |
| `database` | Neon, MongoDB Atlas, Supabase, or any store | reference | Never creates or drops a database; attaches your connection string |
| `resource` | 18 Cloudflare services | keyed | Creates or attaches the one service the node declares |

Providers register themselves with a service type list, a label, a description, and whether they need a connection. The target picker and the settings dropdown read that registry, so a provider registered in the backend appears in the UI with no frontend change — the reason `allowedTargetsForServiceType` exists rather than a hardcoded list in the browser.

A `database` node is deliberately not deployable. The store lives in an account you already made, ShipYard holds only the reference, and the value it hands out is the connection string you pasted. Nothing in the platform can drop your data.

---

## 7. Edges as Configuration

This is the feature the rest of the product exists to support. An edge on the canvas is written to three places at once:

1. **the graph** — the consumer's `service_config.canvas.dependsOn`
2. **the environment** — an `environment_vars` row on the consumer
3. **the provenance** — `service_config.links[providerServiceId]` on the consumer

The environment variable is the point. It is a normal row in the same table as every hand-typed variable, so it is injected at deploy time by the existing path, masked by the existing serializer, and revealed through the existing endpoint. A parallel store would have meant two sources of truth for what a container receives.

Two kinds of link, differing only in where the value comes from:

| Kind | Source node | Value | Sensitive |
|---|---|---|---|
| `database` | a `database` node | the connection string, decrypted from the attached provider connection | yes |
| `url` | a deployed `backend` or `frontend` | the URL of its latest healthy deployment | no — a masked API base URL is useless and the value is public anyway |

The suggested variable name follows the consumer, not the provider, because the prefix is what decides whether a bundler exposes the value to client code: Vite only passes `VITE_*`, Next only `NEXT_PUBLIC_*`, CRA only `REACT_APP_*`, and SvelteKit, Astro and Remix all use `PUBLIC_*`. Getting that wrong fails silently — the variable exists at build time and arrives as `undefined` in the browser — so the naming rule is a table, not a guess.

---

## 8. The Agent Interface

ShipYard exposes the same control plane to AI agents over the Model Context Protocol. The MCP server is a thin, typed client: 25 tools across projects, services, deployments, environment variables, links, providers and Cloudflare resources.

| Group | Tools |
|---|---|
| Projects and services | `list_projects`, `get_project`, `create_project`, `list_services`, `get_service`, `create_service`, `update_service` |
| Deployments | `deploy_service`, `list_deployments`, `get_deployment_status`, `get_deployment_logs`, `cancel_deployment`, `get_latest_commit` |
| Environment and links | `list_env_vars`, `set_env_var`, `list_service_links`, `link_service` |
| Providers | `list_providers`, `list_azure_subscriptions`, `select_azure_subscription` |
| Cloudflare resources | `list_cloudflare_catalog`, `check_cloudflare_capabilities`, `discover_cloudflare_resources`, `provision_cloudflare_resource`, `import_cloudflare_resource` |

An agent authenticates with a 30-day bearer token minted from a signed-in browser session. It sees what you own — the token resolves to a user, and every query is scoped by ownership — and it can never see a secret value: environment variables are masked in list responses and provider credentials never leave the server. What the agent gets is the ability to lay out a deployment, wire it, ship it, read the log, and report back — the same loop, without the mouse.

---

## 9. Why ShipYard

**It leaves you owning everything.** The project, the container, the bucket, the DNS record and the bill are in accounts you authorized. Revoking ShipYard costs you a deployment pipeline, not a production system.

**It makes the topology the interface.** A diagram in a wiki rots. A graph that writes environment variables cannot: the drawing is the configuration, and a missing edge is a missing variable.

**It treats provider status as data, not truth claims.** The provider is authoritative; ShipYard's row is a cache with a schema. That single decision is what makes restarts safe, retries idempotent and rollbacks honest.

**It is honest about what it cannot do.** A database node cannot be deployed because ShipYard will not pretend to own your data. A target that needs a credential appears with the reason it is unusable instead of silently vanishing.

**It has no second-class interface.** The canvas, the REST API and the MCP server are three clients of one contract, with one permission model and one set of invariants.

---

# Part II — Engineering

## 10. Technical Overview

ShipYard is a polyglot monorepo with no workspace tooling: five services, one database schema, and a documentation set. Everything is plain JavaScript or plain Python — no transpiler sits between the source and the running process in the backend, and the only build step is the frontend's.

The engineering is organized around four principles.

**The provider is the source of truth.** ShipYard never infers a deployment's state from its own database. It asks the provider, lazily, on read. A crashed control plane therefore cannot leave a deployment stuck in `building` — the next read reconciles it.

**One write per fact.** A link is written to three places in one operation because all three are views of the same fact. A deployment row is created once and patched by status sync. Duplicate work is treated as a correctness problem, not a bill.

**Secrets live on one side of the boundary.** Provider tokens, OAuth refresh tokens, connection strings and sensitive variable values are AES-256-GCM encrypted at rest and decrypted only inside the process that is about to use them. They are never in a list response, never in a log, and never in an agent's context.

**Every expensive subsystem has its own failure domain.** Container deploys run through a queue and a worker, so a build cannot block a deploy request. Provider APIs are called over a shared client with error mapping, so a provider outage degrades one target rather than the platform.

---

## 11. High-Level Design

A browser talks to a single control API through a same-origin proxy. The control API owns identity, projects, services, environment variables, links, deployments and provider credentials. Providers are reached through an adapter registry. Container deploys are handed to the management service and executed by the deployer worker. The MCP server is an additional client of the same control API.

```mermaid
flowchart LR
    subgraph CLIENT["Clients"]
        WEB["React canvas"]
        AGENT["AI agent<br/>MCP stdio"]
    end

    subgraph EDGE["Edge"]
        NGX["Reverse proxy<br/>same-origin API"]
    end

    subgraph CORE["Control plane"]
        API["Control API<br/>Node ESM + Express"]
        MCP["MCP server<br/>25 tools"]
        PG[("PostgreSQL")]
        RD[("Redis")]
    end

    subgraph ADAPT["Provider adapters"]
        REG["Adapter registry"]
        VCL["Vercel"]
        CFR["Cloudflare"]
        AZR["Azure"]
        RND["Render"]
        RLY["Railway"]
        CTN["Container"]
    end

    subgraph SELF["Self-hosted path"]
        CMS["CMS :8000"]
        CDS["CDS worker :8002"]
        DKR["Docker host"]
    end

    WEB --> NGX --> API
    AGENT --> MCP --> API
    API --> PG
    API --> RD
    API --> REG
    REG --> VCL
    REG --> CFR
    REG --> AZR
    REG --> RND
    REG --> RLY
    REG --> CTN
    CTN --> CMS
    RD --> CDS
    CDS --> CMS
    CMS --> DKR

    classDef client fill:#DBEAFE,stroke:#2563EB,stroke-width:2px,color:#1E3A8A
    classDef edge fill:#E7E5E4,stroke:#57534C,stroke-width:2px,color:#292524
    classDef core fill:#F5D5D0,stroke:#6D0E00,stroke-width:2px,color:#4A0D00
    classDef adapt fill:#EDE9FE,stroke:#6D28D9,stroke-width:2px,color:#3B1470
    classDef self fill:#DCFCE7,stroke:#15803D,stroke-width:2px,color:#14532D
    class WEB,AGENT client
    class NGX edge
    class API,MCP,PG,RD core
    class REG,VCL,CFR,AZR,RND,RLY,CTN adapt
    class CMS,CDS,DKR self
```

### Service Responsibilities

| Service | Primary responsibility | Scaling profile |
|---|---|---|
| Frontend | Landing page, project list, canvas editor, service panel, 3D topology view | Static assets, CDN-friendly |
| Control API | Auth, projects, services, environment variables, links, deployments, provider adapters, Cloudflare catalog | Stateless, horizontally scalable |
| MCP server | Typed agent interface over the control API | One process per client session |
| CMS | Docker build, run, stop, inspect, stats, log capture | CPU and disk intensive, bounded concurrency |
| CDS | Redis consumer that drives the deployment state machine | Queue-driven, horizontally scalable |
| PostgreSQL | System of record for identity, topology, deployments, secrets references | Vertical scaling and backups |
| Redis | Container deploy queue and live log channel | Ephemeral |

## 12. Runtime and Deployment Topology

The default deployment is one host running the five processes plus PostgreSQL and Redis. Only the proxy and the frontend are exposed publicly; the management service and the worker stay on the private network with the database.

Production posture:

- The reverse proxy terminates TLS and routes public traffic to the frontend and the control API only.
- CMS (`:8000`) and CDS (`:8002`) are internal; the control API reaches them over the private network with a shared secret.
- Provider credentials are per-user rows in `provider_connections`, encrypted with one AES-256-GCM key held in the environment.
- The CDS worker drives the Docker socket on the host; it needs `docker` and `git` on `PATH`.
- Redis carries the container deploy queue and the live log channel; losing it loses queued jobs, not state, because every job's state lives in PostgreSQL.
- The control API validates its environment with a Zod schema at boot — a missing `JWT_SECRET` or malformed `TOKEN_ENCRYPTION_KEY` crashes immediately rather than failing on first use.

The processes are started independently. The control API and frontend are enough for everything except self-hosted container deploys, which is why the CMS and CDS are separate services rather than modules.

---

## 13. Data Architecture

PostgreSQL is the system of record. Twelve tables cover identity, topology, deployments, secrets references, routing, telemetry and agent threads.

```mermaid
erDiagram
    users ||--o{ projects : owns
    users ||--o{ provider_connections : authorizes
    projects ||--o{ services : contains
    projects ||--o{ project_resources : holds
    provider_connections ||--o{ services : backs
    provider_connections ||--o{ project_resources : backs
    services ||--o{ deployments : ships
    services ||--o{ environment_vars : carries
    services ||--o{ domains : serves
    services ||--o{ service_routes : routes
    deployments ||--o{ deployment_logs : streams
    deployments ||--o{ deployment_events : records
```

| Domain | Tables | Purpose |
|---|---|---|
| Identity | `users` | GitHub identity, profile, deployment counter |
| Ownership | `projects` | Repository, name, owning user |
| Accounts | `provider_connections` | One authorized provider account per user, with an encrypted credential reference |
| Topology | `services` | Nodes, their type, target and canvas config |
| Resources | `project_resources` | Cloudflare resources created or attached, with encrypted connection metadata |
| Delivery | `deployments` | One row per attempt, with a config snapshot and provider identifiers |
| Configuration | `environment_vars` | Values, sensitivity and scope, including every value written by a link |
| Ingress | `domains`, `service_routes` | Custom domains with verification and TLS state, and path routing to ports |
| Telemetry | `deployment_logs`, `deployment_events` | Build output by stream, and lifecycle events |
| Agent harness | `agent_threads` | One conversation per user and project; the ownership check the checkpointer cannot do |

### Core Tables

**`services`** is the most opinionated table. It holds the service type, the repository coordinates, the build and start commands, and one `service_config` JSONB document that carries everything a provider needs plus the canvas's own bookkeeping: `canvas.x`, `canvas.y`, `canvas.dependsOn`, and `links` — the provenance map from provider service to environment variable. Keeping topology inside the node's config means the graph is versioned with the service it describes.

**`deployments`** holds a `config_snapshot` taken at submit time. A deployment is therefore reproducible: the configuration that produced it is recorded even after the service is edited. `retry_count` bounds automatic retries, and `image_id`, `container_id` and `deployment_url` are the provider's own handles.

**`environment_vars`** stores a `secret_ref` rather than a plaintext value when the variable is sensitive, plus a `sensitive` flag and a `scope`. A link-written variable is indistinguishable in shape from a hand-typed one, which is the point: injection, masking and reveal all follow one path.

**`provider_connections`** is the authorization ledger. One row per provider per user, with the external account id and an encrypted credential reference. A `connection_status` of `active`, `revoked` or `error` is what the target picker reads to explain why a provider is unusable.

**`project_resources`** records what ShipYard created in Cloudflare: the kind, the status, and the connection metadata needed to attach it to a service later.

### Lifecycle Rules

Deployments move through `queued`, `validating`, `building`, `deploying` and then a terminal `healthy`, `failed`, `cancelled` or `rolled_back`, with `rolling_back` as the transition state. Only the terminal states stop the reconciliation loop. Domains move through `pending`, `verified`, `failed` for verification and `pending`, `provisioning`, `active`, `failed` for TLS. Connection status is `active`, `revoked` or `error`.

---

## 14. The Deployment Pipeline

The control plane drives deployments inline today, and the worker path is designed to replace exactly one function (`syncDeployment`) without touching the rest.

```mermaid
flowchart LR
    subgraph S1["1 · RESOLVE"]
        A["Deploy request"] --> B["Read the node's own target<br/>service_config.provider"]
        B --> C["Build the adapter<br/>keyed or keyless"]
    end

    subgraph S2["2 · PREPARE"]
        C --> D["Ensure the provider project exists"]
        D --> E["Assemble env from<br/>environment_vars"]
        E --> F["Decrypt secrets<br/>server-side only"]
    end

    subgraph S3["3 · SHIP"]
        F --> G["Start the build at the provider"]
        G --> H["Record ids + config snapshot"]
        H --> I["Sync status on read"]
    end

    subgraph S4["4 · CONVERGE"]
        I --> J{"Terminal?"}
        J -- "No" --> I
        J -- "healthy" --> K["Record URL"]
        K --> L["Refresh every dependent link"]
        J -- "failed" --> M["Retry budget, then stop"]
    end

    classDef step fill:#ffffff,stroke:#B8C2DD,stroke-width:2px,color:#0B1033
    classDef gate fill:#FFF4D6,stroke:#F59E0B,stroke-width:2px,color:#0B1033
    classDef done fill:#0B1033,stroke:#F5C451,stroke-width:2px,color:#ffffff
    linkStyle default stroke:#9AA5C0,stroke-width:2px
    class A,B,C,D,E,F,G,H,I step
    class J gate
    class K,L,M done
```

**Target resolution is row-level, not type-level.** A `backend` can be a container, a Render service, a Railway service, a Worker or an Azure resource, and only the node's `service_config` knows which. The registry answers "what could this type deploy to"; the service row answers "what did this node choose".

**Environment assembly happens once.** The same table is read for every provider, so an edge-wired database variable and a hand-typed API key reach a build by the same path. Secret values are decrypted at this moment and never leave the process.

**Status is synced lazily.** Rather than an in-process timer, every read of a non-terminal deployment asks the provider and patches the row. This survives restarts, leaks no timers, and makes the provider authoritative by construction.

**Healthy is not the end of the pipeline.** It is the point at which other services' configuration becomes stale, so the URL is recorded and every link pointing at that service is refreshed in the same request.

### The self-hosted container path

Container deploys leave the control plane entirely. The control plane assembles a job payload, posts it to the CMS, and CDS consumes it from Redis. The wire contract between them is a single function (`buildDeploymentJob`) with deliberately mixed casing — the worker parses those exact keys, so normalising them silently breaks deploys.

A container deploy holds one extra guarantee: the new container must report healthy before the old one is removed. A failed rebuild therefore never takes a running service down. A deployment that supersedes another carries that fact explicitly rather than relying on ordering.

---

## 15. Links and Secret Injection

```mermaid
flowchart TD
    E["User draws an edge"] --> K{"Provider node kind"}
    K -- "database" --> CS["Decrypt the connection string"]
    K -- "backend or frontend" --> URL["Read the latest healthy URL"]
    CS --> SUG["Suggest a variable name<br/>from the consumer framework"]
    URL --> SUG
    SUG --> W1["Write canvas.dependsOn"]
    SUG --> W2["Upsert the environment_vars row"]
    SUG --> W3["Record the link provenance"]
    W1 --> R["Edge renders on the canvas"]
    W2 --> R
    W3 --> R

    classDef step fill:#ffffff,stroke:#B8C2DD,stroke-width:2px,color:#0B1033
    classDef gate fill:#FFF4D6,stroke:#F59E0B,stroke-width:2px,color:#0B1033
    classDef done fill:#0B1033,stroke:#F5C451,stroke-width:2px,color:#ffffff
    linkStyle default stroke:#9AA5C0,stroke-width:2px
    class E,SUG step
    class K gate
    class CS,URL,W1,W2,W3,R done
```

The three writes are one operation, not three features. What makes the environment row authoritative is that everything downstream already treats it that way: injection at deploy time, masking in list responses, reveal through a dedicated endpoint.

Two details are worth stating because they are easy to get wrong.

**The suggested name follows the consumer's framework.** Vite only exposes `VITE_*`, Next `NEXT_PUBLIC_*`, CRA `REACT_APP_*`; the rest use `PUBLIC_*`. A backend reading another backend gets an unprefixed name, because server-side config has no bundler rule. Getting this wrong produces no error at build time and `undefined` at runtime, which is the worst possible failure mode — so the mapping is a table with a documented default.

**Sensitivity follows the value, not the link.** A connection string is marked sensitive and stored as a secret reference; a service URL is stored in the clear, because a masked base URL is useless in the UI and the value is public by construction.

---

## 16. Agent and API Contracts

The control API is organised by domain and mounted under `/api/v1`. Every route is authenticated except health, the OAuth callbacks and the token endpoints.

| Group | Responsibility |
|---|---|
| Auth | GitHub OAuth, session cookie, MCP token minting, logout |
| Projects | Project CRUD, repository and branch discovery from GitHub |
| Services | Service CRUD, canvas layout, deploy target changes |
| Environment variables | List, upsert, delete, reveal a single value |
| Links | Create, list and resync service links |
| Deployments | Start, list, inspect, cancel, rollback, logs, events, latest commit |
| Providers | Connection status, capability lists, Azure subscriptions, per-provider options |
| Cloudflare | Catalog, capabilities, resource discovery, provision, import |
| Targets | Which targets a service type may use, and why each is or is not usable |
| Internal | CMS callbacks, container status and log ingestion |

Every error follows one envelope, and clients branch on the code, never the message:

```json
{ "error": { "code": "MACHINE_READABLE", "message": "Human readable." } }
```

An unexpected failure becomes `500 INTERNAL_ERROR` with the detail logged server-side only, so SQLSTATEs and stack traces never reach a browser or an agent.

### Authentication boundaries

| Boundary | Mechanism |
|---|---|
| Browser to control API | JWT session, 7 days, httpOnly cookie |
| MCP server to control API | JWT bearer, 30 days, minted from a signed-in session |
| OAuth flows | Random `state` cookie, HMAC-signed where the provider supports it |
| Control API to CMS | Shared secret in `X-Internal-Key` |
| CDS REST | Shared secret in `X-API-Key` |
| Control API to providers | The user's own token, encrypted at rest |

The two internal headers are not interchangeable, and three secrets must line up: control API `CMS_INTERNAL_KEY` with CMS `INTERNAL_API_KEY`, and `INTERNAL_API_KEY` with CMS `CONTROL_PLANE_KEY`.

### Core contracts

**Deployment job** — the payload the CMS accepts and CDS executes: deployment id, image reference, ports, resources, health check and environment. It is the one place that knows the agreed shape, including its casing.

**Adapter contract** — every provider implements `verify`, `ensureProject`, `deploy`, `status`, `logs`, `destroy`, `syncEnv` and `removeEnv`. A new provider is a registration plus that interface; the orchestration does not learn its name.

**Resource manifest** — each Cloudflare kind declares its noun, permission, probe, create fields, import fields and environment outputs. The UI, the API and the MCP tool all read those declarations, so a new kind is one manifest file.

---

## 17. Reliability and Idempotency

Deployment is the operation that most wants to run twice and least deserves it. ShipYard treats a duplicate as a bug with consequences.

| Risk | Mitigation |
|---|---|
| Two deploys for one service at once | An active-deployment guard refuses the second request |
| The same commit building twice | A matching in-flight deployment is adopted instead of created |
| A build failing and stranding the service | Container deploys keep the previous container until the new one is healthy, carried by `supersedes` |
| A crashed control plane leaving rows stuck | Status is reconciled from the provider on read, never trusted from our own row |
| A provider outage cascading | Adapters are isolated and map provider errors to one envelope; the failure is scoped to a target |
| Losing Redis | Queued container jobs are lost, state is not — rows live in PostgreSQL |
| A stale deploy overwriting a newer one | Rollback and supersede are explicit, never inferred from timestamps |

Retries are bounded by `retry_count` on the deployment row. When the budget is exhausted the deployment is terminal and no further automatic attempts occur, so a broken configuration does not turn into a loop of provider calls.

---

## 18. Security and Privacy

- **One encryption format, one key.** GitHub tokens, provider credentials, environment variable values and connection strings all use `enc:v1:<iv>:<tag>:<ciphertext>` under a single AES-256-GCM key from the environment.
- **Secrets have no read path to the browser.** List endpoints return masked values; a value is revealed only through an explicit, authenticated reveal of one variable.
- **Provider credentials are per-user rows.** No shared service account holds everyone's access; revoking a connection is a row update, not a rotation of a global secret.
- **Agents cannot see secrets.** The MCP token is scoped to a user and every query is ownership-scoped, but sensitive values are masked in tool output.
- **Constant-time internal auth.** Service-to-service calls compare shared secrets in constant time, and the two internal header families are deliberately distinct.
- **OAuth state is verified.** Every provider callback checks a state cookie, HMAC-signed where the provider supports it.
- **Boot-time fail-fast.** The control API refuses to start with a missing or weak `JWT_SECRET` or a malformed encryption key.
- **Error hygiene.** Unexpected errors return a generic envelope; SQLSTATEs and stack traces are logged, not returned.

---

## 19. Operations and Observability

| Surface | What it confirms |
|---|---|
| `GET /api/v1/health` | The process is up |
| `GET /api/v1/ready` | The database answers a real query |
| Boot routing table | Every deploy target that registered, printed once at start |
| Deployment logs | Build output per stream, per deployment |
| Deployment events | Lifecycle transitions with metadata |

Operational expectations:

- PostgreSQL is backed up on a schedule and restored in staging before anyone relies on a backup.
- `schema.sql` is the committed DDL and every statement is `IF NOT EXISTS`-guarded. **There is no migration tool**: CDS applies it on first boot only when the `deployments` table is absent, and the control API never applies it. A new `provider_type` means editing `schema.sql` and applying the `CHECK` constraint change by hand.
- The control API prints its routing table at boot. If the deploy-target lines are missing from your terminal, the process is stale.
- Log ingestion is per deployment, so disk growth is bounded by retention rather than by total traffic.
- The debug console at `/debug` talks to the raw API and is the fastest way to confirm a route exists without a UI in the way.

**A stale server is the most common false bug in this repository.** A stale process answers `/health` perfectly well, so probe a route your change actually added: an existing route answers `401`/`403`/`501`, while a missing one answers `404 No route`.

---

## 20. Repository and Documentation

The monorepo has no workspace tooling: each directory is installed and run on its own.

| Path | Responsibility | Runtime |
|---|---|---|
| `frontend/` | React SPA: landing page, project list, canvas, service panel, 3D topology | React 19, Vite, Tailwind v4, `@xyflow/react` |
| `mern_backend/` | Control API, provider adapters, Cloudflare resource catalog | Node ESM, Express, `pg` |
| `mcp_server/` | 25 MCP tools over `stdio` | Node ESM, `@modelcontextprotocol/sdk`, `zod` |
| `container_management/` | CMS: Docker build, run, inspect, log capture | FastAPI, Python 3.12 |
| `container_deploy/` | CDS: Redis consumer driving the state machine | FastAPI, asyncpg, redis-py |
| `schema.sql` | PostgreSQL DDL for the whole platform | PostgreSQL |
| `docs/` | Design docs, API reference, runbook | Markdown |
| `API.md` | Every endpoint that actually exists, plus external APIs and known gaps | Markdown |

### Running it locally

Processes start independently. The control API and frontend are enough for everything except self-hosted container deploys.

| Service | Commands | Needs |
|---|---|---|
| Control API | `cd mern_backend && npm install && npm run dev` | `.env` with `JWT_SECRET` (32+ chars) and `TOKEN_ENCRYPTION_KEY` (64 hex chars, or any string to be SHA-256'd) |
| Frontend | `cd frontend && npm install && npm run dev` | Proxies `/api` to `:3001`; `npm run build`, `npm run lint` (oxlint, not eslint) |
| MCP server | `cd mcp_server && npm install && npm test` | A 30-day token from `POST /api/v1/auth/mcp-token`, plus `SHIPYARD_API_URL` and `SHIPYARD_API_TOKEN` in the client config |
| CMS | `cd container_management && python -m venv .venv && .venv/bin/python -m pip install -r requirements-dev.txt && .venv/bin/python -m uvicorn main:app --port 8000 --reload` | `INTERNAL_API_KEY` (16+ chars) and `REDIS_URL` or the Upstash REST pair |
| CDS | `cd container_deploy && python -m venv .venv && .venv/bin/python -m pip install -r requirements.txt && .venv/bin/python -m uvicorn app.main:app --port 8002 --reload` | `docker` and `git` on `PATH`; every setting has a `localhost` default |

Optional OAuth integrations are configured with `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`, `AZURE_REDIRECT_URI`, `AZURE_TENANT_ID`, `VERCEL_CLIENT_ID`, `VERCEL_CLIENT_SECRET`, `VERCEL_INTEGRATION_SLUG` and `VERCEL_REDIRECT_URI`. The control API validates its environment with a Zod schema at boot, so a malformed value fails immediately.

**The agent harness is optional and off by default.** It runs on Azure OpenAI, where the deployment — not a model id — decides which model answers:

| Variable | Required | Notes |
|---|---|---|
| `AZURE_OPENAI_ENDPOINT` | yes, to enable | `https://<resource>.openai.azure.com` |
| `AZURE_OPENAI_DEPLOYMENT` | yes, to enable | The deployment you created in the resource |
| `AZURE_OPENAI_API_KEY` | one of key or token | Resource key |
| `AZURE_OPENAI_AD_TOKEN` | one of key or token | Bearer token for Entra ID / managed identity; expires in about an hour, so for CI and short runs |
| `AZURE_OPENAI_API_VERSION` | no | Defaults to `2024-10-21` |
| `MCP_URL` | no | Streamable-HTTP MCP endpoint. Unset in development, the harness spawns `mcp_server` over `stdio` with a short-lived per-user token |

With none of these set, `/api/v1/agent/*` answers `501 AGENT_NOT_CONFIGURED` and the rest of the platform is unaffected. LangGraph's checkpointer creates its own tables (`checkpoints`, `checkpoint_writes`, `checkpoint_blobs`) on first run; `agent_threads` is the one table this schema owns.

Three secrets must line up across processes:

- Control API `CMS_INTERNAL_KEY` ↔ CMS `INTERNAL_API_KEY`
- Control API `INTERNAL_API_KEY` (defaults to `CMS_INTERNAL_KEY`) ↔ CMS `CONTROL_PLANE_KEY`

The control API and CMS use `X-Internal-Key`; the CDS's own REST endpoints use `X-API-Key`. They are not interchangeable.

| Test suite | Command |
|---|---|
| Control API | `node --test src/integrations/__tests__/integrations.test.js` |
| MCP server | `npm test` (`node --test tests/*.test.js`) |
| Frontend | `npm run build && npm run lint` |
| CMS, CDS | `.venv/bin/python -m pytest` |

### Documentation Index

| Read this | For |
|---|---|
| [`API.md`](API.md) | Every endpoint, every external API, the architecture flow, auth model and known gaps |
| [`docs/00-index.md`](docs/00-index.md) | Service map, technology decisions and the reading order |
| [`docs/01-architecture.md`](docs/01-architecture.md) | C4 responsibilities, data flow and architecture decision records |
| [`docs/02-database-schema.md`](docs/02-database-schema.md) | Table-by-table schema notes and state machines |
| [`docs/runbook.md`](docs/runbook.md) | What to check when a deploy, a connection or a worker misbehaves |
| [`mcp_server/README.md`](mcp_server/README.md) | MCP setup, token minting, client configuration |
| [`mern_backend/src/modules/cloudflare/README.md`](mern_backend/src/modules/cloudflare/README.md) | Pages deploys and the Cloudflare resource catalog |
| [`container_management/README.md`](container_management/README.md) | The CMS–CDS integration contract |
| [`container_deploy/README.md`](container_deploy/README.md) | Worker internals |

---

## 21. Design Tradeoffs and Future Direction

| Decision | Benefit | Cost |
|---|---|---|
| Resources live in the user's accounts | Revoking ShipYard cannot take production down | The user must authorize each provider once |
| Topology stored inside the service config | The graph is versioned with the node it describes | Canvas state and provider config share one column |
| Inline deployment in the control plane | No queue to operate for provider deploys | A long provider call occupies a request |
| Lazy status sync | Restarts are safe and no timers leak | Status is only as fresh as the last read |
| One environment variable path for links and by hand | Injection, masking and reveal stay consistent | Links cannot carry exotic shapes |
| A database node is not deployable | ShipYard can never drop your data | Provisioning is out of scope, by design |
| No migration tool | One committed DDL file, no drift in small deployments | Schema changes are applied by hand |

The next areas of investment are streaming logs instead of polled ones, cluster-level resource discovery for Cloudflare accounts with many zones, scheduled and rollback deployments surfaced in the canvas, and an evaluation trail that records which agent proposed which edge.

---

## Closing

ShipYard treats the deployment topology as the artifact. The canvas is not a diagram of the system; it is the configuration of it. An edge is an environment variable, a node is a provider resource, and a deployment is a recorded claim about what is running and where.

That gives the product its two properties. It can leave: everything it created lives in accounts you already own, so revoking it costs you a pipeline rather than a business. And it can be driven by anything that can speak HTTP with your token — the browser, a script, or an agent — because there is exactly one contract behind all of them.

*ShipYard — lay it out, wire it up, ship it.*
