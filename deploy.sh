#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# Deploy the AI Caller — DigitalOcean App Platform app `ai-caller`
# (https://caller.ortusclub.com, region nyc — next to Vapi, which is US-hosted).
#
# Moved here 2026-10-22 after the GCP project (GKE, then Cloud Run) was
# suspended. The old GKE/Cloud Run files (k8s/, deploy-cloudrun.sh,
# setup-scheduler.sh) are kept for history only and no longer work.
#
# Guards:
#   • deploys only from `main`, clean, and equal to origin/main (GitHub = live)
#   • builds from `git archive HEAD` (committed code only), linux/amd64
#   • refuses a token from the wrong DigitalOcean team
# Env vars + secrets live on the App Platform app (encrypted). A deploy only
# swaps the image tag; it never touches them. Change a secret in the DO
# dashboard (Apps → ai-caller → Settings) or with `doctl apps update --spec`.
#
# Prereqs (one-time): brew install doctl · Docker Desktop running ·
#   export DIGITALOCEAN_ACCESS_TOKEN=dop_v1_…   (token from the "Ortus Web Apps" team)
#
# Usage:  ./deploy.sh            # guard, build, deploy
#         ./deploy.sh --dry-run  # run the guards + print what would happen
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; cd "$HERE"

APP_NAME="ai-caller"
IMAGE="registry.digitalocean.com/ortus-apps/ai-caller"
URL="https://caller.ortusclub.com"
EXPECTED_TEAM="Ortus Web Apps"
DRY_RUN="${1:-}"
die() { echo "✗ $*" >&2; exit 1; }

# ── Guards: what we ship is exactly what's on GitHub main ────────────────────
BRANCH="$(git rev-parse --abbrev-ref HEAD)"
[ "$BRANCH" = "main" ] || die "you are on '$BRANCH' — the caller deploys only from 'main'. Merge your branch first."
git diff --quiet && git diff --cached --quiet || { git status -s; die "uncommitted changes — commit them so the deployed image matches git."; }
git fetch -q origin main 2>/dev/null || true
[ "$(git rev-parse HEAD)" = "$(git rev-parse origin/main 2>/dev/null)" ] \
  || die "local main ($(git rev-parse --short HEAD)) != origin/main — pull/push so GitHub matches what you deploy."
SHA="$(git rev-parse --short HEAD)"
TAG="git-${SHA}"

# ── DigitalOcean preflight ───────────────────────────────────────────────────
command -v doctl >/dev/null || die "doctl not installed (brew install doctl)."
command -v docker >/dev/null || die "docker not installed / not running."
[ -n "${DIGITALOCEAN_ACCESS_TOKEN:-}" ] || die "export DIGITALOCEAN_ACCESS_TOKEN=… (a token from the '${EXPECTED_TEAM}' team) and retry."
TEAM="$(curl -s -H "Authorization: Bearer ${DIGITALOCEAN_ACCESS_TOKEN}" https://api.digitalocean.com/v2/account \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["account"].get("team",{}).get("name",""))' 2>/dev/null)"
# The scraper engine lives in a different team on purpose (risk isolation).
[ "$TEAM" = "$EXPECTED_TEAM" ] || die "this token belongs to team '${TEAM:-?}', not '${EXPECTED_TEAM}'."
ID="$(doctl apps list 2>/dev/null | awk -v n="$APP_NAME" '$2==n {print $1}' | head -1)"
[ -n "$ID" ] || die "app '${APP_NAME}' not found in this team."
CUR="$(doctl apps spec get "$ID" 2>/dev/null | awk '/repository: ai-caller/{getline; print $2; exit}')"

echo "▶ deploy ${APP_NAME}: ${CUR:-?} → ${TAG}  ($(git log --oneline -1))"
if [ "$DRY_RUN" = "--dry-run" ]; then
  echo "DRY RUN — would build ${IMAGE}:${TAG} from git archive HEAD and roll app ${ID}."
  exit 0
fi
doctl registry login >/dev/null 2>&1 || die "doctl registry login failed."

# ── Build (committed code only) ──────────────────────────────────────────────
CTX="$(mktemp -d)"; git archive HEAD | tar -x -C "$CTX"
echo "▶ building ${IMAGE}:${TAG} for linux/amd64…"
DOCKER_BUILDKIT=1 docker buildx build --platform linux/amd64 --label "git-sha=${SHA}" \
  -t "${IMAGE}:${TAG}" --push "$CTX" || { rm -rf "$CTX"; die "image build failed."; }
rm -rf "$CTX"

# ── Swap the image tag on the app (env + secrets round-trip untouched) ───────
SPEC="$(mktemp)"; trap 'rm -f "$SPEC"' EXIT
doctl apps spec get "$ID" > "$SPEC" || die "couldn't read the app spec."
python3 - "$SPEC" "$TAG" <<'PY'
import re, sys
path, tag = sys.argv[1], sys.argv[2]
s = open(path).read()
s, n = re.subn(r'(repository: ai-caller\n(\s+)tag: )\S+', r'\g<1>' + tag, s)
if n != 1:
    sys.exit("✗ expected exactly one ai-caller image in the spec, found %d" % n)
open(path, "w").write(s)
PY
echo "▶ deploying ${TAG}…"
doctl apps update "$ID" --spec "$SPEC" --wait >/dev/null || die "deployment failed — check: doctl apps logs ${ID} web --type deploy"

code="$(curl -s -m 20 -o /dev/null -w '%{http_code}' "${URL}/api/health")"
[ "$code" = 200 ] || die "deployed ${TAG}, but ${URL}/api/health answered ${code}. Check: doctl apps logs ${ID} web --type run"
echo "✅ deployed ${TAG} → ${URL}"
