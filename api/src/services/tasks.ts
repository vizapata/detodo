import type { DocumentReference, Transaction } from '@google-cloud/firestore';
import { C, type AppContext, type CommentDoc, type ProjectDoc, type TaskDoc, type UserDoc } from '../db.js';
import { badRequest, conflict } from '../errors.js';
import { loadProjectFor, txLoadProject } from './access.js';
import { buildResolver, creatorOf, type AuthUser } from './users.js';
import {
  byPosition,
  projectDetail,
  snapshotOf,
  taskView,
  taskViews,
  type ProjectDetail,
  type TaskSnapshot,
  type TaskView,
} from './views.js';

export interface TaskResult {
  task: TaskView | null;
  project: ProjectDetail;
  autoStarted: boolean;
  completionPrompt: boolean;
  snapshot?: TaskSnapshot;
  affected?: number;
}

const STEP = 1024;
const MIN_GAP = 1e-6;

type Loaded = { id: string; doc: TaskDoc; ref: DocumentReference };

function assertEditable(project: ProjectDoc): void {
  if (project.status === 'completed') {
    throw conflict('The project is completed; its tasks can no longer be changed');
  }
}

async function txLoadTask(
  tx: Transaction,
  ctx: AppContext,
  projectId: string,
  taskId: string,
): Promise<Loaded> {
  const ref = ctx.db.collection(C.tasks).doc(taskId);
  const snap = await tx.get(ref);
  const doc = snap.data() as TaskDoc | undefined;
  if (!snap.exists || !doc || doc.projectId !== projectId) throw conflict('The task no longer exists');
  return { id: snap.id, doc, ref };
}

async function txProjectTasks(tx: Transaction, ctx: AppContext, projectId: string): Promise<Loaded[]> {
  const snap = await tx.get(ctx.db.collection(C.tasks).where('projectId', '==', projectId));
  return snap.docs.map((d) => ({ id: d.id, doc: d.data() as TaskDoc, ref: d.ref })).sort(byPosition);
}

/** A task can only be assigned to a member of the project's scope. */
async function assertAssignable(
  tx: Transaction,
  ctx: AppContext,
  assigneeId: string,
  scopeId: string,
): Promise<void> {
  const snap = await tx.get(ctx.db.collection(C.users).doc(assigneeId));
  const doc = snap.data() as UserDoc | undefined;
  if (!snap.exists || !doc || !doc.scopeIds.includes(scopeId)) {
    throw badRequest('The assignee must be a member of the project scope', {
      assigneeId: 'The assignee must be a member of the project scope',
    });
  }
}

async function result(
  ctx: AppContext,
  projectId: string,
  project: ProjectDoc,
  task: { id: string; doc: TaskDoc } | null,
  extra: Partial<TaskResult> = {},
): Promise<TaskResult> {
  let view: TaskView | null = null;
  if (task) {
    const users = await buildResolver(ctx, [task.doc.assigneeId, task.doc.createdBy.id]);
    view = taskView(task.id, task.doc, users);
  }
  return {
    task: view,
    project: await projectDetail(ctx, projectId, project),
    autoStarted: false,
    completionPrompt: false,
    ...extra,
  };
}

const systemComment = (
  projectId: string,
  user: AuthUser,
  text: string,
  statusChange: CommentDoc['statusChange'],
  now: number,
): CommentDoc => ({
  projectId,
  type: 'system',
  text,
  statusChange,
  createdBy: creatorOf(user),
  createdAt: now,
});

export async function listTasks(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  includeArchived: boolean,
): Promise<TaskView[]> {
  await loadProjectFor(ctx, user, projectId);
  const snap = await ctx.db.collection(C.tasks).where('projectId', '==', projectId).get();
  const tasks = snap.docs
    .map((d) => ({ id: d.id, doc: d.data() as TaskDoc }))
    .filter((t) => includeArchived || !t.doc.archived)
    .sort(byPosition);
  return taskViews(ctx, tasks);
}

export async function createTask(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  input: { title: string; assigneeId?: string | null },
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    if (input.assigneeId) await assertAssignable(tx, ctx, input.assigneeId, project.doc.scopeId);

    const position = project.doc.topPosition - STEP;
    const ref = ctx.db.collection(C.tasks).doc();
    const doc: TaskDoc = {
      projectId,
      scopeId: project.doc.scopeId,
      title: input.title,
      done: false,
      archived: false,
      assigneeId: input.assigneeId ?? null,
      position,
      createdBy: creatorOf(user),
      createdAt: ctx.now(),
    };
    const next: ProjectDoc = { ...project.doc, taskCount: project.doc.taskCount + 1, topPosition: position };
    tx.set(ref, doc);
    tx.update(project.ref, { taskCount: next.taskCount, topPosition: position });
    return { next, task: { id: ref.id, doc } };
  });
  return result(ctx, projectId, out.next, out.task);
}

export async function updateTask(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  taskId: string,
  patch: { title?: string; assigneeId?: string | null; done?: boolean },
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    const task = await txLoadTask(tx, ctx, projectId, taskId);
    if (task.doc.archived) throw conflict('The task is archived and can no longer be changed');
    if (patch.assigneeId) await assertAssignable(tx, ctx, patch.assigneeId, project.doc.scopeId);

    const nextTask: TaskDoc = { ...task.doc };
    if (patch.title !== undefined) nextTask.title = patch.title;
    if (patch.assigneeId !== undefined) nextTask.assigneeId = patch.assigneeId;

    const nextProject: ProjectDoc = { ...project.doc };
    let autoStarted = false;
    let completionPrompt = false;

    if (patch.done !== undefined && patch.done !== task.doc.done) {
      nextTask.done = patch.done;
      nextProject.doneCount += patch.done ? 1 : -1;
      if (patch.done) {
        const now = ctx.now();
        if (nextProject.status === 'not_started') {
          nextProject.status = 'in_progress';
          nextProject.startedAt = now;
          autoStarted = true;
          tx.set(
            ctx.db.collection(C.comments).doc(),
            systemComment(projectId, user, 'Project started', 'in_progress', now),
          );
        }
        // Blocked projects stay blocked and never prompt.
        completionPrompt =
          nextProject.status === 'in_progress' && nextProject.doneCount === nextProject.taskCount;
      }
      tx.update(project.ref, {
        status: nextProject.status,
        startedAt: nextProject.startedAt,
        doneCount: nextProject.doneCount,
      });
    }
    tx.update(task.ref, { title: nextTask.title, assigneeId: nextTask.assigneeId, done: nextTask.done });
    return { nextProject, task: { id: task.id, doc: nextTask }, autoStarted, completionPrompt };
  });
  return result(ctx, projectId, out.nextProject, out.task, {
    autoStarted: out.autoStarted,
    completionPrompt: out.completionPrompt,
  });
}

export async function deleteTask(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  taskId: string,
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    const task = await txLoadTask(tx, ctx, projectId, taskId);

    const next: ProjectDoc = {
      ...project.doc,
      taskCount: project.doc.taskCount - 1,
      doneCount: project.doc.doneCount - (task.doc.done ? 1 : 0),
    };
    tx.delete(task.ref);
    tx.update(project.ref, { taskCount: next.taskCount, doneCount: next.doneCount });
    // In progress with at least one task left and all done -> prompt. Blocked/Not started: nothing.
    const completionPrompt =
      next.status === 'in_progress' && next.taskCount >= 1 && next.doneCount === next.taskCount;
    return { next, snapshot: snapshotOf(task.doc), completionPrompt };
  });
  return result(ctx, projectId, out.next, null, {
    snapshot: out.snapshot,
    completionPrompt: out.completionPrompt,
  });
}

/** Undo of a delete. Recreates the task and recalculates progress; never changes status. */
export async function restoreTask(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  snap: TaskSnapshot,
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);

    let assigneeId: string | null = null;
    if (snap.assigneeId) {
      const u = (await tx.get(ctx.db.collection(C.users).doc(snap.assigneeId))).data() as UserDoc | undefined;
      if (u && u.scopeIds.includes(project.doc.scopeId)) assigneeId = snap.assigneeId;
    }
    const ref = ctx.db.collection(C.tasks).doc();
    const doc: TaskDoc = {
      projectId,
      scopeId: project.doc.scopeId,
      title: snap.title,
      done: snap.done,
      archived: snap.done && snap.archived,
      assigneeId,
      position: snap.position,
      createdBy: snap.createdBy,
      createdAt: Date.parse(snap.createdAt),
    };
    const next: ProjectDoc = {
      ...project.doc,
      taskCount: project.doc.taskCount + 1,
      doneCount: project.doc.doneCount + (doc.done ? 1 : 0),
      topPosition: Math.min(project.doc.topPosition, doc.position),
    };
    tx.set(ref, doc);
    tx.update(project.ref, {
      taskCount: next.taskCount,
      doneCount: next.doneCount,
      topPosition: next.topPosition,
    });
    return { next, task: { id: ref.id, doc } };
  });
  return result(ctx, projectId, out.next, out.task);
}

/** Places a task directly after another one in the full position-sorted list (null = top). */
export async function moveTask(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  taskId: string,
  afterTaskId: string | null,
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    const task = await txLoadTask(tx, ctx, projectId, taskId);
    if (task.doc.archived) throw conflict('The task is archived and can no longer be moved');
    const all = await txProjectTasks(tx, ctx, projectId);
    const others = all.filter((t) => t.id !== taskId);

    let position: number;
    let renumber = false;
    if (afterTaskId === null) {
      position = (others[0]?.doc.position ?? project.doc.topPosition) - STEP;
    } else {
      const idx = others.findIndex((t) => t.id === afterTaskId);
      const prev = others[idx];
      if (!prev) throw conflict('The reference task no longer exists');
      const next = others[idx + 1];
      if (!next) position = prev.doc.position + STEP;
      else {
        position = (prev.doc.position + next.doc.position) / 2;
        renumber = next.doc.position - prev.doc.position < MIN_GAP * 2;
      }
    }

    const moved: TaskDoc = { ...task.doc, position };
    if (renumber) {
      // Positions got too dense: renumber the whole list with the moved task in place.
      const idx = others.findIndex((t) => t.id === afterTaskId);
      const ordered = [...others.slice(0, idx + 1), { ...task, doc: moved }, ...others.slice(idx + 1)];
      ordered.forEach((t, i) => {
        const p = i * STEP;
        tx.update(t.ref, { position: p });
        if (t.id === taskId) moved.position = p;
      });
      tx.update(project.ref, { topPosition: 0 });
    } else {
      tx.update(task.ref, { position });
      if (position < project.doc.topPosition) tx.update(project.ref, { topPosition: position });
    }
    return { project: project.doc, task: { id: task.id, doc: moved } };
  });
  return result(ctx, projectId, out.project, out.task);
}

export async function archiveTask(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  taskId: string,
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    const task = await txLoadTask(tx, ctx, projectId, taskId);
    if (!task.doc.done) throw conflict('Only done tasks can be archived');
    if (!task.doc.archived) tx.update(task.ref, { archived: true });
    return { project: project.doc, task: { id: task.id, doc: { ...task.doc, archived: true } } };
  });
  return result(ctx, projectId, out.project, out.task);
}

export async function unarchiveTask(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
  taskId: string,
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    const task = await txLoadTask(tx, ctx, projectId, taskId);
    if (!task.doc.archived) return { project: project.doc, task: { id: task.id, doc: task.doc } };
    const position = project.doc.topPosition - STEP;
    tx.update(task.ref, { archived: false, position });
    tx.update(project.ref, { topPosition: position });
    return {
      project: { ...project.doc, topPosition: position },
      task: { id: task.id, doc: { ...task.doc, archived: false, position } },
    };
  });
  return result(ctx, projectId, out.project, out.task);
}

/** "Clean up": archives all done, non-archived tasks. */
export async function cleanupTasks(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    const tasks = (await txProjectTasks(tx, ctx, projectId)).filter((t) => t.doc.done && !t.doc.archived);
    for (const t of tasks) tx.update(t.ref, { archived: true });
    return { project: project.doc, affected: tasks.length };
  });
  return result(ctx, projectId, out.project, null, { affected: out.affected });
}

/** Unarchives every archived task and moves them to the top, preserving their relative order. */
export async function unarchiveAll(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
): Promise<TaskResult> {
  const out = await ctx.db.runTransaction(async (tx) => {
    const project = await txLoadProject(tx, ctx, user, projectId);
    assertEditable(project.doc);
    const archived = (await txProjectTasks(tx, ctx, projectId)).filter((t) => t.doc.archived);
    const n = archived.length;
    const base = project.doc.topPosition;
    archived.forEach((t, i) => tx.update(t.ref, { archived: false, position: base - STEP * (n - i) }));
    const next = n > 0 ? { ...project.doc, topPosition: base - STEP * n } : project.doc;
    if (n > 0) tx.update(project.ref, { topPosition: next.topPosition });
    return { project: next, affected: n };
  });
  return result(ctx, projectId, out.project, null, { affected: out.affected });
}
