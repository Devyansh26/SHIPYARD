// The detection tables. Data only — `engine.js` is the logic that reads them.
//
// Kept separate because this is the part that dates: a new package manager or
// a new framework is one row here, not a branch in the engine. Everything a
// rule needs to produce a command lives on the rule itself.

/**
 * Node package managers, most specific lockfile first.
 *
 * `run` is spelled out (`npm run start`, not `npm start`) for every manager on
 * purpose. Both forms work everywhere, and the explicit one is identical
 * across the four — so the commands a user sees differ only in the binary,
 * which is the one thing that actually changed.
 */
export const NODE_PACKAGE_MANAGERS = [
  { id: 'bun', lockfiles: ['bun.lock', 'bun.lockb'], install: 'bun install', run: (s) => `bun run ${s}` },
  { id: 'pnpm', lockfiles: ['pnpm-lock.yaml'], install: 'pnpm install', run: (s) => `pnpm run ${s}` },
  { id: 'yarn', lockfiles: ['yarn.lock'], install: 'yarn install', run: (s) => `yarn run ${s}` },
  {
    id: 'npm',
    lockfiles: ['package-lock.json', 'npm-shrinkwrap.json'],
    // `npm ci` is the correct install for a lockfile, but it hard-fails when
    // the lockfile is even slightly out of sync with package.json. A user
    // pasting these into a deploy wants the forgiving one.
    install: 'npm install',
    run: (s) => `npm run ${s}`,
  },
];

export const DEFAULT_NODE_PACKAGE_MANAGER = NODE_PACKAGE_MANAGERS.find((p) => p.id === 'npm');

/**
 * Node frameworks, in match order — the first hit wins, so the specific ones
 * come before the generic ones (`@sveltejs/kit` before `vite`, which SvelteKit
 * also depends on).
 *
 * `preset` is deliberately the slug Vercel and Cloudflare Pages already use
 * (`modules/cloudflare/config.js`, and the `FRAMEWORKS` list in the Settings
 * tab), so a detected framework drops straight into either picker with no
 * translation table.
 *
 * `outputDirectory: null` means "do not set one" rather than "unknown" — see
 * the Next.js note.
 */
export const NODE_FRAMEWORKS = [
  {
    id: 'nextjs',
    preset: 'nextjs',
    label: 'Next.js',
    deps: ['next'],
    configFiles: ['next.config.js', 'next.config.mjs', 'next.config.ts'],
    // Left null on purpose. Vercel manages `.next` itself and pinning an
    // output directory produces a build whose pages fail at runtime — the
    // same trap the Settings tab warns about.
    outputDirectory: null,
    serves: 'frontend',
  },
  {
    id: 'nuxt',
    preset: 'nuxtjs',
    label: 'Nuxt',
    deps: ['nuxt', 'nuxt3'],
    configFiles: ['nuxt.config.js', 'nuxt.config.ts'],
    outputDirectory: '.output/public',
    serves: 'frontend',
  },
  {
    id: 'sveltekit',
    preset: 'svelte',
    label: 'SvelteKit',
    deps: ['@sveltejs/kit'],
    configFiles: ['svelte.config.js'],
    outputDirectory: 'build',
    serves: 'frontend',
  },
  {
    id: 'remix',
    preset: 'remix',
    label: 'Remix',
    deps: ['@remix-run/dev', '@remix-run/node', '@remix-run/react'],
    configFiles: ['remix.config.js'],
    outputDirectory: 'build/client',
    serves: 'frontend',
  },
  {
    id: 'astro',
    preset: 'astro',
    label: 'Astro',
    deps: ['astro'],
    configFiles: ['astro.config.mjs', 'astro.config.ts', 'astro.config.js'],
    outputDirectory: 'dist',
    serves: 'frontend',
  },
  {
    id: 'gatsby',
    preset: '',
    label: 'Gatsby',
    deps: ['gatsby'],
    configFiles: ['gatsby-config.js', 'gatsby-config.ts'],
    outputDirectory: 'public',
    serves: 'frontend',
  },
  {
    id: 'angular',
    preset: 'angular',
    label: 'Angular',
    deps: ['@angular/core'],
    configFiles: ['angular.json'],
    outputDirectory: 'dist',
    serves: 'frontend',
  },
  {
    id: 'create-react-app',
    preset: 'create-react-app',
    label: 'Create React App',
    deps: ['react-scripts'],
    configFiles: [],
    outputDirectory: 'build',
    serves: 'frontend',
  },
  {
    id: 'nestjs',
    preset: '',
    label: 'NestJS',
    deps: ['@nestjs/core'],
    configFiles: ['nest-cli.json'],
    outputDirectory: 'dist',
    serves: 'backend',
    // Nest compiles to dist/ and its generated package.json has no `start`
    // that works in production, so name the artefact directly.
    fallbackStart: 'node dist/main',
  },
  {
    id: 'vite',
    preset: 'vite',
    label: 'Vite',
    deps: ['vite'],
    configFiles: ['vite.config.js', 'vite.config.ts', 'vite.config.mjs'],
    outputDirectory: 'dist',
    serves: 'frontend',
  },
  {
    id: 'vue-cli',
    preset: 'vue',
    label: 'Vue CLI',
    deps: ['@vue/cli-service'],
    configFiles: ['vue.config.js'],
    outputDirectory: 'dist',
    serves: 'frontend',
  },
  { id: 'nitro', preset: '', label: 'Nitro', deps: ['nitropack'], configFiles: [], outputDirectory: null, serves: 'backend' },
  { id: 'hono', preset: '', label: 'Hono', deps: ['hono'], configFiles: [], outputDirectory: null, serves: 'backend' },
  { id: 'fastify', preset: '', label: 'Fastify', deps: ['fastify'], configFiles: [], outputDirectory: null, serves: 'backend' },
  { id: 'koa', preset: '', label: 'Koa', deps: ['koa'], configFiles: [], outputDirectory: null, serves: 'backend' },
  { id: 'express', preset: '', label: 'Express', deps: ['express'], configFiles: [], outputDirectory: null, serves: 'backend' },
];

/** Entry files tried, in order, for a Node service whose package.json has no `start`. */
export const NODE_ENTRY_FILES = ['server.js', 'index.js', 'app.js', 'main.js', 'src/index.js', 'src/server.js'];

/**
 * Python dependency installers, most specific first. A repo with both
 * `uv.lock` and `requirements.txt` is a uv project that also exports a
 * requirements file, so uv has to win.
 */
export const PYTHON_INSTALLERS = [
  { id: 'uv', files: ['uv.lock'], install: 'uv sync --frozen' },
  { id: 'poetry', files: ['poetry.lock'], install: 'poetry install --no-root' },
  { id: 'pipenv', files: ['Pipfile.lock', 'Pipfile'], install: 'pipenv install --deploy' },
  { id: 'pip', files: ['requirements.txt'], install: 'pip install -r requirements.txt' },
  { id: 'pep621', files: ['pyproject.toml'], install: 'pip install .' },
  { id: 'setuptools', files: ['setup.py'], install: 'pip install .' },
];

/** Python module paths tried, in order, when guessing an ASGI/WSGI entrypoint. */
export const PYTHON_ENTRY_CANDIDATES = [
  { file: 'main.py', module: 'main' },
  { file: 'app.py', module: 'app' },
  { file: 'asgi.py', module: 'asgi' },
  { file: 'wsgi.py', module: 'wsgi' },
  { file: 'server.py', module: 'server' },
];

/**
 * Non-Node, non-Python ecosystems.
 *
 * `runtime` is the Render runtime slug (`modules/render/config.js` RUNTIMES),
 * so the Settings tab can preselect it. Anything with no Render runtime maps to
 * `docker`, which is the honest answer: Render can only run it from an image.
 */
export const ECOSYSTEMS = [
  {
    id: 'go',
    label: 'Go',
    runtime: 'go',
    manifests: ['go.mod'],
    install: null,
    build: 'go build -o app .',
    start: './app',
  },
  {
    id: 'rust',
    label: 'Rust',
    runtime: 'rust',
    manifests: ['Cargo.toml'],
    install: null,
    build: 'cargo build --release',
    start: './target/release/app',
  },
  {
    id: 'ruby',
    label: 'Ruby',
    runtime: 'ruby',
    manifests: ['Gemfile'],
    install: 'bundle install',
    build: null,
    start: 'bundle exec rackup -o 0.0.0.0 -p $PORT',
  },
  {
    id: 'elixir',
    label: 'Elixir',
    runtime: 'elixir',
    manifests: ['mix.exs'],
    install: 'mix deps.get --only prod',
    build: 'MIX_ENV=prod mix compile',
    start: 'MIX_ENV=prod mix phx.server',
  },
  {
    id: 'php',
    label: 'PHP',
    runtime: 'docker',
    manifests: ['composer.json'],
    install: 'composer install --no-dev --optimize-autoloader',
    build: null,
    start: 'php -S 0.0.0.0:$PORT -t public',
  },
  {
    id: 'maven',
    label: 'Java (Maven)',
    runtime: 'docker',
    manifests: ['pom.xml'],
    install: null,
    build: 'mvn -B -DskipTests package',
    start: 'java -jar target/*.jar',
  },
  {
    id: 'gradle',
    label: 'Java (Gradle)',
    runtime: 'docker',
    manifests: ['build.gradle', 'build.gradle.kts'],
    install: null,
    build: './gradlew build -x test',
    start: 'java -jar build/libs/*.jar',
  },
  {
    id: 'dotnet',
    label: '.NET',
    runtime: 'docker',
    manifests: ['global.json'],
    manifestGlob: /\.(csproj|fsproj|sln)$/i,
    install: 'dotnet restore',
    build: 'dotnet publish -c Release -o out',
    start: 'dotnet out/*.dll',
  },
  {
    id: 'deno',
    label: 'Deno',
    runtime: 'docker',
    manifests: ['deno.json', 'deno.jsonc', 'deno.lock'],
    install: 'deno install',
    build: null,
    start: 'deno task start',
  },
];

/** Files that mean "this directory is a built site, not a build" when nothing else matched. */
export const STATIC_MARKERS = ['index.html'];

export const DOCKERFILE_NAMES = ['Dockerfile', 'dockerfile', 'Containerfile'];
