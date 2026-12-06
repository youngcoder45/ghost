import { describe, expect, test } from "bun:test";
import { withMarker } from "../format.ts";
import { fakeGit } from "../lib/fake-git.ts";
import { writes } from "../lib/fake-rest.ts";
import { ghostNodeId, testContext } from "../lib/test-context.ts";
import { RestError } from "../rest.ts";
import {
  deleteReviewComment,
  syncReview,
  syncReviewComment,
  syncThreadResolution,
} from "./reviews.ts";

const reviewUuid = "11111111-1111-4111-8111-111111111111";
const commentUuid = "22222222-2222-4222-8222-222222222222";
const bot = { login: "coderabbitai[bot]" };
const lineComment = {
  id: 501,
  path: "src/a.ts",
  line: 3,
  side: "RIGHT",
  start_line: null,
  start_side: null,
  body: "nit",
  user: bot,
  commit_id: "h1",
  pull_request_review_id: 77,
};

async function linkedPull(ctx: ReturnType<typeof testContext>) {
  await ctx.store.saveLink({
    syncId: ctx.sync.id,
    kind: "pull",
    ghostId: "3",
    ghostRestId: null,
    githubId: "8",
  });
}

describe("syncReview", () => {
  test("an approval from GitHub lands on Ghost as a comment-only review stating the verdict, with its line comments", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": {
          id: 77,
          state: "APPROVED",
          body: "LGTM",
          user: bot,
          commit_id: "h1",
        },
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [lineComment],
      },
      ghost: {
        "POST /repos/acme/app/pulls/3/reviews": {
          id: 900,
          node_id: ghostNodeId("PRR", reviewUuid),
        },
        "GET /repos/acme/app/pulls/3/reviews/900/comments": [
          {
            id: 601,
            node_id: ghostNodeId("PRRC", commentUuid),
            path: "src/a.ts",
            line: 3,
          },
        ],
      },
    });
    await linkedPull(ctx);
    await syncReview(ctx, "github", 8, "77");
    const post = writes(ctx.ghost)[0];
    expect(post?.path).toBe("/repos/acme/app/pulls/3/reviews");
    expect(post?.body).toEqual({
      event: "COMMENT",
      commit_id: "h1",
      body: withMarker(
        "Approved on GitHub by @coderabbitai[bot]\n\nLGTM",
        "github",
        "coderabbitai[bot]",
      ),
      comments: [
        {
          path: "src/a.ts",
          line: 3,
          side: "RIGHT",
          body: withMarker("nit", "github", "coderabbitai[bot]"),
        },
      ],
    });
    expect(
      await ctx.store.findLink(ctx.sync.id, "review", "github", "77"),
    ).toMatchObject({ ghostId: reviewUuid, ghostRestId: "900" });
    expect(
      await ctx.store.findLink(ctx.sync.id, "review_comment", "github", "501"),
    ).toMatchObject({ ghostId: commentUuid, ghostRestId: "601" });
  });

  test("a multi-line comment keeps its range", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": {
          id: 77,
          state: "COMMENTED",
          body: "",
          user: bot,
          commit_id: "h1",
        },
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [
          { ...lineComment, start_line: 1, start_side: "RIGHT" },
        ],
      },
      ghost: {
        "POST /repos/acme/app/pulls/3/reviews": {
          id: 900,
          node_id: ghostNodeId("PRR", reviewUuid),
        },
        "GET /repos/acme/app/pulls/3/reviews/900/comments": [],
      },
    });
    await linkedPull(ctx);
    await syncReview(ctx, "github", 8, "77");
    const body = writes(ctx.ghost)[0]?.body as {
      body: string;
      comments: unknown[];
    };
    expect(body.body).toBe(
      withMarker(
        "Commented on GitHub by @coderabbitai[bot]",
        "github",
        "coderabbitai[bot]",
      ),
    );
    expect(body.comments[0]).toMatchObject({
      start_line: 1,
      start_side: "RIGHT",
      line: 3,
    });
  });

  test("a Ghost review found from its webhook UUID goes to GitHub, never as an approval or a block", async () => {
    const ctx = testContext({
      ghost: {
        "GET /repos/acme/app/pulls/3/reviews": [
          {
            id: 900,
            node_id: ghostNodeId("PRR", reviewUuid),
            state: "CHANGES_REQUESTED",
            body: "fix",
            user: { login: "bob" },
            commit_id: "h1",
          },
        ],
        "GET /repos/acme/app/pulls/3/reviews/900/comments": [],
      },
      github: {
        "POST /repos/acme-gh/app/pulls/8/reviews": { id: 77 },
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [],
      },
    });
    await linkedPull(ctx);
    await syncReview(ctx, "ghost", 3, reviewUuid);
    expect(writes(ctx.github)[0]?.body).toMatchObject({
      event: "COMMENT",
      body: withMarker(
        "Changes requested on Ghost by @bob\n\nfix",
        "ghost",
        "bob",
      ),
    });
    expect(
      await ctx.store.findLink(ctx.sync.id, "review", "ghost", reviewUuid),
    ).toMatchObject({ githubId: "77", ghostRestId: "900" });
  });

  test("an already linked review is not posted twice", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": {
          id: 77,
          state: "APPROVED",
          body: "",
          user: bot,
          commit_id: "h1",
        },
      },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review",
      ghostId: reviewUuid,
      ghostRestId: "900",
      githubId: "77",
    });
    await syncReview(ctx, "github", 8, "77");
    expect(writes(ctx.ghost)).toEqual([]);
  });

  test("a review by our bot is left alone", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": {
          id: 77,
          state: "COMMENTED",
          body: "x",
          user: { login: "ghost-sync[bot]" },
          commit_id: "h1",
        },
      },
    });
    await linkedPull(ctx);
    await syncReview(ctx, "github", 8, "77");
    expect(writes(ctx.ghost)).toEqual([]);
  });

  test("an unlinked pull request is synced first", async () => {
    const pull = {
      number: 8,
      title: "T",
      body: "",
      state: "open",
      draft: false,
      merged: false,
      user: { login: "alice" },
      labels: [],
      head: { ref: "feat", sha: "h1", repo: { id: 4242 } },
      base: { ref: "main", sha: "m1", repo: { id: 4242 } },
    };
    const ctx = testContext({
      git: fakeGit({
        github: { "refs/heads/feat": "h1", "refs/heads/main": "m1" },
        ghost: { "refs/heads/main": "m1" },
      }),
      github: {
        "GET /repos/acme-gh/app/pulls/8": pull,
        "GET /repos/acme-gh/app/pulls/8/reviews/77": {
          id: 77,
          state: "COMMENTED",
          body: "hm",
          user: bot,
          commit_id: "h1",
        },
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [],
      },
      ghost: {
        "POST /repos/acme/app/pulls": { number: 3 },
        "POST /repos/acme/app/issues/3/comments": {},
        "POST /repos/acme/app/pulls/3/reviews": {
          id: 900,
          node_id: ghostNodeId("PRR", reviewUuid),
        },
        "GET /repos/acme/app/pulls/3/reviews/900/comments": [],
      },
    });
    await ctx.store.setBase(ctx.sync.id, "refs/heads/main", "m1");
    await syncReview(ctx, "github", 8, "77");
    expect(writes(ctx.ghost).map((c) => c.path)).toEqual([
      "/repos/acme/app/pulls",
      "/repos/acme/app/issues/3/comments",
      "/repos/acme/app/pulls/3/reviews",
    ]);
  });
});

describe("syncReviewComment", () => {
  test("a reply lands in the matching thread", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/comments/502": {
          ...lineComment,
          id: 502,
          in_reply_to_id: 501,
          body: "why?",
          user: { login: "alice" },
        },
      },
      ghost: {
        "POST /repos/acme/app/pulls/3/comments": {
          id: 602,
          node_id: ghostNodeId("PRRC", "reply-uuid"),
        },
      },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
    await syncReviewComment(ctx, "github", 8, "502");
    expect(writes(ctx.ghost)).toEqual([
      {
        method: "POST",
        path: "/repos/acme/app/pulls/3/comments",
        body: { body: withMarker("why?", "github", "alice"), in_reply_to: 601 },
      },
    ]);
    expect(
      await ctx.store.findLink(ctx.sync.id, "review_comment", "github", "502"),
    ).toMatchObject({ ghostId: "reply-uuid", ghostRestId: "602" });
  });

  test("a lone line comment keeps its place in the diff", async () => {
    const ctx = testContext({
      github: { "GET /repos/acme-gh/app/pulls/comments/501": lineComment },
      ghost: {
        "POST /repos/acme/app/pulls/3/comments": {
          id: 601,
          node_id: ghostNodeId("PRRC", commentUuid),
        },
      },
    });
    await linkedPull(ctx);
    await syncReviewComment(ctx, "github", 8, "501");
    expect(writes(ctx.ghost)[0]?.body).toMatchObject({
      commit_id: "h1",
      path: "src/a.ts",
      line: 3,
      side: "RIGHT",
      body: withMarker("nit", "github", "coderabbitai[bot]"),
    });
  });

  test("a Ghost line comment is found from its webhook UUID", async () => {
    const ctx = testContext({
      ghost: {
        "GET /repos/acme/app/pulls/3/comments": [
          {
            ...lineComment,
            id: 601,
            node_id: ghostNodeId("PRRC", commentUuid),
            user: { login: "bob" },
          },
        ],
      },
      github: { "POST /repos/acme-gh/app/pulls/8/comments": { id: 501 } },
    });
    await linkedPull(ctx);
    await syncReviewComment(ctx, "ghost", 3, commentUuid);
    expect(writes(ctx.github)[0]?.body).toMatchObject({
      path: "src/a.ts",
      line: 3,
      body: withMarker("nit", "ghost", "bob"),
    });
    expect(
      await ctx.store.findLink(
        ctx.sync.id,
        "review_comment",
        "ghost",
        commentUuid,
      ),
    ).toMatchObject({ githubId: "501", ghostRestId: "601" });
  });

  test("linked: an edit updates the copy", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/comments/501": {
          ...lineComment,
          body: "nit, edited",
        },
      },
      ghost: {
        "GET /repos/acme/app/pulls/comments/601": {
          ...lineComment,
          id: 601,
          body: withMarker(
            lineComment.body ?? "",
            "github",
            "coderabbitai[bot]",
          ),
        },
        "PATCH /repos/acme/app/pulls/comments/601": {},
      },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
      synced: { body: lineComment.body },
    });
    await syncReviewComment(ctx, "github", 8, "501");
    expect(writes(ctx.ghost)).toEqual([
      {
        method: "PATCH",
        path: "/repos/acme/app/pulls/comments/601",
        body: {
          body: withMarker("nit, edited", "github", "coderabbitai[bot]"),
        },
      },
    ]);
    expect(ctx.store.activity.map((a) => a.summary)).toEqual([
      `Edited the copy of coderabbitai[bot]'s comment on ${lineComment.path} in GitHub #8`,
    ]);
  });

  test("linked: a copy that is gone is logged and skipped", async () => {
    const ctx = testContext({
      github: { "GET /repos/acme-gh/app/pulls/comments/501": lineComment },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
    await syncReviewComment(ctx, "github", 8, "501");
    expect(ctx.store.activity).toEqual([
      expect.objectContaining({
        direction: "ghost",
        kind: "review_comment",
        error: expect.stringContaining("404"),
      }),
    ]);
  });

  test("linked: an unchanged comment is not written", async () => {
    const ctx = testContext({
      github: { "GET /repos/acme-gh/app/pulls/comments/501": lineComment },
      ghost: {
        "GET /repos/acme/app/pulls/comments/601": {
          ...lineComment,
          id: 601,
          body: withMarker(
            lineComment.body ?? "",
            "github",
            "coderabbitai[bot]",
          ),
        },
      },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
    await syncReviewComment(ctx, "github", 8, "501");
    expect(writes(ctx.ghost)).toEqual([]);
  });

  test("a line no longer in the diff is skipped and logged", async () => {
    const ctx = testContext({
      github: { "GET /repos/acme-gh/app/pulls/comments/501": lineComment },
      ghost: {
        "POST /repos/acme/app/pulls/3/comments": () => {
          throw new RestError(422, {
            message: "line must be part of the diff",
          });
        },
      },
    });
    await linkedPull(ctx);
    await syncReviewComment(ctx, "github", 8, "501");
    expect(ctx.store.activity).toEqual([
      expect.objectContaining({
        error: expect.stringContaining("part of the diff"),
      }),
    ]);
  });
});

describe("deleteReviewComment", () => {
  test("deletes the copy and unlinks", async () => {
    const ctx = testContext({
      ghost: { "DELETE /repos/acme/app/pulls/comments/601": undefined },
    });
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
    await deleteReviewComment(ctx, "github", "501");
    expect(writes(ctx.ghost)).toEqual([
      { method: "DELETE", path: "/repos/acme/app/pulls/comments/601" },
    ]);
    expect(
      await ctx.store.findLink(ctx.sync.id, "review_comment", "github", "501"),
    ).toBeNull();
  });

  test("unlinked: nothing", async () => {
    const ctx = testContext();
    await deleteReviewComment(ctx, "ghost", commentUuid);
    expect(ctx.github.calls).toEqual([]);
  });
});

describe("review edge cases", () => {
  const review = (overrides: Record<string, unknown> = {}) => ({
    id: 77,
    state: "COMMENTED",
    body: "",
    user: bot,
    commit_id: "h1",
    ...overrides,
  });

  test("a comment on a line the copy lacks: the verdict lands, that comment is skipped and logged", async () => {
    let posts = 0;
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": review({
          state: "APPROVED",
        }),
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [lineComment],
        "GET /repos/acme-gh/app/pulls/comments/501": lineComment,
      },
      ghost: {
        "POST /repos/acme/app/pulls/3/reviews": (body: unknown) => {
          posts++;
          if ((body as { comments: unknown[] }).comments.length > 0)
            throw new RestError(422, {
              message: "line must be part of the diff",
            });
          return { id: 900, node_id: ghostNodeId("PRR", reviewUuid) };
        },
        "POST /repos/acme/app/pulls/3/comments": () => {
          throw new RestError(422, {
            message: "line must be part of the diff",
          });
        },
      },
    });
    await linkedPull(ctx);
    await syncReview(ctx, "github", 8, "77");
    expect(posts).toBe(2);
    expect(
      await ctx.store.findLink(ctx.sync.id, "review", "github", "77"),
    ).toMatchObject({ ghostRestId: "900" });
    expect(ctx.store.activity).toEqual([
      expect.objectContaining({
        kind: "review",
        direction: "ghost",
        error: null,
      }),
      expect.objectContaining({
        kind: "review_comment",
        error: expect.stringContaining("part of the diff"),
      }),
    ]);
  });

  test("a line comment copied on its own before its review arrives is not copied again", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": review({
          body: "see inline",
        }),
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [lineComment],
      },
      ghost: {
        "POST /repos/acme/app/pulls/3/reviews": {
          id: 900,
          node_id: ghostNodeId("PRR", reviewUuid),
        },
      },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
    await syncReview(ctx, "github", 8, "77");
    expect(
      (writes(ctx.ghost)[0]?.body as { comments: unknown[] }).comments,
    ).toEqual([]);
  });

  test("GitHub's empty review around a lone comment adds nothing once the comment is copied", async () => {
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": review(),
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [lineComment],
      },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
    await syncReview(ctx, "github", 8, "77");
    expect(writes(ctx.ghost)).toEqual([]);
  });

  test("a review whose answer was lost is found instead of posted twice", async () => {
    const body = withMarker(
      "Approved on GitHub by @coderabbitai[bot]",
      "github",
      "coderabbitai[bot]",
    );
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/8/reviews/77": review({
          state: "APPROVED",
        }),
        "GET /repos/acme-gh/app/pulls/8/reviews/77/comments": [],
      },
      ghost: {
        "POST /repos/acme/app/pulls/3/reviews": () => {
          throw new RestError(502, { message: "Bad Gateway" });
        },
        "GET /repos/acme/app/pulls/3/reviews": [
          {
            id: 900,
            node_id: ghostNodeId("PRR", reviewUuid),
            body,
            user: { login: "ghost-sync[bot]" },
          },
        ],
      },
    });
    await linkedPull(ctx);
    await syncReview(ctx, "github", 8, "77");
    expect(
      await ctx.store.findLink(ctx.sync.id, "review", "github", "77"),
    ).toMatchObject({ ghostId: reviewUuid });
  });

  test("a reply on Ghost finds its thread through the pull request's comments", async () => {
    const root = {
      ...lineComment,
      id: 601,
      node_id: ghostNodeId("PRRC", commentUuid),
      user: { login: "bob" },
    };
    const reply = {
      ...lineComment,
      id: 602,
      node_id: ghostNodeId("PRRC", "reply-uuid"),
      in_reply_to_id: 601,
      body: "done",
      user: { login: "bob" },
    };
    const ctx = testContext({
      ghost: { "GET /repos/acme/app/pulls/3/comments": [root, reply] },
      github: { "POST /repos/acme-gh/app/pulls/8/comments": { id: 503 } },
    });
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
    await syncReviewComment(ctx, "ghost", 3, "reply-uuid");
    expect(writes(ctx.github)).toEqual([
      {
        method: "POST",
        path: "/repos/acme-gh/app/pulls/8/comments",
        body: { body: withMarker("done", "ghost", "bob"), in_reply_to: 501 },
      },
    ]);
  });

  test("a reply whose thread was never copied copies the thread first", async () => {
    let posted = 0;
    const ctx = testContext({
      github: {
        "GET /repos/acme-gh/app/pulls/comments/502": {
          ...lineComment,
          id: 502,
          in_reply_to_id: 501,
          body: "why?",
          user: { login: "alice" },
        },
        "GET /repos/acme-gh/app/pulls/comments/501": lineComment,
      },
      ghost: {
        "POST /repos/acme/app/pulls/3/comments": () => ({
          id: 601 + posted,
          node_id: ghostNodeId("PRRC", `uuid-${posted++}`),
        }),
      },
    });
    await linkedPull(ctx);
    await syncReviewComment(ctx, "github", 8, "502");
    expect(
      writes(ctx.ghost).map(
        (c) => (c.body as { in_reply_to?: number }).in_reply_to,
      ),
    ).toEqual([undefined, 601]);
  });
});

describe("syncThreadResolution", () => {
  const otherUuid = "33333333-3333-4333-8333-333333333333";
  const page = (nodes: unknown[], endCursor: string | null = null) => ({
    repository: {
      pullRequest: {
        reviewThreads: {
          pageInfo: { hasNextPage: endCursor !== null, endCursor },
          nodes,
        },
      },
    },
  });
  const ghostThread = (id: string, uuid: string, isResolved = false) => ({
    id,
    isResolved,
    comments: { nodes: [{ id: ghostNodeId("PRRC", uuid) }] },
  });
  const githubThread = (
    id: string,
    databaseId: number,
    isResolved = false,
  ) => ({ id, isResolved, comments: { nodes: [{ databaseId }] } });

  async function linked(ctx: ReturnType<typeof testContext>) {
    await linkedPull(ctx);
    await ctx.store.saveLink({
      syncId: ctx.sync.id,
      kind: "review_comment",
      ghostId: commentUuid,
      ghostRestId: "601",
      githubId: "501",
    });
  }

  test("a conversation resolved on GitHub resolves the Ghost thread that starts with its copy", async () => {
    const ctx = testContext({
      github: {
        "GRAPHQL reviewThreads": page([githubThread("T_original", 501, true)]),
      },
      ghost: {
        "GRAPHQL reviewThreads": page([
          ghostThread("PRRT_other", otherUuid),
          ghostThread("PRRT_copy", commentUuid),
        ]),
        "GRAPHQL resolveReviewThread": {
          resolveReviewThread: { thread: { isResolved: true } },
        },
      },
    });
    await linked(ctx);
    await syncThreadResolution(ctx, "github", 8, "501", true);
    expect(
      ctx.ghost.calls.find((call) => call.path === "reviewThreads")?.body,
    ).toEqual({ owner: "acme", name: "app", number: 3, after: null });
    expect(ctx.ghost.calls.at(-1)).toEqual({
      method: "GRAPHQL",
      path: "resolveReviewThread",
      body: { threadId: "PRRT_copy" },
    });
    expect(ctx.store.activity.map((a) => a.summary)).toEqual([
      "Resolved the copy of a conversation on GitHub #8",
    ]);
  });

  test("a conversation reopened on Ghost reopens its GitHub copy, found on a later page", async () => {
    const ctx = testContext({
      ghost: {
        "GRAPHQL reviewThreads": page([
          ghostThread("PRRT_original", commentUuid, false),
        ]),
      },
      github: {
        "GRAPHQL reviewThreads": (variables: { after: string | null }) =>
          variables.after === null
            ? page([githubThread("T_other", 999, true)], "c1")
            : page([githubThread("T_copy", 501, true)]),
        "GRAPHQL unresolveReviewThread": {
          unresolveReviewThread: { thread: { isResolved: false } },
        },
      },
    });
    await linked(ctx);
    await syncThreadResolution(ctx, "ghost", 3, commentUuid, false);
    expect(ctx.github.calls.map((call) => call.body)).toEqual([
      { owner: "acme-gh", name: "app", number: 8, after: null },
      { owner: "acme-gh", name: "app", number: 8, after: "c1" },
      { threadId: "T_copy" },
    ]);
    expect(ctx.store.activity.map((a) => a.summary)).toEqual([
      "Reopened the copy of a conversation on Ghost #3",
    ]);
  });

  test("a copy already in that state is left alone, so the copy's own event does not echo", async () => {
    const ctx = testContext({
      github: {
        "GRAPHQL reviewThreads": page([githubThread("T_original", 501, true)]),
      },
      ghost: {
        "GRAPHQL reviewThreads": page([
          ghostThread("PRRT_copy", commentUuid, true),
        ]),
      },
    });
    await linked(ctx);
    await syncThreadResolution(ctx, "github", 8, "501", true);
    expect(ctx.ghost.calls.map((call) => call.path)).toEqual(["reviewThreads"]);
    expect(ctx.store.activity).toEqual([]);
  });

  test("an event the thread has since moved past is not applied, so it cannot undo the newer change", async () => {
    // resolved on Ghost, then reopened on GitHub and that reopen already copied, before this resolve ran
    const ctx = testContext({
      ghost: {
        "GRAPHQL reviewThreads": page([
          ghostThread("PRRT_original", commentUuid, false),
        ]),
      },
      github: {
        "GRAPHQL reviewThreads": page([githubThread("T_copy", 501, false)]),
      },
    });
    await linked(ctx);
    await syncThreadResolution(ctx, "ghost", 3, commentUuid, true);
    expect(ctx.github.calls).toEqual([]);
    expect(ctx.store.activity).toEqual([]);
  });

  test("a thread whose copy is gone is logged, not failed", async () => {
    const ctx = testContext({
      github: {
        "GRAPHQL reviewThreads": page([githubThread("T_original", 501, true)]),
      },
      ghost: {
        "GRAPHQL reviewThreads": page([ghostThread("PRRT_other", otherUuid)]),
      },
    });
    await linked(ctx);
    await syncThreadResolution(ctx, "github", 8, "501", true);
    expect(ctx.store.activity).toEqual([
      expect.objectContaining({
        direction: "ghost",
        kind: "review_thread",
        error: expect.stringContaining("404"),
      }),
    ]);
  });

  test("a thread whose first comment was never copied and cannot be has nothing to resolve", async () => {
    const ctx = testContext();
    await linkedPull(ctx);
    await syncThreadResolution(ctx, "github", 8, "501", true);
    expect(ctx.ghost.calls.filter((call) => call.method === "GRAPHQL")).toEqual(
      [],
    );
  });
});
