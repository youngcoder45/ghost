import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  loadIssueTemplates,
  parseIssueTemplateConfig,
  parseMarkdownIssueTemplate,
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

const parse = (text: string) =>
  parseMarkdownIssueTemplate('.github/ISSUE_TEMPLATE/x.md', 'x.md', text);

describe('parseMarkdownIssueTemplate', () => {
  it('reads the front matter and keeps the rest as the body', () => {
    expect(
      parseMarkdownIssueTemplate(
        '.github/ISSUE_TEMPLATE/bug.md',
        'bug.md',
        bugReport,
      ),
    ).toEqual({
      template: {
        kind: 'markdown',
        file: 'bug.md',
        name: 'Bug report',
        about: 'Something is broken',
        title: '[Bug] ',
        labels: ['bug', 'triage'],
        assignees: ['octocat', 'hubot'],
        body: '## Steps to reproduce\n',
      },
    });
  });

  it('takes labels as a YAML list and drops repeats and blanks', () => {
    expect(
      parse('---\nname: Task\nlabels: [chore, chore, "", 3]\n---\nDo it'),
    ).toMatchObject({
      template: {
        about: '',
        title: '',
        labels: ['chore'],
        assignees: [],
        body: 'Do it',
      },
    });
  });

  it('reads CRLF front matter', () => {
    expect(parse('---\r\nname: Task\r\n---\r\nBody\r\n')).toMatchObject({
      template: { body: 'Body\r\n' },
    });
  });

  it.each([
    [
      'no front matter',
      '# Just markdown',
      1,
      'is not an issue template: it has no front matter',
    ],
    ['no name', '---\nabout: Nameless\n---\nBody', 2, 'name is required'],
    ['a blank name', '---\nname: "  "\n---\nBody', 2, 'name is required'],
    [
      'a list for front matter',
      '---\n- name\n---\nBody',
      2,
      'front matter must be a mapping',
    ],
    [
      'a scalar for front matter',
      '---\njust words\n---\nBody',
      2,
      'front matter must be a mapping',
    ],
    [
      'a name that is not a string',
      '---\nname: [a]\n---\nBody',
      2,
      'name must be a string',
    ],
    [
      'front matter that is not YAML',
      '---\nabout: x\nname: [unclosed\n---\nBody',
      3,
      '',
    ],
  ])('reports %s on its line', (_, text, line, message) => {
    expect(parse(text)).toEqual({
      errors: [
        expect.objectContaining({
          path: '.github/ISSUE_TEMPLATE/x.md',
          line,
          message: expect.stringContaining(message),
        }),
      ],
    });
  });

  it('reports CRLF front matter on the right line', () => {
    expect(parse('---\r\nabout: x\r\nname: [a]\r\n---\r\nBody')).toEqual({
      errors: [expect.objectContaining({ line: 3, source: 'name: [a]' })],
    });
  });
});

describe('parseIssueTemplateConfig', () => {
  const config = (text: string) =>
    parseIssueTemplateConfig('.github/ISSUE_TEMPLATE/config.yml', text);

  it('reads blank issues and contact links, reporting each link it drops', () => {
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
    const result = config(text);
    expect(result.blankIssuesEnabled).toBe(false);
    expect(result.contactLinks).toEqual([
      {
        name: 'Forum',
        url: 'https://example.com/forum',
        about: 'Ask questions here',
      },
      { name: 'Plain', url: 'http://example.com', about: '' },
    ]);
    expect(result.errors.map((error) => error.line)).toEqual([7, 9, 10, 11]);
  });

  it('reports a bad config and still falls back', () => {
    const result = config(
      'blank_issues_enabled: "no"\ncontact_links: {}\nextra: 1\n',
    );
    expect(result.blankIssuesEnabled).toBe(true);
    expect(result.contactLinks).toEqual([]);
    expect(result.errors.map((error) => error.line)).toEqual([1, 2, 3]);
    expect(result.errors[2].message).toContain('extra');
  });

  it('reports contact_links written with no list', () => {
    const result = config('contact_links:\n');
    expect(result.contactLinks).toEqual([]);
    expect(result.errors).toEqual([
      expect.objectContaining({
        line: 1,
        message: 'contact_links must be a list',
      }),
    ]);
  });

  it('reports an alias that names no anchor instead of failing the directory', () => {
    const result = config('blank_issues_enabled: *missing\n');
    expect(result.blankIssuesEnabled).toBe(true);
    expect(result.errors).toEqual([
      expect.objectContaining({ line: 1, column: 23 }),
    ]);
  });

  it('reports a dropped contact link on its line', () => {
    const result = config(
      'contact_links:\n  - name: Ok\n    url: https://example.com\n  - name: Bad\n    url: javascript:alert(1)\n',
    );
    expect(result.contactLinks).toHaveLength(1);
    expect(result.errors).toEqual([
      expect.objectContaining({
        line: 5,
        message: expect.stringContaining('http'),
      }),
    ]);
  });

  it('reports a file that is not YAML and leaves blank issues on', () => {
    const result = config('blank_issues_enabled: [\n');
    expect(result).toMatchObject({
      blankIssuesEnabled: true,
      contactLinks: [],
    });
    expect(result.errors).toHaveLength(1);
  });

  it('reads an empty file as the defaults', () => {
    expect(config('')).toEqual({
      blankIssuesEnabled: true,
      contactLinks: [],
      errors: [],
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

  const validForm =
    'name: Feature\ndescription: Ask for one\nbody:\n  - type: input\n    attributes:\n      label: Idea\n';

  it('lists Markdown templates and forms, and reports every broken file', async () => {
    commit({
      '.github/ISSUE_TEMPLATE/a.md': bugReport,
      '.github/ISSUE_TEMPLATE/b.yml': validForm,
      '.github/ISSUE_TEMPLATE/c.yml':
        'name: C\ndescription: x\nbody:\n  - type: input\n    attributes:\n      label: A\n  - type: slider\n',
      '.github/ISSUE_TEMPLATE/d.md': '# not a template\n',
      '.github/ISSUE_TEMPLATE/e.yaml': validForm.replace('Feature', 'Other'),
      '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: false\n',
      '.github/ISSUE_TEMPLATE/config.yaml': 'blank_issues_enabled: [\n',
      '.github/ISSUE_TEMPLATE/notes.txt': 'not read',
      '.github/ISSUE_TEMPLATE/binary.md': Buffer.from([0, 1, 2]),
      '.github/ISSUE_TEMPLATE/nested/deep.yml': 'broken: [\n',
    });
    const directory = await loadIssueTemplates({
      gitDir,
      ref: 'refs/heads/main',
    });
    expect(
      directory.templates.map((template) => [template.kind, template.file]),
    ).toEqual([
      ['markdown', 'a.md'],
      ['form', 'b.yml'],
      ['form', 'e.yaml'],
    ]);
    expect(directory.blankIssuesEnabled).toBe(false);
    expect(directory.errors.map((error) => [error.path, error.line])).toEqual([
      ['.github/ISSUE_TEMPLATE/c.yml', 7],
      ['.github/ISSUE_TEMPLATE/d.md', 1],
    ]);
  });

  it('reports a broken config.yml and still falls back', async () => {
    commit({
      '.github/ISSUE_TEMPLATE/config.yml': 'blank_issues_enabled: maybe\n',
    });
    const directory = await loadIssueTemplates({
      gitDir,
      ref: 'refs/heads/main',
    });
    expect(directory.blankIssuesEnabled).toBe(true);
    expect(directory.errors).toEqual([
      expect.objectContaining({
        path: '.github/ISSUE_TEMPLATE/config.yml',
        line: 1,
      }),
    ]);
  });

  it('reports nothing from a directory that does not count', async () => {
    commit({
      '.ghost/ISSUE_TEMPLATE/a.md': bugReport,
      '.github/ISSUE_TEMPLATE/broken.yml': 'broken: [\n',
    });
    const directory = await loadIssueTemplates({
      gitDir,
      ref: 'refs/heads/main',
    });
    expect(directory.directory).toBe('.ghost/ISSUE_TEMPLATE');
    expect(directory.errors).toEqual([]);
  });

  it('has nothing to offer in a repository without commits', async () => {
    expect(
      await loadIssueTemplates({ gitDir, ref: 'refs/heads/main' }),
    ).toEqual({
      directory: null,
      templates: [],
      blankIssuesEnabled: true,
      contactLinks: [],
      errors: [],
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
