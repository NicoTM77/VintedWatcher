# syntax=docker/dockerfile:1
# The build runs on the native platform. Its result is plain JavaScript and fits every platform.
FROM --platform=$BUILDPLATFORM node:26-alpine AS build
WORKDIR /src
ENV CI=true
RUN npm install --global pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
RUN pnpm build

# The only package with native parts. It is installed on the platform of the final image.
FROM node:26-alpine AS native
WORKDIR /src
ENV CI=true
RUN npm install --global pnpm@12.31.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --prod --filter @vw/server --config.node-linker=hoisted

FROM node:26-alpine
# npm is not needed at runtime. Without it the image has less to keep up to date.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx \
  && install -d -o node -g node /data /backup
# Security fixes that are newer than the base image, and the tools for backups.
# Their version must not be older than the database in compose.yaml.
RUN apk upgrade --no-cache && apk add --no-cache postgresql18-client
WORKDIR /app
COPY --from=native /src/node_modules ./node_modules
COPY --from=build /src/apps/server/dist ./
COPY --from=build /src/apps/web/dist ./web
ARG VERSION=development
LABEL org.opencontainers.image.source=https://github.com/NicoTM77/VintedWatcher \
      org.opencontainers.image.licenses=AGPL-3.0-only \
      org.opencontainers.image.version=$VERSION
ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=128 \
    WEB_DIR=/app/web \
    DATA_DIR=/data \
    BACKUP_DIR=/backup \
    APP_VERSION=$VERSION
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --start-interval=2s \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-3000}/healthz" || exit 1
ENTRYPOINT ["node", "src/main.js"]
