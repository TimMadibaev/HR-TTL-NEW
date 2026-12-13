FROM node:22-bookworm-slim AS build

RUN corepack enable
WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/background/package.json packages/background/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/runtime-config/package.json packages/runtime-config/package.json
RUN --mount=type=cache,id=ttl-hr-pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile \
      --fetch-timeout 600000 \
      --fetch-retries 5 \
      --network-concurrency 8

COPY apps apps
COPY packages packages
ENV API_INTERNAL_ORIGIN=http://api:3001
RUN pnpm build

FROM node:22-bookworm-slim AS runtime

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable

ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
RUN mkdir -p /data/documents/exports && chown -R node:node /data/documents

USER node

