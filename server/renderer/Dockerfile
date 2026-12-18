# Framity renderer: a Chromium that opens projects for AI assistants while the editor is closed.
# Build context is server/:
#   docker build -f renderer/Dockerfile -t framity-renderer .

FROM node:22-bookworm-slim

# Debian's Chromium plays H.264 and AAC (Playwright's and "Chrome for Testing" do not). The fonts are
# for scripts and emoji the editor's own web fonts don't have.
RUN apt-get update && apt-get install -y --no-install-recommends \
      chromium ca-certificates fonts-noto-core fonts-noto-cjk fonts-noto-color-emoji \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production RENDERER_HOST=0.0.0.0 RENDERER_PORT=8787 CHROMIUM_PATH=/usr/bin/chromium \
    # Chromium's own sandbox needs rights a container doesn't have. Instead the container is the
    # sandbox: no secrets in it, no root, no capabilities, and a proxy as its browsers' only way out
    RENDERER_NO_SANDBOX=1

RUN groupadd --system --gid 1001 framity \
    && useradd --system --uid 1001 --gid framity --create-home --home-dir /home/framity framity
WORKDIR /app
COPY renderer/renderer.js ./renderer.js
COPY renderer/package.json ./package.json

USER framity
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:8787/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "renderer.js"]
