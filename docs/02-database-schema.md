# ShipYard — Database Schema

> **Status:** current. This document describes the schema that actually runs:
> PostgreSQL, `schema.sql`, hand-written SQL from the Control API. It replaces an
> earlier design draft built around MongoDB and Mongoose collections.
>
> **Source of truth:** [`schema.sql`](../schema.sql). If this document and the
> DDL disagree, the DDL is right — column tables below are generated from it.

Every table is created with `IF NOT EXISTS`, so the file can be applied to a
fresh database without side effects. There is **no migration tool**: the CDS
worker applies `schema.sql` on first boot when the `deployments` table is
absent, and the Control API never applies it. Schema changes for an existing
database are applied by hand.

---

## Table map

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
    users ||--o{ agent_threads : owns
    projects ||--o{ agent_threads : scopes
```

| Table | Domain | One row is |
|---|---|---|
| `users` | Identity | A person with a GitHub identity |
| `projects` | Ownership | A repository a user owns |
| `provider_connections` | Accounts | One authorized provider account |
| `services` | Topology | One node on a project's canvas |
| `deployments` | Delivery | One attempt to ship a service |
| `deployment_logs` | Delivery | One line of build output |
| `deployment_events` | Delivery | One lifecycle transition |
| `environment_vars` | Configuration | One variable a build receives |
| `domains` | Ingress | One custom domain on a service |
| `service_routes` | Ingress | One path prefix to one container port |
| `project_resources` | Provider resources | One bucket, database or namespace |
| `agent_threads` | Agent harness | One agent conversation, owned by a user |

All timestamps are `TIMESTAMPTZ`. All primary keys are `VARCHAR(64)` ids
generated in application code, not database sequences. Every table except the
two append-only telemetry tables carries an `updated_at` maintained by the
`update_updated_at_column()` trigger, so application code never sets it.

### Deletion behaviour

Children cascade; provider accounts do not. Deleting a user removes their
projects, and deleting a project removes its services, their deployments,
variables, domains and routes. But `services.provider_connection_id` and
`project_resources.connection_id` are `ON DELETE SET NULL` — revoking a
provider connection leaves the topology intact and merely unbound, which is
what makes reconnecting a provider a two-click repair rather than a rebuild.

---

## 1. Identity

### `users`

One row per GitHub identity. `user_github` is a JSONB blob holding the GitHub id, login, avatar and email, with a unique index on the GitHub id alone — so a user can change their login without creating a second account. `no_of_deployments` is a counter, not a derived table.

| Column | Type and constraints | Notes |
|---|---|---|
| `user_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `username` | `VARCHAR(255) NOT NULL` |  |
| `user_github` | `JSONB NOT NULL DEFAULT '{}'::jsonb` | { github_id, username, avatar_url, email, access_token_ref } |
| `no_of_deployments` | `INT NOT NULL DEFAULT 0` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_users_github_id` (unique) | `((user_github->>'github_id')) WHERE (user_github->>'github_id') IS NOT NULL` |
| `idx_users_username` | `(username)` |

---

## 2. Ownership and accounts

### `projects`

The unit of ownership. A project holds exactly one repository URL, and names are unique per user rather than globally — two people may both have a project called `shop`.

| Column | Type and constraints | Notes |
|---|---|---|
| `project_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `user_id` | `VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE` |  |
| `project_name` | `VARCHAR(255) NOT NULL` |  |
| `github_url` | `TEXT NOT NULL` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| — | CONSTRAINT uq_user_project_name UNIQUE (user_id, project_name) | table constraint |

**Indexes**

| Index | Definition |
|---|---|
| `idx_projects_user_id` | `(user_id)` |

### `provider_connections`

The authorization ledger: one row per provider account a user has connected. `credentials_ref` holds the encrypted credential (`enc:v1:…`), never the token itself. `external_account_id` is the provider's own account identifier — the Cloudflare account id, the Azure subscription id — because several providers act per account rather than per user.

The `provider_type` CHECK is the union of every provider any branch registers. Widening it is a data decision, not a tidy-up: `IF NOT EXISTS` does **not** widen a CHECK on an existing database, and dropping a value orphans the services that reference it. See [Widening a CHECK constraint](#10-widening-a-check-constraint).

| Column | Type and constraints | Notes |
|---|---|---|
| `connection_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `user_id` | `VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE` |  |
| `provider_type` | `VARCHAR(50) NOT NULL CHECK (provider_type IN ('vercel', 'render', 'railway', 'cloudflare', 'azure', 'neon', 'atlas', 'homelab'))` |  |
| `external_account_id` | `VARCHAR(255)` |  |
| `credentials_ref` | `TEXT NOT NULL` | Encrypted format: enc:v1:<iv>:<tag>:<ciphertext> |
| `connection_status` | `VARCHAR(50) NOT NULL DEFAULT 'active' CHECK (connection_status IN ('active', 'revoked', 'error'))` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_provider_connections_user_id` | `(user_id)` |
| `idx_provider_connections_user_type` | `(user_id, provider_type)` |

---

## 3. Topology

### `services`

The canvas node. `service_type` is one of `backend`, `frontend`, `database` or `resource`; the first three are the deployable kinds and `database` is deliberately not deployable.

Everything else lives in one `service_config` JSONB document: provider-specific settings (ports, health checks, framework), the canvas position (`canvas.x`, `canvas.y`), the dependency list (`canvas.dependsOn`) and the link provenance map (`links`). Keeping topology in the node's own config means the graph is versioned with the service it describes and cannot disagree with it. `provider_connection_id` is `ON DELETE SET NULL` on purpose: revoking a provider account must not delete the services it backed.

| Column | Type and constraints | Notes |
|---|---|---|
| `service_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `project_id` | `VARCHAR(64) NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE` |  |
| `provider_connection_id` | `VARCHAR(64) REFERENCES provider_connections(connection_id) ON DELETE SET NULL` |  |
| `service_name` | `VARCHAR(255) NOT NULL` |  |
| `service_type` | `VARCHAR(50) NOT NULL CHECK (service_type IN ('backend', 'frontend', 'database', 'resource'))` |  |
| `repository` | `TEXT NOT NULL` |  |
| `branch` | `VARCHAR(255) NOT NULL DEFAULT 'main'` |  |
| `root_directory` | `TEXT NOT NULL DEFAULT '.'` |  |
| `build_command` | `TEXT` |  |
| `pre_deploy_command` | `TEXT` |  |
| `start_command` | `TEXT` |  |
| `service_config` | `JSONB NOT NULL DEFAULT '{}'::jsonb` | Provider-specific configurations (ports, limits, etc.) |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| — | CONSTRAINT uq_project_service_name UNIQUE (project_id, service_name) | table constraint |

**Indexes**

| Index | Definition |
|---|---|
| `idx_services_project_id` | `(project_id)` |
| `idx_services_provider_connection` | `(provider_connection_id)` |

---

## 4. Delivery

### `deployments`

One row per attempt. `config_snapshot` is frozen at submit time, so the configuration that produced a deployment survives later edits to the service — the difference between a reproducible deployment and a reproducible mistake.

`retry_count` bounds automatic retries. `image_id`, `container_id` and `deployment_url` are the provider's handles, kept verbatim because the provider is authoritative about its own resource identities.

| Column | Type and constraints | Notes |
|---|---|---|
| `deployment_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `service_id` | `VARCHAR(64) NOT NULL REFERENCES services(service_id) ON DELETE CASCADE` |  |
| `commit_sha` | `VARCHAR(64) NOT NULL` |  |
| `branch` | `VARCHAR(255) NOT NULL` |  |
| `status` | `VARCHAR(50) NOT NULL DEFAULT 'queued' CHECK (` |  |
| `status` | `IN (` |  |
| `'queued'` | `` |  |
| `'validating'` | `` |  |
| `'building'` | `` |  |
| `'deploying'` | `` |  |
| `'healthy'` | `` |  |
| `'failed'` | `` |  |
| `'cancelled'` | `` |  |
| `'rolling_back'` | `` |  |
| `'rolled_back'` | `` |  |
| `)` | `` |  |
| `)` | `` |  |
| `config_snapshot` | `JSONB NOT NULL DEFAULT '{}'::jsonb` | Immutable frozen snapshot at trigger time |
| `image_id` | `TEXT` |  |
| `container_id` | `TEXT` |  |
| `deployment_url` | `TEXT` |  |
| `retry_count` | `INT NOT NULL DEFAULT 0` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `started_at` | `TIMESTAMPTZ` |  |
| `finished_at` | `TIMESTAMPTZ` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_deployments_service_id` | `(service_id)` |
| `idx_deployments_service_created` | `(service_id, created_at DESC)` |
| `idx_deployments_status` | `(status)` |

### `deployment_logs`

Build output, one row per line, split by stream. Chronologically indexed per deployment, which is the only access pattern.

| Column | Type and constraints | Notes |
|---|---|---|
| `log_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `deployment_id` | `VARCHAR(64) NOT NULL REFERENCES deployments(deployment_id) ON DELETE CASCADE` |  |
| `stream` | `VARCHAR(10) NOT NULL CHECK (stream IN ('stdout', 'stderr'))` |  |
| `log_content` | `TEXT NOT NULL` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_deployment_logs_chronological` | `(deployment_id, created_at ASC)` |

### `deployment_events`

Lifecycle transitions and their metadata — the audit trail that answers *what happened when*, as opposed to what the build printed.

| Column | Type and constraints | Notes |
|---|---|---|
| `event_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `deployment_id` | `VARCHAR(64) NOT NULL REFERENCES deployments(deployment_id) ON DELETE CASCADE` |  |
| `event_type` | `VARCHAR(100) NOT NULL` |  |
| `message` | `TEXT NOT NULL` |  |
| `metadata` | `JSONB NOT NULL DEFAULT '{}'::jsonb` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_deployment_events_chronological` | `(deployment_id, created_at ASC)` |

---

## 5. Configuration

### `environment_vars`

Every variable a build receives, whether typed by hand or written by a canvas edge — deliberately one table, so link-written values are injected, masked and revealed by exactly the same code path as manual ones.

`secret_ref` is always the encrypted form; `sensitive` controls masking in responses; `scope` limits a variable to production, preview or both.

| Column | Type and constraints | Notes |
|---|---|---|
| `var_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `service_id` | `VARCHAR(64) NOT NULL REFERENCES services(service_id) ON DELETE CASCADE` |  |
| `key` | `VARCHAR(255) NOT NULL` |  |
| `secret_ref` | `TEXT NOT NULL` | Format: enc:v1:<iv>:<tag>:<ciphertext> (NEVER plaintext) |
| `sensitive` | `BOOLEAN NOT NULL DEFAULT TRUE` |  |
| `scope` | `VARCHAR(50) NOT NULL DEFAULT 'all' CHECK (scope IN ('production', 'preview', 'all'))` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| — | CONSTRAINT uq_service_env_key UNIQUE (service_id, key) | table constraint |

**Indexes**

| Index | Definition |
|---|---|
| `idx_environment_vars_service_id` | `(service_id)` |

---

## 6. Ingress

### `domains`

Custom domains attached to a service, with verification and TLS as separate state machines because they fail independently. The domain itself is globally unique.

| Column | Type and constraints | Notes |
|---|---|---|
| `domain_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `service_id` | `VARCHAR(64) NOT NULL REFERENCES services(service_id) ON DELETE CASCADE` |  |
| `domain` | `VARCHAR(255) NOT NULL UNIQUE` |  |
| `verification_status` | `VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending', 'verified', 'failed'))` |  |
| `tls_status` | `VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK (tls_status IN ('pending', 'provisioning', 'active', 'failed'))` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_domains_service_id` | `(service_id)` |

### `service_routes`

Path-level ingress for self-hosted container services: which prefix maps to which container port, and whether the prefix is stripped before the request is forwarded.

| Column | Type and constraints | Notes |
|---|---|---|
| `route_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `service_id` | `VARCHAR(64) NOT NULL REFERENCES services(service_id) ON DELETE CASCADE` |  |
| `path_prefix` | `VARCHAR(255) NOT NULL` |  |
| `strip_prefix` | `BOOLEAN NOT NULL DEFAULT FALSE` |  |
| `target_port` | `INT NOT NULL DEFAULT 8000` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_service_routes_service_id` | `(service_id)` |

---

## 7. Provider resources

### `project_resources`

Resources created or adopted through a connected provider — a Neon database, an Atlas cluster, an R2 bucket, a D1 database. `resource_type` covers the storage shapes; `metadata` carries provider-specific detail (kind, zone, engine); `connection_string_ref` is encrypted.

| Column | Type and constraints | Notes |
|---|---|---|
| `resource_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `project_id` | `VARCHAR(64) NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE` |  |
| `connection_id` | `VARCHAR(64) REFERENCES provider_connections(connection_id) ON DELETE SET NULL` |  |
| `name` | `VARCHAR(255) NOT NULL` |  |
| `resource_type` | `VARCHAR(50) NOT NULL CHECK (resource_type IN ('postgres', 'mongodb', 'redis', 'storage'))` |  |
| `status` | `VARCHAR(50) NOT NULL DEFAULT 'provisioning' CHECK (status IN ('provisioning', 'ready', 'failed', 'deleted'))` |  |
| `connection_string_ref` | `TEXT` | Encrypted connection string reference |
| `metadata` | `JSONB NOT NULL DEFAULT '{}'::jsonb` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_project_resources_project_id` | `(project_id)` |

---

## 8. Agent harness

### `agent_threads`

Ownership for the LangGraph agent harness. LangGraph's Postgres checkpointer (its own `checkpoints`, `checkpoint_writes` and `checkpoint_blobs` tables, created by `setup()`, not by this file) stores conversation state but knows nothing about who a thread belongs to. This table is the permission check: every agent route resolves `(thread_id, user_id)` before it can resume a paused approval.

No messages are stored here on purpose. Conversation state belongs to the checkpointer; a second copy would be a second source of truth for what the agent has already said.

| Column | Type and constraints | Notes |
|---|---|---|
| `thread_id` | `VARCHAR(64) PRIMARY KEY` |  |
| `user_id` | `VARCHAR(64) NOT NULL REFERENCES users(user_id) ON DELETE CASCADE` |  |
| `project_id` | `VARCHAR(64) NOT NULL REFERENCES projects(project_id) ON DELETE CASCADE` |  |
| `title` | `VARCHAR(120)` |  |
| `created_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |
| `updated_at` | `TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP` |  |

**Indexes**

| Index | Definition |
|---|---|
| `idx_agent_threads_user_project` | `(user_id, project_id, updated_at DESC)` |

---

## 8. State machines

Statuses are `CHECK`-constrained in the database, so an invalid transition fails
at the storage layer rather than in a UI that forgot a variant.

### Deployment

```mermaid
stateDiagram-v2
    [*] --> queued
    queued --> validating
    validating --> building
    building --> deploying
    deploying --> healthy
    deploying --> failed
    validating --> failed
    building --> failed
    queued --> cancelled
    building --> cancelled
    deploying --> rolling_back
    rolling_back --> rolled_back
    healthy --> [*]
    failed --> [*]
    cancelled --> [*]
    rolled_back --> [*]
```

Terminal states are `healthy`, `failed`, `cancelled` and `rolled_back`. Only
those stop reconciliation; everything else is polled from the provider again on
the next read.

### Other lifecycles

| Table | States | Terminal |
|---|---|---|
| `provider_connections.connection_status` | `active`, `revoked`, `error` | — (revoked is recoverable by reconnecting) |
| `domains.verification_status` | `pending`, `verified`, `failed` | verified, failed |
| `domains.tls_status` | `pending`, `provisioning`, `active`, `failed` | active, failed |
| `project_resources.status` | `provisioning`, `ready`, `failed`, `deleted` | ready, failed, deleted |

---

## 9. Secrets at rest

One format, one key, everywhere:

```
enc:v1:<iv>:<tag>:<ciphertext>
```

AES-256-GCM with a 12-byte IV and a 16-byte auth tag, base64url encoded. The key
is `TOKEN_ENCRYPTION_KEY` from the environment — 64 hex characters for raw 32
bytes, or any string, which is SHA-256'd to 32 bytes. The `v1` segment exists so
a future rotation can decrypt both formats during a migration window.

Columns that must hold ciphertext: `provider_connections.credentials_ref`,
`environment_vars.secret_ref`, `project_resources.connection_string_ref`, and
the GitHub token inside `users.user_github`.

Nothing in the schema can enforce that, which is why the format is documented
here and asserted on write: a plaintext value in one of those columns is a bug,
not a variant.

---

## 10. Widening a CHECK constraint

`IF NOT EXISTS` makes `CREATE TABLE` idempotent for *creation* only. Adding a
provider to the `provider_connections.provider_type` list does not alter the
constraint on a database that already has the table, and the insert fails with
`23514 check_violation` long after the change looked applied.

Apply both statements to an existing database:

```sql
ALTER TABLE provider_connections
  DROP CONSTRAINT IF EXISTS provider_connections_provider_type_check;
ALTER TABLE provider_connections
  ADD CONSTRAINT provider_connections_provider_type_check
  CHECK (provider_type IN ('vercel', 'render', 'railway', 'cloudflare',
                           'azure', 'neon', 'atlas', 'homelab'));
```

`mern_backend/src/modules/railway/migration.sql` is the runnable version, with a
pre-flight query that names any existing value the new list would reject — so
the failure happens before the constraint is rebuilt rather than during it.

The same rule applies to any other `CHECK` in this file: adding a status or a
service type is a two-step change, DDL plus constraint.

---

## 11. Indexing notes

Indexes exist for three access patterns, and nothing else is indexed
speculatively.

| Pattern | Index |
|---|---|
| Ownership scoping on every request | `idx_projects_user_id`, `idx_services_project_id`, `idx_environment_vars_service_id` |
| Deployment history, newest first | `idx_deployments_service_created` (`service_id`, `created_at DESC`) |
| Polling non-terminal deployments | `idx_deployments_status` |
| A provider account and its type | `idx_provider_connections_user_type` |
| Build output in order | `idx_deployment_logs_chronological` |

`idx_deployments_service_created` is a composite with a descending second
column because every history read is "latest for this service" — the one index
that must exist for the canvas to feel responsive.
