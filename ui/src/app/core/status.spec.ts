import { allowedTransitions, commentStatusOptions, statusLabel } from './status';

describe('allowedTransitions', () => {
  it('follows the lifecycle rules', () => {
    expect(allowedTransitions('not_started')).toEqual(['in_progress']);
    expect(allowedTransitions('in_progress')).toEqual(['blocked', 'completed']);
    expect(allowedTransitions('blocked')).toEqual(['in_progress', 'completed']);
    expect(allowedTransitions('completed')).toEqual([]);
  });
});

describe('commentStatusOptions', () => {
  it('lists the current status first', () => {
    expect(commentStatusOptions('blocked')).toEqual(['blocked', 'in_progress', 'completed']);
    expect(commentStatusOptions('completed')).toEqual(['completed']);
  });
});

describe('statusLabel', () => {
  it('maps to display labels', () => {
    expect(statusLabel('not_started')).toBe('Not started');
    expect(statusLabel('in_progress')).toBe('In progress');
  });
});
