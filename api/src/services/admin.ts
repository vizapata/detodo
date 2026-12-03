import {
  C,
  updateMany,
  type AppContext,
  type ScopeDoc,
  type TaskDoc,
  type UserDoc,
} from '../db.js';
import { emailUniqueId, normalizeKey, usernameUniqueId } from '../domain/keys.js';
import { badRequest, duplicate, forbidden, HttpError, notFound } from '../errors.js';
import { hashPassword } from '../security/password.js';
import type { AuthUser } from './users.js';

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  blocked: boolean;
  scopeIds: string[];
  createdAt: string;
}

export interface AdminScope {
  slug: string;
  name: string;
  createdAt: string;
}

const adminUser = (id: string, u: UserDoc): AdminUser => ({
  id,
  username: u.username,
  email: u.email,
  displayName: u.displayName,
  isAdmin: u.isAdmin,
  blocked: u.blocked,
  scopeIds: [...u.scopeIds].sort(),
  createdAt: new Date(u.createdAt).toISOString(),
});

/* ---------------------------------- scopes --------------------------------- */

export async function listScopes(ctx: AppContext): Promise<AdminScope[]> {
  const snap = await ctx.db.collection(C.scopes).get();
  return snap.docs
    .map((d) => ({ slug: d.id, doc: d.data() as ScopeDoc }))
    .map(({ slug, doc }) => ({ slug, name: doc.name, createdAt: new Date(doc.createdAt).toISOString() }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.slug.localeCompare(b.slug));
}

export async function createScope(ctx: AppContext, input: { name: string; slug: string }): Promise<AdminScope> {
  const ref = ctx.db.collection(C.scopes).doc(input.slug); // the slug is the document id (immutable)
  const doc: ScopeDoc = { name: input.name, slug: input.slug, createdAt: ctx.now() };
  await ctx.db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) throw duplicate('A scope with this slug already exists', 'slug');
    tx.set(ref, doc);
  });
  return { slug: input.slug, name: input.name, createdAt: new Date(doc.createdAt).toISOString() };
}

export async function renameScope(ctx: AppContext, slug: string, name: string): Promise<AdminScope> {
  const ref = ctx.db.collection(C.scopes).doc(slug);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Scope');
  await ref.update({ name });
  return { slug, name, createdAt: new Date((snap.data() as ScopeDoc).createdAt).toISOString() };
}

export async function deleteScope(ctx: AppContext, slug: string): Promise<void> {
  const ref = ctx.db.collection(C.scopes).doc(slug);
  if (!(await ref.get()).exists) throw notFound('Scope');
  const projects = await ctx.db.collection(C.projects).where('scopeId', '==', slug).limit(1).get();
  if (!projects.empty) {
    throw new HttpError(409, 'SCOPE_NOT_EMPTY', 'The scope still has projects and cannot be deleted');
  }
  await ref.delete();
  // Drop memberships of the deleted scope.
  const members = await ctx.db.collection(C.users).where('scopeIds', 'array-contains', slug).get();
  await updateMany(
    ctx.db,
    members.docs.map((d) => {
      const u = d.data() as UserDoc;
      return {
        ref: d.ref,
        data: {
          scopeIds: u.scopeIds.filter((s) => s !== slug),
          lastScopeId: u.lastScopeId === slug ? null : u.lastScopeId,
        },
      };
    }),
  );
}

/* ---------------------------------- users ---------------------------------- */

export async function listUsers(ctx: AppContext): Promise<AdminUser[]> {
  const snap = await ctx.db.collection(C.users).get();
  return snap.docs
    .map((d) => adminUser(d.id, d.data() as UserDoc))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: 'base' }));
}

export interface NewUserInput {
  username: string;
  email: string;
  displayName: string;
  password: string;
  scopeIds?: string[];
  isAdmin?: boolean;
}

export async function createUser(ctx: AppContext, input: NewUserInput): Promise<AdminUser> {
  const scopeIds = [...new Set(input.scopeIds ?? [])];
  const passwordHash = await hashPassword(input.password);
  const ref = ctx.db.collection(C.users).doc();
  const unameRef = ctx.db.collection(C.uniques).doc(usernameUniqueId(input.username));
  const emailRef = ctx.db.collection(C.uniques).doc(emailUniqueId(input.email));
  const doc: UserDoc = {
    username: input.username,
    usernameKey: normalizeKey(input.username),
    email: input.email,
    emailKey: normalizeKey(input.email),
    displayName: input.displayName,
    passwordHash,
    isAdmin: input.isAdmin ?? false,
    blocked: false,
    scopeIds,
    lastScopeId: null,
    sessionVersion: 1,
    createdAt: ctx.now(),
  };
  await ctx.db.runTransaction(async (tx) => {
    const [u, e, scopes] = await Promise.all([
      tx.get(unameRef),
      tx.get(emailRef),
      scopeIds.length ? tx.getAll(...scopeIds.map((s) => ctx.db.collection(C.scopes).doc(s))) : Promise.resolve([]),
    ]);
    if (u.exists) throw duplicate('This username is already taken', 'username');
    if (e.exists) throw duplicate('This email is already registered', 'email');
    if (scopes.some((s) => !s.exists)) throw badRequest('Unknown scope', { scopeIds: 'Unknown scope' });
    tx.set(unameRef, { userId: ref.id });
    tx.set(emailRef, { userId: ref.id });
    tx.set(ref, doc);
  });
  return adminUser(ref.id, doc);
}

async function loadUser(ctx: AppContext, id: string): Promise<{ id: string; doc: UserDoc }> {
  const snap = await ctx.db.collection(C.users).doc(id).get();
  if (!snap.exists) throw notFound('User');
  return { id, doc: snap.data() as UserDoc };
}

export async function setPassword(ctx: AppContext, id: string, password: string): Promise<void> {
  const user = await loadUser(ctx, id);
  await ctx.db
    .collection(C.users)
    .doc(id)
    .update({ passwordHash: await hashPassword(password), sessionVersion: user.doc.sessionVersion + 1 });
}

export async function assignScope(ctx: AppContext, userId: string, slug: string): Promise<AdminUser> {
  const userRef = ctx.db.collection(C.users).doc(userId);
  const scopeRef = ctx.db.collection(C.scopes).doc(slug);
  const updated = await ctx.db.runTransaction(async (tx) => {
    const [u, s] = await Promise.all([tx.get(userRef), tx.get(scopeRef)]);
    if (!u.exists) throw notFound('User');
    if (!s.exists) throw notFound('Scope');
    const doc = u.data() as UserDoc;
    if (doc.scopeIds.includes(slug)) return doc;
    const next = { ...doc, scopeIds: [...doc.scopeIds, slug] };
    tx.update(userRef, { scopeIds: next.scopeIds });
    return next;
  });
  return adminUser(userId, updated);
}

/** Removes a scope membership. The user's tasks in that scope are unassigned. */
export async function unassignScope(ctx: AppContext, userId: string, slug: string): Promise<AdminUser> {
  const userRef = ctx.db.collection(C.users).doc(userId);
  const updated = await ctx.db.runTransaction(async (tx) => {
    const u = await tx.get(userRef);
    if (!u.exists) throw notFound('User');
    const doc = u.data() as UserDoc;
    const next = {
      ...doc,
      scopeIds: doc.scopeIds.filter((s) => s !== slug),
      lastScopeId: doc.lastScopeId === slug ? null : doc.lastScopeId,
    };
    tx.update(userRef, { scopeIds: next.scopeIds, lastScopeId: next.lastScopeId });
    return next;
  });
  const tasks = await ctx.db
    .collection(C.tasks)
    .where('scopeId', '==', slug)
    .where('assigneeId', '==', userId)
    .get();
  await updateMany(
    ctx.db,
    tasks.docs.map((d) => ({ ref: d.ref, data: { assigneeId: null } satisfies Partial<TaskDoc> })),
  );
  return adminUser(userId, updated);
}

export async function setBlocked(ctx: AppContext, id: string, blocked: boolean): Promise<AdminUser> {
  const user = await loadUser(ctx, id);
  if (user.doc.isAdmin) throw forbidden('The administrator account cannot be blocked');
  await ctx.db.collection(C.users).doc(id).update({ blocked });
  return adminUser(id, { ...user.doc, blocked });
}

/** Permanent. Assigned tasks are unassigned. Names stay as plain text on "created by". */
export async function deleteUser(ctx: AppContext, actor: AuthUser, id: string): Promise<void> {
  if (id === actor.id) throw forbidden('You cannot delete your own account');
  const user = await loadUser(ctx, id);
  if (user.doc.isAdmin) throw forbidden('The administrator account cannot be deleted');

  await ctx.db.runTransaction(async (tx) => {
    tx.delete(ctx.db.collection(C.users).doc(id));
    tx.delete(ctx.db.collection(C.uniques).doc(usernameUniqueId(user.doc.username)));
    tx.delete(ctx.db.collection(C.uniques).doc(emailUniqueId(user.doc.email)));
  });
  const tasks = await ctx.db.collection(C.tasks).where('assigneeId', '==', id).get();
  await updateMany(
    ctx.db,
    tasks.docs.map((d) => ({ ref: d.ref, data: { assigneeId: null } satisfies Partial<TaskDoc> })),
  );
}

/** Creates the initial administrator from ADMIN_* env vars when no admin exists yet. */
export async function ensureAdmin(ctx: AppContext): Promise<boolean> {
  const admin = ctx.config.admin;
  if (!admin) return false;
  const existing = await ctx.db.collection(C.users).where('isAdmin', '==', true).limit(1).get();
  if (!existing.empty) return false;
  await createUser(ctx, {
    username: admin.username,
    email: admin.email,
    displayName: admin.displayName,
    password: admin.password,
    isAdmin: true,
  });
  return true;
}
