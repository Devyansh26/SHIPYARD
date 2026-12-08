# Running ShipYard in Docker

Four services, four Dockerfiles, one `docker compose up` for the pair you
actually need day to day.

```bash
cp mern_backend/.env.example mern_backend/.env   # then fill it in
docker compose up -d --build
```

Open <http://localhost:5173>.

| Service | Dockerfile | In the default `up`? | Port |
|---|---|---|---|
| Frontend (React SPA) | `frontend/Dockerfile` | yes | 5173 → container 80 |
| Control API | `mern_backend/Dockerfile` | yes | 3001 |
| CMS (job enqueuer) | `container_management/Dockerfile` | `--profile containers` | 8000 |
| CDS (the worker) | `container_deploy/Dockerfile` | no — see below | 8002 |

```bash
docker compose logs -f                 # both services
docker compose logs -f backend         # one
docker compose ps                      # health status
docker compose down                    # stop
docker compose down -v                 # stop and drop the redis volume
docker compose up -d --build backend   # rebuild one service
```

## What the default stack looks like

```
browser ──► localhost:5173  (nginx, in the frontend container)
                 │
                 ├─ /            → the built SPA, with SPA fallback
                 │                 so /projects/:id survives a refresh
                 └─ /api/*       → proxy_pass http://backend:3001
                                       │
                                       └─► Neon / Postgres  (external)

                   localhost:3001 also published, so curl and the
                   GitHub OAuth callback reach the API directly
```

The browser talks to **one origin**. That is the point of putting nginx in
front rather than running `vite` in a container: the session cookie stays
first-party, so `COOKIE_SAMESITE=lax` is correct and no CORS negotiation
happens on the hot path. Everything the SPA needs is a static file, which is
also what the real deploy targets (Vercel, Cloudflare Pages) serve.

## Configuration

Secrets are **not** copied into `docker-compose.yml`. Each service reads the
`.env` it already validates on its own:

- `mern_backend/.env` — **required**. `src/config/env.js` parses it with Zod at
  import, so a missing `DATABASE_URL` / `JWT_SECRET` / `GITHUB_CLIENT_ID`
  crashes the container at boot naming the field. That is the design; read the
  first lines of `docker compose logs backend` and fix the named var.
- `container_management/.env` — required for `--profile containers`.
  `config.py` fails fast the same way.

Compose then overrides only the values that must differ **inside** a container
network, because a `localhost` in a `.env` means "this container", not "my
laptop":

| Var | Override | Why |
|---|---|---|
| `PORT` | `3001` / `8000` | pins the port the healthcheck probes |
| `FRONTEND_URL` | `http://localhost:5173` | CORS origin + OAuth return host |
| `CMS_BASE_URL` | `http://cms:8000` | compose service name, not localhost |
| `REDIS_URL` (CMS) | `redis://redis:6379/0` | ditto |

Host ports and `NODE_ENV` are compose-level knobs; `cp .env.example .env` at the
repo root to change them. Every one has a working default, so that file is
optional.

### Two things that will bite you

**`NODE_ENV=production` breaks login over HTTP.** `secure: isProd` in
`mern_backend/src/modules/auth/controller.js` marks the session cookie `Secure`,
and browsers silently drop a `Secure` cookie on `http://localhost`. Login then
appears to succeed and every authenticated call answers `401` with nothing in
the logs. Compose keeps `NODE_ENV=development`; flip it only once TLS
terminates in front of the API.

**A `localhost` database URL does not resolve.** If `DATABASE_URL` points at
Postgres on your machine rather than Neon, use
`host.docker.internal` — the `extra_hosts` entry on the backend service makes
that name work on Linux too, where it is not built in.

Check with:

```bash
curl -s http://localhost:5173/api/v1/health   # {"status":"ok"}   — proxy + process
curl -s http://localhost:5173/api/v1/ready    # {"status":"ready"} — plus SELECT 1
```

`/ready` is the one that proves the database is reachable from inside the
container. The healthchecks deliberately use `/health` instead, so a Neon blip
does not recycle a perfectly good API container — or, worse, make the
frontend's `depends_on: service_healthy` gate on Neon being up.

## Container deploys

```bash
docker compose --profile containers up -d --build
```

adds Redis and CMS, so a `backend` service with `deployTarget=container` can be
*enqueued*. `INTERNAL_API_KEY` in `container_management/.env` must equal
`CMS_INTERNAL_KEY` in `mern_backend/.env`, or every call arrives as
`502 CMS_UNAUTHORIZED` naming both variables.

A `202` from that path means **queued**, not deployed — the worker is what
makes it real.

**CDS is not in the root compose file, on purpose.** It drives the *host's*
Docker daemon through a bind-mounted `/var/run/docker.sock` and needs
`network_mode: host`, because after `docker run` it dials the new container's
own IP to prove the app really serves traffic. Container IPs live on `docker0`,
and Docker's iptables isolation blocks that from a user-defined bridge — so a
bridged worker would flag every healthy deployment as unreachable. Host
networking is also not something Docker Desktop provides on Windows or macOS.
Run it on the Linux host that owns the workloads:

```bash
cd container_deploy
cp .env.example .env     # point REDIS_URL at the Redis above
docker compose up -d --build
docker compose logs -f deployer
```

## Image notes

- **Frontend** — two stages, `node:22-alpine` → `nginx:1.27-alpine`. No Node,
  no `node_modules` and no source in the runtime image. `npm run build` keeps
  `tsc -b` in front of `vite build`, so a type error fails the image build
  rather than shipping. `VITE_BACKEND_URL` is a **build** ARG, since Vite
  inlines `import.meta.env`: changing it needs `docker compose build frontend`.
- **Control API** — `node:22-alpine`, production deps only, runs as the `node`
  user under `dumb-init` so `SIGTERM` reaches Node and the graceful shutdown in
  `src/server.js` (`server.close`, then `pool.end`) actually runs.
- **CMS** — `python:3.12-slim`, unprivileged user, no Docker CLI and no git: it
  only validates a job and `RPUSH`es it.
- **CDS** — `python:3.12-slim` **plus** the Docker CLI, buildx and git, and it
  stays root because `/var/run/docker.sock` is root-owned on the host.

### Stale images are the usual false bug

`CLAUDE.md` warns that a stale *process* is the most common false bug in this
repo; a stale *image* is the containerised version of it, and `docker compose
up -d` will happily reuse one. The Control API prints its routing table on
boot — if `docker compose logs backend` does not show

```
deploy target  backend   -> container via CMS at http://cms:8000 | ... | render ... | railway ...
```

the image predates your change. `docker compose up -d --build` it.
