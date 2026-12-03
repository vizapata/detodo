/** Percent with at most one decimal and no trailing zeros: 10 -> "10%", 0.5 -> "0.5%", 99.8 -> "99.8%". */
export function formatProgress(percent: number): string {
  const rounded = Math.round(percent * 10) / 10;
  return `${rounded}%`;
}

/** Elapsed time as "3d 4h", "4h 12m" or "12m". Negative values are treated as zero. */
export function formatElapsed(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** Elapsed ms between start and (completion or now); null when the project has not started. */
export function elapsedMs(startedAt: string | null, completedAt: string | null, now: number): number | null {
  if (!startedAt) return null;
  const end = completedAt ? Date.parse(completedAt) : now;
  return end - Date.parse(startedAt);
}

/** Truncates `value` so that the result fits `max` characters. */
export function truncate(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

/** "<title> (copy)", truncated to fit 120 characters by shortening the title part. */
export function cloneTitle(title: string, max = 120): string {
  const suffix = ' (copy)';
  return truncate(title, max - suffix.length).trimEnd() + suffix;
}
