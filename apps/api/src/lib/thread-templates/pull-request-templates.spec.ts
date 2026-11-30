import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MAX_BLOB_BYTES } from '../git/blob/read-blob.js';
import { loadPullRequestTemplate } from './pull-request-templates.js';

describe('loadPullRequestTemplate', () => {
  let root: string;
  let gitDir: string;
  let git: (...args: string[]) => string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'ghost-pull-template-'));
    gitDir = path.join(root, '.git');
    const env = { ...process.env };
    delete env.GIT_DIR;
    git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, encoding: 'utf8', env });

    execFileSync('git', ['init', '-q', '-b', 'main', root]);
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const commit = (files: Record<string, string | Buffer>) => {
    for (const [file, contents] of Object.entries(files)) {
      mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
      writeFileSync(path.join(root, file), contents);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'commit');
  };

  const load = () =>
    loadPullRequestTemplate({ gitDir, ref: 'refs/heads/main' });

  it('is null in a repository without commits', async () => {
    expect(await load()).toBeNull();
  });

  it('is null when no template exists', async () => {
    commit({ 'README.md': 'hi\n' });
    expect(await load()).toBeNull();
  });

  it('takes the first location in order', async () => {
    commit({
      'PULL_REQUEST_TEMPLATE.md': 'root\n',
      'docs/pull_request_template.md': 'docs\n',
      '.github/pull_request_template.md': 'github\n',
    });
    expect(await load()).toEqual({
      path: '.github/pull_request_template.md',
      body: 'github\n',
    });
  });

  it('reads .ghost before .github', async () => {
    commit({
      '.ghost/PULL_REQUEST_TEMPLATE.md': 'ghost\n',
      '.github/PULL_REQUEST_TEMPLATE.md': 'github\n',
    });
    expect((await load())?.body).toBe('ghost\n');
  });

  it('is null when the template is binary or too large to render', async () => {
    commit({
      '.github/PULL_REQUEST_TEMPLATE.md': Buffer.from([0, 1, 2]),
      'PULL_REQUEST_TEMPLATE.md': 'root\n',
    });
    expect(await load()).toBeNull();

    commit({
      '.github/PULL_REQUEST_TEMPLATE.md': 'x'.repeat(MAX_BLOB_BYTES + 1),
    });
    expect(await load()).toBeNull();
  });
});
