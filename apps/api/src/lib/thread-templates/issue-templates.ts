import { parse } from 'yaml';

import { MAX_BLOB_BYTES, isTextBlob } from '../git/blob/read-blob.js';
import { readObjects } from '../git/exec/object-types.js';
import { runGitBuffer } from '../git/exec/run-git.js';
import { listTree } from '../git/tree/list-tree.js';

/** Only the first directory present counts, the way only the first CODEOWNERS does. */
export const ISSUE_TEMPLATE_DIRECTORIES = [
  '.ghost/ISSUE_TEMPLATE',
  '.github/ISSUE_TEMPLATE',
] as const;

export type IssueTemplate = {
  file: string;
  name: string;
  about: string;
  title: string;
  labels: string[];
  assignees: string[];
  body: string;
};

export type ContactLink = { name: string; url: string; about: string };

export type IssueTemplateChooser = {
  directory: string | null;
  templates: IssueTemplate[];
  blankIssuesEnabled: boolean;
  contactLinks: ContactLink[];
};

const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** A Markdown issue template, or null when its front matter is not YAML or names no template. */
export function parseIssueTemplate(
  file: string,
  text: string,
): IssueTemplate | null {
  const match = FRONT_MATTER.exec(text);
  if (!match) return null;
  const meta = parseYaml(match[1]);
  if (!meta || typeof meta.name !== 'string' || !meta.name.trim()) return null;
  return {
    file,
    name: meta.name.trim(),
    about: typeof meta.about === 'string' ? meta.about.trim() : '',
    title: typeof meta.title === 'string' ? meta.title : '',
    labels: nameList(meta.labels),
    assignees: nameList(meta.assignees).map((name) => name.replace(/^@/, '')),
    body: text.slice(match[0].length).replace(/^(?:\r?\n)+/, ''),
  };
}

/** `config.yml` as GitHub reads it; a file that does not parse leaves blank issues on and lists no links. */
export function parseIssueTemplateConfig(
  text: string,
): Pick<IssueTemplateChooser, 'blankIssuesEnabled' | 'contactLinks'> {
  const config = parseYaml(text);
  const links = Array.isArray(config?.contact_links)
    ? config.contact_links
    : [];
  return {
    blankIssuesEnabled: config?.blank_issues_enabled !== false,
    contactLinks: links.flatMap((link: unknown): ContactLink[] => {
      if (!isRecord(link)) return [];
      const { name, url, about } = link;
      // A link is rendered as an anchor, so anything but http(s) could run script in the page.
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        typeof url !== 'string' ||
        !URL.canParse(url) ||
        !['https:', 'http:'].includes(new URL(url).protocol)
      )
        return [];
      return [
        {
          name: name.trim(),
          url,
          about: typeof about === 'string' ? about.trim() : '',
        },
      ];
    }),
  };
}

/** The issue templates of a ref, sorted by file name as GitHub sorts them. */
export async function loadIssueTemplates({
  gitDir,
  ref,
}: {
  gitDir: string;
  ref: string;
}): Promise<IssueTemplateChooser> {
  const objects = await readObjects({
    gitDir,
    revisions: ISSUE_TEMPLATE_DIRECTORIES.map((path) => `${ref}:${path}`),
  });
  const index = ISSUE_TEMPLATE_DIRECTORIES.findIndex(
    (path) => objects.get(`${ref}:${path}`)?.type === 'tree',
  );
  if (index === -1) {
    return {
      directory: null,
      templates: [],
      blankIssuesEnabled: true,
      contactLinks: [],
    };
  }

  const directory = ISSUE_TEMPLATE_DIRECTORIES[index];
  const tree = objects.get(`${ref}:${directory}`)!.oid;
  const files = (await listTree({ gitDir, ref: tree, prefix: '' })).filter(
    (entry) =>
      entry.type === 'blob' &&
      entry.size !== null &&
      entry.size <= MAX_BLOB_BYTES,
  );
  const texts = await Promise.all(
    files.map(async (entry) => ({
      name: entry.name,
      text: await readText(gitDir, entry.oid),
    })),
  );

  const config = texts.find(
    (file) => file.name === 'config.yml' || file.name === 'config.yaml',
  );
  return {
    directory,
    templates: texts
      .flatMap(({ name, text }) =>
        /\.md$/i.test(name) && text !== null
          ? (parseIssueTemplate(name, text) ?? [])
          : [],
      )
      .sort((a, b) => a.file.localeCompare(b.file)),
    ...(config?.text
      ? parseIssueTemplateConfig(config.text)
      : { blankIssuesEnabled: true, contactLinks: [] }),
  };
}

async function readText(gitDir: string, oid: string) {
  const content = await runGitBuffer({
    args: ['cat-file', 'blob', oid],
    gitDir,
  });
  return isTextBlob(content) ? content.toString('utf8') : null;
}

function parseYaml(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = parse(text);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A YAML list of names, or one comma-separated string of them. */
function nameList(value: unknown): string[] {
  const names = typeof value === 'string' ? value.split(',') : value;
  if (!Array.isArray(names)) return [];
  return [
    ...new Set(
      names.flatMap((name) =>
        typeof name === 'string' && name.trim() ? [name.trim()] : [],
      ),
    ),
  ];
}
