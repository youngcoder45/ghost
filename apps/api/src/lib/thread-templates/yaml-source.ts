import {
  isAlias,
  isMap,
  isNode,
  isScalar,
  LineCounter,
  parseDocument,
  visit,
} from 'yaml';

/** A problem in a template file, pinned to where it is written. */
export type TemplateFileError = {
  path: string;
  line: number;
  column: number;
  message: string;
  source: string;
};

/** YAML read with its positions kept; `lineOffset` shifts every line, for YAML that starts partway down a file (front matter starts on line 2). */
export function parseYamlSource(path: string, text: string, lineOffset = 0) {
  const lineCounter = new LineCounter();
  const document = parseDocument(text, { lineCounter, prettyErrors: false });
  const lines = text.split('\n');

  const errorAt = (offset: number, message: string): TemplateFileError => {
    const { line, col } = lineCounter.linePos(offset);
    return {
      path,
      line: line + lineOffset,
      column: col,
      message,
      source: (lines[line - 1] ?? '').replace(/\r$/, ''),
    };
  };

  // An unclosed bracket or quote is only noticed at the end of the file; the last line with text is where a reader can fix it.
  const lastText = text.trimEnd().length - 1;
  const errors = document.errors.map((error) =>
    errorAt(Math.max(0, Math.min(error.pos[0], lastText)), error.message),
  );
  const { value, errors: conversionErrors } =
    errors.length > 0
      ? { value: undefined, errors: [] }
      : convert(document, errorAt);

  return {
    value,
    errors: [...errors, ...conversionErrors],
    /** An error at the value `keyPath` names, or with `on: 'key'` at its key, falling back to its nearest ancestor that exists. */
    at(
      keyPath: (string | number)[],
      message: string,
      on: 'value' | 'key' = 'value',
    ): TemplateFileError {
      const parent =
        keyPath.length > 1
          ? document.getIn(keyPath.slice(0, -1), true)
          : document.contents;
      const key =
        on === 'key' && isMap(parent)
          ? parent.items.find(
              (pair) => isScalar(pair.key) && pair.key.value === keyPath.at(-1),
            )?.key
          : undefined;
      if (isScalar(key) && key.range) return errorAt(key.range[0], message);
      for (let depth = keyPath.length; depth > 0; depth--) {
        const node: unknown = document.getIn(keyPath.slice(0, depth), true);
        const range = (node as { range?: [number, number, number] } | undefined)
          ?.range;
        if (range) return errorAt(range[0], message);
      }
      return errorAt(document.contents?.range[0] ?? 0, message);
    },
  };
}

/** An alias that names no anchor, or more aliases than the resource limit allows, only fails when the document is converted; the error is pinned to the first alias that does not resolve, or else the first alias. */
function convert(
  document: ReturnType<typeof parseDocument>,
  errorAt: (offset: number, message: string) => TemplateFileError,
): { value: unknown; errors: TemplateFileError[] } {
  try {
    return { value: document.toJS() as unknown, errors: [] };
  } catch (error) {
    // One pass in document order: an alias resolves only to an anchor written before it, and Alias.resolve would walk the whole document again for every alias.
    const anchors = new Set<string>();
    let first: number | undefined;
    let unresolved: number | undefined;
    visit(document, (_, node) => {
      if (isAlias(node)) {
        first ??= node.range![0];
        if (anchors.has(node.source)) return;
        unresolved = node.range![0];
        return visit.BREAK;
      }
      if (isNode(node) && node.anchor) anchors.add(node.anchor);
    });
    return {
      value: undefined,
      errors: [errorAt(unresolved ?? first!, (error as Error).message)],
    };
  }
}
