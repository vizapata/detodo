import { Firestore, type DocumentReference, type Query } from '@google-cloud/firestore';
import type { Config } from './config.js';
import type { Status } from './domain/status.js';

/** Collection names. A single database serves all scopes. */
export const C = {
  users: 'users',
  scopes: 'scopes',
  projects: 'projects',
  tasks: 'tasks',
  comments: 'comments',
  /** Marker documents that enforce uniqueness transactionally (usernames, emails, project titles). */
  uniques: 'uniques',
} as const;

export interface Creator {
  id: string;
  name: string;
}

export interface UserDoc {
  username: string;
  /** normalizeKey(username): case-insensitive lookup key. */
  usernameKey: string;
  email: string;
  emailKey: string;
  displayName: string;
  passwordHash: string;
  isAdmin: boolean;
  blocked: boolean;
  scopeIds: string[];
  lastScopeId: string | null;
  /** Bumped on password change/reset to invalidate existing sessions. */
  sessionVersion: number;
  createdAt: number;
}

export interface ScopeDoc {
  name: string;
  slug: string;
  createdAt: number;
}

export interface ProjectDoc {
  scopeId: string;
  title: string;
  description: string;
  status: Status;
  createdAt: number;
  createdBy: Creator;
  startedAt: number | null;
  completedAt: number | null;
  /** Denormalised counters (archived tasks included). */
  taskCount: number;
  doneCount: number;
  /** Smallest task position ever used; new tasks are placed above it. */
  topPosition: number;
}

export interface TaskDoc {
  projectId: string;
  scopeId: string;
  title: string;
  done: boolean;
  archived: boolean;
  assigneeId: string | null;
  position: number;
  createdBy: Creator;
  createdAt: number;
}

export interface CommentDoc {
  projectId: string;
  type: 'user' | 'system';
  text: string;
  statusChange: Status | null;
  createdBy: Creator;
  createdAt: number;
}

export interface AppContext {
  db: Firestore;
  config: Config;
  now: () => number;
}

export function createFirestore(config: Config): Firestore {
  // On Cloud Run, credentials and project id come from the runtime service account.
  // Locally, set FIRESTORE_EMULATOR_HOST to use the emulator.
  return new Firestore({
    projectId: config.firestoreProjectId,
    ignoreUndefinedProperties: true,
  });
}

const BATCH_LIMIT = 400;

/** Deletes every document matched by a query, in chunks that respect the 500-write batch limit. */
export async function deleteByQuery(db: Firestore, query: Query): Promise<number> {
  const snap = await query.get();
  return deleteRefs(
    db,
    snap.docs.map((d) => d.ref),
  );
}

export async function deleteRefs(db: Firestore, refs: DocumentReference[]): Promise<number> {
  for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + BATCH_LIMIT)) batch.delete(ref);
    await batch.commit();
  }
  return refs.length;
}

/** Applies partial updates to many documents, chunked. */
export async function updateMany(
  db: Firestore,
  updates: { ref: DocumentReference; data: Record<string, unknown> }[],
): Promise<void> {
  for (let i = 0; i < updates.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const u of updates.slice(i, i + BATCH_LIMIT)) batch.update(u.ref, u.data);
    await batch.commit();
  }
}

export async function createMany(
  db: Firestore,
  creates: { ref: DocumentReference; data: Record<string, unknown> }[],
): Promise<void> {
  for (let i = 0; i < creates.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const c of creates.slice(i, i + BATCH_LIMIT)) batch.set(c.ref, c.data);
    await batch.commit();
  }
}
