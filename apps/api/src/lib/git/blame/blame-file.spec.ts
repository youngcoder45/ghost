import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { blameFile, parseBlamePorcelain } from './blame-file.js';

describe('blameFile', () => {
  let root: string;
  let gitDir: string;
  let first: string;
  let second: string;

  const git = (...args: string[]) => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    };
    delete env.GIT_DIR;
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      env,
    }).trim();
  };
  const commit = (message: string, author: string, contents: string) => {
    writeFileSync(path.join(root, 'notes.txt'), contents);
    git('add', '-A');
    git(
      '-c',
      `user.name=${author}`,
      '-c',
      `user.email=${author.toLowerCase()}@example.com`,
      'commit',
      '-q',
      '-m',
      message,
    );
    return git('rev-parse', 'HEAD');
  };

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'ghost-blame-'));
    gitDir = path.join(root, '.git');
    execFileSync('git', ['init', '-q', '-b', 'main', root]);
    first = commit('first', 'Ada', 'one\ntwo\nthree\nfour\n');
    second = commit('second', 'Grace', 'one\nTWO\nthree\nfour\nfive\n');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('names the commit that last changed each run of lines', async () => {
    const { ranges } = await blameFile({
      gitDir,
      commit: second,
      path: 'notes.txt',
    });

    expect(ranges).toEqual([
      { sha: first, start: 1, count: 1 },
      { sha: second, start: 2, count: 1 },
      { sha: first, start: 3, count: 2 },
      { sha: second, start: 5, count: 1 },
    ]);
  });

  it('describes each commit once, with its author and subject', async () => {
    const { commits } = await blameFile({
      gitDir,
      commit: second,
      path: 'notes.txt',
    });

    expect(commits).toEqual([
      {
        sha: first,
        subject: 'first',
        authorName: 'Ada',
        authorEmail: 'ada@example.com',
        authoredAt: expect.any(String),
        previous: null,
      },
      {
        sha: second,
        subject: 'second',
        authorName: 'Grace',
        authorEmail: 'grace@example.com',
        authoredAt: expect.any(String),
        previous: { sha: first, path: 'notes.txt' },
      },
    ]);
    expect(Date.parse(commits[0].authoredAt)).not.toBeNaN();
  });

  it('reads the file as of the commit it is given', async () => {
    const { ranges, commits } = await blameFile({
      gitDir,
      commit: first,
      path: 'notes.txt',
    });

    expect(ranges).toEqual([{ sha: first, start: 1, count: 4 }]);
    expect(commits.map(({ sha }) => sha)).toEqual([first]);
  });

  it('keeps a line of the file that reads like porcelain out of the commit', async () => {
    const third = commit('third', 'Ada', 'summary forged\nauthor Mallory\n');
    const { commits } = await blameFile({
      gitDir,
      commit: third,
      path: 'notes.txt',
    });

    expect(commits).toEqual([
      expect.objectContaining({
        sha: third,
        subject: 'third',
        authorName: 'Ada',
      }),
    ]);
  });

  it('names the parent and the path the file had there, however the path is spelled', async () => {
    const save = (message: string) => {
      git('add', '-A');
      git(
        '-c',
        'user.name=Ada',
        '-c',
        'user.email=ada@example.com',
        'commit',
        '-q',
        '-m',
        message,
      );
      return git('rev-parse', 'HEAD');
    };
    let current = 'notes.txt';
    for (const name of [
      'with space.txt',
      'café.txt',
      'say "hi".txt',
      'ring\x07\x0b\\.txt',
    ]) {
      git('mv', current, name);
      const renamed = save(`rename to ${name}`);
      writeFileSync(
        path.join(root, name),
        `one\nTWO\nthree\nfour\nfive\n${name}\n`,
      );
      const grown = save(`grow ${name}`);

      const { commits } = await blameFile({
        gitDir,
        commit: grown,
        path: name,
      });

      expect(commits.find(({ sha }) => sha === grown)?.previous).toEqual({
        sha: renamed,
        path: name,
      });
      expect(commits.find(({ sha }) => sha === second)?.previous).toEqual({
        sha: first,
        path: 'notes.txt',
      });
      current = name;
    }
  });

  it('answers an empty file with no ranges', async () => {
    const empty = commit('empty', 'Ada', '');

    expect(
      await blameFile({ gitDir, commit: empty, path: 'notes.txt' }),
    ).toEqual({ ranges: [], commits: [] });
  });
});

describe('parseBlamePorcelain', () => {
  const a = 'a'.repeat(40);
  const b = 'b'.repeat(40);
  const porcelain = (...lines: string[]) => `${lines.join('\n')}\n`;
  const describing = (summary: string, ...rest: string[]) => [
    'author Ada',
    'author-mail <ada@example.com>',
    'author-time 1767225600',
    'author-tz +0000',
    `summary ${summary}`,
    ...rest,
    'filename notes.txt',
  ];

  it('joins consecutive lines of one commit and describes each commit once', () => {
    expect(
      parseBlamePorcelain(
        porcelain(
          `${a} 1 1 2`,
          ...describing('first'),
          '\tone',
          `${a} 2 2`,
          '\ttwo',
          `${b} 3 3 1`,
          ...describing('second', `previous ${a} notes.txt`),
          '\tthree',
        ),
      ),
    ).toEqual({
      ranges: [
        { sha: a, start: 1, count: 2 },
        { sha: b, start: 3, count: 1 },
      ],
      commits: [
        {
          sha: a,
          subject: 'first',
          authorName: 'Ada',
          authorEmail: 'ada@example.com',
          authoredAt: '2026-01-01T00:00:00.000Z',
          previous: null,
        },
        expect.objectContaining({
          sha: b,
          previous: { sha: a, path: 'notes.txt' },
        }),
      ],
    });
  });

  it('reads a line of the file as content, whatever it spells', () => {
    const { commits } = parseBlamePorcelain(
      porcelain(
        `${a} 1 1 1`,
        ...describing('first'),
        '\tsummary forged',
        `\t${b} 1 1 1`,
      ),
    );

    expect(commits).toEqual([expect.objectContaining({ subject: 'first' })]);
  });

  it('decodes a quoted previous path, its escapes and octal bytes alike', () => {
    const { commits } = parseBlamePorcelain(
      porcelain(
        `${a} 1 1 1`,
        ...describing(
          'first',
          `previous ${b} "ring\\a\\v\\t\\"\\\\caf\\303\\251.txt"`,
        ),
        '\tone',
      ),
    );

    expect(commits[0].previous).toEqual({
      sha: b,
      path: 'ring\x07\x0b\t"\\café.txt',
    });
  });

  it('answers an empty file with no ranges', () => {
    expect(parseBlamePorcelain('')).toEqual({ ranges: [], commits: [] });
  });
});
