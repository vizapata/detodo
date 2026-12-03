export interface Config {
  port: number;
  nodeEnv: string;
  jwtSecret: string;
  sessionHours: number;
  cookieSecure: boolean;
  trustProxy: number;
  firestoreProjectId?: string;
  admin?: { username: string; email: string; password: string; displayName: string };
}

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
}

/** Reads and validates configuration from environment variables. Fails fast in production. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const nodeEnv = env.NODE_ENV ?? 'development';
  const prod = nodeEnv === 'production';

  const jwtSecret = env.JWT_SECRET ?? (prod ? '' : 'dev-only-insecure-secret-change-me');
  if (jwtSecret.length < 32 && prod) {
    throw new Error('JWT_SECRET must be set (>= 32 chars) in production');
  }

  let admin: Config['admin'];
  if (env.ADMIN_USERNAME && env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    admin = {
      username: env.ADMIN_USERNAME,
      email: env.ADMIN_EMAIL,
      password: env.ADMIN_PASSWORD,
      displayName: env.ADMIN_DISPLAY_NAME || 'Administrator',
    };
  }

  return {
    port: int(env.PORT, 8080),
    nodeEnv,
    jwtSecret,
    sessionHours: int(env.SESSION_HOURS, 12),
    cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : prod,
    // Firebase Hosting -> Cloud Run: the container sees [client, hosting-proxy] in X-Forwarded-For.
    trustProxy: int(env.TRUST_PROXY, prod ? 2 : 0),
    firestoreProjectId: env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || undefined,
    admin,
  };
}
