import type { Status } from './status.js';

/** Share of tasks done (archived included), unrounded percentage. */
export function rawProgress(status: Status, taskCount: number, doneCount: number): number {
  if (status === 'not_started') return 0;
  if (taskCount === 0) return status === 'completed' ? 100 : 0;
  return (doneCount / taskCount) * 100;
}

/** Percentage rounded to one decimal digit. The UI drops trailing zeros. */
export function progressPercent(status: Status, taskCount: number, doneCount: number): number {
  return Math.round(rawProgress(status, taskCount, doneCount) * 10) / 10;
}
