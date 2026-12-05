import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { PersonRow } from "./repository-collaborators";

describe("PersonRow", () => {
  test("shows a bot collaborator by its app's slug with a badge", () => {
    const html = renderToStaticMarkup(
      <PersonRow
        collaborator={{
          username: "sync-bot[bot]",
          name: "Sync",
          image: null,
          invitedAt: "2026-01-01T00:00:00.000Z",
          expiresAt: null,
          role: "write",
          status: "accepted",
        }}
      >
        {null}
      </PersonRow>,
    );

    expect(html).toContain("sync-bot");
    expect(html).toContain(">bot<");
    expect(html).not.toContain("[bot]");
  });
});
