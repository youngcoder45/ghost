import { describe, expect, it } from 'vitest';

import { blameAges } from './blame-ages.js';

describe('blameAges', () => {
  it('ages the newest 1 and the oldest 10, the rest by date between', () => {
    expect(
      blameAges([
        { sha: 'old', authoredAt: '2026-01-01T00:00:00Z' },
        { sha: 'mid', authoredAt: '2026-01-06T00:00:00Z' },
        { sha: 'new', authoredAt: '2026-01-10T00:00:00Z' },
      ]),
    ).toEqual(
      new Map([
        ['old', 10],
        ['mid', 5],
        ['new', 1],
      ]),
    );
  });

  it('reads commits all of one instant as newest', () => {
    const authoredAt = '2026-01-01T00:00:00Z';
    expect(
      blameAges([
        { sha: 'a', authoredAt },
        { sha: 'b', authoredAt },
      ]),
    ).toEqual(
      new Map([
        ['a', 1],
        ['b', 1],
      ]),
    );
  });

  it('answers no ages for no commits', () => {
    expect(blameAges([])).toEqual(new Map());
  });
});
