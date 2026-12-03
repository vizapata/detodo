# detodo

A minimalist project-management app: scopes, projects, tasks and comments, with a strict project lifecycle.
The full product definition is in [spec.md](spec.md).

| Part | Path | Stack |
|---|---|---|
| Frontend | [ui/](ui) | Angular 22 (standalone, signals, zoneless), Tailwind CSS 4, hash routing |
| Backend | [api/](api) | Node.js 24, Express 5, TypeScript, Firestore |
| Deployment | [deploy/](deploy) | Cloud Run (API) + Firebase Hosting (UI), shell scripts |
| Docs | [docs/](docs) | [Architecture](docs/architecture.md), [REST API](docs/api.md), [Decisions](docs/decisions.md), [Deployment](docs/deployment.md) |

## Quick start (local, no cloud needed)

Requires Node.js 22+.

```bash
# terminal 1: API with in-memory data and seeded users (admin/admin12345, demo/demo12345)
cd api && npm install && npm run dev:memory

# terminal 2: UI on http://localhost:4200 (proxies /api to :8080)
cd ui && npm install && npm start
```

Open http://localhost:4200 and sign in as `demo` (project work) or `admin` (admin area, link in the header).
Note: the admin only sees projects in scopes they are assigned to (the seed assigns `demo`).

Run the tests:

```bash
cd api && npm test            # business rules, via HTTP, in-memory Firestore stand-in
cd ui && npm test -- --watch=false
```

To use a real Firestore locally see [api/README.md](api/README.md).

## Deploying to GCP

You need a GCP project with billing enabled (free-tier usage stays at $0 within quotas), the `gcloud` CLI and Node.js.

```bash
cp deploy/config.env.example deploy/config.env   # set GCP_PROJECT_ID, admin email, ...
gcloud auth login && gcloud auth application-default login
deploy/setup-gcp.sh      # once: APIs, Firestore, service account, secrets, Firebase
deploy/deploy-all.sh     # API -> Cloud Run, UI -> Firebase Hosting
```

Details, costs and troubleshooting: [docs/deployment.md](docs/deployment.md).

## Repository map

```
api/      backend project (own package.json, CLAUDE.md, tests)
ui/       frontend project (own package.json, CLAUDE.md, tests)
deploy/   gcloud/firebase scripts, firebase.json template, Firestore rules
docs/     architecture, API contract, decisions, deployment guide
CLAUDE.md project knowledge for Claude Code (see also api/CLAUDE.md, ui/CLAUDE.md)
```
