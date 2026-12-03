import { C, type AppContext, type CommentDoc, type ProjectDoc, type ScopeDoc, type TaskDoc } from '../db.js';
import { progressPercent } from '../domain/progress.js';
import type { Status } from '../domain/status.js';
import { buildResolver, type UserRef, type UserResolver } from './users.js';

const iso = (ms: number): string => new Date(ms).toISOString();

export interface ProjectSummary {
  id: string;
  scopeId: string;
  title: string;
  status: Status;
  progress: number;
  taskCount: number;
  doneCount: number;
  createdBy: UserRef;
  createdAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  description: string;
  scope: { slug: string; name: string };
  startedAt: string | null;
  completedAt: string | null;
}

export interface TaskView {
  id: string;
  projectId: string;
  title: string;
  done: boolean;
  archived: boolean;
  assignee: UserRef | null;
  position: number;
  createdBy: UserRef;
  createdAt: string;
}

export interface CommentView {
  id: string;
  projectId: string;
  type: 'user' | 'system';
  text: string;
  statusChange: Status | null;
  createdBy: UserRef;
  createdAt: string;
}

export interface TaskSnapshot {
  title: string;
  assigneeId: string | null;
  done: boolean;
  archived: boolean;
  position: number;
  createdBy: { id: string; name: string };
  createdAt: string;
}

export function projectSummary(id: string, p: ProjectDoc, users: UserResolver): ProjectSummary {
  return {
    id,
    scopeId: p.scopeId,
    title: p.title,
    status: p.status,
    progress: progressPercent(p.status, p.taskCount, p.doneCount),
    taskCount: p.taskCount,
    doneCount: p.doneCount,
    createdBy: users.creator(p.createdBy),
    createdAt: iso(p.createdAt),
  };
}

export async function projectDetail(ctx: AppContext, id: string, p: ProjectDoc): Promise<ProjectDetail> {
  const [users, scopeSnap] = await Promise.all([
    buildResolver(ctx, [p.createdBy.id]),
    ctx.db.collection(C.scopes).doc(p.scopeId).get(),
  ]);
  const scopeName = scopeSnap.exists ? (scopeSnap.data() as ScopeDoc).name : p.scopeId;
  return {
    ...projectSummary(id, p, users),
    description: p.description,
    scope: { slug: p.scopeId, name: scopeName },
    startedAt: p.startedAt === null ? null : iso(p.startedAt),
    completedAt: p.completedAt === null ? null : iso(p.completedAt),
  };
}

export function taskView(id: string, t: TaskDoc, users: UserResolver): TaskView {
  return {
    id,
    projectId: t.projectId,
    title: t.title,
    done: t.done,
    archived: t.archived,
    assignee: users.assignee(t.assigneeId),
    position: t.position,
    createdBy: users.creator(t.createdBy),
    createdAt: iso(t.createdAt),
  };
}

export async function taskViews(
  ctx: AppContext,
  tasks: { id: string; doc: TaskDoc }[],
): Promise<TaskView[]> {
  const users = await buildResolver(
    ctx,
    tasks.flatMap((t) => [t.doc.assigneeId, t.doc.createdBy.id]),
  );
  return tasks.map((t) => taskView(t.id, t.doc, users));
}

export function commentView(id: string, c: CommentDoc, users: UserResolver): CommentView {
  return {
    id,
    projectId: c.projectId,
    type: c.type,
    text: c.text,
    statusChange: c.statusChange,
    createdBy: users.creator(c.createdBy),
    createdAt: iso(c.createdAt),
  };
}

export function snapshotOf(t: TaskDoc): TaskSnapshot {
  return {
    title: t.title,
    assigneeId: t.assigneeId,
    done: t.done,
    archived: t.archived,
    position: t.position,
    createdBy: t.createdBy,
    createdAt: iso(t.createdAt),
  };
}

export const byPosition = (a: { id: string; doc: TaskDoc }, b: { id: string; doc: TaskDoc }): number =>
  a.doc.position - b.doc.position || a.doc.createdAt - b.doc.createdAt || a.id.localeCompare(b.id);
