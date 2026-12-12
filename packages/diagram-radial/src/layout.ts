import { LimitError } from '@mermaid-js/core/limits';
import type { RenderContext } from '@mermaid-js/core';
import type { Model, Node, Domain, Edge } from './model.js';
import type { Point, Circle, Placed, Caption, Enclosure, Route, Layout } from './layout-types.js';
type Measured = Node & { r: number };
const clearance = 20;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clockwise = (degrees: number) => (degrees * Math.PI) / 180;

// All pins are hard constraints. Divide the largest gap first, using the lowest start angle for ties.
function angles(nodes: Measured[]) {
  const assigned = new Map<string, number>();
  const pins = nodes
    .filter((n) => n.angle !== undefined)
    .map((n) => n.angle!)
    .sort((a, b) => a - b);
  if (!pins.length) {
    nodes.forEach((n, i) => assigned.set(n.id, (360 * i) / nodes.length));
    return assigned;
  }
  const gaps = pins.map((a, i) => ({
    start: a,
    size: (pins[i + 1] ?? pins[0] + 360) - a,
  }));
  for (const n of nodes) {
    if (n.angle !== undefined) {
      assigned.set(n.id, n.angle);
      continue;
    }
    let best = 0;
    for (let i = 1; i < gaps.length; i++)
      if (
        gaps[i].size > gaps[best].size ||
        (gaps[i].size === gaps[best].size && gaps[i].start < gaps[best].start)
      )
        best = i;
    const gap = gaps[best];
    gap.size /= 2;
    const midpoint = (gap.start + gap.size) % 360;
    assigned.set(n.id, midpoint);
    gaps.push({ start: midpoint, size: gap.size });
  }
  return assigned;
}

function position(nodes: Measured[]) {
  const rings = new Map<number, Measured[]>();
  for (const n of nodes) {
    const group = rings.get(n.ring) ?? [];
    group.push(n);
    rings.set(n.ring, group);
  }
  const placed: Placed[] = [],
    guides: number[] = [];
  let outer = 0,
    previous = 0;
  for (const [ring, group] of [...rings].sort(([a], [b]) => a - b)) {
    const assigned = angles(group);
    const biggest = group.reduce((r, n) => Math.max(r, n.r), 0);
    let radius = ring === 0 ? 0 : outer + biggest + 80 + (ring - previous - 1) * 85;
    // The largest disk bounds every pair. The smallest adjacent angular gap bounds their chord.
    const sorted = [...assigned.values()].sort((a, b) => a - b);
    if (sorted.length > 1) {
      const gap = sorted.reduce(
        (min, v, i) => Math.min(min, (sorted[i + 1] ?? sorted[0] + 360) - v),
        360
      );
      radius = Math.max(radius, (2 * biggest + clearance) / (2 * Math.sin(clockwise(gap) / 2)));
    }
    if (ring > 0) guides.push(radius);
    for (const node of group) {
      const a = clockwise(assigned.get(node.id)!);
      placed.push({
        ...node,
        x: radius * Math.sin(a),
        y: -radius * Math.cos(a),
      });
    }
    previous = ring;
    outer = radius + biggest;
  }
  return { placed, guides };
}

function toward(node: Placed, target: Point): Point {
  const length = distance(node, target);
  return {
    x: node.x + ((target.x - node.x) * node.r) / length,
    y: node.y + ((target.y - node.y) * node.r) / length,
  };
}
function route(edge: Edge, a: Placed, b: Placed, lane: number): Point[] {
  if (a.id === b.id) {
    const span = a.r + 28 + Math.abs(lane) * 20;
    const left = { x: a.x - span, y: a.y - span },
      right = { x: a.x + span, y: a.y - span };
    return [toward(a, left), left, right, toward(a, right)];
  }
  const dx = b.x - a.x,
    dy = b.y - a.y,
    len = Math.hypot(dx, dy);
  const bend = {
    x: (a.x + b.x) / 2 - (dy / len) * lane * 26,
    y: (a.y + b.y) / 2 + (dx / len) * lane * 26,
  };
  return [toward(a, bend), bend, toward(b, bend)];
}

function segmentHits(a: Point, b: Point, node: Placed) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const t = Math.max(
    0,
    Math.min(1, ((node.x - a.x) * dx + (node.y - a.y) * dy) / (dx * dx + dy * dy || 1))
  );
  return Math.hypot(a.x + t * dx - node.x, a.y + t * dy - node.y) < node.r + 3;
}
// A segment misses a label if their extents separate on x, y, or the segment normal.
function crossesLabel(a: Point, b: Point, label: Caption) {
  const x = (a.x + b.x) / 2 - label.x,
    y = (a.y + b.y) / 2 - label.y;
  const dx = (b.x - a.x) / 2,
    dy = (b.y - a.y) / 2;
  const halfWidth = label.width / 2 + 2,
    halfHeight = 9;
  return (
    Math.abs(x) <= halfWidth + Math.abs(dx) &&
    Math.abs(y) <= halfHeight + Math.abs(dy) &&
    Math.abs(x * dy - y * dx) <= halfWidth * Math.abs(dy) + halfHeight * Math.abs(dx)
  );
}
function collides(c: Caption, disks: Circle[], captions: Caption[]) {
  return (
    disks.some(
      (d) =>
        Math.hypot(
          Math.max(0, Math.abs(d.x - c.x) - c.width / 2),
          Math.max(0, Math.abs(d.y - c.y) - 9)
        ) <
        d.r + 2
    ) ||
    captions.some(
      (other) =>
        Math.abs(c.x - other.x) < (c.width + other.width) / 2 + 4 && Math.abs(c.y - other.y) < 18
    )
  );
}

function placeDomain(
  d: Domain,
  placed: Placed[],
  byId: Map<string, Placed>,
  width: (text: string) => number,
  captions: Caption[],
  ctx: RenderContext
): Enclosure {
  const memberIds = new Set(d.members),
    group = d.members.map((id) => byId.get(id)!);
  const mid = group.reduce(
    (p, n) => ({ x: p.x + n.x / group.length, y: p.y + n.y / group.length }),
    { x: 0, y: 0 }
  );
  const radius = Math.max(
    width(d.label) / 2 + 20,
    group.reduce((r, n) => Math.max(r, distance(mid, n) + n.r), 0) + 32
  );
  const circle = { ...mid, r: radius };
  const titleWidth = width(d.label);
  // Prefer the side facing away from the anchor and keep all four title corners inside the boundary.
  const bearings = [Math.atan2(mid.y, mid.x), -Math.PI / 2, 0, Math.PI / 2, Math.PI];
  const candidates = bearings.map((a) => ({
    x: mid.x + Math.cos(a) * (radius - titleWidth / 2 - 12),
    y: mid.y + Math.sin(a) * (radius - titleWidth / 2 - 12),
    text: d.label,
    width: titleWidth,
  }));
  let caption = candidates.find((c) => !collides(c, placed, captions));
  // Perpendicular to a vertical or horizontal pair is often its most readable label position.
  caption ??= [0, 1, -1]
    .flatMap((i) =>
      [0, 1, -1].map((j) => ({
        x: mid.x + i * (radius - titleWidth / 2 - 12),
        y: mid.y + j * (radius - 20),
        text: d.label,
        width: titleWidth,
      }))
    )
    .find(
      (c) =>
        Math.hypot(Math.abs(c.x - mid.x) + titleWidth / 2, Math.abs(c.y - mid.y) + 9) < radius &&
        !collides(c, placed, captions)
    );
  if (!caption || placed.some((n) => !memberIds.has(n.id) && distance(mid, n) < radius + n.r)) {
    const text = d.label + ' [' + d.members.join(', ') + ']';
    caption = { x: 0, y: 0, text, width: width(text) };

    ctx.warn({
      code: 'RADIAL_DOMAIN_BOUNDARY',
      message:
        'Domain ' +
        d.id +
        ' cannot be enclosed and labeled clearly. Its members are listed below the diagram.',
    });
    return { domain: d, caption };
  }
  return { domain: d, circle, caption };
}
interface RoutingContext {
  placed: Placed[];
  captions: Caption[];
  charge: (amount: number) => void;
  ctx: RenderContext;
}
function routeAroundNodes(
  edge: Edge,
  a: Placed,
  b: Placed,
  index: number,
  lane: number,
  { placed, charge, ctx }: RoutingContext
): Point[] {
  const points = route(edge, a, b, a === b ? index : lane);
  const blocked = (path: Point[]) => {
    charge(placed.length);
    return placed.some(
      (n) => n !== a && n !== b && path.slice(1).some((end, i) => segmentHits(path[i], end, n))
    );
  };
  if (blocked(points)) {
    // Bend away from intervening nodes. Keep parallel edges in separate lanes.

    for (const delta of [1, -1, 2, -2, 4, -4, 8, -8]) {
      const candidate = route(edge, a, b, a === b ? index + Math.abs(delta) : lane + delta * 0.75);
      if (!blocked(candidate)) {
        return candidate;
      }
    }
    ctx.warn({
      code: 'RADIAL_EDGE_OVERLAP',
      message: 'No clear route for ' + edge.from + ' to ' + edge.to + '.',
    });
  }
  return points;
}
function edgeCaption(
  edge: Edge,
  a: Placed,
  b: Placed,
  points: Point[],
  w: number,
  { placed, captions, charge, ctx }: RoutingContext
): Caption {
  const mid = a === b ? { x: a.x, y: points[1].y } : points[1];

  const candidates = [-12, 13, 0, -30, 31, -48, 49].flatMap((dy) =>
    [0, -w / 2 - 5, w / 2 + 5, -w - 15, w + 15].map((dx) => ({
      x: mid.x + dx,
      y: mid.y + dy,
      text: edge.label,
      width: w,
    }))
  );
  const free = candidates.find((c) => {
    charge(placed.length + captions.length);
    return (
      !collides(c, placed, captions) &&
      !points.slice(1).some((end, i) => crossesLabel(points[i], end, c))
    );
  });
  if (!free)
    ctx.warn({
      code: 'RADIAL_LABEL_OVERLAP',
      message: 'Crowded edge label: ' + edge.label,
    });
  return free ?? candidates[0];
}
export function layout(model: Model, ctx: RenderContext): Layout {
  const font = { family: ctx.theme.value('fontFamily'), size: 14, weight: 400 };
  const width = (text: string) => ctx.measurer.width(text, font, 0);
  const { placed, guides } = position(
    model.nodes.map((n) => ({
      ...n,
      r: Math.max(23, Math.hypot(width(n.label) / 2, 9) + 8),
    }))
  );
  const byId = new Map(placed.map((n) => [n.id, n]));
  const captions: Caption[] = [],
    domains: Enclosure[] = [],
    routes: Route[] = [];
  const boxes = [
    ...placed.map((n) => ({ x: n.x, y: n.y, r: n.r })),
    ...guides.map((r) => ({ x: 0, y: 0, r })),
  ];
  for (const d of model.domains) {
    const enclosure = placeDomain(d, placed, byId, width, captions, ctx);
    domains.push(enclosure);
    if (enclosure.circle) {
      boxes.push(enclosure.circle);
      captions.push(enclosure.caption);
    }
  }
  const lanes = new Map<string, number>();
  let work = 0;
  function charge(amount: number) {
    work += amount;
    if (work > ctx.limits.maxLayoutWork)
      throw new LimitError(
        'maxLayoutWork',
        ctx.limits.maxLayoutWork,
        work,
        'Radial routing exceeded the layout work limit.'
      );
  }

  const routing = { placed, captions, charge, ctx };
  for (const edge of model.edges) {
    const a = byId.get(edge.from)!,
      b = byId.get(edge.to)!;
    const key = [a.id, b.id].sort().join('/'),
      index = lanes.get(key) ?? 0;
    lanes.set(key, index + 1);
    const lane =
      index === 0 ? 0 : Math.ceil(index / 2) * (index % 2 ? 1 : -1) * (a.id > b.id ? -1 : 1);
    const points = routeAroundNodes(edge, a, b, index, lane, routing);
    boxes.push(...points.map((p) => ({ ...p, r: 5 })));
    const item: Route = { edge, points };
    routes.push(item);
    if (!edge.label) continue;
    item.caption = edgeCaption(edge, a, b, points, width(edge.label), routing);
    captions.push(item.caption);
  }
  return { placed, guides, domains, routes, bounds: drawingBounds(boxes, domains, captions) };
}
function drawingBounds(boxes: Circle[], domains: Enclosure[], captions: Caption[]) {
  let bottom = boxes.reduce((v, b) => Math.max(v, b.y + b.r), 0);
  for (const c of captions) bottom = Math.max(bottom, c.y + 9);
  for (const d of domains)
    if (!d.circle) {
      bottom += 24;
      d.caption.y = bottom;
      captions.push(d.caption);
    }
  let left = 0,
    right = 0,
    top = 0;
  for (const b of boxes) {
    left = Math.min(left, b.x - b.r);
    right = Math.max(right, b.x + b.r);
    top = Math.min(top, b.y - b.r);
  }
  for (const c of captions) {
    left = Math.min(left, c.x - c.width / 2);
    right = Math.max(right, c.x + c.width / 2);
    top = Math.min(top, c.y - 9);
    bottom = Math.max(bottom, c.y + 9);
  }
  return {
    x: left - 12,
    y: top - 12,
    width: right - left + 24,
    height: bottom - top + 24,
  };
}
