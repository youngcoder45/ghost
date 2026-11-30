import { describe, expect, it } from "bun:test";

import { isIssueTemplatePath } from "./thread-templates";

describe("isIssueTemplatePath", () => {
  it("names a file directly in an issue template directory", () => {
    expect(isIssueTemplatePath(".github/ISSUE_TEMPLATE/bug.yml")).toBe(true);
    expect(isIssueTemplatePath(".ghost/ISSUE_TEMPLATE/config.yml")).toBe(true);
  });

  it("leaves out nested files and other directories", () => {
    expect(isIssueTemplatePath(".github/ISSUE_TEMPLATE/nested/bug.yml")).toBe(
      false,
    );
    expect(isIssueTemplatePath("docs/ISSUE_TEMPLATE/bug.yml")).toBe(false);
    expect(isIssueTemplatePath(".github/ISSUE_TEMPLATE")).toBe(false);
  });
});
