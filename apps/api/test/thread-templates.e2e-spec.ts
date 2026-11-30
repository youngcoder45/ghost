import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { hasBackends, signUp, startApp } from './harness.js';

type Account = Awaited<ReturnType<typeof signUp>>;

describe.skipIf(!hasBackends)('issue and pull request templates', () => {
  let app: INestApplication;
  let origin: string;
  let owner: Account;
  let work: string;
  const stamp = Date.now();
  const ownerName = `tplowner${stamp}`;
  const helperName = `tplhelper${stamp}`;

  const api = () => request(app.getHttpServer());
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', ...args],
      { cwd: work, encoding: 'utf8' },
    ).trim();
  // The server runs in this process, so anything that talks to it must not block the event loop.
  const push = (to: string, branch = 'main') =>
    promisify(execFile)(
      'git',
      [
        'push',
        '-q',
        '-f',
        `${origin.replace('://', `://${ownerName}:${owner.key}@`)}/${to}.git`,
        `HEAD:${branch}`,
      ],
      { cwd: work, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
    );
  const commit = (files: Record<string, string>) => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      writeFileSync(path.join(work, file), text);
    }
    git('add', '-A');
    git('commit', '-q', '-m', 'files');
  };

  beforeAll(async () => {
    ({ app, origin } = await startApp());
    owner = await signUp(app, ownerName);
    await signUp(app, helperName);
    for (const name of ['plain', 'widget']) {
      await api()
        .post('/api/repositories')
        .set('cookie', owner.cookie)
        .send({ name, visibility: 'public' })
        .expect(201);
    }
    await api()
      .post(`/api/repositories/${ownerName}/widget/labels`)
      .set('cookie', owner.cookie)
      .send({ name: 'Bug', color: 'd73a4a' })
      .expect(201);

    work = mkdtempSync(path.join(tmpdir(), 'ghost-e2e-templates-'));
    git('init', '-q', '-b', 'main');
    commit({ 'README.md': 'hi\n' });
    await push(`${ownerName}/plain`);
    commit({
      '.github/ISSUE_TEMPLATE/bug.md': [
        '---',
        'name: Bug report',
        'about: Something is broken',
        'labels: bug, missing-label',
        `assignees: ${helperName.toUpperCase()}, nobody-${stamp}`,
        '---',
        'Steps to reproduce',
        '',
      ].join('\n'),
      '.github/ISSUE_TEMPLATE/config.yml': [
        'blank_issues_enabled: false',
        'contact_links:',
        '  - name: Forum',
        '    url: https://example.com/forum',
        '    about: Questions go here',
        '',
      ].join('\n'),
      '.github/ISSUE_TEMPLATE/feature.yml': [
        'name: Feature request',
        'description: Ask for something new',
        'labels: [bug, nope]',
        'body:',
        '  - type: input',
        '    id: idea',
        '    attributes:',
        '      label: Idea',
        '    validations:',
        '      required: true',
        '',
      ].join('\n'),
      '.github/ISSUE_TEMPLATE/broken.yml': [
        'name: Broken',
        'description: Not a form yet',
        'body:',
        '  - type: slider',
        '',
      ].join('\n'),
      '.github/PULL_REQUEST_TEMPLATE.md': '## What changed\n',
      '.github/PULL_REQUEST_TEMPLATE/fix.md': '## The bug\n',
      '.github/PULL_REQUEST_TEMPLATE/feature.md': '## The feature\n',
    });
    await push(`${ownerName}/widget`);
    git('rm', '-q', '.github/ISSUE_TEMPLATE/broken.yml');
    git('commit', '-q', '-m', 'fix');
    await push(`${ownerName}/widget`, 'fixed');
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    if (work) rmSync(work, { recursive: true, force: true });
  });

  it('lists the issue templates with only the labels and assignees that exist, in their own spelling', async () => {
    const { body } = await api()
      .get(`/api/repositories/${ownerName}/widget/issue-templates`)
      .expect(200);
    expect(body).toEqual({
      directory: '.github/ISSUE_TEMPLATE',
      templates: [
        {
          kind: 'markdown',
          file: 'bug.md',
          name: 'Bug report',
          about: 'Something is broken',
          title: '',
          labels: ['Bug'],
          assignees: [helperName],
          body: 'Steps to reproduce\n',
        },
        {
          kind: 'form',
          file: 'feature.yml',
          name: 'Feature request',
          description: 'Ask for something new',
          title: '',
          labels: ['Bug'],
          assignees: [],
          body: [
            {
              type: 'input',
              id: 'idea',
              label: 'Idea',
              description: '',
              placeholder: '',
              value: '',
              required: true,
            },
          ],
        },
      ],
      blankIssuesEnabled: false,
      contactLinks: [
        {
          name: 'Forum',
          url: 'https://example.com/forum',
          about: 'Questions go here',
        },
      ],
    });
  });

  it('reports the broken template files on the default branch', async () => {
    const { body } = await api()
      .get(`/api/repositories/${ownerName}/widget/thread-templates/errors`)
      .expect(200);
    expect(body).toEqual({
      errors: [
        {
          path: '.github/ISSUE_TEMPLATE/broken.yml',
          line: 4,
          column: 11,
          message: expect.stringContaining('type must be one of'),
          source: '  - type: slider',
        },
      ],
    });
  });

  it('reports the template files on the ref asked for', async () => {
    const { body } = await api()
      .get(`/api/repositories/${ownerName}/widget/thread-templates/errors`)
      .query({ ref: 'fixed' })
      .expect(200);
    expect(body).toEqual({ errors: [] });
    await api()
      .get(`/api/repositories/${ownerName}/widget/thread-templates/errors`)
      .query({ ref: 'nope' })
      .expect(404);
  });

  it('reads the default pull request template and the template directory', async () => {
    const { body } = await api()
      .get(`/api/repositories/${ownerName}/widget/pull-request-templates`)
      .expect(200);
    expect(body).toEqual({
      defaultTemplate: {
        filename: 'PULL_REQUEST_TEMPLATE.md',
        path: '.github/PULL_REQUEST_TEMPLATE.md',
        body: '## What changed\n',
      },
      templates: [
        {
          filename: 'feature.md',
          path: '.github/PULL_REQUEST_TEMPLATE/feature.md',
          body: '## The feature\n',
        },
        {
          filename: 'fix.md',
          path: '.github/PULL_REQUEST_TEMPLATE/fix.md',
          body: '## The bug\n',
        },
      ],
    });
  });

  it('answers empty for a repository without templates', async () => {
    const [issues, pull] = await Promise.all([
      api().get(`/api/repositories/${ownerName}/plain/issue-templates`),
      api().get(`/api/repositories/${ownerName}/plain/pull-request-templates`),
    ]);
    expect(issues.body).toEqual({
      directory: null,
      templates: [],
      blankIssuesEnabled: true,
      contactLinks: [],
    });
    expect(pull.body).toEqual({ defaultTemplate: null, templates: [] });
  });

  it('answers empty for a repository with no commits', async () => {
    await api()
      .post('/api/repositories')
      .set('cookie', owner.cookie)
      .send({ name: 'empty', visibility: 'public' })
      .expect(201);
    const { body } = await api()
      .get(`/api/repositories/${ownerName}/empty/pull-request-templates`)
      .expect(200);
    expect(body).toEqual({ defaultTemplate: null, templates: [] });
  });

  it('404s a repository that does not exist', async () => {
    await api()
      .get(`/api/repositories/${ownerName}/missing/issue-templates`)
      .set('cookie', owner.cookie)
      .expect(404);
  });
});
