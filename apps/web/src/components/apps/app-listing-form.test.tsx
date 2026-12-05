import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { components } from "@/lib/api/v1";

const navigation = await import("next/navigation");
mock.module("next/navigation", () => ({
  ...navigation,
  useRouter: () => ({ refresh() {} }),
}));

const { AppListingForm } = await import("./app-listing-form");

const listing: components["schemas"]["AppListingDTO"] = {
  shortDescription: "Lints every push",
  longDescription: null,
  privacyPolicyUrl: null,
  supportUrl: null,
  termsUrl: null,
  categories: [],
  screenshots: [],
  listedAt: null,
  missing: [],
};

const render = (override: Partial<typeof listing> = {}) =>
  renderToStaticMarkup(
    <AppListingForm slug="lint-bot" listing={{ ...listing, ...override }} />,
  );

const switchTag = (html: string) =>
  html.match(/<button[^>]*role="switch"[^>]*>/)![0];

describe("AppListingForm", () => {
  test("lists what is missing and disables the switch", () => {
    const html = render({ missing: ["logo", "privacyPolicyUrl"] });
    expect(html.match(/Missing/g)).toHaveLength(2);
    expect(html).toContain("Logo");
    expect(html).toContain("Privacy policy");
    expect(switchTag(html)).toContain(' disabled=""');
  });

  test("enables the switch once nothing is missing", () => {
    const html = render();
    expect(html).not.toContain("Missing");
    expect(switchTag(html)).not.toContain(' disabled=""');
  });

  test("lets a listed app be unlisted even while a field is missing", () => {
    const html = render({
      missing: ["logo"],
      listedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(switchTag(html)).not.toContain(' disabled=""');
    expect(switchTag(html)).toContain('aria-checked="true"');
  });

  test("counts the short description against its limit", () => {
    expect(render()).toContain("16/120");
  });
});
