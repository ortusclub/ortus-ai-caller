#!/usr/bin/env bash
# RETIRED 2026-10-22: the GCP project was suspended; the caller runs on DigitalOcean now.
# Kept for history only. Deploy with ./deploy.sh.
echo "✗ $(basename "$0") is retired (GCP project suspended). Use ./deploy.sh (DigitalOcean)." >&2; exit 1
# Deploy the AI Caller to Cloud Run in us-east4 (close to Vapi/Twilio — fixes the
# Singapore latency), wired to the US Cloud SQL instance ai-caller-us.
#
# Reads secrets at runtime from .env.gke.local (gitignored) — none are stored in
# this script. The DB password for the US instance is read from the migration
# temp file. Run from the repo root:  bash deploy-cloudrun.sh
set -euo pipefail
cd "$(dirname "$0")"

PROJECT="salesnav-scraper-prod"
REGION="us-east4"
USCONN="${PROJECT}:${REGION}:ai-caller-us"
IMAGE="asia-southeast1-docker.pkg.dev/${PROJECT}/salesnav-images/ai-caller:v11"
PASS_FILE="${HOME}/.claude/jobs/61dd0213/tmp/aic_us_db_pass.txt"
ENVIN=".env.gke.local"

[ -f "$ENVIN" ]     || { echo "✋ $ENVIN not found"; exit 1; }
[ -f "$PASS_FILE" ] || { echo "✋ US DB password file not found: $PASS_FILE"; exit 1; }
USPASS="$(cat "$PASS_FILE")"

ENVYAML="$(mktemp)"; trap 'rm -f "$ENVYAML"' EXIT
# Carry every app secret from .env.gke.local EXCEPT the ones we override below.
SKIP="DATABASE_URL DATABASE_URL_UNPOOLED APP_URL AUTH_URL AUTH_TRUST_HOST"
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|\#*) continue;; esac
  case "$line" in *=*) :;; *) continue;; esac
  key="${line%%=*}"; val="${line#*=}"
  key="$(printf '%s' "$key" | tr -d '[:space:]')"
  for s in $SKIP; do [ "$key" = "$s" ] && { key=""; break; }; done
  [ -z "$key" ] && continue
  [ -z "$val" ] && continue
  case "$val" in \"*\") val="${val#\"}"; val="${val%\"}";; esac
  esc="$(printf '%s' "$val" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  printf '%s: "%s"\n' "$key" "$esc" >> "$ENVYAML"
done < "$ENVIN"
# Overrides for Cloud Run + US Cloud SQL (unix socket via the Cloud Run connector).
{
  printf 'DATABASE_URL: "postgres://aicaller:%s@/ai_caller?host=/cloudsql/%s"\n' "$USPASS" "$USCONN"
  printf 'APP_URL: "https://caller.ortusclub.com"\n'
  printf 'AUTH_URL: "https://caller.ortusclub.com"\n'
  printf 'AUTH_TRUST_HOST: "true"\n'
  printf 'NODE_ENV: "production"\n'
  # Shared token that lets the Ortus Outreach desktop app call this API
  # server-to-server (matches the app's hard-coded AI_CALLER_TOKEN).
  printf 'AI_CALLER_API_TOKEN: "ortus2026caller"\n'
} >> "$ENVYAML"

echo "▸ Deploying ai-caller to Cloud Run (${REGION}) + Cloud SQL ${USCONN}…"
gcloud run deploy ai-caller \
  --project "$PROJECT" --region "$REGION" \
  --image "$IMAGE" \
  --add-cloudsql-instances "$USCONN" \
  --min-instances 1 --max-instances 3 --concurrency 20 \
  --cpu 1 --memory 512Mi --port 3000 --timeout 120 \
  --allow-unauthenticated \
  --env-vars-file "$ENVYAML"

echo
echo "✓ deployed. Cloud Run URL:"
gcloud run services describe ai-caller --project "$PROJECT" --region "$REGION" --format='value(status.url)'
