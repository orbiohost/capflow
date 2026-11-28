# CapFlow API server (Express + Prisma). Build context is server/:
#   docker build -f api/Dockerfile -t capflow-api .
#
# Targets:
#   runner (default)  the API server
#   setup             one-off tasks: push the Prisma schema, seed presets

FROM node:22-bookworm-slim AS base
# Prisma's query engine needs OpenSSL
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY api/prisma ./api/prisma
RUN npm ci

FROM deps AS setup
COPY shared ./shared
COPY api ./api
CMD ["sh", "-c", "node api/scripts/prisma.js db push --skip-generate && node api/scripts/seed.js"]

FROM base AS runner
ENV NODE_ENV=production PORT=4000
RUN groupadd --system --gid 1001 capflow && useradd --system --uid 1001 --gid capflow capflow

COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY shared ./shared
COPY api ./api
# fonts are served to the editor preview
COPY assets ./assets

USER capflow
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "api/src/index.js"]
