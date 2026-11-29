import { GitCommitHorizontal } from "lucide-react";

import { CommitList } from "@/components/repositories/commit-list";
import { CursorPagination } from "@/components/cursor-pagination";
import {
  createServerClient,
  notFoundIfHidden,
  resolveRevisionPath,
} from "@/lib/api/server";
import { revisionHref } from "@/lib/revision";

const PAGE_SIZE = 20;

export default async function RepositoryCommitsPage({
  params,
  searchParams,
}: PageProps<"/[username]/[repo]/commits/[...ref]">) {
  const { username, repo, ref } = await params;
  const { cursor } = await searchParams;
  const pageCursor = typeof cursor === "string" ? cursor : undefined;

  // a branch like `feat/x` arrives as more than one segment, and whatever follows the branch is the path whose history this is
  const [{ revision, path }, client] = await Promise.all([
    resolveRevisionPath(username, repo, ref[0], ref.slice(1)),
    createServerClient(),
  ]);

  const commits = await client.GET(
    "/api/repositories/{username}/{slug}/commits",
    {
      params: {
        path: { username, slug: repo },
        query: {
          ref: revision,
          path: path || undefined,
          limit: PAGE_SIZE,
          cursor: pageCursor,
        },
      },
    },
  );

  notFoundIfHidden(commits.response);
  if (!commits.data) {
    throw new Error(`Failed to list commits of ${username}/${repo}`);
  }

  const { from, to, total, nextCursor } = commits.data;
  const base = path
    ? revisionHref(`/${username}/${repo}`, "commits", revision, path)
    : `/${username}/${repo}/commits/${encodeURIComponent(revision)}`;

  return (
    <>
      <div className="overflow-hidden rounded-lg border">
        <div className="flex items-center gap-2 border-b bg-muted/40 px-4 py-2.5 text-sm">
          <GitCommitHorizontal className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-medium">
            {path ? (
              <>
                History of <code className="font-mono">{path}</code> on{" "}
                {revision}
              </>
            ) : (
              `Commits on ${revision}`
            )}
          </span>
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
            {total === 0 ? "No commits" : `${from}–${to} of ${total}`}
          </span>
        </div>

        <CommitList
          commits={commits.data.commits}
          repository={{ username, repo }}
          commitHref={`/${username}/${repo}/commit`}
          empty={
            path
              ? `No commit on ${revision} touches ${path}.`
              : `Nothing has been pushed to ${revision} yet.`
          }
        />
      </div>

      <CursorPagination
        pathname={base}
        cursor={pageCursor}
        nextCursor={nextCursor}
      />
    </>
  );
}
