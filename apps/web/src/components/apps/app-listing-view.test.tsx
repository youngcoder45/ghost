import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import type { components } from "@/lib/api/v1";

import { AppListingView } from "./app-listing-view";

const app = {
  name: "Lint Bot",
  homepageUrl: "https://lint.example",
  permissions: { contents: "read" as const },
  events: ["push", "issues"],
};

const listing: components["schemas"]["PublicAppListingDTO"] = {
  shortDescription: "Lints every push",
  longDescription: "# Why\n\nIt **lints**.",
  privacyPolicyUrl: "https://lint.example/privacy",
  supportUrl: "mailto:help@lint.example",
  termsUrl: "https://lint.example/terms",
  categories: ["code-quality", "code-review"],
  screenshots: [
    { id: "1", url: "https://cdn.example/one.png" },
    { id: "2", url: "https://cdn.example/two.png" },
  ],
};

const render = (override: Partial<typeof listing> = {}) =>
  renderToStaticMarkup(
    <AppListingView app={app} listing={{ ...listing, ...override }} />,
  );

describe("AppListingView", () => {
  test("renders the long description as Markdown", () => {
    const html = render();
    expect(html).toContain("<h1>Why</h1>");
    expect(html).toContain("<strong>lints</strong>");
  });

  test("renders a screenshot per image, in order", () => {
    const html = render();
    expect(html).toContain('alt="Lint Bot screenshot 1"');
    expect(html.indexOf("one.png")).toBeLessThan(html.indexOf("two.png"));
    expect(html.match(/<img /g)).toHaveLength(2);
  });

  test("links privacy, support and terms, keeping mailto as given", () => {
    const html = render();
    expect(html).toContain('href="https://lint.example/privacy"');
    expect(html).toContain('href="https://lint.example/terms"');
    expect(html).toContain('href="mailto:help@lint.example"');
    expect(html).toContain(">help@lint.example<");
    expect(html).toContain('rel="noreferrer"');
  });

  test("shows an https support link by its host", () => {
    const html = render({ supportUrl: "https://help.lint.example/contact" });
    expect(html).toContain(">help.lint.example<");
  });

  test("has no terms link without terms", () => {
    const html = render({ termsUrl: null });
    expect(html).not.toContain("Terms of service");
  });

  test("omits the screenshots and categories an app has none of", () => {
    const html = render({ screenshots: [], categories: [] });
    expect(html).not.toContain("<img");
    expect(html).not.toContain("Categories");
  });

  test("lists the subscribed events, and none when there are none", () => {
    expect(render()).toContain("push, issues");
    const quiet = renderToStaticMarkup(
      <AppListingView app={{ ...app, events: [] }} listing={listing} />,
    );
    expect(quiet).not.toContain("Events");
  });

  test("lists the categories and the permissions", () => {
    const html = render();
    expect(html).toContain("Code quality");
    expect(html).toContain("Code review");
    expect(html).toContain("Read");
  });
});
