import { runGit } from '../exec/run-git.js';

/** Consecutive lines of the file that one commit last changed. */
export interface BlameRange {
  sha: string;
  /** First line of the range, 1-based. */
  start: number;
  count: number;
}

export interface BlameCommit {
  sha: string;
  subject: string;
  authorName: string;
  authorEmail: string;
  /** Author timestamp, ISO 8601. */
  authoredAt: string;
  /** The commit's parent and the file's path there, where blaming continues past this change. Null for a commit that added the file. */
  previous: { sha: string; path: string } | null;
}

export interface Blame {
  /** In file order, covering every line once. */
  ranges: BlameRange[];
  /** One entry per commit a range names. */
  commits: BlameCommit[];
}

// "<sha> <line in the commit> <line in the file>", then " <lines in the group>" on a group's first line
const HEADER = /^([0-9a-f]{40,64}) \d+ (\d+)(?: \d+)?$/;
const FIELD = /^(author|author-mail|author-time|summary) (.*)$/;
const PREVIOUS = /^previous ([0-9a-f]{40,64}) (.*)$/;

/** Who last changed each line of `path` as of `commit`, a resolved sha: blame mistakes a path for the revision under `--end-of-options`. */
export async function blameFile({
  gitDir,
  commit,
  path,
}: {
  gitDir: string;
  commit: string;
  path: string;
}): Promise<Blame> {
  return parseBlamePorcelain(
    await runGit({
      args: ['blame', '--porcelain', commit, '--', path],
      gitDir,
    }),
  );
}

/** `git blame --porcelain` output, read into ranges in file order and each commit once. */
export function parseBlamePorcelain(raw: string): Blame {
  const ranges: BlameRange[] = [];
  const commits = new Map<string, BlameCommit>();
  let current: BlameCommit | undefined;

  for (const line of raw.split('\n')) {
    // a line of the file itself, which could read as anything else
    if (line.startsWith('\t')) continue;

    const header = HEADER.exec(line);
    if (header) {
      const [, sha, final] = header;
      const start = Number(final);
      const last = ranges.at(-1);
      if (last?.sha === sha && last.start + last.count === start) last.count++;
      else ranges.push({ sha, start, count: 1 });

      // porcelain describes a commit only the first time it names it
      current = commits.has(sha)
        ? undefined
        : {
            sha,
            subject: '',
            authorName: '',
            authorEmail: '',
            authoredAt: '',
            previous: null,
          };
      if (current) commits.set(sha, current);
      continue;
    }

    const previous = PREVIOUS.exec(line);
    if (current && previous) {
      const [, sha, quoted] = previous;
      current.previous = {
        sha,
        path: quoted.startsWith('"') ? unquote(quoted) : quoted,
      };
      continue;
    }

    const field = FIELD.exec(line);
    if (!current || !field) continue;
    const [, key, value] = field;
    if (key === 'author') current.authorName = value;
    else if (key === 'author-mail')
      current.authorEmail = value.replace(/^<|>$/g, '');
    else if (key === 'author-time')
      current.authoredAt = new Date(Number(value) * 1000).toISOString();
    else if (key === 'summary') current.subject = value;
  }

  return { ranges, commits: [...commits.values()] };
}

const ESCAPES: Record<string, number> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  '"': 34,
  '\\': 92,
};

/** Reads a path git quoted as a C string, whose octal escapes are bytes of the UTF-8 name. */
function unquote(quoted: string) {
  const bytes: number[] = [];
  const body = Buffer.from(quoted.slice(1, -1));
  for (let index = 0; index < body.length; index++) {
    if (body[index] !== 92) {
      bytes.push(body[index]);
      continue;
    }
    const octal = /^[0-7]{3}/.exec(
      body.toString('latin1', index + 1, index + 4),
    );
    if (octal) {
      bytes.push(Number.parseInt(octal[0], 8));
      index += 3;
    } else
      bytes.push(ESCAPES[String.fromCharCode(body[++index])] ?? body[index]);
  }
  return Buffer.from(bytes).toString('utf8');
}
