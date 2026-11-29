import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hasBackends, signUp, startApp } from './harness.js';

describe.skipIf(!hasBackends)('blame', () => {
  const username = `blame${Date.now()}`;
  let app: INestApplication;
  let owner: { cookie: string; key: string; userId: string };
  let stranger: { cookie: string };
  let work: string;
  let first: string;
  let second: string;
  const http = () => request(app.getHttpServer());

  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', ...args],
      { cwd: work, encoding: 'utf8' },
    ).trim();

  beforeAll(async () => {
    let origin: string;
    ({ app, origin } = await startApp());
    owner = await signUp(app, username);
    stranger = await signUp(app, `${username}x`);
    await http()
      .post('/api/repositories')
      .set('cookie', owner.cookie)
      .send({ name: 'notes', visibility: 'private' })
      .expect(201);

    work = mkdtempSync(path.join(tmpdir(), 'ghost-e2e-blame-'));
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(work, 'notes.txt'), 'one\ntwo\n');
    writeFileSync(path.join(work, 'image.bin'), Buffer.from([0, 1, 2, 3]));
    writeFileSync(
      path.join(work, 'big.psd'),
      'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 12345\n',
    );
    git('add', '.');
    git('commit', '-q', '-m', 'first', '--date=2026-01-01T00:00:00Z');
    first = git('rev-parse', 'HEAD');
    writeFileSync(path.join(work, 'notes.txt'), 'one\nTWO\nthree\n');
    git('commit', '-q', '-am', 'second');
    second = git('rev-parse', 'HEAD');
    git('tag', '-a', 'v1', '-m', 'release', first);
    git(
      '-c',
      'advice.nestedTag=false',
      'tag',
      '-a',
      'v1-nested',
      '-m',
      'again',
      'v1',
    );
    git('tag', '-a', 'snapshot', '-m', 'tree', 'HEAD^{tree}');

    // The server runs in this process, so the push must not block the event loop.
    await promisify(execFile)(
      'git',
      [
        'push',
        '-q',
        `${origin.replace('://', `://${username}:${owner.key}@`)}/${username}/notes.git`,
        'main',
        'v1',
        'v1-nested',
        'snapshot',
      ],
      { cwd: work, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    );
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  const blame = (query: Record<string, string>, cookie = owner.cookie) =>
    http()
      .get(`/api/repositories/${username}/notes/blame`)
      .set('cookie', cookie)
      .query(query);

  it('names the commit behind each run of lines at the tip of the default branch', async () => {
    const { body } = await blame({ path: 'notes.txt' }).expect(200);

    expect(body).toEqual({
      ref: 'refs/heads/main',
      commit: second,
      path: 'notes.txt',
      ranges: [
        { sha: first, start: 1, count: 1 },
        { sha: second, start: 2, count: 2 },
      ],
      commits: [
        expect.objectContaining({
          sha: first,
          subject: 'first',
          previous: null,
        }),
        expect.objectContaining({
          sha: second,
          subject: 'second',
          authorName: 'E2E',
          authorEmail: 'e2e@example.com',
          previous: { sha: first, path: 'notes.txt' },
        }),
      ],
    });
  });

  it('blames the file as it was at an older commit', async () => {
    const { body } = await blame({ path: 'notes.txt', ref: first }).expect(200);

    expect(body.commit).toBe(first);
    expect(body.ranges).toEqual([{ sha: first, start: 1, count: 2 }]);
  });

  it('refuses a binary file and an LFS pointer', async () => {
    await blame({ path: 'image.bin' }).expect(422);
    await blame({ path: 'big.psd' }).expect(422);
  });

  it('answers 404 for a missing file, an unknown ref, and a reader without access', async () => {
    await blame({ path: 'missing.txt' }).expect(404);
    await blame({ path: 'notes.txt', ref: 'nope' }).expect(404);
    await blame({ path: 'notes.txt' }, stranger.cookie).expect(404);
  });

  describe('over GraphQL', () => {
    const graphql = (query: string, token = owner.key) =>
      http()
        .post('/api/graphql')
        .set('authorization', `token ${token}`)
        .send({ query })
        .expect(200);
    const blameOf = (expression: string, path: string) =>
      `{ repository(owner: "${username}", name: "notes") { object(expression: "${expression}") { ... on Commit { blame(path: "${path}") { ranges { startingLine endingLine age commit { oid messageHeadline author { name } } } } } } } }`;

    it('answers Commit.blame as GitHub does, oldest changes aged 10', async () => {
      const { body } = await graphql(blameOf('HEAD', 'notes.txt'));

      expect(body.errors).toBeUndefined();
      expect(body.data.repository.object.blame.ranges).toEqual([
        {
          startingLine: 1,
          endingLine: 1,
          age: 10,
          commit: {
            oid: first,
            messageHeadline: 'first',
            author: { name: 'E2E' },
          },
        },
        {
          startingLine: 2,
          endingLine: 3,
          age: 1,
          commit: {
            oid: second,
            messageHeadline: 'second',
            author: { name: 'E2E' },
          },
        },
      ]);
    });

    it('answers a missing file as NOT_FOUND and a binary file as UNPROCESSABLE', async () => {
      const missing = await graphql(blameOf('main', 'missing.txt'));
      const binary = await graphql(blameOf('main', 'image.bin'));

      expect(missing.body.errors[0].type).toBe('NOT_FOUND');
      expect(binary.body.errors[0].type).toBe('UNPROCESSABLE');
    });

    it('resolves Repository.object by expression or oid, in one query', async () => {
      const { body } =
        await graphql(`{ repository(owner: "${username}", name: "notes") {
        head: object(expression: "HEAD") { __typename oid }
        parent: object(expression: "main~1") { oid }
        byOid: object(oid: "${first}") { ... on Commit { messageHeadline } }
        tag: object(expression: "v1") { __typename ... on Tag { name target { oid } } }
        nested: object(expression: "v1-nested") { ... on Tag { commitResourcePath target { ... on Tag { name commitResourcePath target { oid } } } } }
        ofTree: object(expression: "snapshot") { __typename }
        file: object(expression: "main:notes.txt") { oid }
        missing: object(expression: "nope") { oid }
        neither: object { oid }
      } }`);

      expect(body.errors).toBeUndefined();
      expect(body.data.repository).toEqual({
        head: { __typename: 'Commit', oid: second },
        parent: { oid: first },
        byOid: { messageHeadline: 'first' },
        tag: { __typename: 'Tag', name: 'v1', target: { oid: first } },
        nested: {
          commitResourcePath: `/${username}/notes/commit/${first}`,
          target: {
            name: 'v1',
            commitResourcePath: `/${username}/notes/commit/${first}`,
            target: { oid: first },
          },
        },
        ofTree: null,
        file: null,
        missing: null,
        neither: null,
      });
    });
  });
});
