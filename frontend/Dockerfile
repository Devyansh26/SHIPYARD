# Two stages: Node builds the bundle, nginx serves it. The runtime image has no
# Node, no node_modules and no source -- ~50MB of static files and a web server.
#
# ---------------------------------------------------------------------------
# Why a server at all, instead of `vite` in a container?
# ---------------------------------------------------------------------------
# Because this is the production artifact the platform itself ships to Vercel /
# Cloudflare Pages, and nginx can additionally proxy /api to the Control API --
# which keeps the browser on one origin and therefore keeps the session cookie
# first-party. See nginx.conf.template for why that matters.

# ===========================================================================
# Stage 1 -- build
# ===========================================================================
FROM node:22-alpine AS build

WORKDIR /app

# Dependencies are copied and installed on their own so the layer is reused on
# every build that changes only src/. `npm ci` (not `install`) so the lockfile
# is authoritative and the build is reproducible.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Where the browser bundle sends API requests.
#
# UNSET (the default, and what docker-compose uses) means "same origin": paths
# stay relative and nginx proxies them. Set it only when the frontend is served
# from a different host than the API -- and then the API also needs
# FRONTEND_URL=<this origin> and COOKIE_SAMESITE=none, or every authenticated
# call answers 401.
#
# Vite inlines import.meta.env at BUILD time, so this is an ARG, not a runtime
# env var: changing it requires a rebuild (`docker compose build frontend`).
ARG VITE_BACKEND_URL=""
ENV VITE_BACKEND_URL=$VITE_BACKEND_URL

# `npm run build` is `tsc -b && vite build` -- the typecheck is deliberately
# left in, so a type error fails the image build instead of shipping.
RUN npm run build

# ===========================================================================
# Stage 2 -- serve
# ===========================================================================
FROM nginx:1.27-alpine AS runtime

# The nginx image's entrypoint runs envsubst over /etc/nginx/templates/*.template
# and writes the result to /etc/nginx/conf.d/. The FILTER is important: without
# it envsubst would also consider nginx's own $uri / $host / $scheme, and any
# that happened to exist in the environment would be blanked out.
ENV BACKEND_ORIGIN="http://backend:3001" \
    NGINX_ENVSUBST_FILTER="^BACKEND_ORIGIN$"

# Replace the stock server block rather than adding a second one, which would
# otherwise win /  by being first.
RUN rm -f /etc/nginx/conf.d/default.conf

COPY nginx.conf.template /etc/nginx/templates/shipyard.conf.template
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

# Hits the SPA shell, not /api -- this probe answers "is the web server serving
# the bundle", and must stay green while the API is down so the frontend can
# still render its own error state.
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/index.html >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
