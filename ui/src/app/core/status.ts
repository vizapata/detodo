import { Status } from './models';

export const STATUS_ORDER: readonly Status[] = ['not_started', 'in_progress', 'blocked', 'completed'];

const LABELS: Record<Status, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  blocked: 'Blocked',
  completed: 'Completed',
};

export function statusLabel(status: Status): string {
  return LABELS[status];
}

const TRANSITIONS: Record<Status, readonly Status[]> = {
  not_started: ['in_progress'],
  in_progress: ['blocked', 'completed'],
  blocked: ['in_progress', 'completed'],
  completed: [],
};

/** Statuses a comment may move the project to from `status`. */
export function allowedTransitions(status: Status): readonly Status[] {
  return TRANSITIONS[status];
}

/** Options for the comment-form status select: current status first, then the allowed targets. */
export function commentStatusOptions(status: Status): readonly Status[] {
  return [status, ...TRANSITIONS[status]];
}

export const PENDING_STATUSES: readonly Status[] = ['not_started', 'in_progress', 'blocked'];
