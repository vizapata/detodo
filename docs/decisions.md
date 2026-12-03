# Decisions and ambiguity resolutions

## Chosen with the product owner

| Topic | Decision |
|---|---|
| Database | Firestore (native mode): GCP-native, free tier, no external account |
| Hosting | Cloud Run (API) + Firebase Hosting (UI) with `/api/**` rewrite: same origin |
| Backend framework | Express 5 + TypeScript |

## Resolved with the recommended approach (change here if you disagree)

| # | Ambiguity / contradiction in the spec | Resolution |
|---|---|---|
| 1 | `#dashboard` URL | Angular hash routing yields `/#/dashboard` (same idea, literal `#dashboard` isn't a valid router path). `/`, empty hash and unknown hashes redirect there. |
| 2 | How the first admin exists | Seeded from `ADMIN_*` env vars at API start (and `npm run seed:admin`) when no admin exists. There's exactly one admin role; the API cannot create more. The admin can't be blocked or deleted (covers "admin cannot delete own account"). |
| 3 | Admin as a regular user | The admin only sees/acts in scopes they're assigned to, enforced like for any user. A new admin has no scopes until assigned in the admin area. |
| 4 | Login identifier | Username or email, case-insensitive. Usernames can't contain `@`, so there's no ambiguity. |
| 5 | Blocked-user feedback at login | Wrong password always answers the same generic 401; `ACCOUNT_BLOCKED` is only revealed after a correct password. |
| 6 | "Sessions end on next request" | The API reloads the user on every request. Password change/reset bumps a session version (other sessions end; the changer keeps theirs). |
| 7 | Same-value task toggles (mark done when already done) | Idempotent no-op, no events or prompts. |
| 8 | Task deleted/archived by someone else | Mutations on a missing task return 409 `CONFLICT` (not 404), so the UI refreshes. |
| 9 | Selecting the current status in a comment | Counts as no change: needs text, saved as a plain comment. On Completed projects this is the only form of "status" selection allowed. |
| 10 | Completing via comment with many tasks | Transaction sets project Completed + counters + comment; tasks are then marked done in chunked batches. The project is already read-only, so there is no race. |
| 11 | Task-triggered completion | API returns `completionPrompt`; accepting calls `POST /projects/:id/complete`, validated against current state (in progress, >=1 task, all done). Declining needs no call. A Not started → auto-start → complete flow yields two system comments. |
| 12 | Cloning tasks | All tasks (archived included) are copied, in position order, as not done / unassigned / unarchived. |
| 13 | Undo of task deletion | Client holds the snapshot and sends it to `POST /tasks/restore`. The server re-validates the assignee (restored unassigned if they left the scope). Creator fields come from the snapshot (limitation: a malicious member could forge the displayed creator of a restored task). |
| 14 | Blocked users as assignees | Allowed (spec only requires scope membership); the picker marks them "(blocked)". |
| 15 | Progress rounding | Rounded to one decimal; e.g. 9999/10000 shows 100% while not completed. The UI drops trailing zeros. |
| 16 | Status-change comment text | "Status changed to In progress" using the display label. |
| 17 | Comment date filter | UI sends local start/end of day as ISO datetimes; the server compares inclusively. |
| 18 | Status sort order for comments | not_started, in_progress, blocked, completed; comments without a status change first when ascending. |
| 19 | Title uniqueness | NFKC-normalised, lowercase, trimmed; also checked on clone against the target scope (`title-available` endpoint for live feedback, enforced again on save). |
| 20 | Deleting a scope | Allowed only without projects; memberships of the scope are removed from users. |
| 21 | Password policy | 8–128 characters, no other rules. |
| 22 | Where dashboard state lives | In-memory UI service (survives navigation, not reload) except last-used scope, which is stored on the user (server-side). |
| 23 | Elapsed time | Computed in the UI from `startedAt`/`completedAt`; refreshed every 30 s while running. |
| 24 | Scalability of list queries | Filter/sort/paginate in memory per scope or per project (see architecture). Chosen to avoid composite indexes and keep the free tier simple. |
| 25 | Deleted user display | API returns `removed: true`; the UI shows plain text name + "(removed)". |

## Out of scope (per spec)

Subtasks, priority, labels, mentions/notifications, self-service password reset, edit history, reopening Completed projects. Also not built: user profile editing by the admin (rename/email change), audit log, multiple admins.
