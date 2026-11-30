import { LineCounter, parseDocument } from 'yaml';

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

  return {
    value: errors.length > 0 ? undefined : (document.toJS() as unknown),
    errors,
    /** An error at the node `keyPath` names, or at its nearest ancestor that exists. */
    at(keyPath: (string | number)[], message: string): TemplateFileError {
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
