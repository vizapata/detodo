# detodo (monorepo)

Minimalist project-management app. Spec: `spec.md` (authoritative for behaviour). Two independent projects:

- `ui/` Angular 22 frontend: see `ui/CLAUDE.md`
- `api/` Node/Express/TypeScript backend on Firestore: see `api/CLAUDE.md`
- `docs/api.md` REST contract between them. **Change it together with `api/src/routes|services` and `ui/src/app/core/{models,api.service}.ts`.**
- `docs/architecture.md`, `docs/decisions.md` (how spec ambiguities were resolved: read before changing behaviour), `docs/deployment.md`
- `deploy/` GCP deployment scripts (bash, config from `deploy/config.env`, never hard-code project ids)

## Commands
- API: `cd api && npm test` (vitest, no emulator), `npx vitest run test/<file>.test.ts` or `-t "<name>"` for one test, `npm run typecheck`, `npm run dev:memory` (seeded in-memory server on :8080; `admin`/`admin12345`, `demo`/`demo12345`)
- UI: `cd ui && npm start` (proxy to :8080), `npm run build`, `npm test -- --watch=false` (add `--include=<path>.spec.ts` for one spec)
- No linter is configured in either project.
- Deploy: `deploy/setup-gcp.sh` once, then `deploy/deploy-all.sh`

## Cross-cutting rules
- Status/lifecycle logic lives **only** in the API (`api/src/services`, `api/src/domain/status.ts`); the UI reacts to results (`TaskResult.completionPrompt`, 409 conflicts). The UI mirrors allowed transitions only to populate the status select.
- Anything state-dependent is validated in a Firestore transaction and answers 409 `CONFLICT` when stale; the UI refreshes on 409.
- Same-origin deployment: the browser only talks to `/api/*`; in prod Firebase Hosting rewrites it to Cloud Run, so the session cookie must be named `__session`.
- Keep the spec's section numbering in comments/tests where a rule comes from it.
- Verify before declaring done: `api` tests + typecheck, `ui` build + tests.
