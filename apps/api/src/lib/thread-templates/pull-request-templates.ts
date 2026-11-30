import {
  isTextBlob,
  MAX_BLOB_BYTES,
  readBlob,
  readTextBlob,
} from '../git/blob/read-blob.js';
import { readObjects } from '../git/exec/object-types.js';
import { listTree } from '../git/tree/list-tree.js';

/** Where pull request templates may live, in GitHub's order of places; only the first present of each kind counts. */
const PLACES = ['.ghost/', '.github/', '', 'docs/'] as const;
const SPELLINGS = ['PULL_REQUEST_TEMPLATE', 'pull_request_template'] as const;

export const PULL_REQUEST_TEMPLATE_PATHS = PLACES.flatMap((place) =>
  SPELLINGS.map((name) => `${place}${name}.md`),
);
export const PULL_REQUEST_TEMPLATE_DIRECTORIES = PLACES.flatMap((place) =>
  SPELLINGS.map((name) => `${place}${name}`),
);

export type PullRequestTemplate = {
  filename: string;
  path: string;
  body: string;
};

/** The default template, from the first of {@link PULL_REQUEST_TEMPLATE_PATHS} that is a file, and the Markdown files of the first template directory, sorted by name. A first file that is binary or too large to render means no default, not the next in line. */
export async function loadPullRequestTemplates({
  gitDir,
  ref,
}: {
  gitDir: string;
  ref: string;
}): Promise<{
  defaultTemplate: PullRequestTemplate | null;
  templates: PullRequestTemplate[];
}> {
  const objects = await readObjects({
    gitDir,
    revisions: [
      ...PULL_REQUEST_TEMPLATE_PATHS,
      ...PULL_REQUEST_TEMPLATE_DIRECTORIES,
    ].map((path) => `${ref}:${path}`),
  });
  const file = PULL_REQUEST_TEMPLATE_PATHS.find(
    (path) => objects.get(`${ref}:${path}`)?.type === 'blob',
  );
  const directory = PULL_REQUEST_TEMPLATE_DIRECTORIES.find(
    (path) => objects.get(`${ref}:${path}`)?.type === 'tree',
  );

  const [defaultTemplate, templates] = await Promise.all([
    file
      ? readBlob({ gitDir, ref, path: file }).then((blob) => {
          const content = blob?.content ?? null;
          return isTextBlob(content)
            ? {
                filename: file.slice(file.lastIndexOf('/') + 1),
                path: file,
                body: content.toString('utf8'),
              }
            : null;
        })
      : null,
    directory
      ? listTree({
          gitDir,
          ref: objects.get(`${ref}:${directory}`)!.oid,
          prefix: '',
        }).then((entries) =>
          Promise.all(
            entries
              .filter(
                (entry) =>
                  entry.type === 'blob' &&
                  /\.md$/i.test(entry.name) &&
                  entry.size !== null &&
                  entry.size <= MAX_BLOB_BYTES,
              )
              .map(async (entry) => ({
                filename: entry.name,
                path: `${directory}/${entry.name}`,
                body: await readTextBlob({ gitDir, oid: entry.oid }),
              })),
          ),
        )
      : [],
  ]);

  return {
    defaultTemplate,
    templates: templates
      .flatMap((template) =>
        template.body === null ? [] : [{ ...template, body: template.body }],
      )
      .sort((a, b) => a.filename.localeCompare(b.filename)),
  };
}
