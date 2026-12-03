# detodo UI

Angular 22 single-page app for detodo, styled with Tailwind CSS 4. It needs the API from `../api` (see `../docs/api.md`).

## Develop
```bash
npm install
npm start          # http://localhost:4200, /api is proxied to http://localhost:8080
```
Start the API on port 8080 first (`../api`, `npm run dev`). To point at another API, edit `proxy.conf.json`.

Log in with the admin account the API bootstraps (see the API README). The admin creates scopes and users in `#/admin`.

## Test and build
```bash
npm test -- --watch=false   # unit tests for pure helpers (vitest)
npm run build               # output: dist/detodo/browser
```

## Deploy
The build output is static and is served by Firebase Hosting. `/api/**` is rewritten to the Cloud Run API service, so the browser only ever talks to one origin (no CORS) and the `__session` cookie works. See `../docs/deployment.md` and the scripts in `../deploy` (`deploy-ui.sh` builds this project and runs `firebase deploy --only hosting`).

## Structure
See `CLAUDE.md` for the folder layout and conventions.
