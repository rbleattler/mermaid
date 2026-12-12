import { checkLimit, type Limits } from '@mermaid-js/core/limits';
import {
  AstIds,
  Diagnostics,
  type AstNode,
  type ParseResult,
  type SymbolOccurrence,
  type Range,
} from '@mermaid-js/core/parser-kit';
import { diagramStart, preprocess, type PreprocessResult } from '@mermaid-js/core/preprocess';
import type { Model } from './model.js';

export const keywords = ['anchor', 'node', 'ring', 'at', 'domain', 'accTitle', 'accDescr'];
export const validId = (s: string): boolean =>
  /^[A-Za-z][A-Za-z0-9_]*$/.test(s) && !keywords.includes(s);
const word = '([A-Za-z][A-Za-z0-9_]*)';
const label = String.raw`(?:\s+("(?:[^"\\]|\\["\\])*"))?`;
const nodePattern = new RegExp(
  '^(anchor|node)\\s+' + word + label + '(?:\\s+ring\\s+(\\d+))?(?:\\s+at\\s+(\\d+(?:\\.\\d+)?))?$',
  'd'
);
const edgePattern = new RegExp(
  '^' + word + '\\s*(---|-->|-\\.-|-\\.->)\\s*' + word + label + '$',
  'd'
);
const domainPattern = new RegExp(
  '^domain\\s+' + word + label + '\\s*\\[\\s*(' + word + '(?:\\s*,\\s*' + word + ')*)\\s*\\]$',
  'd'
);
const unquote = (s: string | undefined, fallback: string): string =>
  s ? s.slice(1, -1).replace(/\\(["\\])/g, '$1') : fallback;

function prepare(source: string, pre: PreprocessResult) {
  const pieces: string[] = [];
  let last = 0;
  for (const { range } of pre.directives) {
    pieces.push(
      source.slice(last, range.start),
      source.slice(range.start, range.end).replace(/[^\r\n]/g, ' ')
    );
    last = range.end;
  }
  return (pieces.join('') + source.slice(last)).replace(/\r(?!\n)/g, '\n');
}
function trimComment(line: string) {
  if (line.includes('%%') && !/^acc(?:Title|Descr)\b/.test(line)) {
    for (const token of line.matchAll(/"(?:[^"\\]|\\.)*"|%%/g))
      if (token[0] === '%%') return line.slice(0, token.index).trimEnd();
  }
  return line;
}
class Parser {
  private readonly model: Model = { nodes: [], edges: [], domains: [], title: '', description: '' };
  private readonly ids = new AstIds();
  private readonly diagnostics = new Diagnostics();
  private readonly children: AstNode[] = [];
  private readonly symbols: SymbolOccurrence[] = [];
  private readonly definitions = new Set<string>();
  private readonly nodeIds = new Set<string>();
  private readonly members = new Set<string>();
  private readonly pins = new Map<number, Map<number, Range>>();
  private anchor = false;
  private header = false;
  private offset: number;
  private range: Range = { start: 0, end: 0 };
  constructor(
    private readonly source: string,
    private readonly start: number,
    private readonly limits?: Limits
  ) {
    this.offset = start;
  }
  private error(message: string, range = this.range) {
    this.diagnostics.error('RADIAL_SYNTAX', message, range);
  }
  private add(type: string, id: string) {
    this.children.push({ type, id, range: this.range });
  }
  private symbol(name: string, index: number, kind: string, role: 'def' | 'ref') {
    const where = { start: this.range.start + index, end: this.range.start + index + name.length };
    this.symbols.push({ name, range: where, kind, role });
    if (!validId(name)) this.error('Reserved identifier: ' + name, where);
    if (role === 'def') {
      if (this.definitions.has(name)) this.error('Duplicate identifier: ' + name, where);
      this.definitions.add(name);
    }
  }
  private reserveAngle(ring: number, angle: number) {
    const pins = this.pins.get(ring) ?? new Map<number, Range>();
    if (angle >= 360 || pins.has(angle))
      this.error('Angle must be unique on this ring and below 360 degrees.');
    pins.set(angle, this.range);
    this.pins.set(ring, pins);
  }
  private readRing(center: boolean, ringText: string, angleText: string) {
    if (center) {
      if (this.anchor || ringText || angleText)
        this.error('Declare one anchor without a ring or angle.');
      this.anchor = true;
      return 0;
    }
    const ring = Number(ringText || '1');
    if (!Number.isSafeInteger(ring) || ring < 1 || ring > 1000)
      this.error('Ring must be an integer from 1 to 1000.');
    return ring;
  }
  private node(n: RegExpExecArray) {
    const [, kind, id, text, ringText, angleText] = n,
      center = kind === 'anchor';
    this.symbol(id, n.indices![2]![0], 'node', 'def');
    this.nodeIds.add(id);
    const ring = this.readRing(center, ringText, angleText);
    const angle = angleText ? Number(angleText) : undefined;
    if (angle !== undefined) this.reserveAngle(ring, angle);
    checkLimit(
      this.diagnostics,
      'maxNodes',
      this.model.nodes.length + this.model.domains.length + 1,
      this.limits?.maxNodes,
      'nodes and domains',
      this.range
    );
    const ast = this.ids.node(id);
    this.model.nodes.push({ id, ast, label: unquote(text, id), ring, angle });
    this.add(kind, ast);
  }
  private edge(e: RegExpExecArray) {
    const [, from, op, to, text] = e;
    this.symbol(from, e.indices![1]![0], 'node', 'ref');
    this.symbol(to, e.indices![3]![0], 'node', 'ref');
    checkLimit(
      this.diagnostics,
      'maxEdges',
      this.model.edges.length + 1,
      this.limits?.maxEdges,
      'edges',
      this.range
    );
    const ast = this.ids.edge(from, to);
    this.model.edges.push({
      ast,
      from,
      to,
      label: unquote(text, ''),
      directed: op.endsWith('>'),
      dashed: op.includes('.'),
    });
    this.add('edge', ast);
  }
  private domain(d: RegExpExecArray) {
    const [, id, text, list] = d;
    this.symbol(id, d.indices![1]![0], 'domain', 'def');
    const group: string[] = [];
    for (const m of list.matchAll(/[A-Za-z][A-Za-z0-9_]*/g)) {
      const name = m[0];
      this.symbol(name, d.indices![3]![0] + m.index, 'node', 'ref');
      if (this.members.has(name)) this.error('Repeated domain membership: ' + name, this.range);
      this.members.add(name);
      group.push(name);
    }
    checkLimit(
      this.diagnostics,
      'maxNodes',
      this.model.nodes.length + this.model.domains.length + 1,
      this.limits?.maxNodes,
      'nodes and domains',
      this.range
    );
    const ast = this.ids.subgraph(id);
    this.model.domains.push({ id, ast, label: unquote(text, id), members: group });
    this.add('domain', ast);
  }
  private blockDescription(length: number) {
    const body = this.range.start + length,
      end = this.source.indexOf('}', body);
    if (end < 0) {
      this.error('Unclosed accessible description.', this.range);
      this.offset = this.source.length;
      return;
    }
    this.model.description = this.source.slice(body, end).trim();
    this.range.end = end + 1;
    const newline = this.source.indexOf('\n', end + 1);
    this.offset = newline < 0 ? this.source.length : newline + 1;
    if (this.source.slice(end + 1, this.offset).trim())
      this.error('Unexpected text after description.', this.range);
    this.add('accDescr', this.ids.statement('accDescr'));
  }
  private statement(line: string) {
    if (!this.header) {
      this.header = true;
      if (line !== 'radial-beta') this.error('Expected radial-beta on its own line.', this.range);
      this.add('Header', 'radial');
      return;
    }
    const access = /^(accTitle|accDescr)\s*:\s*(.*)$/.exec(line);
    if (access) {
      if (access[1] === 'accTitle') this.model.title = access[2];
      else this.model.description = access[2];
      this.add(access[1], this.ids.statement(access[1]));
      return;
    }
    const block = /^accDescr\s*\{/.exec(line);
    if (block) {
      this.blockDescription(block[0].length);
      return;
    }

    const node = nodePattern.exec(line);
    if (node) return this.node(node);
    const domain = domainPattern.exec(line);
    if (domain) return this.domain(domain);
    const edge = edgePattern.exec(line);
    if (edge) return this.edge(edge);
    this.error('Expected a node, anchor, domain, relationship or accessibility statement.');
  }
  private validatePinSpacing() {
    // Near-coincident pins can exceed the precision of SVG coordinates.
    for (const pins of this.pins.values()) {
      const angles = [...pins.keys()].sort((a, b) => a - b);
      for (const [i, angle] of angles.entries()) {
        const gap = (angles[i + 1] ?? angles[0] + 360) - angle;
        if (gap > 0 && gap < 0.001)
          this.error('Separate angular pins by at least 0.001 degrees.', pins.get(angle));
      }
    }
  }
  private validate() {
    this.validatePinSpacing();
    for (const s of this.symbols)
      if (s.role === 'ref' && !this.nodeIds.has(s.name))
        this.error('Unknown node: ' + s.name, s.range);
    if (!this.anchor)
      this.error('Declare a central anchor.', { start: this.start, end: this.start });
  }
  parse(): ParseResult<Model> {
    while (this.offset < this.source.length) {
      const next = this.source.indexOf('\n', this.offset);
      const raw = this.source.slice(this.offset, next < 0 ? this.source.length : next);
      const start = this.offset + raw.length - raw.trimStart().length;
      this.offset = next < 0 ? this.source.length : next + 1;
      const line = trimComment(raw.trim());
      if (!line || line.startsWith('%%')) continue;
      this.range = { start, end: start + line.length };
      this.statement(line);
    }
    this.validate();
    const { model, children, symbols, diagnostics, source } = this;
    return {
      model,
      ast: {
        type: 'Document',
        id: 'radial-document',
        range: { start: 0, end: source.length },
        children,
      },
      symbols,
      statements: children.map(({ type: kind, range }) => ({ kind, range })),
      diagnostics: diagnostics.list,
      edgeCount: model.edges.length,
    };
  }
}
export function parseRadial(
  source: string,
  pre: PreprocessResult = preprocess(source),
  limits?: Limits
): ParseResult<Model> {
  return new Parser(prepare(source, pre), diagramStart(source, pre), limits).parse();
}
