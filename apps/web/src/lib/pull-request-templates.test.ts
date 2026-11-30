import { describe, expect, it } from "bun:test";

import type { PullRequestTemplate } from "@/types/pull-request";
import { initialPullRequestBody } from "./pull-request-templates";

const defaultTemplate: PullRequestTemplate = {
  filename: "PULL_REQUEST_TEMPLATE.md",
  path: ".github/PULL_REQUEST_TEMPLATE.md",
  body: "default",
};
const fix: PullRequestTemplate = {
  filename: "fix.md",
  path: ".github/PULL_REQUEST_TEMPLATE/fix.md",
  body: "fix",
};
const both = { defaultTemplate, templates: [fix] };

describe("initialPullRequestBody", () => {
  it("starts from the default template", () => {
    expect(
      initialPullRequestBody(both, { template: null, body: null }),
    ).toEqual({ template: defaultTemplate, body: "default" });
  });

  it("starts from the directory template the link names", () => {
    expect(
      initialPullRequestBody(both, { template: "fix.md", body: null }),
    ).toEqual({ template: fix, body: "fix" });
  });

  it("falls back to the default for a name no template has", () => {
    expect(
      initialPullRequestBody(both, { template: "nope.md", body: null }),
    ).toEqual({ template: defaultTemplate, body: "default" });
  });

  it("takes the link's body over any template", () => {
    expect(
      initialPullRequestBody(both, { template: "fix.md", body: "mine" }),
    ).toEqual({ template: null, body: "mine" });
  });

  it("starts empty with no templates", () => {
    expect(
      initialPullRequestBody(
        { defaultTemplate: null, templates: [] },
        { template: null, body: null },
      ),
    ).toEqual({ template: null, body: "" });
  });

  it("starts empty when the directory has templates but there is no default", () => {
    expect(
      initialPullRequestBody(
        { defaultTemplate: null, templates: [fix] },
        { template: null, body: null },
      ),
    ).toEqual({ template: null, body: "" });
  });
});
