#!/usr/bin/env bash
# RETIRED 2026-10-22: the GCP project was suspended; the caller runs on DigitalOcean now.
# Kept for history only. Deploy with ./deploy.sh.
echo "✗ $(basename "$0") is retired (GCP project suspended). Use ./deploy.sh (DigitalOcean)." >&2; exit 1
# Create/replace the `ai-caller-secrets` k8s Secret from a Vercel env dump.
# Secret VALUES never live in git — you pull them fresh each time.
#
# Usage:
#   vercel env pull .env.production.local --environment=production --yes   # (gitignored)
#   ./k8s/make-secret.sh .env.production.local
#
# What it does:
#   - keeps ONLY the app's runtime keys (drops Vercel/Turbo/NX build noise)
#   - overrides APP_URL + AUTH_URL to the GKE domain, and sets AUTH_TRUST_HOST
#     (next-auth v5 sits behind the GKE ingress, which terminates TLS)
set -euo pipefail

ENV_FILE="${1:-.env.production.local}"
NS="ai-caller"
DOMAIN="https://caller.ortusclub.com"
[ -f "$ENV_FILE" ] || { echo "✋ env file not found: $ENV_FILE" >&2; exit 1; }

# Runtime keys the app actually reads (see lib/*.ts, app/api/**). Anything not
# here (VERCEL_*, TURBO_*, NX_*, VERCEL_OIDC_TOKEN, VITE_*) is build noise.
KEYS=(
  AUTH_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET ALLOWED_DOMAINS ADMIN_EMAILS
  DATABASE_URL DATABASE_URL_UNPOOLED
  VAPI_API_KEY VAPI_PHONE_NUMBER_ID VAPI_WEBHOOK_SECRET
  TWILIO_ACCOUNT_SID TWILIO_API_KEY_SID TWILIO_API_KEY_SECRET TWILIO_FROM_NUMBER
  MAILER_URL MAILER_SECRET
  CRON_SECRET DAILY_BUDGET_USD
)

TMP="$(mktemp)"; trap 'rm -f "$TMP"' EXIT
# Parse KEY=VALUE line-by-line (NOT `source`) so values with &, ?, =, spaces
# (e.g. the Neon DATABASE_URL) can't be shell-interpreted. Strips one layer of
# surrounding quotes, skips comments/blanks, keeps only whitelisted keys.
in_keys() { local k="$1"; for x in "${KEYS[@]}"; do [ "$x" = "$k" ] && return 0; done; return 1; }
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|\#*) continue;; esac
  key="${line%%=*}"; val="${line#*=}"
  case "$line" in *=*) : ;; *) continue;; esac
  # trim whitespace around the key
  key="$(printf '%s' "$key" | tr -d '[:space:]')"
  # strip one layer of matching surrounding quotes
  case "$val" in \"*\") val="${val#\"}"; val="${val%\"}";; \'*\') val="${val#\'}"; val="${val%\'}";; esac
  in_keys "$key" && [ -n "$val" ] && printf '%s=%s\n' "$key" "$val" >> "$TMP"
done < "$ENV_FILE"
# Domain overrides for self-hosting.
{
  printf 'APP_URL=%s\n' "$DOMAIN"
  printf 'AUTH_URL=%s\n' "$DOMAIN"
  printf 'AUTH_TRUST_HOST=%s\n' "true"
} >> "$TMP"

echo "Keys going into the secret:"; sed -E 's/=.*/=•••/' "$TMP" | sort
kubectl create namespace "$NS" --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret generic ai-caller-secrets -n "$NS" \
  --from-env-file="$TMP" \
  --dry-run=client -o yaml | kubectl apply -f -
echo "✓ ai-caller-secrets applied to namespace $NS"
