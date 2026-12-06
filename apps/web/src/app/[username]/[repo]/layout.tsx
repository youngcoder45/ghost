import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { LatestRelease, LatestReleaseSkeleton } from "./latest-release";
import { RepositoryAbout } from "./repository-about";
import {
  RepositoryContributors,
  RepositoryContributorsSkeleton,
} from "./repository-contributors";
import { RepositoryFrame } from "./repository-frame";
import { RepositoryLanguagesSkeleton } from "./repository-languages";
import {
  createServerClient,
  getServerSession,
  notFoundIfHidden,
} from "@/lib/api/server";
import { canonicalPath, PATH_HEADER } from "@/lib/canonical-path";

import { FILE_TREE_COLLAPSED_COOKIE } from "./file-tree-cookie";
import { ImportBanner } from "./import-banner";
import { RepositoryLanguagesSection } from "./repository-languages-section";

export async function generateMetadata({
  params,
}: LayoutProps<"/[username]/[repo]">): Promise<Metadata> {
  const { username, repo } = await params;
  const client = await createServerClient();
  const { data } = await client.GET("/api/repositories/{username}/{slug}", {
    params: { path: { username, slug: repo } },
  });

  const title = `${username}/${data?.slug ?? repo}`;
  const description = data?.description ?? `${title} on Ghost`;

  return {
    title,
    description,
    openGraph: { title, description, url: `/${username}/${repo}` },
  };
}

export default async function RepositoryLayout({
  params,
  children,
}: LayoutProps<"/[username]/[repo]">) {
  const { username, repo } = await params;

  const [session, client, cookieStore] = await Promise.all([
    getServerSession(),
    createServerClient(),
    cookies(),
  ]);

  const repository = await client.GET("/api/repositories/{username}/{slug}", {
    params: { path: { username, slug: repo } },
  });

  notFoundIfHidden(repository.response);
  if (repository.error || !repository.data) {
    throw new Error(`Failed to load ${username}/${repo}`);
  }
  // An old name after a rename or transfer, or the name in another case, leads to the same page under the canonical name.
  if (repository.data.owner !== username || repository.data.slug !== repo) {
    redirect(
      canonicalPath((await headers()).get(PATH_HEADER), [
        repository.data.owner,
        repository.data.slug,
      ]),
    );
  }

  // Only the branches hold up the frame: the header needs them to read the revision out of the path. Everything else streams in behind its own boundary, so the file listing never waits on a count. The import status, one row, comes alongside them so its banner never pushes the page down.
  const [branches, importStatus] = await Promise.all([
    client.GET("/api/repositories/{username}/{slug}/branches", {
      params: { path: { username, slug: repo } },
    }),
    client.GET("/api/repositories/{username}/{repo}/import", {
      params: { path: { username, repo } },
    }),
  ]);
  // Most repositories were never imported; a finished import leaves nothing to show either.
  const runningImport =
    importStatus.data && importStatus.data.status !== "succeeded"
      ? importStatus.data
      : null;
  const openPullRequestCount = client
    .GET("/api/repositories/{username}/{repo}/pulls", {
      params: { path: { username, repo }, query: { state: "open", limit: 1 } },
    })
    .then(({ data }) => data?.total);
  const openIssueCount = client
    .GET("/api/repositories/{username}/{repo}/issues", {
      params: { path: { username, repo }, query: { state: "open", limit: 1 } },
    })
    .then(({ data }) => data?.openCount);
  const watchLevel = session
    ? client
        .GET("/api/repositories/{username}/{repo}/subscription", {
          params: { path: { username, repo } },
        })
        .then(({ data }) => data?.level ?? null)
    : Promise.resolve(null);

  return (
    <RepositoryFrame
      viewer={session?.user.username ?? ""}
      viewerRole={repository.data.viewerRole}
      username={username}
      slug={repository.data.slug}
      name={repository.data.name}
      description={repository.data.description}
      visibility={repository.data.visibility}
      defaultBranch={branches.data?.defaultBranch ?? null}
      branches={branches.data?.branches}
      starCount={repository.data.starCount}
      viewerHasStarred={repository.data.viewerHasStarred}
      watchLevel={watchLevel}
      forkCount={repository.data.forkCount}
      openPullRequestCount={openPullRequestCount}
      openIssueCount={openIssueCount}
      parent={repository.data.parent}
      fileTreeCollapsed={
        cookieStore.get(FILE_TREE_COLLAPSED_COOKIE)?.value === "1"
      }
      sidebar={
        <>
          <RepositoryAbout
            username={username}
            slug={repository.data.slug}
            description={repository.data.description}
            starCount={repository.data.starCount}
            forkCount={repository.data.forkCount}
          />

          <Suspense fallback={<LatestReleaseSkeleton />}>
            <LatestRelease username={username} repo={repository.data.slug} />
          </Suspense>

          <Suspense fallback={<RepositoryContributorsSkeleton />}>
            <RepositoryContributors username={username} repo={repo} />
          </Suspense>

          {/* Its own fetch: a first-ever language count of a big repository must not hold up the file listing. */}
          <Suspense fallback={<RepositoryLanguagesSkeleton />}>
            <RepositoryLanguagesSection username={username} repo={repo} />
          </Suspense>
        </>
      }
    >
      {runningImport && (
        <ImportBanner
          username={username}
          repo={repository.data.slug}
          viewerRole={repository.data.viewerRole}
          initial={runningImport}
        />
      )}
      {children}
    </RepositoryFrame>
  );
}
