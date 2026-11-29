import { describe, expect, it } from 'vitest';

import { decodeBlame } from './decode-blame.js';

const sha = 'a'.repeat(40);
const blame = {
  ranges: [{ sha, start: 1, count: 2 }],
  commits: [
    {
      sha,
      subject: 'first',
      authorName: 'Ada',
      authorEmail: 'ada@example.com',
      authoredAt: '2026-01-01T00:00:00.000Z',
      previous: { sha: 'b'.repeat(40), path: 'old.txt' },
    },
  ],
};

describe('decodeBlame', () => {
  it('reads back what JSON.stringify stored', () => {
    expect(decodeBlame(JSON.stringify(blame))).toEqual(blame);
    const added = {
      ...blame,
      commits: [{ ...blame.commits[0], previous: null }],
    };
    expect(decodeBlame(JSON.stringify(added))).toEqual(added);
  });

  it('answers null for malformed JSON and for a value that is not a blame', () => {
    for (const stored of [
      'not json',
      '{}',
      'null',
      JSON.stringify({ ranges: blame.ranges }),
      JSON.stringify({ ...blame, ranges: [{ sha, start: 0, count: 1 }] }),
      JSON.stringify({
        ...blame,
        ranges: [{ sha: 'nope', start: 1, count: 1 }],
      }),
      JSON.stringify({
        ...blame,
        commits: [{ ...blame.commits[0], subject: 1 }],
      }),
    ])
      expect(decodeBlame(stored)).toBeNull();
  });
});
