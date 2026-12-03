#!/usr/bin/env bash
# Builds the Angular app and deploys it to Firebase Hosting, with /api/** rewritten to the Cloud Run service.
# Also publishes the Firestore security rules (deny-all: only the API's service account accesses the data).
# Usage: deploy/deploy-ui.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
require_cmd node "Install Node.js 22+."
require_cmd npx "Install Node.js 22+."
require_project

log "Building the UI"
(cd "$ROOT_DIR/ui" && npm ci && npm run build)

OUT="$ROOT_DIR/ui/dist/detodo/browser"
[[ -f "$OUT/index.html" ]] || die "UI build output not found at $OUT"

log "Rendering firebase.json for project $GCP_PROJECT_ID"
sed -e "s#__API_SERVICE__#${API_SERVICE}#g" -e "s#__REGION__#${GCP_REGION}#g" \
  "$DEPLOY_DIR/firebase.template.json" > "$ROOT_DIR/firebase.json"

log "Deploying to Firebase Hosting"
cd "$ROOT_DIR"
firebase_cli deploy --only hosting,firestore:rules,firestore:indexes --project "$GCP_PROJECT_ID"

log "Live at: https://${GCP_PROJECT_ID}.web.app  (and https://${GCP_PROJECT_ID}.firebaseapp.com)"
