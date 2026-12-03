/**
 * Runs the API against an in-memory Firestore stand-in. Data is lost on restart. Handy for UI work and
 * demos without the Firestore emulator (which needs Java). Seeds an admin plus a demo scope and user.
 *   npm run dev:memory   ->  http://localhost:8080  (admin / admin12345, demo / demo12345)
 */
import { pino } from 'pino';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { AppContext } from '../src/db.js';
import { createScope, createUser } from '../src/services/admin.js';
import { createFakeDb } from '../test/fakeFirestore.js';

const config = loadConfig();
const { db } = createFakeDb();
const ctx: AppContext = { db, config, now: () => Date.now() };

await createScope(ctx, { slug: 'demo', name: 'Demo scope' });
await createUser(ctx, { username: 'admin', email: 'admin@example.com', displayName: 'Administrator', password: 'admin12345', isAdmin: true, scopeIds: ['demo'] });
await createUser(ctx, { username: 'demo', email: 'demo@example.com', displayName: 'Demo User', password: 'demo12345', scopeIds: ['demo'] });

const logger = pino({ level: 'info', redact: ['req.headers.cookie', 'res.headers["set-cookie"]'] });
createApp(ctx, logger).listen(config.port, () => logger.info(`In-memory API on :${config.port}`));
