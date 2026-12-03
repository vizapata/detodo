# detodo API

Express 5 + TypeScript backend on Firestore. See [../docs/api.md](../docs/api.md) for the REST contract and [../README.md](../README.md) for the overall picture.

```bash
npm install
npm test                 # full suite, in-memory Firestore stand-in
npm run dev:memory       # run locally with seeded data: admin/admin12345, demo/demo12345
```

Against a real Firestore (emulator or GCP): copy `.env.example` to `.env`, then `npm run dev`.
Emulator: `npx firebase-tools emulators:start --config ../deploy/firebase.emulators.json --only firestore` (requires Java), port 8085.

## Configuration (environment)

| Variable | Purpose |
|---|---|
| `PORT` | Listen port (Cloud Run sets 8080) |
| `JWT_SECRET` | Session signing key, >= 32 chars. Required in production (Secret Manager) |
| `SESSION_HOURS` | Session lifetime (default 12) |
| `GOOGLE_CLOUD_PROJECT` | Firestore project id (set automatically on GCP) |
| `FIRESTORE_EMULATOR_HOST` | Use the emulator, e.g. `127.0.0.1:8085` |
| `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_DISPLAY_NAME` | Initial admin, created at startup if none exists |
| `TRUST_PROXY` | Reverse-proxy hops for client IP detection (default 2 in production) |
| `COOKIE_SECURE` | Override the cookie `Secure` flag (default true in production) |

## Docker

`docker build -t detodo-api .` (production image, `node:24-slim`, runs as non-root). Deployed with `../deploy/deploy-api.sh`.
