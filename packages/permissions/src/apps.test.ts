import { describe, expect, test } from "bun:test";

import {
  APP_CATEGORIES,
  appSlug,
  botAppSlug,
  ORGANIZATION_SLUG_PATTERN,
} from "./apps";

describe("appSlug", () => {
  test("lowercases a name and joins its words with hyphens", () => {
    expect(appSlug("My CI Bot")).toBe("my-ci-bot");
  });

  test("collapses every run of other characters into one hyphen and trims the ends", () => {
    expect(appSlug("  Lint!!  bot  ")).toBe("lint-bot");
  });

  test("transliterates accented letters, as team slugs do", () => {
    expect(appSlug("Ünïcode")).toBe("unicode");
  });

  test("leaves nothing of a name without letters or digits", () => {
    expect(appSlug("!!!")).toBe("");
  });
});

describe("ORGANIZATION_SLUG_PATTERN", () => {
  test("organization slugs allow letters, digits, _ . -", () => {
    for (const ok of ["acme", "Acme_1", "a.b-c"])
      expect(ORGANIZATION_SLUG_PATTERN.test(ok)).toBe(true);
    for (const bad of ["ci[bot]", "a b", "a/b", ""])
      expect(ORGANIZATION_SLUG_PATTERN.test(bad)).toBe(false);
  });
});

describe("botAppSlug", () => {
  test("reads the app slug off a bot login", () => {
    expect(botAppSlug("sync-bot[bot]")).toBe("sync-bot");
    expect(botAppSlug("ada")).toBeNull();
    expect(botAppSlug("[bot]")).toBeNull();
  });
});

describe("APP_CATEGORIES", () => {
  test("holds the thirteen marketplace categories in order", () => {
    expect([...APP_CATEGORIES]).toEqual([
      "api-management",
      "chat",
      "code-quality",
      "code-review",
      "continuous-integration",
      "dependency-management",
      "deployment",
      "monitoring",
      "project-management",
      "publishing",
      "security",
      "testing",
      "utilities",
    ]);
  });
});
