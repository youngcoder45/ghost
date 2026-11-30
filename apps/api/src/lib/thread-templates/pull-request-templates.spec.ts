import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MAX_BLOB_BYTES } from '../git/blob/read-blob.js';
import { loadPullRequestTemplates } from './pull-request-templates.js';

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
    loadPullRequestTemplates({ gitDir, ref: 'refs/heads/main' });
  const defaultOf = async () => (await load()).defaultTemplate;

  it('has nothing in a repository without commits', async () => {
    expect(await load()).toEqual({ defaultTemplate: null, templates: [] });
  });

  it('has nothing when no template exists', async () => {
    commit({ 'README.md': 'hi\n' });
    expect(await load()).toEqual({ defaultTemplate: null, templates: [] });
  });

  it('takes the first default location in order', async () => {
    commit({
      'PULL_REQUEST_TEMPLATE.md': 'root\n',
      'docs/pull_request_template.md': 'docs\n',
      '.github/pull_request_template.md': 'github\n',
    });
    expect(await defaultOf()).toEqual({
      filename: 'pull_request_template.md',
      path: '.github/pull_request_template.md',
      body: 'github\n',
    });
  });

  it('reads .ghost before .github', async () => {
    commit({
      '.ghost/PULL_REQUEST_TEMPLATE.md': 'ghost\n',
      '.github/PULL_REQUEST_TEMPLATE.md': 'github\n',
    });
    expect((await defaultOf())?.body).toBe('ghost\n');
  });

  it('has no default when the first one is binary or too large to render', async () => {
    commit({
      '.github/PULL_REQUEST_TEMPLATE.md': Buffer.from([0, 1, 2]),
      'PULL_REQUEST_TEMPLATE.md': 'root\n',
    });
    expect(await defaultOf()).toBeNull();

    commit({
      '.github/PULL_REQUEST_TEMPLATE.md': 'x'.repeat(MAX_BLOB_BYTES + 1),
    });
    expect(await defaultOf()).toBeNull();
  });

  it('lists the Markdown files of the first template directory by name', async () => {
    commit({
      '.github/PULL_REQUEST_TEMPLATE/fix.md': 'fix\n',
      '.github/PULL_REQUEST_TEMPLATE/feature.md': 'feature\n',
      '.github/PULL_REQUEST_TEMPLATE/notes.txt': 'not a template\n',
      '.github/PULL_REQUEST_TEMPLATE/binary.md': Buffer.from([0, 1, 2]),
      '.github/PULL_REQUEST_TEMPLATE/nested/deep.md': 'deep\n',
      'docs/PULL_REQUEST_TEMPLATE/other.md': 'other\n',
    });
    expect(await load()).toEqual({
      defaultTemplate: null,
      templates: [
        {
          filename: 'feature.md',
          path: '.github/PULL_REQUEST_TEMPLATE/feature.md',
          body: 'feature\n',
        },
        {
          filename: 'fix.md',
          path: '.github/PULL_REQUEST_TEMPLATE/fix.md',
          body: 'fix\n',
        },
      ],
    });
  });

  it('reads the .ghost template directory before .github', async () => {
    commit({
      '.ghost/PULL_REQUEST_TEMPLATE/a.md': 'ghost\n',
      '.github/PULL_REQUEST_TEMPLATE/b.md': 'github\n',
    });
    expect((await load()).templates.map((template) => template.path)).toEqual([
      '.ghost/PULL_REQUEST_TEMPLATE/a.md',
    ]);
  });

  it('reads a template directory at the root when .ghost and .github have none', async () => {
    commit({ 'PULL_REQUEST_TEMPLATE/a.md': 'root\n' });
    expect((await load()).templates.map((template) => template.path)).toEqual([
      'PULL_REQUEST_TEMPLATE/a.md',
    ]);
  });

  it('reads the default and the directory side by side', async () => {
    commit({
      '.github/PULL_REQUEST_TEMPLATE.md': 'default\n',
      '.github/PULL_REQUEST_TEMPLATE/fix.md': 'fix\n',
    });
    expect(await load()).toEqual({
      defaultTemplate: {
        filename: 'PULL_REQUEST_TEMPLATE.md',
        path: '.github/PULL_REQUEST_TEMPLATE.md',
        body: 'default\n',
      },
      templates: [
        {
          filename: 'fix.md',
          path: '.github/PULL_REQUEST_TEMPLATE/fix.md',
          body: 'fix\n',
        },
      ],
    });
  });
});
