import { TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { FileCommitBar } from "@/components/repositories/file-commit-bar";
import {
  FileHistoryLink,
  FileViewNav,
} from "@/components/repositories/file-view-nav";
import { Alert, AlertTitle } from "@/components/ui/alert";
import {
  createServerClient,
  notFoundIfHidden,
  resolveRevisionPath,
} from "@/lib/api/server";
import { highlightLines } from "@/lib/highlight";
import { revisionHref } from "@/lib/revision";
import { cn, MARKDOWN_FILE } from "@/lib/utils";

import { BlameAgeLegend, BlameGutter, HEAT } from "./blame-gutter";

const MAX_ROW_SPAN = 65_534;

export async function generateMetadata({
  params,
}: PageProps<"/[username]/[repo]/blame/[ref]/[[...path]]">): Promise<Metadata> {
  const { username, repo, ref, path } = await params;
  const { revision, path: filePath } = await resolveRevisionPath(
    username,
    repo,
    ref,
    path,
  );
  return { title: `Blame · ${username}/${repo} · ${filePath} at ${revision}` };
}

export default async function RepositoryBlamePage({
  params,
}: PageProps<"/[username]/[repo]/blame/[ref]/[[...path]]">) {
  const { username, repo, ref, path } = await params;
  const { revision, path: filePath } = await resolveRevisionPath(
    username,
    repo,
    ref,
    path,
  );
  if (!filePath) notFound();

  const base = `/${username}/${repo}`;
  const filename = filePath.split("/").at(-1) ?? "";
  const client = await createServerClient();

  const blame = await client.GET("/api/repositories/{username}/{slug}/blame", {
    params: {
      path: { username, slug: repo },
      query: { ref: revision, path: filePath },
    },
  });
  notFoundIfHidden(blame.response);

  // read at the commit the blame was taken at, so a push landing in between cannot shift the lines under their ranges
  const blob = await client.GET("/api/repositories/{username}/{slug}/blob", {
    params: {
      path: { username, slug: repo },
      query: { ref: blame.data?.commit ?? revision, path: filePath },
    },
  });
  const commitBar = blob.data?.commit && (
    <FileCommitBar commit={blob.data.commit} base={base} />
  );

  const toolbar = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm">
      <FileViewNav
        base={base}
        revision={revision}
        path={filePath}
        view="blame"
        markdown={MARKDOWN_FILE.test(filename)}
      />
      <FileHistoryLink base={base} revision={revision} path={filePath} />
      <BlameAgeLegend />
    </div>
  );

  if (blame.response.status === 422) {
    return (
      <div className="overflow-hidden rounded-lg border">
        {commitBar}
        {toolbar}
        <Alert className="rounded-none border-0">
          <TriangleAlert />
          <AlertTitle>
            {filename} is binary, stored with Git LFS, or too large to blame.{" "}
            <Link
              href={revisionHref(base, "blob", revision, filePath)}
              className="text-primary hover:underline"
            >
              View the file
            </Link>
          </AlertTitle>
        </Alert>
      </div>
    );
  }
  if (!blame.data) throw new Error(`Failed to blame ${filePath}`);

  const content = blob.data?.content;
  if (content == null) throw new Error(`Failed to read ${filePath}`);

  // a file of one blank line is "\n": trimmed to "", it still highlights as one line
  const lines =
    content === ""
      ? []
      : await highlightLines(content.replace(/\n$/, ""), filename);
  const commits = new Map(
    blame.data.commits.map((commit) => [commit.sha, commit]),
  );
  const times = blame.data.commits.map(({ authoredAt }) =>
    Date.parse(authoredAt),
  );
  const oldest = Math.min(...times);
  // one commit, or several at the same instant, all read as newest
  const span = Math.max(...times) - oldest || 1;
  // HTML caps rowspan at 65,534, so a longer run is split into gutter cells of at most that many rows
  const rangeAt = new Map(
    blame.data.ranges.flatMap(({ sha, start, count }) =>
      Array.from({ length: Math.ceil(count / MAX_ROW_SPAN) }, (_, k) => {
        const from = start + k * MAX_ROW_SPAN;
        return [
          from,
          {
            sha,
            start: from,
            count: Math.min(MAX_ROW_SPAN, count - k * MAX_ROW_SPAN),
          },
        ] as const;
      }),
    ),
  );

  return (
    <div className="overflow-hidden rounded-lg border">
      {commitBar}
      {toolbar}
      {lines.length === 0 && (
        <p className="py-16 text-center text-sm text-muted-foreground">
          This file is empty.
        </p>
      )}
      <div className="overflow-x-auto" data-shiki>
        <table className="w-full border-collapse font-mono text-sm">
          <tbody>
            {lines.map((line, i) => {
              const range = rangeAt.get(i + 1);
              const commit = range && commits.get(range.sha);
              return (
                <tr
                  key={i}
                  id={`L${i + 1}`}
                  className={cn(
                    "scroll-mt-20 leading-5 hover:bg-muted/40",
                    range && i > 0 && "border-t border-border",
                  )}
                >
                  {range && commit && (
                    <BlameGutter
                      commit={commit}
                      count={range.count}
                      heat={Math.round(
                        ((Date.parse(commit.authoredAt) - oldest) / span) *
                          (HEAT.length - 1),
                      )}
                      base={base}
                    />
                  )}
                  <td className="w-px select-none border-r py-0.5 pr-3 pl-4 text-right align-top text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                    <a href={`#L${i + 1}`} className="hover:text-foreground">
                      {i + 1}
                    </a>
                  </td>
                  <td className="py-0.5 pl-4 whitespace-pre">
                    {line.map((token, j) => (
                      <span key={j} style={token.htmlStyle}>
                        {token.content}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
