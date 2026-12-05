import { describe, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { marketplaceHref } from "./marketplace-href";

const navigation = await import("next/navigation");
mock.module("next/navigation", () => ({
  ...navigation,
  useRouter: () => ({ push() {}, replace() {} }),
}));

const { Marketplace } = await import("./marketplace");

const app = {
  slug: "lint-bot",
  name: "Lint Bot",
  logoUrl: "",
  shortDescription: "Lints every push",
  categories: ["code-quality" as const],
  owner: { login: "acme", type: "organization" as const },
};

const render = (props: Partial<Parameters<typeof Marketplace>[0]> = {}) =>
  renderToStaticMarkup(
    <Marketplace
      apps={[app]}
      query=""
      category={undefined}
      cursor={undefined}
      nextCursor={null}
      {...props}
    />,
  );

describe("Marketplace", () => {
  test("renders a row per app linking to its page", () => {
    const html = render();
    expect(html).toContain('href="/apps/lint-bot"');
    expect(html).toContain("Lint Bot");
    expect(html).toContain("acme");
    expect(html).toContain("Lints every push");
  });

  test("says so when nothing matches", () => {
    expect(render({ apps: [] })).toContain("No apps found");
  });

  test("marks only the selected category as current in the sidebar", () => {
    const html = render({ category: "code-review" });
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*>Code review</);
  });

  test("marks All apps current when no category is selected", () => {
    expect(render()).toMatch(/aria-current="page"[^>]*>All apps</);
  });

  test("names the chosen category on the phone filter button", () => {
    expect(render()).toMatch(/>Filter<\/button>/);
    expect(render({ category: "security" })).toMatch(/>Security<\/button>/);
  });

  test("keeps the search when switching category", () => {
    expect(render({ query: "lint" })).toContain(
      'href="/apps?q=lint&amp;category=deployment"',
    );
  });
});

describe("marketplaceHref", () => {
  test("drops empty parts", () => {
    expect(marketplaceHref("")).toBe("/apps");
    expect(marketplaceHref("", "chat")).toBe("/apps?category=chat");
    expect(marketplaceHref("bot")).toBe("/apps?q=bot");
  });
});
