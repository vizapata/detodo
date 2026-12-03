/**
 * Creates the initial administrator (idempotent: does nothing if an admin already exists).
 *   ADMIN_USERNAME=admin ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='...' npm run seed:admin
 * Uses the Firestore emulator when FIRESTORE_EMULATOR_HOST is set, otherwise Application Default Credentials.
 */
import { loadConfig } from '../src/config.js';
import { createFirestore, type AppContext } from '../src/db.js';
import { ensureAdmin } from '../src/services/admin.js';

const config = loadConfig();
if (!config.admin) {
  console.error('Set ADMIN_USERNAME, ADMIN_EMAIL and ADMIN_PASSWORD (and optionally ADMIN_DISPLAY_NAME).');
  process.exit(1);
}
const ctx: AppContext = { db: createFirestore(config), config, now: () => Date.now() };
const created = await ensureAdmin(ctx);
console.log(created ? `Created administrator "${config.admin.username}".` : 'An administrator already exists; nothing to do.');
process.exit(0);
