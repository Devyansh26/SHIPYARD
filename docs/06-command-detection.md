# 06 — Command Detection

> [!IMPORTANT]
> **Unlike `01`–`05`, this document describes code that is shipped and running.**
> Those files are the authored LLD for a different (MongoDB / TypeScript) target
> design. This one documents `mern_backend/src/modules/detect/` and
> `frontend/src/canvas/DetectCommands.tsx` as they actually exist. If it and the
> code ever disagree, the code wins and this file is the bug.

---

## 1. What problem this solves

A service node needs an **install**, **build**, **start** and sometimes a
**pre-deploy** command before it can deploy anywhere. Until now every one of
those was an empty text box, which meant the user had to know that

- a repo with `bun.lock` must be installed with `bun install`, not `npm install`
  — npm will happily produce a different dependency tree;
- a Vite frontend has **no** start command (the host serves `dist/`), while an
  Express backend has no build command;
- a Next.js app must **not** have an output directory set, or Vercel deploys a
  build whose pages fail at runtime;
- a Django app needs `migrate` as a *pre-deploy* step and `collectstatic` as
  the build, and its `gunicorn` target is a package name buried in `manage.py`;
- Render rejects a deploy outright with `RENDER_START_COMMAND_REQUIRED` if the
  start command is blank on a non-Docker runtime.

All of that is derivable from the files in the repository. ShipYard already
holds a GitHub token with `repo` scope for every signed-in user, so it can just
read them.

**The feature:** a *Confirm & detect commands* button next to **Root directory**
on every node's Settings tab. It reads that one directory of the repository and
fills in the commands it implies. The user can edit or ignore everything it
suggests — detection produces **defaults, never decisions**.

---

## 2. End-to-end flow

```
 Settings tab (right panel)
 ┌───────────────────────────────────────────────┐
 │ Source                                        │
 │   Repository   acme/web                       │
 │   Branch       main                           │
 │   Root dir     apps/api        ← user types   │
 │   [ Confirm & detect commands ]  ← clicks     │
 └──────────────────┬────────────────────────────┘
                    │  GET .../detect?rootDirectory=apps/api&branch=main
                    ▼
 Control API  modules/detect/routes.js
   1. getService(userId, projectId, serviceId)      ← ownership, in SQL
   2. parseRepository(query.repository ?? row)      ← owner/repo
   3. loadGithubToken(userId)                       ← decrypt, server-side only
                    │
                    ▼
            modules/detect/reader.js
   4. GET /repos/acme/web/contents/apps/api?ref=main   ← the service directory
   5. GET /repos/acme/web/contents/?ref=main           ← the repo root (monorepo)
   6. readRepoFile(...) × 0-3                          ← only the manifests needed
                    │
                    ▼
            modules/detect/engine.js   (pure — no GitHub, no SQL)
   7. ecosystem → package manager → framework → commands
                    │
                    ▼
            { detection: { … } }  200
                    │
                    ▼
 DetectCommands.tsx  →  SettingsTab.planDetection()  →  form state
                        (the user then presses Save)
```

**Nothing is written by this endpoint.** It is a `GET`; it mutates no row and
calls no provider. The suggestion lands in React state and the existing
`PATCH /projects/:p/services/:s` is still what persists it. That is why the
button can be pressed against a root directory the user has typed but not
saved: the query carries the unsaved value, and a result the user dislikes
costs nothing.

---

## 3. HTTP surface

### `GET /api/v1/projects/:projectId/services/:serviceId/detect`

Session cookie (or an MCP Bearer token) like every other user route.
Mounted in `src/app.js` next to the other per-service routers, with
`Router({ mergeParams: true })`.

| Query param | Required | Falls back to | Why it exists |
|---|---|---|---|
| `rootDirectory` | no | `services.root_directory` | The button sits next to that input; the user expects the directory on screen, not the one in the database |
| `branch` | no | `services.branch`, then the repo default | Same reason |
| `repository` | no | `services.repository` | Same reason |

The schema is `.strict()`, so an unknown param is a 400 `VALIDATION_ERROR`
rather than a silently ignored typo.

#### Success — `200`

```json
{
  "detection": {
    "repository": "acme/web",
    "branch": "main",
    "rootDirectory": "apps/api",

    "detected": true,
    "ecosystem": "node",
    "ecosystemLabel": "Node.js",
    "runtime": "node",
    "packageManager": "bun",
    "framework": "nestjs",
    "frameworkLabel": "NestJS",
    "frameworkPreset": "",
    "serves": "backend",

    "commands": {
      "installCommand": "bun install",
      "buildCommand": "bun run build",
      "startCommand": "node dist/main",
      "preDeployCommand": "bun run migrate"
    },
    "outputDirectory": "dist",
    "dockerfile": "Dockerfile",
    "confidence": "high",

    "signals": ["Dockerfile", "package.json", "bun.lock (repo root)", "dependency @nestjs/core@^10", "scripts.build"],
    "warnings": [],
    "files": ["Dockerfile", "nest-cli.json", "package.json", "src", "tsconfig.json"]
  }
}
```

Field notes that matter:

- **`null` in `commands` is an answer, not a gap.** A Vite build genuinely has
  no start command; inventing `node index.js` for it would produce a container
  that boots, serves nothing, and passes no health check.
- **`detected: false`** means nothing recognisable was in that directory.
  `ecosystem` is then `null` and `warnings` says what to do about it. This is
  still a `200` — the directory was read successfully, it just has no manifest.
- **`runtime`** is the Render runtime slug (`modules/render/config.js`
  `RUNTIMES`), so the Render form can preselect it. Anything with no native
  Render runtime reports `docker`, which is the honest answer.
- **`frameworkPreset`** is deliberately the slug Vercel *and* Cloudflare Pages
  already use, so it drops into either picker with no translation table. `''`
  means "no preset fits".
- **`signals`** is the audit trail: every fact the result was built from, in the
  order it was found. The UI prints it verbatim under *Based on*, which is what
  makes a wrong answer debuggable by the user rather than only by us.
- **`files`** is capped at 60 names. It exists so the UI can say what it saw
  when it found nothing.

#### Errors

| Status | Code | Cause |
|---|---|---|
| 400 | `VALIDATION_ERROR` | unknown or malformed query param |
| 400 | `UNSUPPORTED_SERVICE_TYPE` | a `database` or `resource` node — neither has a repository |
| 400 | `REPOSITORY_REQUIRED` / `REPOSITORY_INVALID` | from `parseRepository` |
| 400 | `ROOT_DIRECTORY_NOT_A_DIRECTORY` | the path points at a file |
| 401 | `GITHUB_TOKEN_MISSING` | no stored GitHub token — the user must sign in again |
| 404 | `NOT_FOUND` | unknown or unowned project/service (never 403 — existence is not leaked) |
| 404 | `ROOT_DIRECTORY_NOT_FOUND` | the directory is absent on that branch |
| 404 | `BRANCH_NOT_FOUND` | the *root* listing 404'd, so it is the ref that is wrong |
| 429 | `GITHUB_RATE_LIMITED` | forwarded from GitHub |
| 502 | `GITHUB_API_ERROR` | anything else from GitHub |

The last two distinctions are the point of `reader.js`: GitHub answers **404
for both a bad path and a bad ref**, so the error message has to name whichever
one the caller could plausibly have got wrong. A 404 on a subdirectory means
the path; a 404 on the repo root means the branch.

---

## 4. Module layout and why it is split this way

```text
mern_backend/src/modules/detect/
├── rules.js     # data only — package managers, frameworks, ecosystems
├── engine.js    # pure: (listing, readers) → detection. No GitHub, no SQL.
├── reader.js    # GitHub ↔ engine, and GitHub's errors → ShipYard's codes
├── routes.js    # the HTTP shell: auth, ownership, query overrides
└── __tests__/detect.test.js   # 39 cases, no network
```

The split is load-bearing, not decorative:

- **`engine.js` imports nothing but `rules.js`** — not `config/env.js`, not
  `db/pool.js`, not the GitHub client. That is why its tests need no boot env,
  no Postgres and no token, and why thirty-odd stacks can be covered in
  milliseconds. Keep it that way: the moment the engine reaches for a token it
  stops being testable.
- **`rules.js` is the part that dates.** A new package manager or framework is
  one row there, never a branch in the engine.
- **`reader.js` takes its GitHub client as a parameter** (`client = { contents,
  readFile }`), which is what makes the 404-mapping and the monorepo
  second-listing testable without module mocks.

Also added, in `src/modules/auth/github.js` — because
`mern_backend/CLAUDE.md` says new GitHub calls belong on the exported `github`
object rather than inline `fetch`:

- `github.contents(token, owner, repo, path, ref)` — one directory listing (an
  array) or one file's metadata (an object). **The Contents API, not the Git
  Trees API:** trees are recursive and come back `truncated` on a large repo,
  while this reads exactly the directory asked for at any repo size.
- `readRepoFile(token, owner, repo, path, ref)` — one file's text, or `null`
  when it is absent, is a directory, or exceeds the 1 MB inline cap. A 404 is
  `null`; a rate limit still throws, because reporting "absent" for a file that
  exists would silently produce wrong commands.

Path segments are encoded **individually**, so `apps/my service/api` becomes
`apps/my%20service/api` and not one escaped blob, and a branch containing a
slash (`feature/new-ui`) stays a query value.

---

## 5. Request cost

| Repository shape | GitHub calls |
|---|---|
| Root directory `.` | 1 listing + 0–3 file reads |
| Subdirectory (monorepo) | 2 listings + 0–3 file reads |

Worst case is five requests against a 5,000/hour authenticated budget. The
second listing is fetched **only** for a subdirectory and only to find a
lockfile the monorepo keeps at the top; if it fails the request still succeeds
with the package manager defaulted, because a missing lockfile is a smaller
problem than a failed detection.

---

## 6. The detection rules

### 6.1 Order of ecosystems

`package.json` → Python installers → everything else → static → Dockerfile → nothing.

Node goes first because a `package.json` is the strongest single signal there
is, and a polyglot repo (a Python API with a JS build step, say) is far more
often deployed as the Node app that owns the directory.

**A Dockerfile is the *last* resort, not the first check.** When a stack was
also detected, its native commands are more useful than "the image runs
itself" — but the Dockerfile is still reported in `dockerfile`, and the UI
offers switching the runtime to Docker instead.

### 6.2 Node package manager — precedence, and why

1. **`packageManager` in `package.json`** (corepack). Binding by design: a repo
   declaring `pnpm@9` with a stale `package-lock.json` still has to be
   installed with pnpm.
2. **A lockfile in the service directory**, most specific first:
   `bun.lock`/`bun.lockb` → `pnpm-lock.yaml` → `yarn.lock` →
   `package-lock.json`/`npm-shrinkwrap.json`.
3. **A lockfile at the repository root.** This is the monorepo case and the
   reason two listings are fetched: a workspace keeps `bun.lock` at the top and
   `package.json` in `apps/web`, so deciding from the service directory alone
   picks npm for every bun workspace in existence.
4. **npm**, with `no lockfile — defaulting to npm` in `signals` so the guess is
   visible.

Commands are the explicit form for every manager — `npm run start`,
`bun run start`, never `npm start`. Both work everywhere, and the explicit form
is identical across the four, so what the user sees differs only in the binary,
which is the one thing that actually changed.

`npm install` rather than `npm ci`: `ci` is the correct install for a lockfile
but hard-fails when the lockfile is even slightly out of sync, and a user
pasting a command into a deploy wants the forgiving one.

### 6.3 Node framework

First match wins, so specific beats generic — `@sveltejs/kit` is checked before
`vite`, which SvelteKit also depends on. Each rule matches on a dependency name
(across `dependencies`, `devDependencies` and `peerDependencies`) or a config
file, and carries its own output directory and whether it `serves` a frontend
or a backend.

Two rules deserve their own note:

- **Next.js has `outputDirectory: null` on purpose.** Vercel manages `.next`
  itself and pinning an output directory produces a build whose pages fail with
  `MIDDLEWARE_INVOCATION_FAILED` — the same trap the Settings tab already warns
  about in prose.
- **A frontend framework with no explicit `start` script gets no start
  command.** The host serves the build output. Only an *explicit* `scripts.start`
  or a framework convention (`node dist/main` for Nest) produces one.

### 6.4 Start command priority (Node)

1. `scripts.start` → `<pm> run start` — confidence **high**
2. the framework's own convention — **medium**
3. `package.json` `"main"` → `node <main>` — **medium**
4. a conventional entry file present in the listing (`server.js`, `index.js`,
   `app.js`, `main.js`, `src/index.js`, `src/server.js`) → **low**

**`scripts.dev` is never used.** It is a watcher, and running one in production
is the single most common reason a deploy looks healthy and serves nothing.

### 6.5 Python

Installer, most specific first — `uv.lock` → `poetry.lock` → `Pipfile` →
`requirements.txt` → `pyproject.toml` → `setup.py`. A repo with both `uv.lock`
and `requirements.txt` is a uv project that also exports a requirements file,
so uv has to win.

Framework comes from the dependency text, and each one brings its whole command
set:

| Detected | build | pre-deploy | start |
|---|---|---|---|
| Django (`manage.py` + django) | `collectstatic --noinput` | `migrate --noinput` | `gunicorn <pkg>.wsgi:application --bind 0.0.0.0:$PORT` |
| FastAPI / uvicorn | — | — | `uvicorn <module>:app --host 0.0.0.0 --port $PORT` |
| Flask / gunicorn | — | — | `gunicorn <module>:app --bind 0.0.0.0:$PORT` |
| Streamlit | — | — | `streamlit run <entry> --server.port $PORT --server.address 0.0.0.0` |

**Django's project package is read out of `manage.py`**, from the
`DJANGO_SETTINGS_MODULE` default. One file read beats listing every top-level
directory hunting for a `wsgi.py`. If it cannot be read, the start command is
left **blank with a warning that names the shape to use** — a guessed package
name would produce a command that fails at boot with a traceback nobody reads.
That is the general principle here: *no command is better than a plausible
wrong one.*

### 6.6 Other ecosystems

| Manifest | Ecosystem | Render runtime | Notes |
|---|---|---|---|
| `go.mod` | Go | `go` | binary named from the module path's last segment |
| `Cargo.toml` | Rust | `rust` | binary named from `[package] name` |
| `Gemfile` | Ruby | `ruby` | a Rails layout adds `assets:precompile` + `db:migrate` |
| `mix.exs` | Elixir | `elixir` | |
| `composer.json` | PHP | `docker` | `artisan` present → Laravel, with `migrate --force` |
| `pom.xml` | Java (Maven) | `docker` | |
| `build.gradle` | Java (Gradle) | `docker` | |
| `*.csproj` / `global.json` | .NET | `docker` | |
| `deno.json` | Deno | `docker` | |
| `index.html`, no manifest | Static site | `docker` | already built; `outputDirectory: '.'` |
| `Dockerfile` alone | Docker | `docker` | the image's own ENTRYPOINT/CMD runs it |

Where a start command can only be written with a wildcard
(`java -jar target/*.jar`), it is emitted **with a warning** that it needs a
shell that expands it — true, actionable, and better than omitting the only
command there is.

### 6.7 `confidence`

| Value | Means | Shown as |
|---|---|---|
| `high` | read from the repository (explicit script, or a name parsed out of a manifest) | "Read from the repository." |
| `medium` | a manifest was found but the command follows convention | "Partly inferred — check it before deploying." |
| `low` | guessed from loose signals | "Mostly guessed. Treat it as a starting point." |

---

## 7. Frontend

### 7.1 Where it lives

`frontend/src/canvas/DetectCommands.tsx`, rendered inside the **Source** section
of `canvas/SettingsTab.tsx`, directly under the Root directory input — because
confirming the root directory and detecting the stack are the same action from
the user's point of view.

It is a separate file rather than more of `SettingsTab.tsx` (already ~1,800
lines), and it is **presentational plus the one fetch**. It does not know what a
Vercel install command is.

### 7.2 Who maps what — `plan` / `onApply`

The same detected build command lands somewhere different per provider:

| Service type / target | Fields detection writes |
|---|---|
| `frontend` → Vercel | `installCommand`, `buildCommand`, `outputDirectory`, `startCommand`, `framework` |
| `frontend` → Cloudflare Pages | `cfBuildCommand`, `cfDestinationDir`, `cfFramework` |
| `backend` → container / Railway / Azure | `buildCommand`, `startCommand`, `preDeployCommand` |
| `backend` → Render | the three above **plus** `renderRuntime` |

Cloudflare Pages is the one that would be easy to get wrong: it reads **only**
`service_config.cloudflare` (`modules/cloudflare/config.js`), never the
`build_command` column — so writing the column for a Pages service would change
nothing the deploy reads *and* show up in no field on the form. The rule is
therefore: **never write a field the active form does not render.**

That knowledge lives in `SettingsTab.planDetection()`, which the panel receives
as a `plan(detection) => ApplyRow[]` prop. `ApplyRow.key` is typed as a plain
`string` so `DetectCommands.tsx` need not import `FormState`; `planDetection`
is the only producer and only ever emits a `TextField` (the `FormState` keys
whose values are strings).

A detected framework preset or Render runtime is only applied **if the relevant
dropdown actually offers it** (checked against the lists from
`GET /connections/cloudflare/options` and `/connections/render/options`, with
module-level fallbacks). Setting a value no `<option>` matches leaves the select
blank, which reads to the user as "my preset was cleared".

### 7.3 Apply semantics

A row is produced only when detection has a value **and** it differs from what
the field currently holds, so *"nothing to change"* is a visible, honest
outcome rather than a no-op button.

Rows are then split:

- **empty fields** → `Fill N empty fields`
- **fields that already hold something different** → shown with the current
  value struck through, and only replaced by the explicit `Replace all N`

Hand-written commands are never silently overwritten. This mirrors what the
Cloudflare framework-preset dropdown in the same file already does.

The rows recompute on every render, so editing a command field updates what the
card says it would change with **no second request to GitHub**.

### 7.4 Automatic first run

A node that has nothing configured yet detects **once, unprompted** on mount:

```
kind is frontend|backend
  && service.repository is set
  && service.buildCommand  === ''
  && service.startCommand  === ''
  && service_config.vercel.installCommand    === ''
  && service_config.cloudflare.buildCommand  === ''
```

That is the whole point of the feature — arriving at the tab with the commands
already filled in. A service with *any* command set is one the user has already
been through, so it is left alone and the button is theirs to press.

The condition reads the **saved row**, not the form, so typing cannot flip it,
and a `useRef` guard makes it one-shot: `detect` changes identity whenever the
root directory is edited, and re-running on that would overwrite fields
mid-keystroke.

---

## 8. Testing

```bash
cd mern_backend
npm test     # node --test "src/**/__tests__/*.test.js"  — 58 cases
```

`npm test` is new; four `node:test` files already existed with no way to run
them all. No runner was installed and none was added — `node:test` is built in.

| File | Covers |
|---|---|
| `modules/detect/__tests__/detect.test.js` | 31 engine cases (every ecosystem above, precedence, the monorepo lockfile, malformed `package.json`, empty and unknown directories) + 8 reader cases (404 → `ROOT_DIRECTORY_NOT_FOUND` vs `BRANCH_NOT_FOUND`, the file-not-a-directory rejection, the degrading root listing, non-404 propagation) |
| `modules/auth/__tests__/github.test.js` | 7 cases over the real client with `fetch` stubbed: per-segment path encoding, the root `/contents/` form, base64 decode, `null` for missing/directory/over-size, and that a rate limit throws rather than reporting "absent" |

The frontend has no test runner (unchanged); it is covered by `tsc -b` and
`oxlint`, both of which pass clean, and `DetectCommands.tsx` adds no lint
warnings.

---

## 9. Extending it

Adding a **framework**: one entry in `NODE_FRAMEWORKS` in `rules.js` — `deps`,
`configFiles`, `outputDirectory`, `serves`, and the Vercel/Cloudflare `preset`
slug if one fits. Order matters: put it before anything more generic that it
depends on. No change to `engine.js`, `reader.js`, `routes.js` or any frontend
file.

Adding an **ecosystem**: one entry in `ECOSYSTEMS` with its `manifests`,
`install` / `build` / `start` and the Render `runtime` slug. Only reach into
`detectOther()` if it needs a name parsed out of its manifest, the way Go and
Rust do.

Adding a **package manager**: one entry in `NODE_PACKAGE_MANAGERS` with its
lockfile names, `install` and `run`.

Two things to preserve while doing any of that:

1. **`engine.js` must keep importing nothing but `rules.js`.** Its testability
   is the whole reason the detection logic is not in the route.
2. **Prefer a blank command with a warning over a plausible guess.** A wrong
   command fails at deploy time with a provider error; a blank one fails here,
   where the user is already looking at the field.

---

## 10. Files touched

| File | Change |
|---|---|
| `mern_backend/src/modules/detect/rules.js` | new — detection tables |
| `mern_backend/src/modules/detect/engine.js` | new — pure detection |
| `mern_backend/src/modules/detect/reader.js` | new — GitHub ↔ engine, error mapping |
| `mern_backend/src/modules/detect/routes.js` | new — the endpoint |
| `mern_backend/src/modules/detect/__tests__/detect.test.js` | new — 39 cases |
| `mern_backend/src/modules/auth/__tests__/github.test.js` | new — 7 cases |
| `mern_backend/src/modules/auth/github.js` | added `github.contents` + `readRepoFile` |
| `mern_backend/src/app.js` | mounted the detect router |
| `mern_backend/package.json` | added the `test` script |
| `frontend/src/canvas/DetectCommands.tsx` | new — button, result card, apply |
| `frontend/src/canvas/SettingsTab.tsx` | `planDetection`, `applyDetection`, `autoDetect`, renders the panel |
| `frontend/src/api.ts` | `api.detectStack()` |
| `frontend/src/lib/types.ts` | `StackDetection`, `DetectedCommands` |
