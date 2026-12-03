import { createHash } from 'node:crypto';

/** Case-insensitive, trimmed comparison key (used for uniqueness). */
export const normalizeKey = (value: string): string => value.trim().normalize('NFKC').toLowerCase();

/** Deterministic document id in the `uniques` collection (document ids cannot contain '/'). */
export const uniqueId = (kind: string, ...parts: string[]): string =>
  createHash('sha256')
    .update([kind, ...parts].join('\u0000'))
    .digest('hex');

export const projectTitleUniqueId = (scopeId: string, title: string): string =>
  uniqueId('project-title', scopeId, normalizeKey(title));
export const usernameUniqueId = (username: string): string => uniqueId('username', normalizeKey(username));
export const emailUniqueId = (email: string): string => uniqueId('email', normalizeKey(email));
