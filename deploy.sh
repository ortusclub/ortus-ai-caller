#!/usr/bin/env bash
# Build + push the AI Caller image and roll it out on GKE.
#
# One-time prereqs on this machine:
#   gcloud auth login && gcloud config set project salesnav-scraper-prod
#   gcloud container clusters get-credentials salesnav-cluster \
#     --region asia-southeast1 --project salesnav-scraper-prod
#   gcloud auth configure-docker asia-southeast1-docker.pkg.dev
#   # reserve the static IP the ingress uses (once):
#   gcloud compute addresses create ai-caller-ip --global --project salesnav-scraper-prod
#   # create the runtime secret (once, and whenever a secret changes):
#   vercel env pull .env.production.local --environment=production --yes
#   ./k8s/make-secret.sh .env.production.local
#
# Usage:
#   ./deploy.sh            # tag = v<date>-<time>
#   ./deploy.sh v3         # explicit tag
set -euo pipefail

PROJECT="salesnav-scraper-prod"
REGION="asia-southeast1"
REPO="salesnav-images"
IMAGE_NAME="ai-caller"
NS="ai-caller"
HERE="$(cd "$(dirname "$0")" && pwd)"; cd "$HERE"

TAG="${1:-v$(date +%Y%m%d-%H%M)}"
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/${REPO}/${IMAGE_NAME}:${TAG}"

die() { echo "✋ $*" >&2; exit 1; }

# The pods can't start without their config — fail early with a clear message.
kubectl get secret ai-caller-secrets -n "$NS" >/dev/null 2>&1 \
  || die "secret ai-caller-secrets missing in namespace $NS — run ./k8s/make-secret.sh first."

echo "▸ Building $IMAGE (linux/amd64)…"
docker buildx build --platform linux/amd64 -t "$IMAGE" --push .

echo "▸ Applying manifests…"
kubectl apply -f k8s/00-namespace.yaml
kubectl apply -f k8s/10-backendconfig.yaml
kubectl apply -f k8s/21-service.yaml
kubectl apply -f k8s/20-deployment.yaml
kubectl apply -f k8s/22-ingress.yaml
kubectl apply -f k8s/30-cronjob.yaml

echo "Rolling to ${TAG}..."
kubectl -n "$NS" set image deployment/ai-caller ai-caller="$IMAGE"
kubectl -n "$NS" rollout status deployment/ai-caller --timeout=180s

echo "✓ Deployed $IMAGE"
echo "  Ingress IP:  $(kubectl -n "$NS" get ingress ai-caller -o jsonpath='{.status.loadBalancer.ingress[0].ip}' 2>/dev/null || echo 'pending')"
echo "  Cert status: $(kubectl -n "$NS" get managedcertificate ai-caller-cert -o jsonpath='{.status.certificateStatus}' 2>/dev/null || echo 'pending')"
