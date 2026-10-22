#!/usr/bin/env bash
# RETIRED 2026-10-22: the GCP project was suspended; the caller runs on DigitalOcean now.
# Kept for history only. Deploy with ./deploy.sh.
echo "✗ $(basename "$0") is retired (GCP project suspended). Use ./deploy.sh (DigitalOcean)." >&2; exit 1
# Create/replace the every-minute Cloud Scheduler job that drives /api/cron on the
# Cloud Run service (replaces the k8s CronJob). Reads CRON_SECRET from .env.gke.local
# at runtime — no secret stored in this script. Run from the repo root.
set -euo pipefail
cd "$(dirname "$0")"

PROJECT="salesnav-scraper-prod"
LOCATION="us-east4"
# Point at the stable Cloud Run URL so the cron never depends on DNS cutover.
URL="https://ai-caller-101304200155.us-east4.run.app/api/cron"

CRON="$(grep -E '^CRON_SECRET=' .env.gke.local | sed -E 's/^CRON_SECRET=//; s/^"//; s/"$//')"
[ -n "$CRON" ] || { echo "✋ CRON_SECRET not found in .env.gke.local"; exit 1; }

if gcloud scheduler jobs describe ai-caller-cron --project "$PROJECT" --location "$LOCATION" >/dev/null 2>&1; then
  CMD=update; HDR_FLAG=--update-headers
else
  CMD=create; HDR_FLAG=--headers
fi

gcloud scheduler jobs "$CMD" http ai-caller-cron \
  --project "$PROJECT" --location "$LOCATION" \
  --schedule="* * * * *" \
  --uri="$URL" \
  --http-method=GET \
  "${HDR_FLAG}=Authorization=Bearer ${CRON}" \
  --attempt-deadline=90s \
  --max-retry-attempts=1

echo "✓ Cloud Scheduler job ai-caller-cron set (every minute → $URL)"
