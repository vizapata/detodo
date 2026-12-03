#!/usr/bin/env bash
# Deploys the API (Cloud Run) and then the UI (Firebase Hosting).
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
"$DIR/deploy-api.sh"
"$DIR/deploy-ui.sh"
