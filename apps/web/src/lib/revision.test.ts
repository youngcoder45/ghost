import { describe, expect, it } from "bun:test";

import { revisionHref, splitRevision } from "./revision";

describe("splitRevision", () => {
  const branches = ["agent/dev-utilities", "agent", "main", "feat/a"];

  it("takes the longest branch the segments start with", () => {
    expect(splitRevision(["agent", "dev-utilities"], branches)).toEqual({
      revision: "agent/dev-utilities",
      path: "",
    });
    expect(
      splitRevision(["agent", "dev-utilities", "src", "a.ts"], branches),
    ).toEqual({ revision: "agent/dev-utilities", path: "src/a.ts" });
    expect(splitRevision(["agent", "src"], branches)).toEqual({
      revision: "agent",
      path: "src",
    });
  });

  it("reads a revision that already holds its slash, as an encoded link carries it", () => {
    expect(splitRevision(["feat/a", "README.md"], branches)).toEqual({
      revision: "feat/a",
      path: "README.md",
    });
  });

  it("falls back to the first segment for a tag or a sha", () => {
    expect(splitRevision(["v1.0.0", "src"], branches)).toEqual({
      revision: "v1.0.0",
      path: "src",
    });
    expect(splitRevision(["feat", "b"], branches)).toEqual({
      revision: "feat",
      path: "b",
    });
  });

  it("reads a tag with a slash as one revision, ahead of a shorter branch", () => {
    expect(
      splitRevision(
        ["release", "v1", "src"],
        [...branches, "release", "release/v1"],
      ),
    ).toEqual({ revision: "release/v1", path: "src" });
  });

  it("keeps an encoded revision whole, though a longer name starts with it and the path", () => {
    const names = ["feat/a", "feat/a/src"];
    expect(splitRevision(["feat/a", "src", "x.ts"], names)).toEqual({
      revision: "feat/a",
      path: "src/x.ts",
    });
    expect(splitRevision(["feat", "a", "src", "x.ts"], names)).toEqual({
      revision: "feat/a/src",
      path: "x.ts",
    });
  });

  it("names nothing when there are no segments", () => {
    expect(splitRevision([], branches)).toEqual({ revision: "", path: "" });
  });
});

describe("revisionHref", () => {
  it("keeps a branch with a slash in one segment, so the commits and blame pages split it back out", () => {
    const branches = ["feat/a"];
    for (const view of ["blame", "commits"] as const) {
      const href = revisionHref("/o/r", view, "feat/a", "src/a b.ts");
      expect(href).toBe(`/o/r/${view}/feat%2Fa/src/a%20b.ts`);
      const segments = href.split("/").slice(4).map(decodeURIComponent);
      expect(splitRevision(segments, branches)).toEqual({
        revision: "feat/a",
        path: "src/a b.ts",
      });
    }
  });
});
