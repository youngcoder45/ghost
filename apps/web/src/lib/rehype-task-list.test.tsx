import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import remarkGfm from "remark-gfm";

import { rehypeTaskList } from "./rehype-task-list";
import { toggleMarkdownTask } from "./toggle-markdown-task";

function checkboxes(markdown: string) {
  const found: { offset?: number; label?: string }[] = [];
  renderToStaticMarkup(
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeRaw, rehypeTaskList]}
      components={{
        input({ node, ...props }) {
          found.push({
            offset: node?.data?.taskOffset,
            label: props["aria-label"],
          });
          return null;
        },
      }}
    >
      {markdown}
    </ReactMarkdown>,
  );
  return found;
}

describe("rehypeTaskList", () => {
  it("gives each rendered checkbox an offset that toggles its own task", () => {
    const body =
      "- [ ] first\n\n- [x] loose *one*\n  - [ ] nested\n> - [ ] quoted";
    const found = checkboxes(body);
    expect(found.map((box) => box.label)).toEqual([
      "first",
      "loose one",
      "nested",
      "quoted",
    ]);
    expect(toggleMarkdownTask(body, found[0]!.offset!, true)).toBe(
      body.replace("- [ ] first", "- [x] first"),
    );
    expect(toggleMarkdownTask(body, found[1]!.offset!, false)).toBe(
      body.replace("- [x] loose", "- [ ] loose"),
    );
    expect(toggleMarkdownTask(body, found[2]!.offset!, true)).toBe(
      body.replace("- [ ] nested", "- [x] nested"),
    );
    expect(toggleMarkdownTask(body, found[3]!.offset!, true)).toBe(
      body.replace("> - [ ] quoted", "> - [x] quoted"),
    );
  });

  it("leaves a checkbox outside a task list item alone", () => {
    expect(
      checkboxes(
        '<input type="checkbox">\n\n<ul><li class="task-list-item">no box</li></ul>',
      ),
    ).toEqual([{ offset: undefined, label: undefined }]);
  });
});
