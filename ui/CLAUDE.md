# detodo UI (Angular)

Frontend of detodo, a minimalist project-management app. It talks to the REST API in `../api`; the contract is `../docs/api.md` (authoritative, keep `src/app/core/models.ts` in sync with it).

## Conventions
- Routing uses the hash strategy (`withHashLocation()`), so URLs look like `/#/dashboard`, `/#/projects/:id`, `/#/admin`. Route params are bound to `input()`s (`withComponentInputBinding`).
- All requests use relative `/api/...` URLs (same origin in dev via proxy, in prod via Firebase Hosting rewrite). Never hard-code hosts.
- State is signals. Forms are `FormsModule` + `[(ngModel)]` bound to signals; dialogs use `<form id>` + footer `type="submit" form="id"`.
- Dialogs: `DialogService.open(Component, data)` creates the component dynamically inside a native `<dialog>` (`<app-modal>`). The component injects `DIALOG_DATA` and `DialogRef`, closes with `ref.close(result)`. `dialogs.confirm({...})` is the yes/no helper.
- Never colour-only: status always shows icon + text.
- Users are displayed through `<app-user-name>`: deleted users show "(removed)", blocked users look normal.

## How things work
- **Auth**: session is an httpOnly `__session` cookie managed by the API. `AuthService.load()` runs at startup (`provideAppInitializer`) and fills the `me` signal. `authGuard` redirects to `/login`; `adminGuard` protects `/admin`. The interceptor maps every HTTP error to `ApiError` and, on a 401 `UNAUTHENTICATED` (not login, not `/auth/me`), clears the session and goes to login.
- **Dashboard state** lives in the root `DashboardState` service so it survives navigating away. Rules (page resets to 1 on any change; scope switch clears filters but keeps sort/page size; only the last-used scope is persisted, server-side via `PUT /me/last-scope`) are encoded in its setters; always use them instead of `.set()` on the signals (except `page`).
- **Project detail**: the page owns the `ProjectDetail`. Child panels get it as an input plus a `rev` counter; a child emits `projectChanged` / `commentAdded` after a mutation and `conflict` on a 409 CONFLICT (or 404). On conflict the page reloads the project and bumps both `rev`s so nothing stale is left.
- **Tasks**: all status logic is server-side. The panel only reacts to `TaskResult`: `autoStarted` -> info toast, `completionPrompt` -> confirm dialog -> `POST /complete`. Delete keeps the returned `snapshot` in a client-side undo list (lost on navigation, dropped when the project becomes completed, never offered if the resulting status is completed). Drag-and-drop sends `afterTaskId` computed from the full displayed list; Alt+Arrow on the handle is the keyboard alternative.
- **Comments**: status select lists the current status (= no change) plus allowed transitions (`core/status.ts`); choosing Completed asks for confirmation first. Date filters are sent as local start/end of day converted to ISO.

## Gotchas
- Styling is Tailwind CSS v4 (`@tailwindcss/postcss` via `.postcssrc.json`, `@import 'tailwindcss'` in `src/styles.css`); there are no component stylesheets. Write layout as utilities in templates. `styles.css` only holds the theme tokens, base element styles and a few `@apply` components (`btn`/`btn-primary`/`btn-danger`/`btn-sm`, `field`, `check`, `tab`, `tag`, `card`, `note`, `progress`, `table`, CDK drag classes).
- Colours are semantic tokens (`bg-surface`, `text-muted`, `border-border`, `text-danger`, `bg-st-<status>-bg`…) backed by CSS variables that switch with `prefers-color-scheme`, so don't add `dark:` variants. Each token is a `light-dark(light, dark)` pair in `:root` of `styles.css`; change colours there. The user-menu Theme select (System / Light / Dark, `core/theme.service.ts`) stores `light`/`dark` in `localStorage` (`detodo.theme`) and sets `data-theme` on `<html>`, which forces `color-scheme`; "System" clears both so the browser setting applies. An inline script in `index.html` applies the stored choice before first paint.
- Tailwind only emits classes it finds as complete strings. Never build class names from data (`'status-' + s`); per-status classes live in `core/status.ts` (`statusBadgeClass`, `statusBarClass`) and toast classes in `ui/toast-host.ts`.
- Tabs are styled by `aria-selected` (the `tab` component); don't add an `active` class binding.
- `text-sm` is redefined to 13px (the app's "small" text) in `styles.css`.
- `Pager`/selects use `[selected]` on options because option lists can change after the value is bound.
- Elapsed time is computed client-side from `startedAt`/`completedAt`; a 30 s timer refreshes it.
- Hash URLs are literal Angular hash routes (`#/dashboard`), not `#dashboard`.
