import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { Marketplace } from "./marketplace";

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
    <Marketplace apps={[app]} query="" category={undefined} {...props} />,
  );

describe("Marketplace", () => {
  test("renders a card per app linking to its page", () => {
    const html = render();
    expect(html).toContain('href="/apps/lint-bot"');
    expect(html).toContain("Lint Bot");
    expect(html).toContain("acme");
    expect(html).toContain("Lints every push");
  });

  test("says so when nothing matches", () => {
    expect(render({ apps: [] })).toContain("No apps found");
  });

  test("marks only the selected category chip as current", () => {
    const html = render({ category: "code-review" });
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-current="page"[^>]*>Code review</);
    expect(html).not.toContain("aria-pressed");
  });

  test("marks All current when no category is selected", () => {
    expect(render()).toMatch(/aria-current="page"[^>]*>All</);
  });
});
