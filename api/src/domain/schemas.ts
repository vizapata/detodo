import { z } from 'zod';
import { badRequest } from '../errors.js';
import { STATUSES } from './status.js';

export const PAGE_SIZES = [5, 10, 20, 50, 100] as const;

const trimmed = (max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

export const projectTitle = trimmed(120, 'Title');
export const taskTitle = trimmed(200, 'Title');
export const description = z
  .string()
  .trim()
  .max(2000, 'Description must be at most 2000 characters')
  .default('');
/** Optional comment text: whitespace-only counts as empty. */
export const commentText = z
  .string()
  .trim()
  .max(2000, 'Comment must be at most 2000 characters')
  .optional()
  .transform((v) => (v ? v : undefined));

export const statusSchema = z.enum(STATUSES);
export const slugSchema = z
  .string()
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single hyphens');
export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Username must be at least 3 characters')
  .max(40, 'Username must be at most 40 characters')
  .regex(/^[A-Za-z0-9._-]+$/, 'Use letters, digits, dot, underscore or hyphen');
export const emailSchema = z.string().trim().max(200).email('Enter a valid email address');
export const displayNameSchema = trimmed(80, 'Display name');
export const passwordSchema = z
  .string({ error: 'Password is required' })
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be at most 128 characters');

export const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce
    .number()
    .int()
    .refine((n) => (PAGE_SIZES as readonly number[]).includes(n), 'Invalid page size')
    .default(10),
};

export const boolQuery = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1');

/** Parses `input` with `schema`, mapping zod issues to a 400 with per-field messages. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  const first = Object.values(fields)[0] ?? 'Invalid request';
  throw badRequest(first, fields);
}
