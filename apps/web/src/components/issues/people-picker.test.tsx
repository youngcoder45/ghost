import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { PeoplePicker } from "./people-picker";

describe("PeoplePicker", () => {
  test("shows a chosen bot by its app's slug with a badge", () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <PeoplePicker
          username="ada"
          repo="engine"
          value={["sync-bot[bot]", "grace"]}
          onChange={() => {}}
        />
      </QueryClientProvider>,
    );

    expect(html).toContain("sync-bot");
    expect(html).toContain(">bot<");
    expect(html).not.toContain("[bot]");
    expect(html).toContain("grace");
  });
});
