import { C, updateMany, type AppContext, type CommentDoc, type ProjectDoc, type TaskDoc } from '../db.js';
import { normalizeKey } from '../domain/keys.js';
import { STATUS_LABEL, STATUS_ORDER, canTransition, type Status } from '../domain/status.js';
import { badRequest, conflict } from '../errors.js';
import { loadProjectFor, txLoadProject } from './access.js';
import { paginate, type Page } from './projects.js';
import { buildResolver, creatorOf, type AuthUser } from './users.js';
import { commentView, projectDetail, type CommentView, type ProjectDetail } from './views.js';

export interface CommentListQuery {
  q?: string;
  status?: Status;
  from?: number;
  to?: number;
  sort: 'date' | 'status' | 'text';
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export async function listComments(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  query: CommentListQuery,
): Promise<Page<CommentView>> {
  await loadProjectFor(ctx, user, projectId);
  const snap = await ctx.db.collection(C.comments).where('projectId', '==', projectId).get();
  let rows = snap.docs.map((d) => ({ id: d.id, doc: d.data() as CommentDoc }));

  if (query.status) rows = rows.filter((r) => r.doc.statusChange === query.status);
  if (query.from !== undefined) rows = rows.filter((r) => r.doc.createdAt >= query.from!);
  if (query.to !== undefined) rows = rows.filter((r) => r.doc.createdAt <= query.to!);
  const q = query.q ? normalizeKey(query.q) : '';
  if (q) rows = rows.filter((r) => normalizeKey(r.doc.text).includes(q));

  const dir = query.dir === 'asc' ? 1 : -1;
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
  const statusRank = (c: CommentDoc) => (c.statusChange ? STATUS_ORDER[c.statusChange] : -1);
  const primary = {
    date: (a: (typeof rows)[number], b: (typeof rows)[number]) => a.doc.createdAt - b.doc.createdAt,
    status: (a: (typeof rows)[number], b: (typeof rows)[number]) => statusRank(a.doc) - statusRank(b.doc),
    text: (a: (typeof rows)[number], b: (typeof rows)[number]) => collator.compare(a.doc.text, b.doc.text),
  }[query.sort];
  rows.sort(
    (a, b) =>
      dir * primary(a, b) ||
      b.doc.createdAt - a.doc.createdAt || // tie-break: newest first
      a.id.localeCompare(b.id),
  );

  const page = paginate(rows, query.page, query.pageSize);
  const users = await buildResolver(
    ctx,
    page.items.map((r) => r.doc.createdBy.id),
  );
  return { ...page, items: page.items.map((r) => commentView(r.id, r.doc, users)) };
}

/**
 * Adds a comment, optionally changing the project status. Validated against the current server state:
 * a stale or disallowed transition is rejected with 409 and nothing is saved.
 */
export async function addComment(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  input: { text?: string; status?: Status },
): Promise<{ comment: CommentView; project: ProjectDetail }> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    const p = project.doc;
    const changes = input.status !== undefined && input.status !== p.status;

    if (!changes && !input.text) {
      throw badRequest('Write a comment or choose a different status', {
        text: 'Write a comment or choose a different status',
      });
    }
    if (changes) {
      if (p.status === 'completed') throw conflict('The project is completed; its status can no longer change');
      if (!canTransition(p.status, input.status!)) {
        throw conflict(
          `The project is now "${STATUS_LABEL[p.status]}" and cannot move to "${STATUS_LABEL[input.status!]}".`,
        );
      }
    }

    const now = ctx.now();
    const next: ProjectDoc = { ...p };
    if (changes) {
      const to = input.status!;
      next.status = to;
      if (to === 'in_progress' && p.startedAt === null) next.startedAt = now;
      if (to === 'completed') {
        next.completedAt = now;
        next.doneCount = next.taskCount; // all tasks are marked done right after this transaction
      }
      tx.update(project.ref, {
        status: next.status,
        startedAt: next.startedAt,
        completedAt: next.completedAt,
        doneCount: next.doneCount,
      });
    }
    const comment: CommentDoc = {
      projectId,
      type: input.text ? 'user' : 'system',
      text: input.text ?? `Status changed to ${STATUS_LABEL[input.status!]}`,
      statusChange: changes ? input.status! : null,
      createdBy: creatorOf(user),
      createdAt: now,
    };
    const ref = ctx.db.collection(C.comments).doc();
    tx.set(ref, comment);
    return { id: ref.id, comment, next, completing: changes && input.status === 'completed' };
  });

  if (out.completing) {
    // The project is Completed now, so no one can change tasks concurrently.
    const open = await ctx.db
      .collection(C.tasks)
      .where('projectId', '==', projectId)
      .where('done', '==', false)
      .get();
    await updateMany(
      ctx.db,
      open.docs.map((d) => ({ ref: d.ref, data: { done: true } satisfies Partial<TaskDoc> })),
    );
  }

  const users = await buildResolver(ctx, [out.comment.createdBy.id]);
  return {
    comment: commentView(out.id, out.comment, users),
    project: await projectDetail(ctx, projectId, out.next),
  };
}
