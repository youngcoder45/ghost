import { runGit } from './run-git.js';

/** The type of each object, in order: `commit`, `tree`, `blob`, `tag`, or `missing` for an object the repository does not hold. */
export async function objectTypes({
  gitDir,
  oids,
  env,
}: {
  gitDir: string;
  oids: string[];
  env?: Record<string, string>;
}) {
  const output = await runGit({
    args: ['cat-file', '--batch-check=%(objecttype)'],
    gitDir,
    env,
    input: Buffer.from(`${oids.join('\n')}\n`),
  });
  // a missing object is echoed back as "<oid> missing"
  return output
    .trim()
    .split('\n')
    .map((line) => line.split(' ').at(-1) ?? '');
}

export interface GitObjectRef {
  oid: string;
  type: 'commit' | 'tree' | 'blob' | 'tag';
}

const RESOLVED = /^([0-9a-f]{40,64}) (commit|tree|blob|tag)$/;

/** What each revision expression names, in one git process, keyed by the expression; one that names nothing, or more than one thing, is left out. Expressions travel on stdin, where none can pass for a flag, so a newline in one would split it and it is left out too. */
export async function readObjects({
  gitDir,
  revisions,
}: {
  gitDir: string;
  revisions: string[];
}): Promise<Map<string, GitObjectRef>> {
  const asked = revisions.filter((revision) => !revision.includes('\n'));
  if (asked.length === 0) return new Map();
  const output = await runGit({
    args: ['cat-file', '--batch-check=%(objectname) %(objecttype)'],
    gitDir,
    input: Buffer.from(`${asked.join('\n')}\n`),
  });
  // one line per revision, in order; "<revision> missing" or "<revision> ambiguous" when it names no single object
  return new Map(
    output
      .split('\n')
      .slice(0, asked.length)
      .flatMap((line, index) => {
        const [, oid, type] = RESOLVED.exec(line) ?? [];
        return oid
          ? [[asked[index], { oid, type: type as GitObjectRef['type'] }]]
          : [];
      }),
  );
}
