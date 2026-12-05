import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { UserLink, UserName } from "./user-link";

describe("UserLink", () => {
  test("shows a bot by its app's name, badged, linking to the app", () => {
    const html = renderToStaticMarkup(<UserLink username="sync-bot[bot]" />);

    expect(html).toContain('href="/apps/sync-bot"');
    expect(html).toContain("sync-bot");
    expect(html).toContain(">bot<");
    expect(html).not.toContain("[bot]");
  });

  test("shows a user plainly, linking to the profile", () => {
    const html = renderToStaticMarkup(<UserLink username="ada" />);

    expect(html).toContain('href="/ada"');
    expect(html).toContain("ada");
    expect(html).not.toContain(">bot<");
  });
});

describe("UserName", () => {
  test("shows a bot by its app's slug with a badge", () => {
    const html = renderToStaticMarkup(<UserName username="sync-bot[bot]" />);

    expect(html).toContain("sync-bot");
    expect(html).toContain(">bot<");
    expect(html).not.toContain("[bot]");
  });

  test("shows a user as written", () => {
    expect(renderToStaticMarkup(<UserName username="ada" />)).toBe("ada");
  });
});
