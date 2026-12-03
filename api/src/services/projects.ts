import type { DocumentReference } from '@google-cloud/firestore';
import {
  C,
  createMany,
  deleteByQuery,
  type AppContext,
  type CommentDoc,
  type ProjectDoc,
  type TaskDoc,
} from '../db.js';
import { normalizeKey, projectTitleUniqueId } from '../domain/keys.js';
import { rawProgress } from '../domain/progress.js';
import { PENDING_STATUSES, STATUS_ORDER, type Status } from '../domain/status.js';
import { conflict, duplicateTitle } from '../errors.js';
import { assertScopeMember, loadProjectFor, txLoadProject } from './access.js';
import { buildResolver, creatorOf, type AuthUser } from './users.js';
import { projectDetail, projectSummary, type ProjectDetail, type ProjectSummary } from './views.js';

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ProjectListQuery {
  tab: 'pending' | 'done';
  q?: string;
  status?: Status;
  assignedToMe: boolean;
  sort: 'status' | 'progress' | 'title' | 'created';
  dir: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

export function paginate<T>(all: T[], page: number, pageSize: number): Page<T> {
  const pages = Math.max(1, Math.ceil(all.length / pageSize));
  const p = Math.min(Math.max(1, page), pages);
  return { items: all.slice((p - 1) * pageSize, p * pageSize), total: all.length, page: p, pageSize };
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export async function listProjects(
  ctx: AppContext,
  user: AuthUser,
  slug: string,
  query: ProjectListQuery,
): Promise<Page<ProjectSummary>> {
  assertScopeMember(user, slug);

  // One scope's projects are loaded and filtered/sorted in memory (see docs/architecture.md).
  const snap = await ctx.db.collection(C.projects).where('scopeId', '==', slug).get();
  let rows = snap.docs.map((d) => ({ id: d.id, doc: d.data() as ProjectDoc }));

  rows = rows.filter((r) => (query.tab === 'done' ? r.doc.status === 'completed' : r.doc.status !== 'completed'));
  if (query.tab === 'pending' && query.status && PENDING_STATUSES.includes(query.status)) {
    rows = rows.filter((r) => r.doc.status === query.status);
  }
  const q = query.q ? normalizeKey(query.q) : '';
  if (q) {
    rows = rows.filter((r) => normalizeKey(r.doc.title).includes(q) || normalizeKey(r.doc.description).includes(q));
  }
  if (query.assignedToMe) {
    const tasks = await ctx.db
      .collection(C.tasks)
      .where('scopeId', '==', slug)
      .where('assigneeId', '==', user.id)
      .where('done', '==', false)
      .get();
    const ids = new Set(tasks.docs.map((t) => (t.data() as TaskDoc).projectId));
    rows = rows.filter((r) => ids.has(r.id));
  }

  const dir = query.dir === 'asc' ? 1 : -1;
  const progress = (r: (typeof rows)[number]) => rawProgress(r.doc.status, r.doc.taskCount, r.doc.doneCount);
  const primary: Record<ProjectListQuery['sort'], (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = {
    status: (a, b) => STATUS_ORDER[a.doc.status] - STATUS_ORDER[b.doc.status],
    progress: (a, b) => progress(a) - progress(b),
    title: (a, b) => collator.compare(a.doc.title, b.doc.title),
    created: (a, b) => a.doc.createdAt - b.doc.createdAt,
  };
  rows.sort(
    (a, b) =>
      dir * primary[query.sort](a, b) ||
      b.doc.createdAt - a.doc.createdAt || // tie-break: newest first
      a.id.localeCompare(b.id),
  );

  const page = paginate(rows, query.page, query.pageSize);
  const users = await buildResolver(
    ctx,
    page.items.map((r) => r.doc.createdBy.id),
  );
  return { ...page, items: page.items.map((r) => projectSummary(r.id, r.doc, users)) };
}

export async function titleAvailable(
  ctx: AppContext,
  user: AuthUser,
  slug: string,
  title: string,
  excludeProjectId?: string,
): Promise<boolean> {
  assertScopeMember(user, slug);
  if (!title.trim()) return false;
  const snap = await ctx.db.collection(C.uniques).doc(projectTitleUniqueId(slug, title)).get();
  if (!snap.exists) return true;
  return !!excludeProjectId && (snap.data() as { projectId?: string }).projectId === excludeProjectId;
}

export async function createProject(
  ctx: AppContext,
  user: AuthUser,
  slug: string,
  input: { title: string; description: string },
): Promise<ProjectDetail> {
  assertScopeMember(user, slug);
  const ref = ctx.db.collection(C.projects).doc();
  const doc: ProjectDoc = {
    scopeId: slug,
    title: input.title,
    description: input.description,
    status: 'not_started',
    createdAt: ctx.now(),
    createdBy: creatorOf(user),
    startedAt: null,
    completedAt: null,
    taskCount: 0,
    doneCount: 0,
    topPosition: 0,
  };
  const uniqueRef = ctx.db.collection(C.uniques).doc(projectTitleUniqueId(slug, input.title));
  await ctx.db.runTransaction(async (tx) => {
    if ((await tx.get(uniqueRef)).exists) throw duplicateTitle();
    tx.set(uniqueRef, { projectId: ref.id });
    tx.set(ref, doc);
  });
  return projectDetail(ctx, ref.id, doc);
}

export async function getProject(ctx: AppContext, user: AuthUser, id: string): Promise<ProjectDetail> {
  const { doc } = await loadProjectFor(ctx, user, id);
  return projectDetail(ctx, id, doc);
}

export async function updateProject(
  ctx: AppContext,
  user: AuthUser,
  id: string,
  patch: { title?: string; description?: string },
): Promise<ProjectDetail> {
  const updated = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, id);
    if (project.doc.status === 'completed') throw conflict('The project is completed and can no longer be edited');

    const next: ProjectDoc = { ...project.doc };
    if (patch.description !== undefined) next.description = patch.description;

    let moveUnique: { oldRef: DocumentReference; newRef: DocumentReference } | null = null;
    if (patch.title !== undefined) {
      next.title = patch.title;
      if (normalizeKey(patch.title) !== normalizeKey(project.doc.title)) {
        const newRef = ctx.db.collection(C.uniques).doc(projectTitleUniqueId(project.doc.scopeId, patch.title));
        if ((await tx.get(newRef)).exists) throw duplicateTitle();
        moveUnique = {
          oldRef: ctx.db.collection(C.uniques).doc(projectTitleUniqueId(project.doc.scopeId, project.doc.title)),
          newRef,
        };
      }
    }
    if (moveUnique) {
      tx.delete(moveUnique.oldRef);
      tx.set(moveUnique.newRef, { projectId: id });
    }
    tx.update(project.ref, { title: next.title, description: next.description });
    return next;
  });
  return projectDetail(ctx, id, updated);
}

export async function deleteProject(ctx: AppContext, user: AuthUser, id: string): Promise<void> {
  await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, id);
    tx.delete(project.ref);
    tx.delete(ctx.db.collection(C.uniques).doc(projectTitleUniqueId(project.doc.scopeId, project.doc.title)));
  });
  // The project is gone; remove its children. Task/comment writes check the project exists first.
  await deleteByQuery(ctx.db, ctx.db.collection(C.tasks).where('projectId', '==', id));
  await deleteByQuery(ctx.db, ctx.db.collection(C.comments).where('projectId', '==', id));
}

export async function cloneProject(
  ctx: AppContext,
  user: AuthUser,
  sourceId: string,
  input: { title: string; scopeId: string },
): Promise<ProjectDetail> {
  const source = await loadProjectFor(ctx, user, sourceId);
  assertScopeMember(user, input.scopeId);

  const taskSnap = await ctx.db.collection(C.tasks).where('projectId', '==', sourceId).get();
  const sourceTasks = taskSnap.docs
    .map((d) => ({ id: d.id, doc: d.data() as TaskDoc }))
    .sort((a, b) => a.doc.position - b.doc.position || a.doc.createdAt - b.doc.createdAt || a.id.localeCompare(b.id));

  const now = ctx.now();
  const creator = creatorOf(user);
  const ref = ctx.db.collection(C.projects).doc();
  const doc: ProjectDoc = {
    scopeId: input.scopeId,
    title: input.title,
    description: source.doc.description,
    status: 'not_started',
    createdAt: now,
    createdBy: creator,
    startedAt: null,
    completedAt: null,
    taskCount: sourceTasks.length,
    doneCount: 0,
    topPosition: 0,
  };
  const uniqueRef = ctx.db.collection(C.uniques).doc(projectTitleUniqueId(input.scopeId, input.title));
  await ctx.db.runTransaction(async (tx) => {
    if ((await tx.get(uniqueRef)).exists) throw duplicateTitle();
    tx.set(uniqueRef, { projectId: ref.id });
    tx.set(ref, doc);
  });

  await createMany(
    ctx.db,
    sourceTasks.map((t, i) => ({
      ref: ctx.db.collection(C.tasks).doc(),
      data: {
        projectId: ref.id,
        scopeId: input.scopeId,
        title: t.doc.title,
        done: false,
        archived: false,
        assigneeId: null,
        position: i * 1024,
        createdBy: creator,
        createdAt: now,
      } satisfies TaskDoc,
    })),
  );
  return projectDetail(ctx, ref.id, doc);
}

/** Confirms the task-triggered completion prompt. Re-validates against current server state. */
export async function completeByTask(ctx: AppContext, user: AuthUser, id: string): Promise<ProjectDetail> {
  const updated = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, id);
    const p = project.doc;
    if (p.status !== 'in_progress' || p.taskCount === 0 || p.doneCount !== p.taskCount) {
      throw conflict('The project can no longer be completed this way. It has changed.');
    }
    const now = ctx.now();
    const next: ProjectDoc = { ...p, status: 'completed', completedAt: now };
    tx.update(project.ref, { status: 'completed', completedAt: now });
    tx.set(ctx.db.collection(C.comments).doc(), {
      projectId: id,
      type: 'system',
      text: 'Project completed',
      statusChange: 'completed',
      createdBy: creatorOf(user),
      createdAt: now,
    } satisfies CommentDoc);
    return next;
  });
  return projectDetail(ctx, id, updated);
}
