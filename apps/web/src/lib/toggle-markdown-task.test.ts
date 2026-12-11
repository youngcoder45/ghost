import { describe, expect, it } from "bun:test";

import { toggleMarkdownTask } from "./toggle-markdown-task";

describe("toggleMarkdownTask", () => {
  it("checks or unchecks the task at the given source offset", () => {
    const body = "Before\n- [ ] first\n- [x] second\nAfter";
    expect(toggleMarkdownTask(body, body.indexOf("first"), true)).toBe(
      "Before\n- [x] first\n- [x] second\nAfter",
    );
    expect(toggleMarkdownTask(body, body.indexOf("second"), false)).toBe(
      "Before\n- [ ] first\n- [ ] second\nAfter",
    );
  });

  it("preserves task-list syntax and all surrounding text", () => {
    const body = "1. [X] first\n  + [ ] nested";
    expect(toggleMarkdownTask(body, body.indexOf("nested"), true)).toBe(
      "1. [X] first\n  + [x] nested",
    );
  });

  it("toggles a task inside a blockquote, keeping the quote markers", () => {
    const body = "> - [ ] first\n> > 1. [x] nested";
    expect(toggleMarkdownTask(body, body.indexOf("first"), true)).toBe(
      "> - [x] first\n> > 1. [x] nested",
    );
    expect(toggleMarkdownTask(body, body.indexOf("nested"), false)).toBe(
      "> - [ ] first\n> > 1. [ ] nested",
    );
  });

  it("returns null when the offset is not on a task item", () => {
    expect(toggleMarkdownTask("- ordinary list item", 3, true)).toBeNull();
  });
});
