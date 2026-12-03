import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { AppContext } from '../db.js';
import { passwordSchema, parse } from '../domain/schemas.js';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { forbidden } from '../errors.js';
import { SESSION_COOKIE, cookieOptions, signSession } from '../security/token.js';
import { authenticate, changePassword, setLastScope, toMe } from '../services/users.js';

const loginBody = z.object({
  login: z.string().trim().min(1, 'Username or email is required').max(200),
  password: z.string().min(1, 'Password is required').max(200),
});
const changeBody = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(200),
  newPassword: passwordSchema,
});
const lastScopeBody = z.object({ scopeId: z.string().min(1) });

export function authRouter(ctx: AppContext): Router {
  const router = Router();
  const auth = requireAuth(ctx);

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: ctx.config.nodeEnv === 'test' ? 1000 : 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { code: 'RATE_LIMITED', message: 'Too many login attempts. Try again later.' },
  });

  router.post('/auth/login', loginLimiter, async (req, res) => {
    const { login, password } = parse(loginBody, req.body);
    const user = await authenticate(ctx, login, password);
    res.cookie(SESSION_COOKIE, signSession(ctx.config, user.id, user.doc.sessionVersion), cookieOptions(ctx.config));
    res.json(await toMe(ctx, user));
  });

  router.post('/auth/logout', (_req, res) => {
    res.clearCookie(SESSION_COOKIE, { path: '/' });
    res.status(204).end();
  });

  router.get('/auth/me', auth, async (req, res) => {
    res.json(await toMe(ctx, currentUser(req)));
  });

  router.post('/auth/change-password', auth, async (req, res) => {
    const user = currentUser(req);
    const { currentPassword, newPassword } = parse(changeBody, req.body);
    const version = await changePassword(ctx, user, currentPassword, newPassword);
    res.cookie(SESSION_COOKIE, signSession(ctx.config, user.id, version), cookieOptions(ctx.config));
    res.status(204).end();
  });

  router.put('/me/last-scope', auth, async (req, res) => {
    const user = currentUser(req);
    const { scopeId } = parse(lastScopeBody, req.body);
    if (!user.doc.scopeIds.includes(scopeId)) throw forbidden('You are not assigned to this scope');
    await setLastScope(ctx, user, scopeId);
    res.status(204).end();
  });

  return router;
}
