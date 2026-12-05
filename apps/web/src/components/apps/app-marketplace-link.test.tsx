import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { AppMarketplaceLink } from "./app-marketplace-link";

describe("AppMarketplaceLink", () => {
  test("links a listed app to its public page", () => {
    const html = renderToStaticMarkup(
      <AppMarketplaceLink slug="lint-bot" listed />,
    );
    expect(html).toContain('href="/apps/lint-bot"');
    expect(html).toContain("View in marketplace");
  });

  test("links an unlisted app to the marketplace", () => {
    const html = renderToStaticMarkup(
      <AppMarketplaceLink slug="lint-bot" listed={false} />,
    );
    expect(html).toContain('href="/apps"');
    expect(html).toContain("Browse the marketplace");
  });
});
