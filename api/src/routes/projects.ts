import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../db.js';
import {
  boolQuery,
  commentText,
  description,
  pageQuery,
  parse,
  projectTitle,
  statusSchema,
  taskTitle,
} from '../domain/schemas.js';
import { currentUser, requireAuth } from '../middleware/auth.js';
import { assertScopeMember } from '../services/access.js';
import { addComment, listComments } from '../services/comments.js';
import {
  cloneProject,
  completeByTask,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  titleAvailable,
  updateProject,
} from '../services/projects.js';
import {
  archiveTask,
  cleanupTasks,
  createTask,
  deleteTask,
  listTasks,
  moveTask,
  restoreTask,
  unarchiveAll,
  unarchiveTask,
  updateTask,
} from '../services/tasks.js';
import { C, type UserDoc } from '../db.js';

const projectListQuery = z.object({
  tab: z.enum(['pending', 'done']).default('pending'),
  q: z.string().trim().max(200).optional(),
  status: statusSchema.optional(),
  assignedToMe: boolQuery,
  sort: z.enum(['status', 'progress', 'title', 'created']).default('created'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  ...pageQuery,
});
const createBody = z.object({ title: projectTitle, description });
const patchBody = z
  .object({ title: projectTitle.optional(), description: description.optional() })
  .refine((b) => b.title !== undefined || b.description !== undefined, 'Nothing to update');
const cloneBody = z.object({ title: projectTitle, scopeId: z.string().min(1) });
const titleQuery = z.object({
  title: z.string().max(500).default(''),
  excludeProjectId: z.string().optional(),
});

const taskCreateBody = z.object({ title: taskTitle, assigneeId: z.string().min(1).nullable().optional() });
const taskPatchBody = z
  .object({
    title: taskTitle.optional(),
    assigneeId: z.string().min(1).nullable().optional(),
    done: z.boolean().optional(),
  })
  .refine((b) => Object.keys(b).length > 0, 'Nothing to update');
const moveBody = z.object({ afterTaskId: z.string().min(1).nullable() });
const restoreBody = z.object({
  snapshot: z.object({
    title: taskTitle,
    assigneeId: z.string().min(1).nullable(),
    done: z.boolean(),
    archived: z.boolean(),
    position: z.number().finite(),
    createdBy: z.object({ id: z.string().min(1), name: z.string().min(1).max(200) }),
    createdAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date'),
  }),
});

const isoDate = z
  .string()
  .refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date')
  .transform((s) => Date.parse(s));
const commentListQuery = z.object({
  q: z.string().trim().max(200).optional(),
  status: statusSchema.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  sort: z.enum(['date', 'status', 'text']).default('date'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  ...pageQuery,
});
const commentBody = z.object({ text: commentText, status: statusSchema.optional() });

export function projectsRouter(ctx: AppContext): Router {
  const router = Router();
  router.use(requireAuth(ctx));

  /* ---- scope-bound ---- */
  router.get('/scopes/:slug/members', async (req, res) => {
    const user = currentUser(req);
    const slug = String(req.params.slug);
    assertScopeMember(user, slug);
    const snap = await ctx.db.collection(C.users).where('scopeIds', 'array-contains', slug).get();
    const members = snap.docs
      .map((d) => ({ id: d.id, doc: d.data() as UserDoc }))
      .map(({ id, doc }) => ({ id, username: doc.username, displayName: doc.displayName, blocked: doc.blocked }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }));
    res.json(members);
  });

  router.get('/scopes/:slug/title-available', async (req, res) => {
    const { title, excludeProjectId } = parse(titleQuery, req.query);
    res.json({
      available: await titleAvailable(ctx, currentUser(req), String(req.params.slug), title, excludeProjectId),
    });
  });

  router.get('/scopes/:slug/projects', async (req, res) => {
    const query = parse(projectListQuery, req.query);
    res.json(await listProjects(ctx, currentUser(req), String(req.params.slug), query));
  });

  router.post('/scopes/:slug/projects', async (req, res) => {
    const body = parse(createBody, req.body);
    res.status(201).json(await createProject(ctx, currentUser(req), String(req.params.slug), body));
  });

  /* ---- projects ---- */
  router.get('/projects/:id', async (req, res) => {
    res.json(await getProject(ctx, currentUser(req), String(req.params.id)));
  });

  router.patch('/projects/:id', async (req, res) => {
    const body = parse(patchBody, req.body);
    res.json(await updateProject(ctx, currentUser(req), String(req.params.id), body));
  });

  router.delete('/projects/:id', async (req, res) => {
    await deleteProject(ctx, currentUser(req), String(req.params.id));
    res.status(204).end();
  });

  router.post('/projects/:id/clone', async (req, res) => {
    const body = parse(cloneBody, req.body);
    res.status(201).json(await cloneProject(ctx, currentUser(req), String(req.params.id), body));
  });

  router.post('/projects/:id/complete', async (req, res) => {
    res.json(await completeByTask(ctx, currentUser(req), String(req.params.id)));
  });

  /* ---- tasks ---- */
  router.get('/projects/:id/tasks', async (req, res) => {
    const { includeArchived } = parse(z.object({ includeArchived: boolQuery }), req.query);
    res.json(await listTasks(ctx, currentUser(req), String(req.params.id), includeArchived));
  });

  router.post('/projects/:id/tasks', async (req, res) => {
    const body = parse(taskCreateBody, req.body);
    res.status(201).json(await createTask(ctx, currentUser(req), String(req.params.id), body));
  });

  // Fixed-path routes must be declared before the /:taskId routes.
  router.post('/projects/:id/tasks/restore', async (req, res) => {
    const { snapshot } = parse(restoreBody, req.body);
    res.status(201).json(await restoreTask(ctx, currentUser(req), String(req.params.id), snapshot));
  });
  router.post('/projects/:id/tasks/cleanup', async (req, res) => {
    res.json(await cleanupTasks(ctx, currentUser(req), String(req.params.id)));
  });
  router.post('/projects/:id/tasks/unarchive-all', async (req, res) => {
    res.json(await unarchiveAll(ctx, currentUser(req), String(req.params.id)));
  });

  router.patch('/projects/:id/tasks/:taskId', async (req, res) => {
    const body = parse(taskPatchBody, req.body);
    res.json(await updateTask(ctx, currentUser(req), String(req.params.id), String(req.params.taskId), body));
  });
  router.delete('/projects/:id/tasks/:taskId', async (req, res) => {
    res.json(await deleteTask(ctx, currentUser(req), String(req.params.id), String(req.params.taskId)));
  });
  router.post('/projects/:id/tasks/:taskId/move', async (req, res) => {
    const { afterTaskId } = parse(moveBody, req.body);
    res.json(
      await moveTask(ctx, currentUser(req), String(req.params.id), String(req.params.taskId), afterTaskId),
    );
  });
  router.post('/projects/:id/tasks/:taskId/archive', async (req, res) => {
    res.json(await archiveTask(ctx, currentUser(req), String(req.params.id), String(req.params.taskId)));
  });
  router.post('/projects/:id/tasks/:taskId/unarchive', async (req, res) => {
    res.json(await unarchiveTask(ctx, currentUser(req), String(req.params.id), String(req.params.taskId)));
  });

  /* ---- comments ---- */
  router.get('/projects/:id/comments', async (req, res) => {
    const query = parse(commentListQuery, req.query);
    res.json(await listComments(ctx, currentUser(req), String(req.params.id), query));
  });
  router.post('/projects/:id/comments', async (req, res) => {
    const body = parse(commentBody, req.body);
    res.status(201).json(await addComment(ctx, currentUser(req), String(req.params.id), body));
  });

  return router;
}
