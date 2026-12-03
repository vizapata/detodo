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

/*
 * Tailwind only generates classes it can find as complete strings, so per-status styles are
 * listed here in full instead of being built from `status`.
 */
const BADGE_CLASS: Record<Status, string> = {
  not_started: 'bg-st-not_started-bg text-st-not_started-fg',
  in_progress: 'bg-st-in_progress-bg text-st-in_progress-fg',
  blocked: 'bg-st-blocked-bg text-st-blocked-fg',
  completed: 'bg-st-completed-bg text-st-completed-fg',
};

const BAR_CLASS: Record<Status, string> = {
  not_started: 'bg-st-not_started-fg',
  in_progress: 'bg-st-in_progress-fg',
  blocked: 'bg-st-blocked-fg',
  completed: 'bg-st-completed-fg',
};

export function statusBadgeClass(status: Status): string {
  return BADGE_CLASS[status];
}

export function statusBarClass(status: Status): string {
  return BAR_CLASS[status];
}
