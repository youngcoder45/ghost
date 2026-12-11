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
    const tasks = [
      ["- [ ] first", "first"],
      ["- [x] loose *one*", "loose one"],
      ["- [ ] nested", "nested"],
      ["- [ ] quoted", "quoted"],
      ["- [ ] inner", "inner"],
      ["-\n  [ ] below", "below"],
      ["- [ ] footnote", "footnote"],
    ] as const;
    const body =
      "- [ ] first\n\n- [x] loose *one*\n  - [ ] nested\n\n> - [ ] quoted\n\n- - [ ] inner\n\n-\n  [ ] below\n\nx[^1]\n\n[^1]: - [ ] footnote";
    const found = checkboxes(body);
    expect(found.map((box) => box.label)).toEqual(
      tasks.map(([, label]) => label),
    );
    tasks.forEach(([task], index) => {
      const checked = task.includes("[x]");
      expect(toggleMarkdownTask(body, found[index]!.offset!, !checked)).toBe(
        body.replace(task, task.replace(/\[[ x]\]/, checked ? "[ ]" : "[x]")),
      );
    });
  });

  it("leaves a checkbox outside a task list item alone", () => {
    expect(
      checkboxes(
        '<input type="checkbox">\n\n<ul><li class="task-list-item">no box</li></ul>',
      ),
    ).toEqual([{ offset: undefined, label: undefined }]);
  });
});
