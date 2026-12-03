import { cloneTitle, elapsedMs, formatElapsed, formatProgress } from './format';

describe('formatProgress', () => {
  it('drops trailing zeros', () => {
    expect(formatProgress(10)).toBe('10%');
    expect(formatProgress(0)).toBe('0%');
    expect(formatProgress(100)).toBe('100%');
  });
  it('keeps one decimal digit', () => {
    expect(formatProgress(0.5)).toBe('0.5%');
    expect(formatProgress(99.8)).toBe('99.8%');
    expect(formatProgress(33.333333)).toBe('33.3%');
    expect(formatProgress(66.66)).toBe('66.7%');
  });
});

describe('formatElapsed', () => {
  const min = 60_000;
  const hour = 60 * min;
  const day = 24 * hour;
  it('formats minutes only', () => {
    expect(formatElapsed(12 * min)).toBe('12m');
    expect(formatElapsed(0)).toBe('0m');
    expect(formatElapsed(30_000)).toBe('0m');
  });
  it('formats hours and minutes', () => {
    expect(formatElapsed(4 * hour + 12 * min)).toBe('4h 12m');
    expect(formatElapsed(hour)).toBe('1h 0m');
  });
  it('formats days and hours', () => {
    expect(formatElapsed(3 * day + 4 * hour + 59 * min)).toBe('3d 4h');
    expect(formatElapsed(day)).toBe('1d 0h');
  });
  it('clamps negatives', () => {
    expect(formatElapsed(-5000)).toBe('0m');
  });
});

describe('elapsedMs', () => {
  it('is null when not started', () => {
    expect(elapsedMs(null, null, Date.now())).toBeNull();
  });
  it('uses now while running and completedAt when frozen', () => {
    const start = '2026-01-01T00:00:00.000Z';
    const end = '2026-01-01T01:00:00.000Z';
    expect(elapsedMs(start, null, Date.parse('2026-01-01T00:30:00.000Z'))).toBe(30 * 60_000);
    expect(elapsedMs(start, end, Date.parse('2027-01-01T00:00:00.000Z'))).toBe(60 * 60_000);
  });
});

describe('cloneTitle', () => {
  it('appends (copy)', () => {
    expect(cloneTitle('Alpha')).toBe('Alpha (copy)');
  });
  it('truncates to 120 characters', () => {
    const result = cloneTitle('x'.repeat(120));
    expect(result.length).toBeLessThanOrEqual(120);
    expect(result.endsWith(' (copy)')).toBe(true);
  });
});
