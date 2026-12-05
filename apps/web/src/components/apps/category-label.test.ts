import { describe, expect, test } from "bun:test";

import { categoryLabel } from "./category-label";

describe("categoryLabel", () => {
  test("capitalises the first word", () => {
    expect(categoryLabel("code-review")).toBe("Code review");
  });

  test("keeps the API acronym upper case", () => {
    expect(categoryLabel("api-management")).toBe("API management");
  });
});
