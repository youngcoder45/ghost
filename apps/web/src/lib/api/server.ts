import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import createFetchClient, { type Middleware } from "openapi-fetch";

import { authClient } from "@/lib/auth-client";
import { administers } from "@ghost/permissions";
import { apiErrorMessage, unwrap } from "@/lib/api/client";
import { INTERNAL_API_URL, WEB_API_SECRET } from "@/lib/env";
import { splitRevision } from "@/lib/revision";
import { codeownersBatches } from "@/lib/codeowners";

import type { paths } from "@/lib/api/v1";

/** What the API needs from the browser's request: its cookies, and the client address the proxy set (x-real-ip on Railway, x-forwarded-for behind Caddy), which the API rate-limits by; and the secret that puts the request on the web app's own budget. */
export async function forwardedHeaders(): Promise<Record<string, string>> {
  const incoming = await headers();
  const forwarded: Record<string, string> = {};
  for (const name of ["cookie", "x-forwarded-for", "x-real-ip"]) {
    const value = incoming.get(name);
    if (value) forwarded[name] = value;
  }
  if (WEB_API_SECRET) forwarded["x-ghost-web-secret"] = WEB_API_SECRET;
  return forwarded;
}

/** 404s when the API says the resource is absent, or that it is not public and nobody is signed in: a page must not tell an anonymous visitor which private repositories exist. */
export function notFoundIfHidden(response: Response) {
  if (response.status === 404 || response.status === 401) notFound();
}

/** Failures to open a connection, so the API never saw the request and sending it again is safe. */
const CONNECT_ERRORS = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);
const ATTEMPTS = 20;

/** `fetch` that retries when the API cannot be reached. On Railway's serverless mode the API sleeps with the web app, and the first request after a wake times out connecting while it boots (#70). */
export async function fetchApi(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      // A Request's body can be read once, so each attempt sends a copy.
      return await fetch(
        input instanceof Request ? input.clone() : input,
        init,
      );
    } catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code;
      if (attempt === ATTEMPTS || !code || !CONNECT_ERRORS.has(code))
        throw error;
      await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
    }
  }
}

/** Typed API client for server components. `credentials: "include"` is a browser concept, so the incoming request's cookies are forwarded explicitly. */
export async function createServerClient() {
  const client = createFetchClient<paths>({
    baseUrl: INTERNAL_API_URL,
    headers: await forwardedHeaders(),
    fetch: fetchApi,
  });
  client.use(logFailures);
  return client;
}

/** Answers a page handles itself, so logging them would bury the failures. */
const EXPECTED_STATUSES = new Set([401, 403, 404]);

/** Pages throw their own short message, and Next.js hides it behind a digest in production, so the API's own answer is logged here, once for every caller. */
const logFailures: Middleware = {
  async onResponse({ request, response }) {
    if (response.ok || EXPECTED_STATUSES.has(response.status)) return;
    const text = await response.clone().text();
    let message = text;
    try {
      message = JSON.parse(text).message ?? text;
    } catch {}
    const { pathname, search } = new URL(request.url);
    console.error(
      `API ${request.method} ${pathname}${search} answered ${response.status}: ${String(message).slice(0, 500)}`,
    );
  },
  onError({ request, error }) {
    const { pathname, search } = new URL(request.url);
    const cause = (error as { cause?: { code?: string } }).cause?.code;
    console.error(
      `API ${request.method} ${pathname}${search} failed: ${errorText(error)}${cause ? ` (${cause})` : ""}`,
    );
  },
};

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

type ServerClient = Awaited<ReturnType<typeof createServerClient>>;

/** Calls the API as the viewer from a server action and returns its data, throwing the API's error message for next-safe-action to report. */
export async function callApi<T>(
  request: (client: ServerClient) => Promise<{ data?: T; error?: unknown }>,
): Promise<T> {
  return unwrap(request(await createServerClient()));
}

/** The signed-in session, read over INTERNAL_API_URL: in Docker the public API origin can be this container's own localhost. Fetched once per render, however many layouts and pages ask. */
export const getServerSession = cache(
  async (): Promise<typeof authClient.$Infer.Session | null> => {
    const forwarded = await forwardedHeaders();
    if (!forwarded.cookie) return null;

    const res = await fetchApi(`${INTERNAL_API_URL}/api/auth/get-session`, {
      headers: forwarded,
      cache: "no-store",
    });
    return res.ok ? res.json() : null;
  },
);

/** The signed-in viewer's username, sending anyone signed out to sign in and back to `path` with its `query`. */
export async function requireViewer(path: string, query?: URLSearchParams) {
  const username = (await getServerSession())?.user.username;
  if (!username) {
    const back = query?.size ? `${path}?${query}` : path;
    redirect(`/auth/sign-in?redirectTo=${encodeURIComponent(back)}`);
  }
  return username;
}

/** The viewer's role on a repository, fetched once per render however many components ask. */
export const getViewerRole = cache(async (username: string, slug: string) => {
  const client = await createServerClient();
  const { data } = await client.GET("/api/repositories/{username}/{slug}", {
    params: { path: { username, slug } },
  });
  return data?.viewerRole ?? null;
});

/** The organizations the viewer belongs to, fetched once per render however many components ask. */
const getViewerOrganizations = cache(async () => {
  const client = await createServerClient();
  const { data } = await client.GET("/api/organizations");
  return data?.organizations ?? [];
});

/** Slugs of the organizations the viewer administers, where they may create, fork and transfer repositories to. */
export const getAdminOrganizations = cache(async () =>
  (await getViewerOrganizations())
    .filter((organization) => administers(organization.viewerRole))
    .map((organization) => organization.slug),
);

/** The viewer's role in an organization, or null outside it. */
export async function getOrganizationRole(slug: string) {
  return (
    (await getViewerOrganizations()).find(
      (organization) => organization.slug === slug,
    )?.viewerRole ?? null
  );
}

/** Branch names of a repository, fetched once per render however many components ask. */
export const getBranchNames = cache(async (username: string, slug: string) => {
  const client = await createServerClient();
  const { data } = await client.GET(
    "/api/repositories/{username}/{slug}/branches",
    { params: { path: { username, slug } } },
  );
  return data?.branches ?? [];
});

/** Every tag name; the API lists tags a page at a time. */
const getTagNames = cache(async (username: string, slug: string) => {
  const client = await createServerClient();
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const { data, error, response } = await client.GET(
      "/api/repositories/{username}/{slug}/tags",
      {
        params: { path: { username, slug }, query: { limit: 100, cursor } },
      },
    );
    // a repository hidden from the viewer lists nothing; the page's own request answers it with a 404
    if (response.status === 404 || response.status === 401) return [];
    // a partial list could let a branch claim a tag's segments, so a failed page fails the lookup
    if (!data)
      throw new Error(
        `Failed to list tags of ${username}/${slug}: ${apiErrorMessage(error)}`,
      );
    names.push(...data.tags.map(({ name }) => name));
    cursor = data.nextCursor ?? undefined;
  } while (cursor);
  return names;
});

/** Branch and tag names a revision in a URL may be; one segment is a revision on its own, so tags are only listed when there are more. */
export async function getRevisionNames(
  username: string,
  slug: string,
  segments: number,
) {
  const [branches, tags] = await Promise.all([
    getBranchNames(username, slug),
    segments > 1 ? getTagNames(username, slug) : [],
  ]);
  return [...branches, ...tags];
}

/** The revision and path a `[ref]/[[...path]]` page names, where a branch like `feat/x` or a tag like `release/v1` spans more than one segment. Pages get params still encoded; route handlers get them decoded and call `splitRevision` themselves. */
export async function resolveRevisionPath(
  username: string,
  slug: string,
  ref: string,
  path: string[] = [],
) {
  return splitRevision(
    [ref, ...path].map(decodeURIComponent),
    await getRevisionNames(username, slug, path.length + 1),
  );
}

/** Code owners of each path under the CODEOWNERS file in effect at `ref`. A path the API could not answer for reads as ownerless, so a page never fails over ownership. */
export async function getCodeOwners(
  username: string,
  slug: string,
  ref: string,
  paths: string[],
): Promise<Record<string, string[]>> {
  const client = await createServerClient();
  const answers = await Promise.all(
    codeownersBatches(paths).map((path) =>
      client.GET("/api/repositories/{username}/{slug}/codeowners/owners", {
        params: { path: { username, slug }, query: { ref, path } },
      }),
    ),
  );
  return Object.assign({}, ...answers.map(({ data }) => data?.owners));
}
