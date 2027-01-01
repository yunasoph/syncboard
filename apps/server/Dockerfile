# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@12.31.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json .npmrc ./
COPY packages/crdt/package.json packages/crdt/tsconfig.json packages/crdt/tsconfig.build.json ./packages/crdt/
COPY apps/server/package.json apps/server/tsconfig.json apps/server/tsconfig.build.json ./apps/server/

RUN pnpm install --frozen-lockfile --filter @syncboard/crdt... --filter @syncboard/server...

COPY packages/crdt/src ./packages/crdt/src
COPY apps/server/src ./apps/server/src

RUN pnpm --filter @syncboard/crdt build && pnpm --filter @syncboard/server build
RUN pnpm --filter @syncboard/server deploy --prod /prod/server

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
ENV HOST=0.0.0.0

COPY --from=builder --chown=node:node /prod/server ./
COPY --from=builder --chown=node:node /app/apps/server/dist ./dist

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/index.js"]
