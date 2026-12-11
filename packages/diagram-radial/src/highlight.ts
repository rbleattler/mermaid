import { Kind, TokenWriter, kindCategories, type TokenStream } from '@mermaid-js/core/parser-kit';
import { diagramStart, preprocess } from '@mermaid-js/core/preprocess';
import { keywords } from './parser.js';
const kinds = {
  Keyword: 16,
  Id: 17,
  String: 18,
  Number: 19,
  Operator: 20,
  Punctuation: 21,
} as const;
export const categories = kindCategories(kinds, {
  Keyword: 'Keyword',
  Id: 'Variable',
  String: 'String',
  Number: 'Number',
  Operator: 'Operator',
  Punctuation: 'Punctuation',
});
export function highlight(text: string): TokenStream {
  const pre = preprocess(text),
    start = diagramStart(text, pre),
    out = new TokenWriter();
  if (start) out.push(Kind.Directive, 0, start);
  const token =
    /%%\{[\s\S]*?\}%%|%%[^\r\n]*|\r\n|[\r\n]|[^\S\r\n]+|radial-beta\b|[A-Za-z][A-Za-z0-9_]*|"(?:[^"\\\r\n]|\\.)*"|\d+(?:\.\d+)?|-\.->|-\.-|-->|---|./gy;
  token.lastIndex = start;
  for (let m = token.exec(text); m; m = token.exec(text)) {
    const value = m[0],
      first = value[0];
    let kind: number;
    if (value.startsWith('%%{')) kind = Kind.Directive;
    else if (value.startsWith('%%')) kind = Kind.Comment;
    else if (/[\r\n]/.test(first)) kind = Kind.Newline;
    else if (/\s/.test(first)) kind = Kind.Space;
    else if (value === 'radial-beta' || keywords.includes(value)) kind = kinds.Keyword;
    else if (first === '"') kind = kinds.String;
    else if (/\d/.test(first)) kind = kinds.Number;
    else if (first === '-') kind = kinds.Operator;
    else if (/[A-Za-z]/.test(first)) kind = kinds.Id;
    else kind = kinds.Punctuation;
    out.push(kind, m.index, token.lastIndex);
  }
  return out.finish(text);
}
