# The Control API -- the only publicly reachable backend in ShipYard.
#
# Plain ESM JavaScript, so there is no build step: the only reason this has two
# stages is to install dependencies once with the full npm cache and then copy
# a production-only node_modules into a clean image.
#
# ---------------------------------------------------------------------------
# NODE_ENV is deliberately NOT set here
# ---------------------------------------------------------------------------
# `secure: isProd` in modules/auth/controller.js means NODE_ENV=production
# marks the session cookie Secure -- and a browser silently DROPS a Secure
# cookie over http://localhost, so login appears to succeed and every
# subsequent request is a 401 with nothing in the logs. The value belongs to the
# deployment, not the image: docker-compose.yml keeps it `development` for local
# HTTP, and you flip it to `production` only once TLS terminates in front.

# ===========================================================================
# Stage 1 -- production dependencies
# ===========================================================================
FROM node:22-alpine AS deps

WORKDIR /app

COPY package.json package-lock.json ./

# --omit=dev drops nothing today (there are no devDependencies) but keeps the
# image honest if a test runner is added later -- see CLAUDE.md: neither JS tree
# has one installed yet.
RUN npm ci --omit=dev && npm cache clean --force

# ===========================================================================
# Stage 2 -- runtime
# ===========================================================================
FROM node:22-alpine AS runtime

# dumb-init reaps zombies and, more importantly, forwards SIGTERM to node as
# PID 1 -- which is what lets the graceful shutdown in src/server.js actually
# run (server.close, then pool.end) instead of being killed after the 10s grace.
RUN apk add --no-cache dumb-init

WORKDIR /app

ENV PORT=3001 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

# Drop privileges. The `node` user ships with the image; nothing here writes to
# disk, so the whole tree can stay root-owned and read-only to the process.
USER node

EXPOSE 3001

# /health, NOT /ready. /ready runs `SELECT 1`, so using it here would report the
# API as unhealthy during a database blip and take the container down with it --
# and it would make the frontend's `depends_on: service_healthy` gate on Neon
# being reachable, which is not a precondition for serving the SPA.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3001)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# `node src/server.js` directly, not `npm start`: npm would sit between init and
# node and swallow the signal. Also prints the deploy routing table on boot --
# if those `deploy target ...` lines are missing from `docker compose logs
# backend`, the image predates container deploys (see CLAUDE.md).
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "src/server.js"]
