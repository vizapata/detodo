export const STATUSES = ['not_started', 'in_progress', 'blocked', 'completed'] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  not_started: 'Not started',
  in_progress: 'In progress',
  blocked: 'Blocked',
  completed: 'Completed',
};

/** Sort order for status columns: Not started, In progress, Blocked, Completed. */
export const STATUS_ORDER: Record<Status, number> = {
  not_started: 0,
  in_progress: 1,
  blocked: 2,
  completed: 3,
};

export const PENDING_STATUSES: Status[] = ['not_started', 'in_progress', 'blocked'];

/** Allowed transitions (section 4). Completed is terminal. */
export const TRANSITIONS: Record<Status, readonly Status[]> = {
  not_started: ['in_progress'],
  in_progress: ['blocked', 'completed'],
  blocked: ['in_progress', 'completed'],
  completed: [],
};

export const canTransition = (from: Status, to: Status): boolean => TRANSITIONS[from].includes(to);
