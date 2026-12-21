# syntax=docker/dockerfile:1.7

# ─── Stage 1: dependencies ────────────────────────────────────────────────
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps --prefer-offline --no-audit --no-fund

# ─── Stage 2: build ───────────────────────────────────────────────────────
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Prune devDependencies — runtime image stays small.
RUN npm prune --production --legacy-peer-deps

# ─── Stage 3: runtime ─────────────────────────────────────────────────────
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    LOG_LEVEL=info \
    PORT=3000

# Non-root user for production safety.
RUN addgroup -S mbe && adduser -S mbe -G mbe
COPY --from=builder --chown=mbe:mbe /app/package.json ./package.json
COPY --from=builder --chown=mbe:mbe /app/node_modules ./node_modules
COPY --from=builder --chown=mbe:mbe /app/dist ./dist
COPY --from=builder --chown=mbe:mbe /app/migrations ./migrations

USER mbe
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
