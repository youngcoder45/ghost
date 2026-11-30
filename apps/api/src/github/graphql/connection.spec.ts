import { describe, expect, it } from 'vitest';

import { keysetPageInfo, sliceConnection } from './connection.js';

describe('sliceConnection', () => {
  const items = ['a', 'b', 'c', 'd', 'e'];

  it("gives each edge a cursor that resumes after that edge's node", () => {
    const { edges } = sliceConnection(items, { first: 3, after: null });
    expect(edges!.map((edge) => edge.node)).toEqual(['a', 'b', 'c']);
    expect(
      sliceConnection(items, { first: 1, after: edges![1]!.cursor }).nodes,
    ).toEqual(['c']);
    const { edges: tail } = sliceConnection(items, { last: 2 });
    expect(
      sliceConnection(items, { first: 1, after: tail![0]!.cursor }).nodes,
    ).toEqual(['e']);
  });

  it('pages forward with the endCursor it hands out', () => {
    const first = sliceConnection(items, { first: 2 });
    expect(first).toMatchObject({
      nodes: ['a', 'b'],
      totalCount: 5,
      pageInfo: { hasNextPage: true, hasPreviousPage: false },
    });
    const second = sliceConnection(items, {
      first: 2,
      after: first.pageInfo.endCursor,
    });
    expect(second).toMatchObject({
      nodes: ['c', 'd'],
      pageInfo: { hasNextPage: true, hasPreviousPage: true },
    });
    const last = sliceConnection(items, {
      first: 2,
      after: second.pageInfo.endCursor,
    });
    expect(last).toMatchObject({
      nodes: ['e'],
      pageInfo: { hasNextPage: false },
    });
  });

  it('takes the tail for last, and answers an empty list without a cursor', () => {
    expect(sliceConnection(items, { last: 2 })).toMatchObject({
      nodes: ['d', 'e'],
      pageInfo: { hasNextPage: false, hasPreviousPage: true },
    });
    expect(sliceConnection([], { first: 10 }).pageInfo).toMatchObject({
      hasNextPage: false,
      endCursor: null,
    });
  });

  it('treats a negative or garbage cursor as the start, and a negative page size as empty', () => {
    const cursor = (offset: string) =>
      Buffer.from(offset).toString('base64url');
    expect(
      sliceConnection(items, { first: 2, after: cursor('-2') }),
    ).toMatchObject({
      nodes: ['a', 'b'],
      pageInfo: { hasPreviousPage: false },
    });
    expect(
      sliceConnection(items, { first: 2, after: 'not-a-cursor' }).nodes,
    ).toEqual(['a', 'b']);
    expect(sliceConnection(items, { first: -1 }).nodes).toEqual([]);
    expect(sliceConnection(items, { last: -1 }).nodes).toEqual([]);
  });
});

describe('keysetPageInfo', () => {
  it('has a previous page only after a cursor, and ends where the page says', () => {
    expect(keysetPageInfo({ hasMore: true, nextCursor: 'n' }, null)).toEqual({
      hasNextPage: true,
      hasPreviousPage: false,
      startCursor: null,
      endCursor: 'n',
    });
    expect(
      keysetPageInfo({ hasMore: false, nextCursor: null }, 'c'),
    ).toMatchObject({ hasNextPage: false, hasPreviousPage: true });
  });
});
