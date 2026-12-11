import { categories, highlight } from './highlight.js';
import type { LanguageFacet } from '@mermaid-js/core/parser-kit';
import { parseRadial, keywords, validId } from './parser.js';
export const language: LanguageFacet = {
  id: 'radial',
  categories,
  namespaces: [['node', 'domain']],
  parse(text, options) {
    const result = parseRadial(text);
    result.tokens = highlight(text);
    if (options.probe !== undefined) {
      const offset = options.probe;
      let start = offset;
      while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1])) start--;
      result.probe = {
        offset,
        prefix: { start, end: offset },
        mode: '',
        expected: [],
      };
    }
    return result;
  },
  isValidId: (name) =>
    validId(name)
      ? undefined
      : 'Use a letter followed by letters, digits or underscores, excluding reserved words.',
  completions: (p, doc) =>
    keywords
      .filter((k) => k.startsWith(doc.text.slice(p.prefix.start, p.offset)))
      .map((label) => ({
        label,
        insertText: label,
        kind: 'keyword',
        range: p.prefix,
      })),
  hover: ({ symbol }) =>
    symbol ? { range: symbol.range, contents: symbol.kind + ' ' + symbol.name } : undefined,
};
