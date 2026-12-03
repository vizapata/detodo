#!/usr/bin/env bash
# Shared helpers for the deployment scripts. Source it; do not execute it.
set -euo pipefail

DEPLOY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"

if [[ -f "$DEPLOY_DIR/config.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$DEPLOY_DIR/config.env"
  set +a
fi

: "${GCP_REGION:=us-central1}"
: "${FIRESTORE_LOCATION:=$GCP_REGION}"
: "${API_SERVICE:=detodo-api}"
: "${AR_REPO:=detodo}"
: "${API_SERVICE_ACCOUNT_NAME:=detodo-api}"
: "${MAX_INSTANCES:=3}"
: "${ADMIN_USERNAME:=admin}"
: "${ADMIN_DISPLAY_NAME:=Administrator}"
JWT_SECRET_NAME="${API_SERVICE}-jwt-secret"
ADMIN_SECRET_NAME="${API_SERVICE}-admin-password"

log() { printf '\033[1;34m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31merror:\033[0m %s\n' "$*" >&2; exit 1; }

require_cmd() { command -v "$1" >/dev/null 2>&1 || die "'$1' is required but not installed. $2"; }

require_project() {
  [[ -n "${GCP_PROJECT_ID:-}" && "$GCP_PROJECT_ID" != "your-gcp-project-id" ]] \
    || die "Set GCP_PROJECT_ID in deploy/config.env (copy deploy/config.env.example) or export it."
  API_SA="${API_SERVICE_ACCOUNT_NAME}@${GCP_PROJECT_ID}.iam.gserviceaccount.com"
}

firebase_cli() { npx --yes firebase-tools@latest "$@"; }
