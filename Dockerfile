# Ortus AI Caller — container image for GKE (self-hosted, replacing Vercel).
# Multi-stage: install deps → next build (standalone) → tiny runtime image that
# runs the bundled server. Real secrets are injected at runtime from the k8s
# Secret; the build only needs placeholders so module-load doesn't throw.

# ── deps ─────────────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ── build ────────────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Guarantee a public/ dir exists even if the app ships none, so the runtime COPY
# below never fails (and it's there if assets get added later).
RUN mkdir -p public
# Placeholders inlined on the build command (not ENV, so they don't persist in
# the image) so lib/db.ts — which throws if DATABASE_URL is unset — and next-auth
# don't fail during `next build`'s page collection. The k8s Secret supplies the
# real values at runtime; nothing server-side is baked into the output.
RUN DATABASE_URL="postgres://build:build@localhost:5432/build" \
    AUTH_SECRET="build-time-placeholder" \
    npm run build

# ── runtime ──────────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# Non-root user.
RUN groupadd -g 1001 nodejs && useradd -u 1001 -g nodejs -m nextjs
# The standalone server + its minimal node_modules, plus static assets & public.
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# Every-minute /api/cron trigger (CRON_LOOP=1), see scripts/cron-loop.mjs.
COPY --from=builder --chown=nextjs:nodejs /app/scripts/cron-loop.mjs ./cron-loop.mjs
USER nextjs
EXPOSE 3000
# The loop exits at once unless CRON_LOOP=1; exec keeps the server as PID 1.
CMD ["sh", "-c", "node cron-loop.mjs & exec node server.js"]
