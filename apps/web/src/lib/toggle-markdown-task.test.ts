import { describe, expect, it } from "bun:test";

import { toggleMarkdownTask } from "./toggle-markdown-task";

describe("toggleMarkdownTask", () => {
  it("checks or unchecks the task item starting at the offset", () => {
    const body = "Before\n- [ ] first\n- [x] second\nAfter";
    expect(toggleMarkdownTask(body, body.indexOf("- [ ] first"), true)).toBe(
      "Before\n- [x] first\n- [x] second\nAfter",
    );
    expect(toggleMarkdownTask(body, body.indexOf("- [x] second"), false)).toBe(
      "Before\n- [ ] first\n- [ ] second\nAfter",
    );
  });

  it("preserves the marker, its spacing and everything around it", () => {
    const body = "1. [X] first\n  +\t[ ] nested";
    expect(toggleMarkdownTask(body, body.indexOf("+"), true)).toBe(
      "1. [X] first\n  +\t[x] nested",
    );
    expect(toggleMarkdownTask(body, 0, false)).toBe(
      "1. [ ] first\n  +\t[ ] nested",
    );
  });

  it("toggles a task that does not start its line", () => {
    const body =
      "> - [ ] quoted\n- - [ ] inner\n[^1]: - [ ] footnote\n-\n  [ ] below";
    for (const [marker, toggled] of [
      ["- [ ] quoted", "- [x] quoted"],
      ["- [ ] inner", "- [x] inner"],
      ["- [ ] footnote", "- [x] footnote"],
      ["-\n  [ ] below", "-\n  [x] below"],
    ] as const) {
      expect(toggleMarkdownTask(body, body.indexOf(marker), true)).toBe(
        body.replace(marker, toggled),
      );
    }
  });

  it("leaves the other tasks alone when lines end in a lone carriage return", () => {
    const body = "- [ ] first\r- [ ] second";
    expect(toggleMarkdownTask(body, body.indexOf("- [ ] second"), true)).toBe(
      "- [ ] first\r- [x] second",
    );
  });

  it("returns null when no task item starts at the offset", () => {
    expect(toggleMarkdownTask("- ordinary list item", 0, true)).toBeNull();
    expect(toggleMarkdownTask("text - [ ] later", 0, true)).toBeNull();
  });
});
