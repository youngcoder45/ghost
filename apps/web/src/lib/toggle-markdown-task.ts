export function toggleMarkdownTask(
  body: string,
  offset: number,
  checked: boolean,
) {
  const start = body.lastIndexOf("\n", offset - 1) + 1;
  const lineEnd = body.indexOf("\n", offset);
  const end = lineEnd === -1 ? body.length : lineEnd;
  const line = body.slice(start, end);
  const task = /^((?:\s*>)*\s*(?:[-+*]|\d+[.)])\s+\[)[ xX](\])/;
  if (!task.test(line)) return null;
  return `${body.slice(0, start)}${line.replace(task, `$1${checked ? "x" : " "}$2`)}${body.slice(end)}`;
}
