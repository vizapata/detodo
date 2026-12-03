#!/usr/bin/env bash
# Builds the API image with Cloud Build and deploys it to Cloud Run.
# Usage: deploy/deploy-api.sh   (optional: IMAGE_TAG=v1.2.3)
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_cmd gcloud "Install the Google Cloud CLI: https://cloud.google.com/sdk/docs/install"
require_project
: "${ADMIN_EMAIL:?Set ADMIN_EMAIL in deploy/config.env}"

TAG="${IMAGE_TAG:-$(date +%Y%m%d-%H%M%S)}"
IMAGE="${GCP_REGION}-docker.pkg.dev/${GCP_PROJECT_ID}/${AR_REPO}/${API_SERVICE}:${TAG}"

log "Building $IMAGE"
gcloud builds submit "$ROOT_DIR/api" --project "$GCP_PROJECT_ID" --tag "$IMAGE"

log "Deploying $API_SERVICE to Cloud Run ($GCP_REGION)"
# '^@^' switches the env var list delimiter so values may contain commas.
gcloud run deploy "$API_SERVICE" \
  --project "$GCP_PROJECT_ID" --region "$GCP_REGION" \
  --image "$IMAGE" \
  --service-account "$API_SA" \
  --allow-unauthenticated \
  --port 8080 --cpu 1 --memory 256Mi --concurrency 80 \
  --min-instances 0 --max-instances "$MAX_INSTANCES" \
  --set-env-vars "^@^NODE_ENV=production@GOOGLE_CLOUD_PROJECT=${GCP_PROJECT_ID}@TRUST_PROXY=2@ADMIN_USERNAME=${ADMIN_USERNAME}@ADMIN_EMAIL=${ADMIN_EMAIL}@ADMIN_DISPLAY_NAME=${ADMIN_DISPLAY_NAME}" \
  --set-secrets "JWT_SECRET=${JWT_SECRET_NAME}:latest,ADMIN_PASSWORD=${ADMIN_SECRET_NAME}:latest"

URL="$(gcloud run services describe "$API_SERVICE" --project "$GCP_PROJECT_ID" --region "$GCP_REGION" --format 'value(status.url)')"
log "API deployed: $URL  (health: $URL/api/health)"
log "Clients should go through Firebase Hosting (same origin); see deploy-ui.sh"
