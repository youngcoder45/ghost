import { describe, expect, it } from 'vitest';

import { parseIssueForm } from './issue-forms.js';

const form = (body: string) => `name: Bug\ndescription: Report a bug\n${body}`;
const input = (label: string, extra = '') =>
  `  - type: input\n${extra}    attributes:\n      label: ${label}\n`;

describe('parseIssueForm', () => {
  it('parses every element type with defaults filled', () => {
    const text = form(
      [
        'title: "[Bug] "',
        'labels: [bug]',
        'assignees: "@octocat"',
        'projects: [octo-org/1]',
        'type: Bug',
        'body:',
        '  - type: markdown',
        '    attributes:',
        '      value: Thanks!',
        '  - type: input',
        '    id: version',
        '    attributes:',
        '      label: Version',
        '    validations:',
        '      required: true',
        '  - type: textarea',
        '    attributes:',
        '      label: Logs',
        '      render: shell',
        '  - type: dropdown',
        '    id: browsers',
        '    attributes:',
        '      label: Browsers',
        '      multiple: true',
        '      options: [Firefox, Chrome]',
        '      default: 1',
        '  - type: checkboxes',
        '    attributes:',
        '      label: Terms',
        '      options:',
        '        - label: I agree',
        '          required: true',
      ].join('\n'),
    );
    expect(
      parseIssueForm('.github/ISSUE_TEMPLATE/bug.yml', 'bug.yml', text),
    ).toEqual({
      form: {
        kind: 'form',
        file: 'bug.yml',
        name: 'Bug',
        description: 'Report a bug',
        title: '[Bug] ',
        labels: ['bug'],
        assignees: ['octocat'],
        body: [
          { type: 'markdown', value: 'Thanks!' },
          {
            type: 'input',
            id: 'version',
            label: 'Version',
            description: '',
            placeholder: '',
            value: '',
            required: true,
          },
          {
            type: 'textarea',
            id: null,
            label: 'Logs',
            description: '',
            placeholder: '',
            value: '',
            render: 'shell',
            required: false,
          },
          {
            type: 'dropdown',
            id: 'browsers',
            label: 'Browsers',
            description: '',
            options: ['Firefox', 'Chrome'],
            multiple: true,
            default: 1,
            required: false,
          },
          {
            type: 'checkboxes',
            id: null,
            label: 'Terms',
            description: '',
            options: [{ label: 'I agree', required: true }],
          },
        ],
      },
    });
  });

  it.each([
    [
      'missing description',
      `name: Bug\nbody:\n${input('A')}`,
      1,
      'description is required',
    ],
    ['a top level that is a list', '- name\n', 1, 'mapping'],
    [
      'an unknown top-level key',
      form(`colour: red\nbody:\n${input('A')}`),
      3,
      'colour',
    ],
    ['an empty body', form('body: []\n'), 3, 'body'],
    [
      'an unknown element type',
      form('body:\n  - type: slider\n    attributes:\n      label: A\n'),
      4,
      'type must be one of',
    ],
    [
      'only markdown',
      form('body:\n  - type: markdown\n    attributes:\n      value: Hi\n'),
      4,
      'at least one',
    ],
    [
      'a missing label',
      form('body:\n  - type: input\n    attributes:\n      placeholder: x\n'),
      6,
      'label is required',
    ],
    [
      'a duplicate id',
      form(`body:\n${input('A', '    id: a\n')}${input('B', '    id: a\n')}`),
      9,
      'id a',
    ],
    [
      'an id with spaces',
      form(`body:\n${input('A', '    id: a b\n')}`),
      5,
      'id',
    ],
    [
      'a duplicate label',
      form(`body:\n${input('A')}${input('A')}`),
      9,
      'label A',
    ],
    [
      'a dropdown with no options',
      form(
        'body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: []\n',
      ),
      7,
      'options',
    ],
    [
      'a dropdown option named None',
      form(
        'body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: [None]\n',
      ),
      7,
      'None',
    ],
    [
      'a repeated dropdown option',
      form(
        'body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: [x, x]\n',
      ),
      7,
      'x',
    ],
    [
      'a default past the options',
      form(
        'body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: [x]\n      default: 3\n',
      ),
      8,
      'default',
    ],
    [
      'required on markdown',
      form(
        `body:\n  - type: markdown\n    attributes:\n      value: Hi\n    validations:\n      required: true\n${input('A')}`,
      ),
      7,
      'validations',
    ],
    [
      'a checkbox option without a label',
      form(
        'body:\n  - type: checkboxes\n    attributes:\n      label: A\n      options:\n        - required: true\n',
      ),
      8,
      'label is required',
    ],
    [
      'an unknown attribute',
      form(
        'body:\n  - type: input\n    attributes:\n      label: A\n      colour: red\n',
      ),
      7,
      'colour',
    ],
    [
      'a label that is not text',
      form('body:\n  - type: input\n    attributes:\n      label: [A]\n'),
      6,
      'label',
    ],
    ['YAML that does not parse', 'name: [x\n', 1, ''],
    [
      'labels that are a number',
      form(`labels: 3\nbody:\n${input('A')}`),
      3,
      'labels must be a list of names',
    ],
    [
      'assignees that are a mapping',
      form(`assignees: {a: 1}\nbody:\n${input('A')}`),
      3,
      'assignees must be a list of logins',
    ],
    [
      'multiple that is not true or false',
      form(
        'body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: [x]\n      multiple: yes please\n',
      ),
      8,
      'multiple must be a boolean',
    ],
    [
      'a default that is not a whole number',
      form(
        'body:\n  - type: dropdown\n    attributes:\n      label: A\n      options: [x]\n      default: 0.5\n',
      ),
      8,
      'default',
    ],
  ])('reports %s on its line', (_, text, line, words) => {
    const result = parseIssueForm('f.yml', 'f.yml', text);
    expect(result).toEqual({
      errors: expect.arrayContaining([
        expect.objectContaining({
          path: 'f.yml',
          line,
          message: expect.stringContaining(words),
        }),
      ]),
    });
  });

  it('reads CRLF files', () => {
    const text = form(`body:\n${input('A')}`).replaceAll('\n', '\r\n');
    expect(parseIssueForm('f.yml', 'f.yml', text)).toMatchObject({
      form: { body: [{ label: 'A' }] },
    });
  });

  it('reports CRLF files on the right line', () => {
    const text = form(`body:\n${input('A', '    id: a b\n')}`).replaceAll(
      '\n',
      '\r\n',
    );
    expect(parseIssueForm('f.yml', 'f.yml', text)).toEqual({
      errors: [expect.objectContaining({ line: 5, source: '    id: a b' })],
    });
  });
});
