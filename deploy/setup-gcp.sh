#!/usr/bin/env bash
# One-time (idempotent) GCP setup: APIs, Artifact Registry, Firestore, service account, secrets, Firebase.
# Usage: deploy/setup-gcp.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_cmd gcloud "Install the Google Cloud CLI: https://cloud.google.com/sdk/docs/install"
require_cmd openssl "Needed to generate the JWT secret."
require_project

log "Using project $GCP_PROJECT_ID, region $GCP_REGION"
gcloud config set project "$GCP_PROJECT_ID" >/dev/null

log "Enabling APIs"
gcloud services enable \
  run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  firestore.googleapis.com secretmanager.googleapis.com firebase.googleapis.com \
  firebasehosting.googleapis.com iam.googleapis.com

log "Artifact Registry repository '$AR_REPO'"
gcloud artifacts repositories describe "$AR_REPO" --location "$GCP_REGION" >/dev/null 2>&1 \
  || gcloud artifacts repositories create "$AR_REPO" --repository-format=docker --location "$GCP_REGION" \
       --description "detodo container images"

log "Firestore (native mode) in $FIRESTORE_LOCATION"
gcloud firestore databases describe --database='(default)' >/dev/null 2>&1 \
  || gcloud firestore databases create --database='(default)' --location "$FIRESTORE_LOCATION" --type firestore-native

log "Runtime service account $API_SA"
gcloud iam service-accounts describe "$API_SA" >/dev/null 2>&1 \
  || gcloud iam service-accounts create "$API_SERVICE_ACCOUNT_NAME" --display-name "detodo API runtime"
gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" \
  --member "serviceAccount:$API_SA" --role roles/datastore.user --condition=None >/dev/null

log "Secret '$JWT_SECRET_NAME' (session signing key)"
if ! gcloud secrets describe "$JWT_SECRET_NAME" >/dev/null 2>&1; then
  gcloud secrets create "$JWT_SECRET_NAME" --replication-policy automatic
  openssl rand -base64 48 | tr -d '\n' | gcloud secrets versions add "$JWT_SECRET_NAME" --data-file=-
fi

log "Secret '$ADMIN_SECRET_NAME' (initial administrator password)"
if ! gcloud secrets describe "$ADMIN_SECRET_NAME" >/dev/null 2>&1; then
  pw="${ADMIN_PASSWORD:-}"
  if [[ -z "$pw" ]]; then
    read -r -s -p "Initial admin password (min 8 chars): " pw; echo
  fi
  [[ ${#pw} -ge 8 ]] || die "Admin password must be at least 8 characters."
  gcloud secrets create "$ADMIN_SECRET_NAME" --replication-policy automatic
  printf '%s' "$pw" | gcloud secrets versions add "$ADMIN_SECRET_NAME" --data-file=-
fi
for s in "$JWT_SECRET_NAME" "$ADMIN_SECRET_NAME"; do
  gcloud secrets add-iam-policy-binding "$s" \
    --member "serviceAccount:$API_SA" --role roles/secretmanager.secretAccessor >/dev/null
done

log "Letting Cloud Build (default compute service account) build and push images"
PROJECT_NUMBER="$(gcloud projects describe "$GCP_PROJECT_ID" --format 'value(projectNumber)')"
BUILD_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
for role in roles/cloudbuild.builds.builder roles/artifactregistry.writer roles/storage.objectUser logging.logWriter; do
  r="$role"; [[ "$r" == roles/* ]] || r="roles/$r"
  gcloud projects add-iam-policy-binding "$GCP_PROJECT_ID" --member "serviceAccount:$BUILD_SA" --role "$r" --condition=None >/dev/null || true
done

log "Adding Firebase to the project (needed for Hosting)"
firebase_cli projects:addfirebase "$GCP_PROJECT_ID" 2>&1 | tail -2 || true

log "Done. Next: deploy/deploy-all.sh  (or deploy-api.sh then deploy-ui.sh)"
