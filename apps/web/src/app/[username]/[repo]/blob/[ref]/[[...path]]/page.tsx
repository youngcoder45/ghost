import { Download, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OwnersBadge } from "@/components/codeowners/owners-badge";
import { CopyButton } from "@/components/copy-button";
import { Markdown } from "@/components/markdown";
import { FileCommitBar } from "@/components/repositories/file-commit-bar";
import {
  FileHistoryLink,
  FileViewNav,
} from "@/components/repositories/file-view-nav";
import { markdownUrlResolver } from "@/components/repositories/repository-readme";

import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  createServerClient,
  getCodeOwners,
  notFoundIfHidden,
  resolveRevisionPath,
} from "@/lib/api/server";
import { CODEOWNERS_PATHS } from "@/lib/codeowners";
import { isIssueTemplatePath } from "@/lib/thread-templates";
import { highlightLines } from "@/lib/highlight";
import { ogUrl } from "@/lib/og-url";
import { cn, formatBytes, MARKDOWN_FILE } from "@/lib/utils";

import { LineTarget } from "./line-target";
import { Preview } from "./preview";

export async function generateMetadata({
  params,
}: PageProps<"/[username]/[repo]/blob/[ref]/[[...path]]">): Promise<Metadata> {
  const { username, repo, ref, path } = await params;
  const { revision, path: filePath } = await resolveRevisionPath(
    username,
    repo,
    ref,
    path,
  );
  const title = `${username}/${repo} · ${filePath} at ${revision}`;
  const image = ogUrl({
    username,
    repo,
    ref: revision,
    path: filePath,
    kind: "blob",
  });

  return {
    title,
    openGraph: { title, images: [image] },
    twitter: { images: [image] },
  };
}

export default async function RepositoryBlobPage({
  params,
  searchParams,
}: PageProps<"/[username]/[repo]/blob/[ref]/[[...path]]">) {
  const { username, repo, ref, path } = await params;
  // `?plain=1` shows a Markdown file's source, as on GitHub.
  const { plain } = await searchParams;

  const { revision, path: filePath } = await resolveRevisionPath(
    username,
    repo,
    ref,
    path,
  );
  if (!filePath) notFound();
  const segments = filePath.split("/");

  const client = await createServerClient();

  const [blob, owners, codeowners, templates] = await Promise.all([
    client.GET("/api/repositories/{username}/{slug}/blob", {
      params: {
        path: { username, slug: repo },
        query: { ref: revision, path: filePath },
      },
    }),
    getCodeOwners(username, repo, revision, [filePath]),
    CODEOWNERS_PATHS.includes(filePath)
      ? client.GET("/api/repositories/{username}/{slug}/codeowners", {
          params: { path: { username, slug: repo }, query: { ref: revision } },
        })
      : null,
    isIssueTemplatePath(filePath)
      ? client.GET(
          "/api/repositories/{username}/{slug}/thread-templates/errors",
          {
            params: {
              path: { username, slug: repo },
              query: { ref: revision },
            },
          },
        )
      : null,
  ]);

  notFoundIfHidden(blob.response);
  if (!blob.data) throw new Error(`Failed to read ${filePath}`);

  const base = `/${username}/${repo}`;
  const filename = segments.at(-1) ?? "";
  const rawUrl = `${base}/raw/${encodeURIComponent(revision)}/${segments
    .map(encodeURIComponent)
    .join("/")}`;

  const { commit, size, encoding, content, lfs } = blob.data;

  const text =
    encoding === "utf-8" && content !== null
      ? content.replace(/\n$/, "")
      : null;

  // Only the file in effect is checked; another candidate is ignored whole. Template errors come for the whole directory, so this file's are picked out.
  const activeCodeowners = codeowners?.data?.path;
  const errors =
    activeCodeowners === filePath
      ? (codeowners?.data?.errors ?? [])
      : (templates?.data?.errors ?? []).filter(
          (error) => error.path === filePath,
        );
  const lineErrors = Map.groupBy(errors, ({ line }) => line);

  const markdown = text !== null && MARKDOWN_FILE.test(filename);
  const rendered = markdown && plain !== "1";

  // An empty file is text with nothing to highlight; `null` is reserved for what this page cannot render.
  const lines =
    text === null
      ? null
      : text === ""
        ? []
        : await highlightLines(text, filename);
  return (
    <div className="overflow-hidden rounded-lg border">
      {/* Two rows, so on a phone neither the last commit nor the file's own details is squeezed out by the other. */}
      {commit && <FileCommitBar commit={commit} base={base} />}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm">
        {/* a file the page cannot show as text has no lines to blame */}
        {text !== null && (
          <FileViewNav
            base={base}
            revision={revision}
            path={filePath}
            view={rendered ? "preview" : "code"}
            markdown={markdown}
          />
        )}
        <FileHistoryLink base={base} revision={revision} path={filePath} />
        <span className="text-xs text-muted-foreground">
          {lines ? `${lines.length} lines · ` : ""}
          {formatBytes(size)}
        </span>
        {lfs && (
          <Badge
            variant="outline"
            className="shrink-0"
            title={
              lfs === "missing"
                ? "This repository does not hold the file's Git LFS object, so its pointer is shown."
                : undefined
            }
          >
            {lfs === "stored"
              ? "Stored with Git LFS"
              : "Git LFS object missing"}
          </Badge>
        )}
        <div className="ml-auto flex items-center gap-3">
          <OwnersBadge logins={owners[filePath] ?? []} />
          {text !== null && <CopyButton text={text} label="Copy file" />}
          <a
            href={rawUrl}
            download={filename}
            aria-label="Download file"
            title="Download file"
            className="shrink-0 text-muted-foreground hover:text-primary"
          >
            <Download className="size-4" />
          </a>
        </div>
      </div>

      {errors.length > 0 && (
        <Alert variant="destructive" className="rounded-none border-0 border-b">
          <TriangleAlert />
          <AlertTitle>
            This {codeowners ? "CODEOWNERS file" : "template"} contains{" "}
            {errors.length} {errors.length === 1 ? "error" : "errors"}
          </AlertTitle>
        </Alert>
      )}
      {activeCodeowners && activeCodeowners !== filePath && (
        <Alert className="rounded-none border-0 border-b">
          <AlertTitle>Ignored: {activeCodeowners} takes precedence</AlertTitle>
        </Alert>
      )}
      <LineTarget />
      {rendered ? (
        <div className="px-4 py-4 md:px-6">
          <Markdown
            resolveUrl={markdownUrlResolver({
              owner: username,
              slug: repo,
              revision,
              file: filePath,
            })}
          >
            {text}
          </Markdown>
        </div>
      ) : lines ? (
        <div className="overflow-x-auto" data-shiki>
          <table className="w-full border-collapse font-mono text-sm">
            <tbody>
              {lines.map((line, i) => (
                <tr
                  key={i}
                  id={`L${i + 1}`}
                  title={lineErrors
                    .get(i + 1)
                    ?.map(({ message }) => message)
                    .join("\n")}
                  className="scroll-mt-20 hover:bg-muted/40"
                >
                  <td className="w-px select-none border-r py-0.5 pr-3 pl-4 text-right align-top text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                    {lineErrors.has(i + 1) && (
                      <TriangleAlert className="mr-1 inline size-3 text-destructive" />
                    )}
                    {/* a plain anchor, so the browser fires hashchange for the line it moves to */}
                    <a href={`#L${i + 1}`} className="hover:text-foreground">
                      {i + 1}
                    </a>
                  </td>
                  <td
                    className={cn(
                      "py-0.5 pl-4 whitespace-pre",
                      lineErrors.has(i + 1) &&
                        "underline decoration-destructive decoration-wavy",
                    )}
                  >
                    {line.map((t, j) => (
                      <span key={j} style={t.htmlStyle}>
                        {t.content}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Preview url={rawUrl} filename={filename} />
      )}
    </div>
  );
}
