# Architecture

## Overview

```
Browser ──HTTPS──> Firebase Hosting ──static──> Angular SPA (ui/dist/detodo/browser)
                         │
                         └── /api/** (rewrite) ──> Cloud Run: detodo-api (Express) ──> Firestore
                                                         │
                                                         └── Secret Manager (JWT secret, admin password)
```

- **Same origin.** The SPA calls relative `/api/...`; there is no CORS. In development the Angular dev server proxies `/api` to `localhost:8080`.
- **Stateless API.** Cloud Run scales to zero. Session = signed JWT in an httpOnly `__session` cookie (Firebase Hosting only forwards a cookie with that name). The user is reloaded on every request, so blocking/deleting a user or changing a password takes effect immediately.
- **No direct database access from clients.** Firestore rules deny everything; only the API's service account reads/writes.

## Data model (Firestore, one database for all scopes)

| Collection | Doc id | Fields (summary) |
|---|---|---|
| `scopes` | slug (immutable) | name, createdAt |
| `users` | auto | username/usernameKey, email/emailKey, displayName, passwordHash (scrypt), isAdmin, blocked, scopeIds[], lastScopeId, sessionVersion, createdAt |
| `projects` | auto | scopeId, title, description, status, createdAt, createdBy{id,name}, startedAt, completedAt, taskCount, doneCount, topPosition |
| `tasks` | auto | projectId, scopeId, title, done, archived, assigneeId, position, createdBy{id,name}, createdAt |
| `comments` | auto | projectId, type (user/system), text, statusChange, createdBy{id,name}, createdAt |
| `uniques` | sha256 | marker docs: project title per scope, username, email |

Notes:
- `createdBy` stores `{id, name}`. When the user is later deleted the lookup fails and the API returns `removed: true` with the stored name, which the UI shows as plain text "(removed)".
- Tasks and comments are top-level collections (not sub-collections) so a user's tasks can be unassigned across projects with a single equality query, and "assigned to me" is `scopeId + assigneeId + done=false`.
- `taskCount`/`doneCount` on the project make progress O(1) (archived tasks included, as specified). Progress is derived, never stored.
- `topPosition` is the smallest task position used so far; new/unarchived tasks go to `topPosition - 1024` without reading all tasks. Moves use the midpoint between neighbours and renumber when the gap gets too small.
- `startedAt`/`completedAt` are stored; elapsed time is computed by the UI (`(completedAt ?? now) - startedAt`).
- Timestamps are epoch milliseconds in the database and ISO strings in the API.

## Consistency & concurrency

- Every status-dependent action (status comments, task events, completion, edits on Completed projects, archived-task actions) runs in a Firestore **transaction** that re-reads the project/task and rejects stale requests with `409 CONFLICT`; the UI shows the message and refreshes.
- Plain edits (title, description, task title, assignee) are last-write-wins, except the project title which also claims a unique marker.
- Uniqueness is enforced by claiming `uniques/{sha256(kind|scope|normalised value)}` in the same transaction as the write; normalisation is NFKC + lowercase + trim.
- Multi-document operations larger than one transaction (project deletion, clone task copy, completion marking all tasks done, bulk unassign) are done in chunked batches **after** the authoritative transaction (project doc first), so a partial failure leaves a consistent, completed/deleted project.

## Lifecycle rules (single source: `api/src/domain/status.ts` + services)

Transitions: not_started→in_progress; in_progress→blocked|completed; blocked→in_progress|completed; completed is terminal. Task events follow section 4 of the spec; the API returns `completionPrompt` and the UI asks for confirmation, then calls `POST /projects/:id/complete`, which re-validates.

## Security

- scrypt password hashing (per-user salt), constant-ish-time login (dummy hash when the user doesn't exist), login rate limit (20 / 15 min / IP).
- `helmet`, `Cache-Control: no-store` on all API responses, JSON body limit 100 kB, zod validation on every input, SameSite=Lax httpOnly Secure cookie.
- Authorization: scope membership is checked for every scope/project route; the admin has no implicit scope access. Foreign projects answer 404.
- Secrets in Secret Manager; the runtime service account only has `datastore.user` and secret accessor roles. Logs redact cookies.

## Performance & cost (free tier)

- Cloud Run: scale to zero, 256 MiB, max 3 instances. Firebase Hosting: static assets on CDN.
- Firestore free quota is 50k reads / 20k writes per day. Listing the dashboard reads every project in the scope (filtering/sorting/pagination are in memory), and comments likewise per project. At hundreds of projects per scope this is fine; for much larger scopes, move to indexed queries with counters.
- Login reads one user doc by key; every authenticated request reads the user doc (the price of immediate block/logout semantics).

## Testing

`api/test` drives the real Express app over HTTP (supertest) with an in-memory Firestore stand-in that enforces "reads before writes" in transactions. It covers authentication, admin operations, validation/uniqueness, lifecycle transitions, task events, archiving, ordering, cloning and comment listing. The UI has unit tests for pure helpers; the UI/API integration is by the shared contract (`docs/api.md`).
