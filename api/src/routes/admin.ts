import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../db.js';
import {
  displayNameSchema,
  emailSchema,
  parse,
  passwordSchema,
  slugSchema,
  usernameSchema,
} from '../domain/schemas.js';
import { currentUser, requireAdmin, requireAuth } from '../middleware/auth.js';
import {
  assignScope,
  createScope,
  createUser,
  deleteScope,
  deleteUser,
  listScopes,
  listUsers,
  renameScope,
  setBlocked,
  setPassword,
  unassignScope,
} from '../services/admin.js';

const scopeName = z.string().trim().min(1, 'Name is required').max(80, 'Name must be at most 80 characters');
const createScopeBody = z.object({ name: scopeName, slug: slugSchema });
const renameBody = z.object({ name: scopeName });
const createUserBody = z.object({
  username: usernameSchema,
  email: emailSchema,
  displayName: displayNameSchema,
  password: passwordSchema,
  scopeIds: z.array(z.string().min(1)).max(200).optional(),
});
const passwordBody = z.object({ password: passwordSchema });

export function adminRouter(ctx: AppContext): Router {
  const router = Router();
  router.use('/admin', requireAuth(ctx), requireAdmin);

  router.get('/admin/scopes', async (_req, res) => {
    res.json(await listScopes(ctx));
  });
  router.post('/admin/scopes', async (req, res) => {
    res.status(201).json(await createScope(ctx, parse(createScopeBody, req.body)));
  });
  router.patch('/admin/scopes/:slug', async (req, res) => {
    res.json(await renameScope(ctx, String(req.params.slug), parse(renameBody, req.body).name));
  });
  router.delete('/admin/scopes/:slug', async (req, res) => {
    await deleteScope(ctx, String(req.params.slug));
    res.status(204).end();
  });

  router.get('/admin/users', async (_req, res) => {
    res.json(await listUsers(ctx));
  });
  router.post('/admin/users', async (req, res) => {
    res.status(201).json(await createUser(ctx, parse(createUserBody, req.body)));
  });
  router.post('/admin/users/:id/password', async (req, res) => {
    await setPassword(ctx, String(req.params.id), parse(passwordBody, req.body).password);
    res.status(204).end();
  });
  router.put('/admin/users/:id/scopes/:slug', async (req, res) => {
    res.json(await assignScope(ctx, String(req.params.id), String(req.params.slug)));
  });
  router.delete('/admin/users/:id/scopes/:slug', async (req, res) => {
    res.json(await unassignScope(ctx, String(req.params.id), String(req.params.slug)));
  });
  router.post('/admin/users/:id/block', async (req, res) => {
    res.json(await setBlocked(ctx, String(req.params.id), true));
  });
  router.post('/admin/users/:id/unblock', async (req, res) => {
    res.json(await setBlocked(ctx, String(req.params.id), false));
  });
  router.delete('/admin/users/:id', async (req, res) => {
    await deleteUser(ctx, currentUser(req), String(req.params.id));
    res.status(204).end();
  });

  return router;
}
