# Deployment to GCP (free tier)

Target: **Cloud Run** (API, scale-to-zero) + **Firebase Hosting** (Angular SPA, CDN) + **Firestore** (native mode) + **Secret Manager**.
You don't have a GCP project yet, so everything is parameterised through `deploy/config.env` (nothing is hard-coded).

## 0. Prerequisites

1. A Google account and a GCP project with **billing enabled** (required to use Cloud Run/Cloud Build even when staying inside free quotas). Create it in the console and note the project id.
2. Install [gcloud](https://cloud.google.com/sdk/docs/install) and Node.js 22+. The Firebase CLI is run via `npx`, nothing to install.
3. `gcloud auth login` (and `gcloud auth application-default login` if you also run the API locally against real Firestore).
4. Accept the Firebase terms for the project the first time (the setup script runs `firebase projects:addfirebase`; you may be asked to log in with `npx firebase-tools login`).

## 1. Configure

```bash
cp deploy/config.env.example deploy/config.env
$EDITOR deploy/config.env      # GCP_PROJECT_ID, GCP_REGION, ADMIN_EMAIL, ...
```

| Variable | Meaning |
|---|---|
| `GCP_PROJECT_ID` | Your project id (placeholder `your-gcp-project-id` is rejected) |
| `GCP_REGION` | Cloud Run + Artifact Registry region (free-tier regions: `us-central1`, `us-east1`, `us-west1`) |
| `FIRESTORE_LOCATION` | Firestore location, fixed after creation (defaults to the region) |
| `API_SERVICE`, `AR_REPO`, `API_SERVICE_ACCOUNT_NAME`, `MAX_INSTANCES` | Names / scaling cap (defaults are fine) |
| `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_DISPLAY_NAME`, `ADMIN_PASSWORD` | First administrator; the password is stored in Secret Manager by the setup script (prompted if empty) |

Variables can also be exported in the shell instead of using the file.

## 2. One-time setup

```bash
deploy/setup-gcp.sh
```

Idempotent. It enables the required APIs, creates the Artifact Registry repo, the Firestore database, the runtime service account (`roles/datastore.user`), two secrets (`<service>-jwt-secret` generated randomly, `<service>-admin-password`), grants Cloud Build permissions, and adds Firebase to the project.

## 3. Deploy

```bash
deploy/deploy-all.sh        # = deploy-api.sh + deploy-ui.sh
```

- `deploy-api.sh`: `gcloud builds submit api/` (Dockerfile build in Cloud Build, no local Docker needed) → `gcloud run deploy` with 256 MiB, 0..N instances, secrets mounted as env vars, public invoker (access control is the app's own login; Firebase Hosting needs a public service).
- `deploy-ui.sh`: `npm ci && npm run build` in `ui/`, renders `firebase.json` from `deploy/firebase.template.json` (API service name + region), then `firebase deploy --only hosting,firestore:rules,firestore:indexes`.

The app is then at `https://<project-id>.web.app`. Log in with the admin from the config, create scopes and users in the Admin area, and assign the admin to a scope if they should work on projects.

Redeploy only the part that changed: `deploy/deploy-api.sh` or `deploy/deploy-ui.sh`. Pin an image tag with `IMAGE_TAG=v1.0.1 deploy/deploy-api.sh`.

## 4. Operations

- **Logs:** `gcloud run services logs read detodo-api --region <region>` (JSON, with `severity`).
- **Rotate the JWT secret:** add a new version of `<service>-jwt-secret`, then redeploy (existing sessions are invalidated).
- **Reset the admin password:** use the admin account's change-password dialog, or add a user via the Admin area; there is no self-service reset by design. If locked out entirely, set a new secret version and run `npm run seed:admin` against a *fresh* admin username with ADC credentials.
- **Custom domain:** add it in Firebase Hosting; no API change needed (same origin).
- **Backups:** enable Firestore scheduled backups/PITR if the data matters (not free-tier).

## 5. Cost notes (check current GCP pricing)

Within free quotas: Cloud Run (2M requests, 180k vCPU-s/month), Firestore (1 GiB, 50k reads / 20k writes / 20k deletes per day), Firebase Hosting (10 GB storage, 360 MB/day transfer), Secret Manager (6 active versions), Cloud Build (120 build-min/day) and Artifact Registry (0.5 GB free; old images accumulate, so prune occasionally). The list endpoints read all documents of a scope per request, so Firestore reads are the first quota you'd hit with heavy use.

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Login works but the next request is 401 in production | The session cookie isn't reaching the API. Access the app through the Hosting URL (`*.web.app`); Hosting only forwards a cookie named `__session`, which is what the API uses. |
| Hosting returns 404/403 for `/api` | `API_SERVICE`/`GCP_REGION` in config must match the Cloud Run service; the service must allow unauthenticated invocations. Re-run `deploy-ui.sh`. |
| `PERMISSION_DENIED` from Firestore | Runtime service account lacks `roles/datastore.user` (re-run `setup-gcp.sh`), or the Firestore database doesn't exist. |
| Cloud Build permission errors | Re-run `setup-gcp.sh` (grants the default compute service account build roles). Org policies may require different roles. |
| Rate limit hits everyone | `TRUST_PROXY` hops wrong; the container sees `[client, hosting-proxy]` in `X-Forwarded-For`, so 2 is the default. |
