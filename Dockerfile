# syntax=docker/dockerfile:1.7
# Production image of the Al-Ramz booking platform (T8.6, ADR-049). Targets:
#   runtime  (default) the API server + the built React client. No dev tools, no npm, no Prisma CLI, non-root.
#   migrate  the Prisma CLI and the migrations, run ONCE per deploy with the DDL role (never at app boot).
# Base images are pinned by digest; Dependabot (docker ecosystem) proposes updates.
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

# ---------- 1. build: every dependency, the Prisma client, the React build ----------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV CI=true NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
# The Prisma engines download (install script, allowed in package.json "allowScripts") picks the engine for the
# system's libssl, so openssl must be present before npm ci. The schema is needed by the postinstall `prisma generate`.
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY server/prisma server/prisma
COPY server/prisma.config.mjs server/prisma.config.mjs
RUN npm ci
COPY client client
RUN npm run build -w client
COPY server server

# ---------- 2. prod-deps: only the server's runtime dependencies ----------
# --omit=optional as well as --omit=dev: @prisma/client lists `prisma` and `typescript` as OPTIONAL peers, so the lock
# file marks them (and Prisma Studio, PGlite, TypeScript's native Go compiler) "devOptional", which --omit=dev alone
# keeps. Found by the image scan on 2026-12-09 (15 HIGH Go CVEs in a compiler the app never runs). The only optional
# production package left out is pg-cloudflare (Cloudflare Workers sockets, unused on Node).
# --ignore-scripts: `postinstall: prisma generate` would need the Prisma CLI, a devDependency (review H8). The generated
# client is copied from the build stage instead. argon2 loads its bundled prebuilt binary (node-gyp-build); the boot
# test in CI proves it on linux/amd64.
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
ENV CI=true NPM_CONFIG_UPDATE_NOTIFIER=false NPM_CONFIG_FUND=false
COPY package.json package-lock.json ./
COPY server/package.json server/package.json
COPY client/package.json client/package.json
RUN npm ci --omit=dev --omit=optional --ignore-scripts --workspace server --include-workspace-root=false \
  && npm cache clean --force

# ---------- 3. migrate: Prisma CLI + migrations, nothing else ----------
FROM build AS migrate
WORKDIR /app/server
USER node
ENTRYPOINT ["npx", "--no-install", "prisma"]
CMD ["migrate", "deploy"]

# ---------- 4. runtime ----------
FROM ${NODE_IMAGE} AS runtime
# Debian security updates published after the base image was built (the scan found fixed libpam and libzstd).
# OS_UPDATES is only a cache key: CI passes a value per run, so this layer is rebuilt instead of reusing an old cached
# one without the newest fixes (found on 2026-12-19: login/passwd, CVE-2026-150246; ADR-049 update).
ARG OS_UPDATES=local
RUN echo "os updates: ${OS_UPDATES}" && apt-get update && apt-get -y upgrade && apt-get clean && rm -rf /var/lib/apt/lists/*
# npm, npx and corepack are not needed to run the app; removing them removes their bundled dependencies (and CVEs).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn*
ENV NODE_ENV=production \
    UV_THREADPOOL_SIZE=8 \
    CLIENT_DIST_DIR=/app/client/dist \
    PORT=3000
WORKDIR /app/server
COPY --from=prod-deps --chown=root:root /app/node_modules /app/node_modules
COPY --chown=root:root server/package.json ./package.json
COPY --chown=root:root server/src ./src
COPY --chown=root:root server/scripts ./scripts
COPY --from=build --chown=root:root /app/server/src/generated ./src/generated
COPY --from=build --chown=root:root /app/client/dist /app/client/dist
# Files belong to root and are read-only for the app user: a compromised process cannot rewrite its own code.
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD ["node", "scripts/healthcheck.js"]
CMD ["node", "src/server.js"]
