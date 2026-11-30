import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  loadIssueTemplates,
  parseIssueTemplate,
  parseIssueTemplateConfig,
} from './issue-templates.js';

const bugReport = [
  '---',
  'name: Bug report',
  'about: Something is broken',
  "title: '[Bug] '",
  'labels: bug, triage',
  'assignees:',
  '  - "@octocat"',
  '  - hubot',
  '---',
  '',
  '## Steps to reproduce',
  '',
].join('\n');

describe('parseIssueTemplate', () => {
  it('reads the front matter and keeps the rest as the body', () => {
    expect(parseIssueTemplate('bug.md', bugReport)).toEqual({
      file: 'bug.md',
      name: 'Bug report',
      about: 'Something is broken',
      title: '[Bug] ',
      labels: ['bug', 'triage'],
      assignees: ['octocat', 'hubot'],
      body: '## Steps to reproduce\n',
    });
  });

  it('takes labels as a YAML list and drops repeats and blanks', () => {
    const text = '---\nname: Task\nlabels: [chore, chore, "", 3]\n---\nDo it';
    expect(parseIssueTemplate('task.md', text)).toMatchObject({
      about: '',
      title: '',
      labels: ['chore'],
      assignees: [],
      body: 'Do it',
    });
  });

  it('reads CRLF front matter', () => {
    const text = '---\r\nname: Task\r\n---\r\nBody\r\n';
    expect(parseIssueTemplate('task.md', text)?.body).toBe('Body\r\n');
  });

  it.each([
    ['no front matter', '# Just markdown'],
    ['no name', '---\nabout: Nameless\n---\nBody'],
    ['a blank name', '---\nname: "  "\n---\nBody'],
    ['front matter that is not YAML', '---\nname: [unclosed\n---\nBody'],
    ['front matter that is a list', '---\n- name\n---\nBody'],
  ])('is null for %s', (_, text) => {
    expect(parseIssueTemplate('x.md', text)).toBeNull();
  });
});

describe('parseIssueTemplateConfig', () => {
  it('reads blank issues and contact links', () => {
    const text = [
      'blank_issues_enabled: false',
      'contact_links:',
      '  - name: Forum',
      '    url: https://example.com/forum',
      '    about: Ask questions here',
      '  - name: Script',
      '    url: javascript:alert(1)',
      '  - name: Relative',
      '    url: /docs',
      '  - url: https://example.com/nameless',
      '  - just a string',
      '  - name: Plain',
      '    url: http://example.com',
    ].join('\n');
    expect(parseIssueTemplateConfig(text)).toEqual({
      blankIssuesEnabled: false,
      contactLinks: [
        {
          name: 'Forum',
          url: 'https://example.com/forum',
          about: 'Ask questions here',
        },
        { name: 'Plain', url: 'http://example.com', about: '' },
      ],
    });
  });

  it('leaves blank issues on unless switched off', () => {
    expect(parseIssueTemplateConfig('contact_links: nope')).toEqual({
      blankIssuesEnabled: true,
      contactLinks: [],
    });
    expect(parseIssueTemplateConfig(': : :')).toEqual({
      blankIssuesEnabled: true,
      contactLinks: [],
    });
  });
});

describe('loadIssueTemplates', () => {
  let root: string;
  let gitDir: string;
  let git: (...args: string[]) => string;

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'ghost-issue-templates-'));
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

  it('has nothing to offer in a repository without commits', async () => {
    expect(
      await loadIssueTemplates({ gitDir, ref: 'refs/heads/main' }),
    ).toEqual({
      directory: null,
      templates: [],
      blankIssuesEnabled: true,
      contactLinks: [],
    });
  });

  it('lists Markdown templates by file name and reads the config', async () => {
    commit({
      '.github/ISSUE_TEMPLATE/z_feature.md': '---\nname: Feature\n---\nIdea',
      '.github/ISSUE_TEMPLATE/a_bug.md': bugReport,
      '.github/ISSUE_TEMPLATE/notes.txt': '---\nname: Not markdown\n---\n',
      '.github/ISSUE_TEMPLATE/invalid.md': 'no front matter',
      '.github/ISSUE_TEMPLATE/binary.md': Buffer.from([0, 1, 2]),
      '.github/ISSUE_TEMPLATE/nested/deep.md': '---\nname: Deep\n---\n',
      '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: false\n',
    });

    const chooser = await loadIssueTemplates({
      gitDir,
      ref: 'refs/heads/main',
    });
    expect(chooser.directory).toBe('.github/ISSUE_TEMPLATE');
    expect(chooser.templates.map((template) => template.file)).toEqual([
      'a_bug.md',
      'z_feature.md',
    ]);
    expect(chooser.blankIssuesEnabled).toBe(false);
  });

  it('reads config.yaml too', async () => {
    commit({
      '.github/ISSUE_TEMPLATE/config.yaml': 'blank_issues_enabled: false\n',
    });
    expect(
      (await loadIssueTemplates({ gitDir, ref: 'refs/heads/main' }))
        .blankIssuesEnabled,
    ).toBe(false);
  });

  it('prefers .ghost over .github, even when .ghost holds no template', async () => {
    commit({
      '.ghost/ISSUE_TEMPLATE/config.yml': 'contact_links: []\n',
      '.github/ISSUE_TEMPLATE/bug.md': bugReport,
    });

    const chooser = await loadIssueTemplates({
      gitDir,
      ref: 'refs/heads/main',
    });
    expect(chooser.directory).toBe('.ghost/ISSUE_TEMPLATE');
    expect(chooser.templates).toEqual([]);
  });

  it('ignores a file named like the directory', async () => {
    commit({ '.github/ISSUE_TEMPLATE': bugReport });
    expect(
      (await loadIssueTemplates({ gitDir, ref: 'refs/heads/main' })).directory,
    ).toBeNull();
  });
});
