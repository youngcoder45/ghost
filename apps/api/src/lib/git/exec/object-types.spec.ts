import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readObjects } from './object-types.js';

describe('readObjects', () => {
  let root: string;
  let gitDir: string;
  let first: string;
  let second: string;
  let tag: string;

  beforeAll(() => {
    root = mkdtempSync(path.join(tmpdir(), 'ghost-objects-'));
    gitDir = path.join(root, '.git');
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
    };
    delete env.GIT_DIR;
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.com', ...args],
        { cwd: root, encoding: 'utf8', env },
      ).trim();
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(root, 'a b.txt'), 'one\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'first');
    first = git('rev-parse', 'HEAD');
    writeFileSync(path.join(root, 'a b.txt'), 'two\n');
    git('commit', '-q', '-am', 'second');
    second = git('rev-parse', 'HEAD');
    git('tag', '-a', 'v1', '-m', 'release');
    tag = git('rev-parse', 'v1');
  });

  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('resolves names, shas, ancestry and paths to their object and type', async () => {
    const found = await readObjects({
      gitDir,
      revisions: ['HEAD', 'main~1', first, 'v1', 'main:', 'main:a b.txt'],
    });

    expect(found.get('HEAD')).toEqual({ oid: second, type: 'commit' });
    expect(found.get('main~1')).toEqual({ oid: first, type: 'commit' });
    expect(found.get(first)).toEqual({ oid: first, type: 'commit' });
    expect(found.get('v1')).toEqual({ oid: tag, type: 'tag' });
    expect(found.get('main:')?.type).toBe('tree');
    expect(found.get('main:a b.txt')?.type).toBe('blob');
  });

  it('leaves out what names nothing, and an expression a newline would split, without asking git about it', async () => {
    const found = await readObjects({
      gitDir,
      revisions: ['nope', 'main~9', '--all', 'main\nHEAD', 'HEAD'],
    });

    expect([...found.keys()]).toEqual(['HEAD']);
    expect(await readObjects({ gitDir, revisions: ['a\nb'] })).toEqual(
      new Map(),
    );
  });
});
