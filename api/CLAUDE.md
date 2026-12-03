# detodo API (Node.js + Express + Firestore)

Backend of detodo. REST contract: `../docs/api.md` (authoritative; update it together with any route/shape change, and `../ui/src/app/core/models.ts`). Product rules: `../spec.md`. Architecture and decisions: `../docs/architecture.md`, `../docs/decisions.md`.

## Dev notes
- `npm run dev:memory`: API on :8080 with in-memory data and seeded users (`admin`/`admin12345`, `demo`/`demo12345`), the quickest way to run the UI.
- `npm run seed:admin`: creates the first admin (idempotent). The server also does this at startup from `ADMIN_*` env vars. `npm run dev` needs `.env` copied from `.env.example`.
- Relative imports end in `.js` (ESM, `nodenext`).

## Rules that are easy to break
- **Every status-dependent mutation runs in a Firestore transaction** that re-reads the project (`txLoadProject`) and throws `conflict()` (409) on stale state. In a transaction, do **all reads before any write** (the fake enforces this).
- Project counters (`taskCount`, `doneCount`) and `topPosition` are denormalised on the project doc; every task create/delete/toggle/restore must keep them correct. Progress is derived (`domain/progress.ts`), never stored.
- Uniqueness (project title per scope, username, email) uses marker docs in `uniques/{sha256}` claimed inside the transaction; keep them in sync on rename/delete/clone.
- Session cookie must be named `__session` (the only cookie Firebase Hosting forwards to Cloud Run). The auth middleware reloads the user on each request so block/delete/password change take effect immediately.
- Scope access: always go through `assertScopeMember` / `loadProjectFor` / `txLoadProject`. Projects in foreign scopes answer 404; the admin has no special access to scopes.
- A missing *task* on a mutation is a 409 (not 404) so the UI refreshes.
- Don't add Firestore queries that need composite indexes without adding them to `../deploy/firestore.indexes.json`. Today all queries are equality-only (plus `array-contains`), so no composite index is needed.
- Dashboard/comment lists are filtered, sorted and paginated **in memory** after loading one scope's projects / one project's comments. Fine at this scale; revisit (indexed queries/cached counts) if a scope grows to thousands of projects.
- Never log cookies/credentials (pino redaction is configured in `index.ts`).

## Adding an endpoint
Add the service function, the zod schema + route, a test in `test/*.test.ts` (use `createHarness`), and document it in `docs/api.md`.
