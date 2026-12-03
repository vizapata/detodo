import jwt from 'jsonwebtoken';
import type { CookieOptions } from 'express';
import type { Config } from '../config.js';

/** Firebase Hosting only forwards a cookie named `__session` to Cloud Run. */
export const SESSION_COOKIE = '__session';

export interface SessionClaims {
  sub: string;
  sv: number;
}

export function signSession(config: Config, userId: string, sessionVersion: number): string {
  return jwt.sign({ sv: sessionVersion }, config.jwtSecret, {
    subject: userId,
    expiresIn: `${config.sessionHours}h`,
    algorithm: 'HS256',
  });
}

export function verifySession(config: Config, token: string): SessionClaims | null {
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    if (typeof payload === 'string' || typeof payload.sub !== 'string' || typeof payload['sv'] !== 'number') {
      return null;
    }
    return { sub: payload.sub, sv: payload['sv'] };
  } catch {
    return null;
  }
}

export function cookieOptions(config: Config): CookieOptions {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge: config.sessionHours * 3600 * 1000,
  };
}
