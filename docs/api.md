# detodo REST API contract

Base path: `/api`. JSON in, JSON out. All endpoints except `POST /api/auth/login` and `GET /api/health` require a valid session.

## Conventions

- **Session**: httpOnly cookie named `__session` (the only cookie Firebase Hosting forwards to Cloud Run). It holds a signed JWT. The server re-loads the user on every request, so blocked or deleted users are rejected on their next request (`401`).
- **Timestamps**: ISO-8601 UTC strings. Stored internally as epoch ms.
- **IDs**: opaque strings. Scope IDs are the scope **slug**.
- **Errors**: HTTP status plus body `{ "code": string, "message": string, "details"?: object }`.

| HTTP | `code` | Meaning |
|---|---|---|
| 400 | `VALIDATION` | Bad input. `details.fields` is `{ field: message }`. |
| 401 | `UNAUTHENTICATED` | No or invalid session, or the user is blocked or removed. |
| 401 | `INVALID_CREDENTIALS` | Login failed. |
| 403 | `ACCOUNT_BLOCKED` | Correct password, but the account is blocked (login only). |
| 403 | `FORBIDDEN` | Not an admin, or no access to the scope. |
| 404 | `NOT_FOUND` | Project, scope or user missing (also returned for projects in scopes the user can't access). A **task** that no longer exists is reported as `409 CONFLICT` instead, because it is a state change the UI should refresh from. |
| 409 | `CONFLICT` | State-dependent action rejected because the server state changed. Nothing was saved. The UI shows `message` and refreshes. |
| 409 | `DUPLICATE_TITLE` | Project title already used in the target scope. |
| 409 | `DUPLICATE` | Username, email or scope slug already exists. |
| 409 | `SCOPE_NOT_EMPTY` | Scope has projects, so it can't be deleted. |
| 429 | `RATE_LIMITED` | Too many login attempts. |

## Shared shapes

```ts
type Status = 'not_started' | 'in_progress' | 'blocked' | 'completed';

interface UserRef {            // used for every "created by" / "assignee"
  id: string | null;           // null never occurs today; kept for forward compat
  name: string;                // display name (snapshot name if the user was deleted)
  removed: boolean;            // true => user deleted; UI renders plain text + "(removed)"
  blocked: boolean;            // true => blocked; UI keeps the normal display
}

interface Me {
  id: string; username: string; email: string; displayName: string;
  isAdmin: boolean;
  lastScopeId: string | null;  // already validated against current memberships
  scopes: { slug: string; name: string }[];   // sorted by name, then slug
}

interface ProjectSummary {
  id: string; scopeId: string; title: string; status: Status;
  progress: number;            // percent, rounded to 1 decimal (e.g. 99.8). UI drops trailing zeros.
  taskCount: number; doneCount: number;
  createdBy: UserRef; createdAt: string;
}

interface ProjectDetail extends ProjectSummary {
  description: string;
  scope: { slug: string; name: string };
  startedAt: string | null;    // elapsed = (completedAt ?? now) - startedAt; hidden when null
  completedAt: string | null;
}

interface Task {
  id: string; projectId: string; title: string;
  done: boolean; archived: boolean;
  assignee: UserRef | null;
  position: number;            // list is already sorted ascending by position
  createdBy: UserRef; createdAt: string;
}

interface TaskSnapshot {       // returned by delete, sent back to /tasks/restore for undo
  title: string; assigneeId: string | null; done: boolean; archived: boolean;
  position: number; createdBy: { id: string; name: string }; createdAt: string;
}

interface Comment {
  id: string; projectId: string;
  type: 'user' | 'system';
  text: string;
  statusChange: Status | null; // new status if this comment changed the status
  createdBy: UserRef; createdAt: string;
}

interface Page<T> { items: T[]; total: number; page: number; pageSize: number; }  // page is clamped to a valid page

interface TaskResult {         // returned by every task mutation
  task: Task | null;           // null for delete / bulk ops
  project: ProjectDetail;      // fresh status + progress
  autoStarted: boolean;        // Not started -> In progress happened as a side effect
  completionPrompt: boolean;   // UI must ask "complete project? (permanent)"; accept => POST /complete
  snapshot?: TaskSnapshot;     // delete only
  affected?: number;           // cleanup / unarchive-all only
}
```

## Auth

| Method & path | Body | Response |
|---|---|---|
| `POST /api/auth/login` | `{ login, password }` (login = username or email) | `200 Me` + session cookie |
| `POST /api/auth/logout` | – | `204` |
| `GET /api/auth/me` | – | `200 Me` |
| `POST /api/auth/change-password` | `{ currentPassword, newPassword }` (min 8 chars) | `204`, session re-issued |
| `PUT /api/me/last-scope` | `{ scopeId }` | `204` (`403` if not a member) |

## Scopes (regular use)

| Method & path | Response |
|---|---|
| `GET /api/scopes/:slug/members` | `{ id, username, displayName, blocked }[]` sorted by display name. Used by the assignee picker. |
| `GET /api/scopes/:slug/title-available?title=...&excludeProjectId=...` | `{ available: boolean }` (case-insensitive, trimmed) |

A user must be a member of the scope (admin included) for every scope-bound endpoint, or gets `403 FORBIDDEN`.

## Projects

| Method & path | Notes |
|---|---|
| `GET /api/scopes/:slug/projects` | Query: `tab=pending\|done` (default pending), `q`, `status` (pending tab only: `not_started\|in_progress\|blocked`), `assignedToMe=true`, `sort=status\|progress\|title\|created` (default `created`), `dir=asc\|desc` (default `desc`), `page` (1), `pageSize` (5/10/20/50/100, default 10). Returns `Page<ProjectSummary>`. |
| `POST /api/scopes/:slug/projects` | `{ title, description? }` -> `201 ProjectDetail` (status `not_started`) |
| `GET /api/projects/:id` | `ProjectDetail` |
| `PATCH /api/projects/:id` | `{ title?, description? }` -> `ProjectDetail`. `409 CONFLICT` if Completed. |
| `DELETE /api/projects/:id` | `204`, hard-deletes tasks and comments too |
| `POST /api/projects/:id/clone` | `{ title, scopeId }` -> `201 ProjectDetail` of the clone. `scopeId` must be one of the user's scopes. |
| `POST /api/projects/:id/complete` | Task-triggered completion confirmation (body empty). Valid only if the project is `in_progress`, has >=1 task and all tasks are done; otherwise `409 CONFLICT`. Adds system comment "Project completed". -> `ProjectDetail` |

Validation: title trimmed 1-120 chars, unique per scope (case-insensitive); description plain text <= 2000 chars. Sort tie-break: `created` desc, then id.

## Tasks

| Method & path | Body | Notes |
|---|---|---|
| `GET /api/projects/:id/tasks?includeArchived=true` | – | `Task[]` sorted by `position` ascending. Archived are omitted unless requested. |
| `POST /api/projects/:id/tasks` | `{ title, assigneeId? }` | `201 TaskResult`. New task goes to the top. `409` if Completed. |
| `PATCH /api/projects/:id/tasks/:taskId` | `{ title?, assigneeId?: string\|null, done? }` | `TaskResult`. `409` if project Completed or task archived. Assignee must be a scope member (`400`). `done: true` can auto-start and can return `completionPrompt`. |
| `DELETE /api/projects/:id/tasks/:taskId` | – | `TaskResult` with `snapshot`. Allowed on archived tasks. `409` if Completed. |
| `POST /api/projects/:id/tasks/restore` | `{ snapshot: TaskSnapshot }` | Undo of a delete. `201 TaskResult`. Never changes status. If the assignee left the scope or was removed, the task is restored unassigned. `409` if Completed. |
| `POST /api/projects/:id/tasks/:taskId/move` | `{ afterTaskId: string \| null }` | Place directly after another task in the full position-sorted list (`null` = top). `409` if archived or Completed. |
| `POST /api/projects/:id/tasks/:taskId/archive` | – | Done tasks only (`409` otherwise). |
| `POST /api/projects/:id/tasks/:taskId/unarchive` | – | Moves the task to the top, still done. |
| `POST /api/projects/:id/tasks/cleanup` | – | Archives all done, non-archived tasks. `affected` = count. |
| `POST /api/projects/:id/tasks/unarchive-all` | – | Unarchives all archived tasks and moves them to the top, keeping their relative order. |

Status effects of task events follow the table in the product definition. `completionPrompt` is `true` when the project is `in_progress`, has >=1 task, and all tasks are done after a "mark done" or a "delete".

## Comments

| Method & path | Notes |
|---|---|
| `GET /api/projects/:id/comments` | Query: `q`, `status` (comments whose `statusChange` equals it), `from`, `to` (ISO datetimes, inclusive), `sort=date\|status\|text` (default `date`), `dir=asc\|desc` (default `desc`), `page`, `pageSize` (default 10). Returns `Page<Comment>`. Status sort order: not_started, in_progress, blocked, completed; comments without a status change sort first ascending. |
| `POST /api/projects/:id/comments` | Body `{ text?, status? }` -> `201 { comment, project }`. Text is trimmed, <= 2000 chars. Neither text nor a real status change -> `400`. Selecting the current status counts as no change. A status change without text gets the system text "Status changed to <Label>". Transition is validated against the current state (`409 CONFLICT` when stale or disallowed). Changing to `completed` marks every task done. On a Completed project only comments without a status change are accepted. |

## Admin (`isAdmin` only, otherwise `403`)

| Method & path | Body / notes |
|---|---|
| `GET /api/admin/scopes` | `{ slug, name, createdAt }[]` sorted by name |
| `POST /api/admin/scopes` | `{ name, slug }` -> `201`. Slug: lowercase letters, digits, hyphens (`^[a-z0-9]+(-[a-z0-9]+)*$`, max 40). |
| `PATCH /api/admin/scopes/:slug` | `{ name }` (slug is immutable) |
| `DELETE /api/admin/scopes/:slug` | `409 SCOPE_NOT_EMPTY` if it has projects. Users' memberships of it are removed. |
| `GET /api/admin/users` | `AdminUser[]` |
| `POST /api/admin/users` | `{ username, email, displayName, password, scopeIds? }` -> `201 AdminUser` |
| `POST /api/admin/users/:id/password` | `{ password }` (set / reset; invalidates that user's sessions) |
| `PUT /api/admin/users/:id/scopes/:slug` | Assign |
| `DELETE /api/admin/users/:id/scopes/:slug` | Unassign. Their tasks in that scope are unassigned. |
| `POST /api/admin/users/:id/block` / `unblock` | The admin account can't be blocked. |
| `DELETE /api/admin/users/:id` | Permanent. Assigned tasks are unassigned. The admin can't delete their own account. |

```ts
interface AdminUser {
  id: string; username: string; email: string; displayName: string;
  isAdmin: boolean; blocked: boolean; scopeIds: string[]; createdAt: string;
}
```

Username: 3-40 chars of `[A-Za-z0-9._-]` (no `@`), unique case-insensitively. Email is unique case-insensitively. Password: 8-128 chars.

## Misc

- `GET /api/health` -> `{ "status": "ok" }` (no auth).
