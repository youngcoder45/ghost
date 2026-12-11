import type { Element, ElementContent, Root, RootContent } from "hast";

declare module "hast" {
  interface Data {
    /** Source offset of the task list item the checkbox toggles. */
    taskOffset?: number;
  }
}

/** remark-gfm positions a task's list item but not its checkbox: the checkbox takes the item's source offset, and the item's own text as its accessible name. */
export function rehypeTaskList() {
  return (tree: Root) => visit(tree);
}

function visit(node: Root | Element) {
  for (const child of node.children) {
    if (child.type !== "element") continue;
    if (isTaskItem(child)) label(child);
    visit(child);
  }
}

function isTaskItem(node: Element) {
  const className = node.properties.className;
  return (
    node.tagName === "li" &&
    Array.isArray(className) &&
    className.includes("task-list-item")
  );
}

function label(item: Element) {
  const offset = item.position?.start.offset;
  const [first] = item.children.filter((child) => child.type === "element");
  // a loose item puts the checkbox in its first paragraph
  const holder = first?.tagName === "p" ? first : item;
  const checkbox = holder.children.find(
    (child): child is Element =>
      child.type === "element" &&
      child.tagName === "input" &&
      child.properties.type === "checkbox",
  );
  if (!checkbox || offset === undefined) return;
  checkbox.data = { ...checkbox.data, taskOffset: offset };
  checkbox.properties.ariaLabel = text(item).trim();
}

/** The item's text without its nested lists, which are tasks of their own. */
function text(node: Element | RootContent | ElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type !== "element" || ["ul", "ol"].includes(node.tagName)) return "";
  return node.children.map(text).join("");
}
