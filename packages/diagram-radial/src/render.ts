import type { RenderContext } from '@mermaid-js/core';
import { checkStyle, type Paint, type SvgWriter } from '@mermaid-js/core/svg';
import { openSvgRoot } from '@mermaid-js/shared/svg/document';
import type { Model } from './model.js';
import type { Layout } from './layout-types.js';
const dash = checkStyle(['stroke-dasharray:5 4']).shape['stroke-dasharray'];
const dots = checkStyle(['stroke-dasharray:2 5']).shape['stroke-dasharray'];
export function render(model: Model, l: Layout, ctx: RenderContext, w: SvgWriter): void {
  const color = (key: string) => ctx.theme.color(key);
  const text = color('textColor'),
    line = color('lineColor'),
    fill = color('primaryColor'),
    border = color('primaryBorderColor'),
    accent = color('secondaryColor'),
    group = color('clusterBkg'),
    groupBorder = color('clusterBorder');
  const font = ctx.theme.font();
  openSvgRoot(w, ctx, {
    name: 'radial',
    viewBox: l.bounds,
    maxWidth: true,
    title: model.title || 'Radial relationship diagram',
    desc: model.description,
    attrs: { 'font-family': font, 'font-size': 14 },
  });
  const label = (s: string, x: number, y: number) => {
    w.open('text', { x, y: y + 4.5, 'text-anchor': 'middle', fill: text });
    w.text(s);
    w.close();
  };
  for (const r of l.guides)
    w.leaf('circle', {
      class: 'radial-ring',
      cx: 0,
      cy: 0,
      r,
      fill: 'none',
      stroke: line,
      opacity: 0.4,
      'stroke-dasharray': dots,
    });
  for (const { domain, circle, caption } of l.domains) {
    w.open('g', {
      class: 'radial-domain',
      'data-id': domain.id,
      'data-ast': domain.ast,
    });
    if (circle)
      w.outline('group', 'circle', {
        cx: circle.x,
        cy: circle.y,
        r: circle.r,
        fill: group,
        'fill-opacity': 0.35,
        stroke: groupBorder,
      });
    label(caption.text, caption.x, caption.y);
    w.close();
  }
  drawEdges(w, l.routes, line);
  for (const { edge, caption } of l.routes)
    if (caption) {
      w.open('g', { 'data-ast': edge.ast });
      label(caption.text, caption.x, caption.y);
      w.close();
    }
  for (const n of l.placed) {
    w.open('g', {
      class: n.ring ? 'radial-node' : 'radial-node radial-anchor',
      'data-id': n.id,
      'data-ast': n.ast,
    });
    w.outline('node', 'circle', {
      cx: n.x,
      cy: n.y,
      r: n.r,
      fill: n.ring ? fill : accent,
      stroke: border,
      'stroke-width': 1.8,
    });
    label(n.label, n.x, n.y);
    w.close();
  }
  w.close();
}
function drawEdges(w: SvgWriter, routes: Layout['routes'], line: Paint) {
  for (const { edge, points } of routes) {
    w.open('g', { class: 'radial-edge', 'data-ast': edge.ast });
    w.leaf('polyline', {
      points: points.flatMap((p) => [p.x, p.y]),
      fill: 'none',
      stroke: line,
      'stroke-width': 1.6,
      'stroke-dasharray': edge.dashed ? dash : undefined,
    });
    if (edge.directed) {
      const tip = points[points.length - 1],
        prev = points[points.length - 2],
        angle = Math.atan2(tip.y - prev.y, tip.x - prev.x);
      const dx = Math.cos(angle),
        dy = Math.sin(angle);
      w.leaf('polygon', {
        points: [
          tip.x,
          tip.y,
          tip.x - 9 * dx - 4 * dy,
          tip.y - 9 * dy + 4 * dx,
          tip.x - 9 * dx + 4 * dy,
          tip.y - 9 * dy - 4 * dx,
        ],
        fill: line,
      });
    }
    w.close();
  }
}
