import type { DiagramPlugin } from '@mermaid-js/core';
import { diagramStart, preprocess } from '@mermaid-js/core/preprocess';
import type { Model } from './model.js';
import { layout } from './layout.js';
import type { Layout } from './layout-types.js';
import { parseRadial } from './parser.js';
import { render } from './render.js';

export const radial = {
  id: 'radial',
  formats: ['svg'] as const,
  layoutKind: 'custom',
  detector: (text: string) =>
    /^radial-beta(?![\w-])/.test(text.slice(diagramStart(text, preprocess(text)))),
  parse: (text, ctx) => parseRadial(text, ctx.preprocessed, ctx.limits),
  layout,
  render,
} satisfies DiagramPlugin<Model, Layout>;
export default radial;
