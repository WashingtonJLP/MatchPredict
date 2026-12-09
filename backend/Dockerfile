FROM node:24.24.0-trixie-slim@sha256:dba4ec110a0d6a2f5c030319586a231e634325e344b80577e25f9cbf303aa6f7 AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

FROM base AS builder
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY prisma/schema.prisma ./prisma/schema.prisma
RUN ./node_modules/.bin/prisma generate
COPY nest-cli.json tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && mkdir /app/.notification-data

FROM base AS production-deps
COPY package.json package-lock.json ./
# A CLI Prisma é peer opcional do client. A imagem usa o client gerado no build.
RUN npm ci --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund
COPY --from=builder /app/node_modules/.prisma/client ./node_modules/.prisma/client
RUN node -e "require('@prisma/client'); require('bcrypt'); if (require('node:fs').existsSync('node_modules/prisma')) process.exit(1)"

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /usr/local/bin/node /usr/local/bin/node
COPY --from=builder /app/dist ./dist
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=builder --chown=1000:1000 /app/.notification-data /app/.notification-data
USER 1000:1000
EXPOSE 3000
CMD ["/usr/local/bin/node", "dist/main"]
