# Consolidated Requirements: detodo

## 1. Application, Scopes and Access

**General**
- detodo is a minimalist project management app. It opens on a dashboard (`#dashboard`).

**Scopes**
- Projects belong to a scope, which has a display name and a unique slug. The slug is lowercase letters, digits and hyphens, and is immutable.
- Users can be assigned to one or more scopes and can only access projects in those scopes.
- The dashboard shows one scope at a time, with a scope switcher.

**Admin area (global system admin)**
- The admin area is separate from the dashboard. The admin can:
  - create and rename scopes (the slug can't change)
  - delete a scope only if it has no projects
  - create users and assign or unassign them to scopes
  - set and reset passwords
  - block, unblock and delete users
- Admin cannot delete its own account.
- Blocked users keep their normal name display, and deleted users show a plain-text name with visual hint "(removed)".
- For project work, the admin is a regular user. They only see and act on scopes they are explicitly assigned to.

**Permissions**
- Any user in a scope can update, delete, clone and comment on any project in that scope, subject to the status rules below.

**Authentication**
- Users log in with a username or email and a password.
- There is no self-registration.
- The admin creates users with an initial password, and the admin resets forgotten passwords.
- Users can change their own password and log out.
- Blocked users are rejected at login, and their sessions end on their next request.
- All pages require login.

**User operations**

| Operation | Effect |
|---|---|
| Block | The user can't log in. Scope memberships and assigned tasks are kept. It's reversible. |
| Delete | Permanent. Assigned tasks are unassigned. The name stays as plain text on "created by" for projects, tasks and comments. |
| Remove from a scope | The user loses access to that scope. Their assigned tasks in that scope are unassigned. |
| Assignee rule | A task can only be assigned to a user who belongs to the project's scope. |

**Concurrency**
- Actions that depend on status or task state are validated against current server state. These are status changes, any action on a Completed project, any action on an archived task, and completion prompts.
- On conflict, the action is rejected with a message, nothing is saved, and the view refreshes.
- Plain edits (title, description, task title, assignee) are last-write-wins.

## 2. Dashboard

- **Tabs:** The Pending tab is the default. Pending covers Not started, In progress and Blocked. Done covers Completed.
- **Scope:** The user's last-used scope, or the first scope alphabetically if none.
- **Columns:** Title, status (color and icon), progress, creator and created date.
- **Sort:** Status, progress percentage, title and created. The default is created, newest first. Status order is Not started, In progress, Blocked, Completed.
- **Filters:**
  - Text, matching title or description.
  - Status, shown only on the Pending tab.
  - "Assigned to me": projects with at least one not-done task assigned to the user.
- **Pagination:** 5, 10, 20, 50 or 100 per page. The default is 10.
- **State on change:**
  - Page resets to 1 on any change to filter, sort, page size, tab or scope.
  - Text filter, sort and page size persist across tabs.
  - Switching scope clears the filters but keeps sort and page size.
  - Only the last-used scope persists across sessions.
- **Empty states:**
  - A user with zero scopes sees a message to contact the administrator, and the scope switcher is hidden.
  - No results shows "no projects found", with a "clear filters" action when filters are active.

## 3. Projects

**Definition**
- A project has a title, description, created date, creator and status.
- New projects start as Not started. After creation, the user lands on the detail view, where they can see project info and add tasks.
- Title and description are the editable properties.
- A project can have any number of tasks, including none.

**Validation**
- Project title is required, trimmed, 1–120 characters.
- Project titles are **unique within a scope**. The check is case-insensitive after trimming. It covers all statuses and applies on create, rename and clone.
- Description is optional, plain text, max 2,000 characters.
- Whitespace-only input counts as empty everywhere.

**Progress**
- Progress is the share of tasks done, including archived tasks.
- It's shown to one decimal digit, with trailing zeros dropped (10%, 0.5%, 99.8%). There's no capping.
- With zero tasks, progress is 0% for Not started, In progress and Blocked, and 100% for Completed.
- A Not started project is always 0%.
- Progress is informative only and never changes status.

**Elapsed time**
- It runs from the moment the project is started, whatever the later status changes. Blocked time counts.
- It's omitted for Not started projects and frozen on completion.
- Format: "3d 4h", "4h 12m" or "12m".
- Tasks have no elapsed time.

**Cloning**
- Any project can be cloned, including Completed ones.
- A dialog asks for the title and the target scope.
  - The title is prefilled with "<title> (copy)" and is editable. It's truncated if needed to fit 120 characters.
  - The target scope list contains only the user's assigned scopes, and it defaults to the source scope.
  - The uniqueness check runs against the selected scope. It re-runs when the scope changes and is enforced again on save.
- The clone has status Not started, and the cloner is its creator.
- The description is copied. The created date is the clone time.
- All tasks are copied in their original order. They are not done, unassigned and unarchived. The cloner is their creator, and their created dates are the clone time.
- Comments are not copied.
- After cloning, the user opens the clone's detail view, and the dashboard switches to the target scope.

**Deletion**
- A project can be deleted at any time after a confirmation dialog that shows its title and warns that tasks and comments will be permanently deleted.
- It's a hard delete that also deletes all its tasks and comments.

## 4. Status and Lifecycle

**Statuses**
- Not started (gray), In progress (blue), Blocked (red) and Completed (green).

**Allowed transitions**
1. Not started → In progress (even with no tasks)
2. In progress → Blocked
3. In progress → Completed
4. Blocked → In progress (explicit "unblock" through a comment)
5. Blocked → Completed

**How status changes**
- Status changes only through a comment with a status change, or through the task events below.
- Every status change produces a comment. It's the user's text, or a system comment (section 6).
- A project without tasks can be started, blocked and completed.

**Task events**

| Event | Not started | In progress | Blocked | Completed |
|---|---|---|---|---|
| Task marked done | Auto-start ("Project started"). If all tasks are now done, show the completion prompt. | If all tasks are now done, show the completion prompt. | Stays Blocked, no prompt. | Not allowed |
| Task marked not done | n/a | No change | No change | Not allowed |
| Task added | No change | No change (progress may drop) | No change | Not allowed |
| Task deleted | No change | If at least one task remains and all are done, show the completion prompt. If none remain, stay In progress at 0%. | No change, no prompt. | Not allowed |

**Completion prompt (task-triggered)**
- It states that completion is permanent.
- If accepted, the project becomes Completed with the system comment "Project completed".
- If declined, the triggering change is kept and the project stays In progress, even at 100%.
- When a Not started project goes through auto-start and then completion, it gets two system comments.

**Completion (comment form)**
- This applies to In progress → Completed and Blocked → Completed.
- A confirmation says that all tasks will be marked done and that completion is permanent.
- If the user declines, the comment and status are not saved.

**Completed projects**

| Action | Allowed |
|---|---|
| Edit title/description, reopen, change status | ❌ |
| Comment without status change | ✅ |
| Comment with status change | ❌ |
| Any task change (add, edit, delete, assign, reorder, toggle, archive, clean up) | ❌ |
| View archived tasks | ✅ |
| Clone, delete | ✅ |

## 5. Tasks

**Definition**
- A task has a title, created date, creator, assignee (one at most) and a done status.
- Editable properties are title, assignee and done toggle.
- Title is required, trimmed, 1–200 characters. Duplicates are allowed.
- No done date is stored.

**Display and ordering**
- Tasks are displayed as a checklist, with done tasks grayed out.
- New tasks go to the top. Manual drag changes the order. Done tasks keep their position.
- Actions per item are edit, delete and assign. Archive is shown on done tasks only.
- The user's own assigned tasks are highlighted.

**Deletion**
- It's a hard delete, performed immediately, so other users see it disappear.
- An undo toast holds a client-side snapshot (title, assignee, done state, position, creator, created date). It doesn't auto-close, but it's lost on reload or navigation.
- Undo recreates the task and recalculates progress. It never changes status and is allowed in Blocked projects.
- Undo isn't offered, and no toast is shown, if the project is Completed or deleted. That includes the case where this deletion triggered an accepted completion.
- Status effects of deletion follow the task events table.

**Archiving**
- Only done tasks can be archived.
- "Clean up" archives all done, non-archived tasks. It's hidden or disabled when there are none.
- "Unarchive all" is in the list header while "show archived" is on. It's hidden when nothing is archived.
- Archived tasks appear in the list only when "show archived" is on. They keep their old order and still count toward progress.
- Archived tasks can't be edited, toggled, reassigned or dragged. They can be deleted.
- Unarchiving moves the task to the top, still done.

## 6. Comments

- A project can have many comments. They are plain text, up to 2,000 characters, and immutable.
- **Types:** `user` is text written by the author. `system` is any auto-generated text.
- **Author:** The user whose action caused the change. System comments are shown with a "system" indicator.
- **Creating:**
  - The comment text is always optional.
  - A comment with neither text nor status change is rejected.
  - Selecting the current status counts as no change. That comment needs text.
  - A status change with no text gets the system comment "Status changed to <new_status>".
  - Task-driven changes use "Project started" and "Project completed".
  - The transition is validated at save time. A stale or disallowed transition is rejected, and nothing is saved.
  - A comment without a status change is accepted and doesn't change the status.
- **Display:**
  - Comments appear in the project detail view, and status-change comments show a colored status badge.
  - Default order is date descending.
  - Sort options are date, status and comment text, each ascending or descending.
  - Filters are date range, text and status.
  - Pagination is 5, 10, 20, 50 or 100 per page. The default is 10.

## 7. Out of Scope
- Subtasks, priority and labels.
- Mentions and notifications.
- Self-service password reset.
- Edit history for project data.
- Reopening Completed projects.

## 8. Tech stack
- Frontend in Angular most recent stable version
- Backend in NodeJs
- NoSQL database
- Deploying to GCP free tier

## Appendix: Technical Notes (non-binding)
- A single database serves all scopes.
- Store `startedAt` and `completedAt` to compute and freeze elapsed time.
- Tasks have a position field.
- No task done date is stored.
