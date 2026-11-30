import { z } from 'zod';

import { MAX_BLOB_BYTES, isTextBlob } from '../git/blob/read-blob.js';
import { readObjects } from '../git/exec/object-types.js';
import { runGitBuffer } from '../git/exec/run-git.js';
import { listTree } from '../git/tree/list-tree.js';
import { type IssueForm, parseIssueForm } from './issue-forms.js';
import { nameList } from './name-list.js';
import { parseYamlSource, type TemplateFileError } from './yaml-source.js';

/** Only the first directory present counts, the way only the first CODEOWNERS does. */
export const ISSUE_TEMPLATE_DIRECTORIES = [
  '.ghost/ISSUE_TEMPLATE',
  '.github/ISSUE_TEMPLATE',
] as const;

export type MarkdownIssueTemplate = {
  kind: 'markdown';
  file: string;
  name: string;
  about: string;
  title: string;
  labels: string[];
  assignees: string[];
  body: string;
};

export type ContactLink = { name: string; url: string; about: string };

export type IssueTemplateDirectory = {
  directory: string | null;
  templates: (MarkdownIssueTemplate | IssueForm)[];
  blankIssuesEnabled: boolean;
  contactLinks: ContactLink[];
  errors: TemplateFileError[];
};

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A Markdown issue template at `path`, named `file` within its directory. Only `name` is required, so templates GitHub accepted without an `about` keep working. */
export function parseMarkdownIssueTemplate(
  path: string,
  file: string,
  text: string,
): { template: MarkdownIssueTemplate } | { errors: TemplateFileError[] } {
  const match = FRONT_MATTER.exec(text);
  if (!match) {
    return {
      errors: [
        {
          path,
          line: 1,
          column: 1,
          message: `${file} is not an issue template: it has no front matter naming it`,
          source: text.split('\n')[0].replace(/\r$/, ''),
        },
      ],
    };
  }
  const yaml = parseYamlSource(path, match[1], 1);
  if (yaml.errors.length > 0) return { errors: yaml.errors };
  const meta = yaml.value;
  if (!isRecord(meta)) {
    return {
      errors: [
        yaml.at([], 'The front matter must be a mapping of keys to values'),
      ],
    };
  }
  if (meta.name === undefined || meta.name === null)
    return { errors: [yaml.at([], 'name is required')] };
  if (typeof meta.name !== 'string')
    return { errors: [yaml.at(['name'], 'name must be a string')] };
  if (!meta.name.trim())
    return { errors: [yaml.at(['name'], 'name is required')] };
  return {
    template: {
      kind: 'markdown',
      file,
      name: meta.name.trim(),
      about: typeof meta.about === 'string' ? meta.about.trim() : '',
      title: typeof meta.title === 'string' ? meta.title : '',
      labels: nameList(meta.labels),
      assignees: nameList(meta.assignees).map((name) => name.replace(/^@/, '')),
      body: text.slice(match[0].length).replace(/^(?:\r?\n)+/, ''),
    },
  };
}

const CONTACT_LINK = z.strictObject({
  name: z
    .string({ error: 'A contact link needs a name' })
    .trim()
    .min(1, 'A contact link needs a name'),
  // A link is rendered as an anchor, so anything but http(s) could run script in the page.
  url: z.url({
    protocol: /^https?$/,
    error: 'A contact link url must be an http or https URL',
  }),
  about: z.string({ error: 'A contact link about must be text' }).optional(),
});

/** `config.yml` as GitHub reads it. Each key that is wrong is reported and falls back on its own: blank issues stay on, and a bad link is dropped. */
export function parseIssueTemplateConfig(
  path: string,
  text: string,
): Pick<
  IssueTemplateDirectory,
  'blankIssuesEnabled' | 'contactLinks' | 'errors'
> {
  const yaml = parseYamlSource(path, text);
  const config = yaml.value ?? {};
  if (yaml.errors.length > 0 || !isRecord(config)) {
    return {
      blankIssuesEnabled: true,
      contactLinks: [],
      errors:
        yaml.errors.length > 0
          ? yaml.errors
          : [yaml.at([], 'config.yml must be a mapping of keys to values')],
    };
  }

  const errors = Object.keys(config)
    .filter((key) => key !== 'blank_issues_enabled' && key !== 'contact_links')
    .map((key) =>
      yaml.at(
        [key],
        `Unknown key ${key}: config.yml takes blank_issues_enabled and contact_links`,
      ),
    );
  const blank = config.blank_issues_enabled;
  if (blank !== undefined && typeof blank !== 'boolean')
    errors.push(
      yaml.at(
        ['blank_issues_enabled'],
        'blank_issues_enabled must be true or false',
      ),
    );
  const links = config.contact_links ?? [];
  if (!Array.isArray(links))
    errors.push(yaml.at(['contact_links'], 'contact_links must be a list'));

  const contactLinks = (Array.isArray(links) ? links : []).flatMap(
    (link: unknown, index): ContactLink[] => {
      const parsed = CONTACT_LINK.safeParse(link);
      if (parsed.success) {
        return [{ ...parsed.data, about: parsed.data.about?.trim() ?? '' }];
      }
      errors.push(
        ...parsed.error.issues.map((issue) =>
          yaml.at(
            ['contact_links', index, ...(issue.path as (string | number)[])],
            issue.message,
          ),
        ),
      );
      return [];
    },
  );

  return {
    blankIssuesEnabled: blank !== false,
    contactLinks,
    errors: errors.sort((a, b) => a.line - b.line || a.column - b.column),
  };
}

/** The templates of the issue template directory in effect at a ref, sorted by file name as GitHub sorts them, and the errors of every file in it that is meant to be one. */
export async function loadIssueTemplates({
  gitDir,
  ref,
}: {
  gitDir: string;
  ref: string;
}): Promise<IssueTemplateDirectory> {
  const objects = await readObjects({
    gitDir,
    revisions: ISSUE_TEMPLATE_DIRECTORIES.map((path) => `${ref}:${path}`),
  });
  const directory = ISSUE_TEMPLATE_DIRECTORIES.find(
    (path) => objects.get(`${ref}:${path}`)?.type === 'tree',
  );
  if (!directory) {
    return {
      directory: null,
      templates: [],
      blankIssuesEnabled: true,
      contactLinks: [],
      errors: [],
    };
  }

  const entries = await listTree({
    gitDir,
    ref: objects.get(`${ref}:${directory}`)!.oid,
    prefix: '',
  });
  const files = await Promise.all(
    entries
      .filter(
        (entry) =>
          entry.type === 'blob' &&
          entry.size !== null &&
          entry.size <= MAX_BLOB_BYTES,
      )
      .map(async (entry) => ({
        name: entry.name,
        path: `${directory}/${entry.name}`,
        text: await readText(gitDir, entry.oid),
      })),
  );
  const readable = files.flatMap((file) =>
    file.text === null ? [] : [{ ...file, text: file.text }],
  );

  // GitHub reads config.yml; config.yaml only counts without one.
  const config =
    readable.find((file) => file.name === 'config.yml') ??
    readable.find((file) => file.name === 'config.yaml');
  const settings = config
    ? parseIssueTemplateConfig(config.path, config.text)
    : { blankIssuesEnabled: true, contactLinks: [], errors: [] };

  const parsed = readable.flatMap(
    (
      file,
    ): (
      | ReturnType<typeof parseMarkdownIssueTemplate>
      | ReturnType<typeof parseIssueForm>
    )[] => {
      if (/\.md$/i.test(file.name)) {
        return [parseMarkdownIssueTemplate(file.path, file.name, file.text)];
      }
      if (/\.ya?ml$/i.test(file.name) && !/^config\.ya?ml$/.test(file.name)) {
        return [parseIssueForm(file.path, file.name, file.text)];
      }
      return [];
    },
  );

  return {
    directory,
    templates: parsed
      .flatMap((result): (MarkdownIssueTemplate | IssueForm)[] =>
        'template' in result
          ? [result.template]
          : 'form' in result
            ? [result.form]
            : [],
      )
      .sort((a, b) => a.file.localeCompare(b.file)),
    blankIssuesEnabled: settings.blankIssuesEnabled,
    contactLinks: settings.contactLinks,
    errors: [
      ...settings.errors,
      ...parsed.flatMap((result) => ('errors' in result ? result.errors : [])),
    ].sort(
      (a, b) =>
        a.path.localeCompare(b.path) || a.line - b.line || a.column - b.column,
    ),
  };
}

async function readText(gitDir: string, oid: string) {
  const content = await runGitBuffer({
    args: ['cat-file', 'blob', oid],
    gitDir,
  });
  return isTextBlob(content) ? content.toString('utf8') : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
