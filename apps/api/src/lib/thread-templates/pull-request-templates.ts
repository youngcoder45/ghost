import { isTextBlob, readBlob } from '../git/blob/read-blob.js';
import { readObjects } from '../git/exec/object-types.js';

export const PULL_REQUEST_TEMPLATE_PATHS = [
  '.ghost/PULL_REQUEST_TEMPLATE.md',
  '.ghost/pull_request_template.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  '.github/pull_request_template.md',
  'PULL_REQUEST_TEMPLATE.md',
  'pull_request_template.md',
  'docs/PULL_REQUEST_TEMPLATE.md',
  'docs/pull_request_template.md',
] as const;

/** The first of {@link PULL_REQUEST_TEMPLATE_PATHS} that is a file at `ref`; one that is binary or too large to render means no template, not the next in line. */
export async function loadPullRequestTemplate({
  gitDir,
  ref,
}: {
  gitDir: string;
  ref: string;
}): Promise<{ path: string; body: string } | null> {
  const objects = await readObjects({
    gitDir,
    revisions: PULL_REQUEST_TEMPLATE_PATHS.map((path) => `${ref}:${path}`),
  });
  const path = PULL_REQUEST_TEMPLATE_PATHS.find(
    (candidate) => objects.get(`${ref}:${candidate}`)?.type === 'blob',
  );
  if (!path) return null;
  const blob = await readBlob({ gitDir, ref, path });
  const content = blob?.content ?? null;
  return isTextBlob(content) ? { path, body: content.toString('utf8') } : null;
}
