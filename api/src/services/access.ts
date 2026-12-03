import type { DocumentReference, Transaction } from '@google-cloud/firestore';
import { C, type AppContext, type ProjectDoc } from '../db.js';
import { forbidden, notFound } from '../errors.js';
import type { AuthUser } from './users.js';

/** Users (admin included) can only act on scopes they are explicitly assigned to. */
export function assertScopeMember(user: AuthUser, slug: string): void {
  if (!user.doc.scopeIds.includes(slug)) throw forbidden('You are not assigned to this scope');
}

/** Loads a project the user may access. Projects in other scopes look like they do not exist. */
export async function loadProjectFor(
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
): Promise<{ id: string; doc: ProjectDoc }> {
  const snap = await ctx.db.collection(C.projects).doc(projectId).get();
  if (!snap.exists) throw notFound('Project');
  const doc = snap.data() as ProjectDoc;
  if (!user.doc.scopeIds.includes(doc.scopeId)) throw notFound('Project');
  return { id: snap.id, doc };
}

/** Transactional variant of loadProjectFor. Must be called before any write in the transaction. */
export async function txLoadProject(
  tx: Transaction,
  ctx: AppContext,
  user: AuthUser,
  projectId: string,
): Promise<{ id: string; ref: DocumentReference; doc: ProjectDoc }> {
  const ref = ctx.db.collection(C.projects).doc(projectId);
  const snap = await tx.get(ref);
  if (!snap.exists) throw notFound('Project');
  const doc = snap.data() as ProjectDoc;
  if (!user.doc.scopeIds.includes(doc.scopeId)) throw notFound('Project');
  return { id: snap.id, ref, doc };
}
