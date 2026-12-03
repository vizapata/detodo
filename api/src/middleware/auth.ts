import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AppContext } from '../db.js';
import { forbidden, unauthenticated } from '../errors.js';
import { SESSION_COOKIE, verifySession } from '../security/token.js';
import { getUser, type AuthUser } from '../services/users.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

/**
 * Requires a valid session. The user is reloaded on every request so that blocked or deleted users,
 * and sessions invalidated by a password change, are rejected on their next request.
 */
export function requireAuth(ctx: AppContext): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
    const claims = token ? verifySession(ctx.config, token) : null;
    const user = claims ? await getUser(ctx, claims.sub) : null;
    if (!claims || !user || user.doc.blocked || user.doc.sessionVersion !== claims.sv) {
      res.clearCookie(SESSION_COOKIE, { path: '/' });
      throw unauthenticated();
    }
    req.user = user;
    next();
  };
}

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user?.doc.isAdmin) throw forbidden('Administrator access required');
  next();
};

/** Returns the authenticated user (set by requireAuth). */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthenticated();
  return req.user;
}
