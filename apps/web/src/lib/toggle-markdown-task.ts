/** `body` with the checkbox of the task list item starting at `offset` set to `checked`, or null when no task item starts there. */
export function toggleMarkdownTask(
  body: string,
  offset: number,
  checked: boolean,
) {
  const task = /(?:[-+*]|\d+[.)])\s+\[[ xX]\]/y;
  task.lastIndex = offset;
  if (!task.test(body)) return null;
  const state = task.lastIndex - 2;
  return `${body.slice(0, state)}${checked ? "x" : " "}${body.slice(state + 1)}`;
}
