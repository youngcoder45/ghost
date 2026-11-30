import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { BranchNotFoundError } from '../../repositories/repositories.errors.js';
import {
  isBranch,
  resolveCommit,
  resolveRequestedRef,
  resolveRevision,
} from './resolve-ref.js';

describe('resolveRevision', () => {
  let root: string;
  let gitDir: string;
  let sha: string;
  let git: (...args: string[]) => string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'ghost-rev-'));
    gitDir = path.join(root, '.git');
    const env = { ...process.env };
    delete env.GIT_DIR;
    git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8', env });

    execFileSync('git', ['init', '-q', '-b', 'main', root]);
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    writeFileSync(path.join(root, 'README.md'), 'hello\n');
    git('add', '-A');
    git('commit', '-m', 'first commit');
    sha = git('rev-parse', 'HEAD').trim();
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('resolveRequestedRef reads a branch, with or without refs/heads/', async () => {
    await expect(
      resolveRequestedRef({ gitDir, requested: 'main' }),
    ).resolves.toEqual({ ref: 'refs/heads/main', detached: false });
    await expect(
      resolveRequestedRef({ gitDir, requested: 'refs/heads/main' }),
    ).resolves.toEqual({ ref: 'refs/heads/main', detached: false });
  });

  it('resolveRequestedRef reads a tag or a sha as the commit it names', async () => {
    git('-c', 'tag.gpgSign=false', 'tag', 'v1');
    await expect(
      resolveRequestedRef({ gitDir, requested: 'v1' }),
    ).resolves.toEqual({ ref: sha, detached: true });
    await expect(
      resolveRequestedRef({ gitDir, requested: sha.slice(0, 7) }),
    ).resolves.toEqual({ ref: sha, detached: true });
  });

  it('resolveRequestedRef throws for a name that is nothing', async () => {
    await expect(
      resolveRequestedRef({ gitDir, requested: 'nope' }),
    ).rejects.toBeInstanceOf(BranchNotFoundError);
  });

  it('resolveCommit names the commit a ref points at', async () => {
    await expect(resolveCommit(gitDir, 'HEAD')).resolves.toBe(sha);
  });

  it('resolveCommit returns null for a ref that names nothing', async () => {
    await expect(
      resolveCommit(gitDir, 'refs/heads/missing'),
    ).resolves.toBeNull();
  });

  it('isBranch matches a branch exactly, not revision syntax or a missing one', async () => {
    await expect(isBranch(gitDir, 'main')).resolves.toBe(true);
    await expect(isBranch(gitDir, 'main~0')).resolves.toBe(false);
    await expect(isBranch(gitDir, 'missing')).resolves.toBe(false);
  });

  it('resolves a branch name to its full ref', async () => {
    await expect(
      resolveRevision({
        gitDir,
        branches: ['main'],
        tags: [],
        requested: 'main',
      }),
    ).resolves.toEqual({ ref: 'refs/heads/main', detached: false });
  });

  it('accepts an already-qualified branch ref', async () => {
    await expect(
      resolveRevision({
        gitDir,
        branches: ['main'],
        tags: [],
        requested: 'refs/heads/main',
      }),
    ).resolves.toEqual({ ref: 'refs/heads/main', detached: false });
  });

  it('resolves a commit sha, and an abbreviated one, as detached', async () => {
    await expect(
      resolveRevision({ gitDir, branches: ['main'], tags: [], requested: sha }),
    ).resolves.toEqual({ ref: sha, detached: true });

    await expect(
      resolveRevision({
        gitDir,
        branches: ['main'],
        tags: [],
        requested: sha.slice(0, 8),
      }),
    ).resolves.toEqual({ ref: sha, detached: true });
  });

  it('resolves a tag to the commit it names, and a branch of the same name wins', async () => {
    const tags = [{ name: 'v1', sha }];

    await expect(
      resolveRevision({ gitDir, branches: ['main'], tags, requested: 'v1' }),
    ).resolves.toEqual({ ref: sha, detached: true });

    await expect(
      resolveRevision({
        gitDir,
        branches: ['v1'],
        tags,
        requested: 'v1',
      }),
    ).resolves.toEqual({ ref: 'refs/heads/v1', detached: false });
  });

  it('returns null for an unknown branch, an unknown sha and a flag', async () => {
    for (const requested of ['nope', 'a'.repeat(40), '--all']) {
      await expect(
        resolveRevision({ gitDir, branches: ['main'], tags: [], requested }),
      ).resolves.toBeNull();
    }
  });
});
