import { C, type AppContext, type Creator, type UserDoc, type ScopeDoc } from '../db.js';
import { normalizeKey } from '../domain/keys.js';
import { accountBlocked, badRequest, invalidCredentials, unauthenticated } from '../errors.js';
import { hashPassword, verifyDummy, verifyPassword } from '../security/password.js';

export interface AuthUser {
  id: string;
  doc: UserDoc;
}

export interface UserRef {
  id: string | null;
  name: string;
  removed: boolean;
  blocked: boolean;
}

export interface Me {
  id: string;
  username: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  lastScopeId: string | null;
  scopes: { slug: string; name: string }[];
}

export async function getUser(ctx: AppContext, id: string): Promise<AuthUser | null> {
  const snap = await ctx.db.collection(C.users).doc(id).get();
  return snap.exists ? { id: snap.id, doc: snap.data() as UserDoc } : null;
}

/** Looks up a user by username or email (case-insensitive, via the normalised key fields). */
async function findByLogin(ctx: AppContext, login: string): Promise<AuthUser | null> {
  const key = normalizeKey(login);
  const field = key.includes('@') ? 'emailKey' : 'usernameKey';
  const snap = await ctx.db.collection(C.users).where(field, '==', key).limit(1).get();
  const match = snap.docs[0];
  return match ? { id: match.id, doc: match.data() as UserDoc } : null;
}

export async function authenticate(ctx: AppContext, login: string, password: string): Promise<AuthUser> {
  const user = await findByLogin(ctx, login);
  if (!user) {
    await verifyDummy(password);
    throw invalidCredentials();
  }
  const ok = await verifyPassword(password, user.doc.passwordHash);
  if (!ok) throw invalidCredentials();
  if (user.doc.blocked) throw accountBlocked();
  return user;
}

export async function getScopes(ctx: AppContext, slugs: string[]): Promise<{ slug: string; name: string }[]> {
  if (slugs.length === 0) return [];
  const snaps = await ctx.db.getAll(...slugs.map((s) => ctx.db.collection(C.scopes).doc(s)));
  return snaps
    .filter((s) => s.exists)
    .map((s) => ({ slug: s.id, name: (s.data() as ScopeDoc).name }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.slug.localeCompare(b.slug));
}

export async function toMe(ctx: AppContext, user: AuthUser): Promise<Me> {
  const scopes = await getScopes(ctx, user.doc.scopeIds);
  const last = user.doc.lastScopeId;
  return {
    id: user.id,
    username: user.doc.username,
    email: user.doc.email,
    displayName: user.doc.displayName,
    isAdmin: user.doc.isAdmin,
    lastScopeId: last && scopes.some((s) => s.slug === last) ? last : null,
    scopes,
  };
}

export async function changePassword(
  ctx: AppContext,
  user: AuthUser,
  currentPassword: string,
  newPassword: string,
): Promise<number> {
  if (!(await verifyPassword(currentPassword, user.doc.passwordHash))) {
    throw badRequest('Current password is incorrect', { currentPassword: 'Current password is incorrect' });
  }
  const sessionVersion = user.doc.sessionVersion + 1;
  await ctx.db
    .collection(C.users)
    .doc(user.id)
    .update({ passwordHash: await hashPassword(newPassword), sessionVersion });
  return sessionVersion;
}

export async function setLastScope(ctx: AppContext, user: AuthUser, scopeId: string): Promise<void> {
  await ctx.db.collection(C.users).doc(user.id).update({ lastScopeId: scopeId });
}

export function assertSessionUser(user: AuthUser | null, sessionVersion: number): AuthUser {
  if (!user || user.doc.blocked || user.doc.sessionVersion !== sessionVersion) throw unauthenticated();
  return user;
}

/* ---------- user references (creator / assignee display) ---------- */

export interface UserResolver {
  creator(c: Creator): UserRef;
  assignee(id: string | null): UserRef | null;
}

/** Loads the given users once and returns synchronous mappers for serialization. */
export async function buildResolver(
  ctx: AppContext,
  ids: Iterable<string | null | undefined>,
): Promise<UserResolver> {
  const unique = [...new Set([...ids].filter((x): x is string => !!x))];
  const found = new Map<string, UserDoc>();
  if (unique.length > 0) {
    const snaps = await ctx.db.getAll(...unique.map((id) => ctx.db.collection(C.users).doc(id)));
    for (const s of snaps) if (s.exists) found.set(s.id, s.data() as UserDoc);
  }
  return {
    creator(c) {
      const u = found.get(c.id);
      return u
        ? { id: c.id, name: u.displayName, removed: false, blocked: u.blocked }
        : { id: c.id, name: c.name, removed: true, blocked: false };
    },
    assignee(id) {
      if (!id) return null;
      const u = found.get(id);
      return u
        ? { id, name: u.displayName, removed: false, blocked: u.blocked }
        : { id, name: 'Unknown user', removed: true, blocked: false };
    },
  };
}

export const creatorOf = (user: AuthUser): Creator => ({ id: user.id, name: user.doc.displayName });
