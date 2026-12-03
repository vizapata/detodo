import { pino } from 'pino';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createFirestore, type AppContext } from './db.js';
import { ensureAdmin } from './services/admin.js';

const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  // Never log session cookies or credentials.
  redact: ['req.headers.cookie', 'req.headers.authorization', 'res.headers["set-cookie"]'],
  // Cloud Logging understands `severity`.
  formatters: { level: (label) => ({ severity: label.toUpperCase() }) },
});

async function main(): Promise<void> {
  const config = loadConfig();
  const ctx: AppContext = { db: createFirestore(config), config, now: () => Date.now() };

  if (await ensureAdmin(ctx)) logger.info({ username: config.admin?.username }, 'Created initial administrator');

  const app = createApp(ctx, logger);
  const server = app.listen(config.port, () => logger.info({ port: config.port }, 'detodo API listening'));

  const shutdown = (signal: string) => {
    logger.info({ signal }, 'Shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
