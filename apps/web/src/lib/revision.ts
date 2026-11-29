/** Splits the segments after `/tree/`, `/blob/`, `/blame/`, `/raw/` or `/commits/` into a revision and a path: a branch or tag may hold slashes, so the longest name they start with wins, else the first segment. */
export function splitRevision(segments: string[], names: string[]) {
  const full = segments.join("/");
  const [name] = names
    .filter((name) => full === name || full.startsWith(`${name}/`))
    .sort((a, b) => b.length - a.length);
  const revision = name ?? segments[0] ?? "";
  return { revision, path: full.slice(revision.length + 1) };
}

/** Link to a directory (`tree`), a file (`blob`), its `blame` or the `commits` touching a path, at a revision. The revision is one encoded segment, so a branch with slashes cannot read as part of the path. */
export function revisionHref(
  base: string,
  view: "tree" | "blob" | "blame" | "commits",
  revision: string,
  path: string,
) {
  return `${base}/${view}/${encodeURIComponent(revision)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
