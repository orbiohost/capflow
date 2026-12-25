# Framity client (Next.js UI only, no database, no secrets).
# Build context is the repo root, because the UI imports server/shared (presets, styles):
#   docker build -f client/Dockerfile -t framity-client .

FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
# server/shared needs zod from server/node_modules; skip scripts so Prisma isn't generated here
COPY server/package.json server/package-lock.json ./server/
COPY server/shared ./server/shared
RUN cd server && npm ci --omit=dev --ignore-scripts
COPY client/package.json client/package-lock.json client/.npmrc ./client/
RUN cd client && npm ci

FROM deps AS builder
# rewrites are baked in at build time
ARG API_URL=http://api:4000
ARG APP_URL=http://localhost:3000
# shown under Settings -> About (the image has no .git, so the deploy passes them in)
ARG BUILD_SHA=
ARG BUILD_DATE=
ENV API_URL=$API_URL APP_URL=$APP_URL NODE_ENV=production BUILD_SHA=$BUILD_SHA BUILD_DATE=$BUILD_DATE
COPY client ./client
RUN cd client && npm run build

FROM base AS runner
# asked by the server pages too (src/lib/launch.js)
ARG API_URL=http://api:4000
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 API_URL=$API_URL
RUN groupadd --system --gid 1001 framity && useradd --system --uid 1001 --gid framity framity

# standalone output mirrors the repo layout: /app/client/server.js
COPY --from=builder --chown=framity:framity /app/client/.next/standalone ./
COPY --from=builder --chown=framity:framity /app/client/.next/static ./client/.next/static
COPY --from=builder --chown=framity:framity /app/client/public ./client/public

USER framity
WORKDIR /app/client
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
