/** Each commit's age on GitHub's blame scale: 1 for the newest, 10 for the oldest, the rest by author date between. Commits all of one instant read as newest. */
export function blameAges(commits: { sha: string; authoredAt: string }[]) {
  const authored = commits.map(
    ({ sha, authoredAt }) => [sha, Date.parse(authoredAt)] as const,
  );
  const times = authored.map(([, time]) => time);
  const newest = Math.max(...times);
  const span = newest - Math.min(...times) || 1;
  return new Map(
    authored.map(([sha, time]) => [
      sha,
      1 + Math.round(((newest - time) / span) * 9),
    ]),
  );
}
