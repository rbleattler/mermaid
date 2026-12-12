import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMermaid } from 'mermaid/slim';
import { assertInert } from '@mermaid-js/core/svg';
import radial from 'mermaid-diagram-radial';
import { language } from 'mermaid-diagram-radial/language';

async function host(config = {}) {
  const m = createMermaid();
  m.initialize(config);
  await m.registerExternalDiagrams([radial]);
  return m;
}
const doc = (...lines) => ['radial-beta', ...lines].join('\n');
for (const example of ['cosmology', 'social', 'skills']) {
  test(
    example + ' renders deterministically and accessibly on a fresh registered host',
    async () => {
      const source = await readFile(
        new URL(
          '../fixtures/pr-check/' + example + '.mmd',
          import.meta.resolve('mermaid-diagram-radial')
        ),
        'utf8'
      );
      const m = await host();
      const r = await m.render('map', source);
      assert.deepEqual(r.warnings, []);
      assertInert(r.svg);
      assert.equal(r.svg, (await (await host()).render('map', source)).svg);
      assert.match(r.svg, /aria-labelledby="map-title"/);
      assert.match(r.svg, /aria-describedby="map-desc"/);
      assert.equal(r.svg.match(/class="radial-node(?: radial-anchor)?"/g).length, 5);
      assert.equal(r.svg.match(/class="radial-domain"/g).length, example === 'skills' ? 2 : 1);
      assert.match(r.svg, /<polygon/);
      assert.match(r.svg, /stroke-dasharray=/);
      const dark = await (await host({ theme: 'dark' })).render('map', source);
      assert.notEqual(dark.svg, r.svg);
    }
  );
}
test('invalid inputs are rejected through the public API', async () => {
  const m = await host();
  for (const body of [
    'node A',
    'anchor A\nanchor B',
    'anchor A\nnode A',
    'anchor A\nA --> B',
    'anchor A\ndomain X [A, A]',
    'anchor A\ndomain D [A]\ndomain E [A]',
    'anchor A\nnode B ring 0',
    'anchor A\nnode B at 360',
    'anchor A\nnode B at 35\nnode C at 35',
    'anchor A\nnode B at 0\nnode C at 0.00000000001',
    'anchor A\nnode B "unterminated',
  ]) {
    await assert.rejects(() => m.render('bad', doc(body)), undefined, body);
  }
});
test('forward references, multiline accessibility, literal labels and CRLF', async () => {
  const m = await host();
  const source = doc(
    'accDescr {',
    'Use <plain> text.',
    '}',
    'N -.-> H "a %% b"',
    'domain G [N]',
    'node N "<Moon> & \\"Tide\\""',
    'anchor H'
  ).replaceAll('\n', '\r\n');
  const { svg } = await m.render('id', source);
  assertInert(svg);
  assert.match(svg, /&lt;Moon&gt;/);
  assert.match(svg, /a %% b/);
});
test('domain membership that cannot be drawn faithfully produces an explicit member list', async () => {
  const r = await (
    await host()
  ).render('map', doc('anchor H', 'node N at 0', 'node S at 180', 'domain D [N, S]'));
  assert.ok(r.warnings.some((w) => w.code === 'RADIAL_DOMAIN_BOUNDARY'));
  assert.match(r.svg, /D \[N, S\]/);
});
test('loops, repeated pairs and reciprocal links have distinct clipped paths', async () => {
  const m = await host();
  const { svg } = await m.render(
    'graph',
    doc('anchor A', 'node B', 'A --> B', 'B --> A', 'A --- B', 'A --> A', 'A --> A')
  );
  const paths = [...svg.matchAll(/<polyline[^>]*points="([^"]+)"/g)].map((x) => x[1]);
  assert.equal(new Set(paths).size, 5);
  assert.doesNotMatch(svg, /NaN|Infinity/);
});
test('only connectivity changes when relationships are added', async () => {
  const m = await host();
  const base = doc('anchor A', 'node B at 90', 'node C', 'node D ring 2');
  const nodes = (svg) =>
    [...svg.matchAll(/<g class="radial-node[^>]+><circle[^>]+/g)].map((row) => row[0]);
  const a = nodes((await m.render('test', base)).svg),
    b = nodes((await m.render('test', base + '\nC --> B\nD --- A')).svg);
  assert.equal(a.length, 4);
  assert.deepEqual(a, b);
});
test('source positions and rename symbols survive front matter', () => {
  const src = '---\ntitle: Example\n---\n' + doc('anchor X', 'X --- Y', 'node Y');
  const result = language.parse(src, { keepTokens: true, probe: src.length });
  assert.deepEqual(result.diagnostics, []);
  for (const s of result.symbols) assert.equal(src.slice(s.range.start, s.range.end), s.name);
  assert.equal(result.symbols.filter((s) => s.role === 'ref').length, 2);
});
test('integrator limits apply before layout', async () => {
  const m = await host({ maxEdges: 1 });
  await assert.rejects(() => m.render('id', doc('anchor A', 'A --- A', 'A --- A')));
});

test('pins use clockwise degrees and automatic nodes split the largest available arc', async () => {
  const m = await host();
  const { svg } = await m.render(
    'g',
    doc('anchor H', 'node E at 90', 'node W', 'node N', 'node Outer ring 2 at 0')
  );
  const point = (id) => {
    const circle = svg.match(new RegExp('data-id="' + id + '"[^>]*><circle([^>]+)'))[1];
    return ['cx', 'cy', 'r'].map((k) =>
      Number(circle.match(new RegExp(' ' + k + '="([^"]+)"'))[1])
    );
  };
  const [ex, ey] = point('E'),
    [wx, wy] = point('W'),
    [nx, ny] = point('N'),
    [ox, oy] = point('Outer');
  assert.ok(ex > 0 && Math.abs(ey) < 0.01);
  assert.ok(wx < 0 && Math.abs(wy) < 0.01);
  // E and W leave two half-circles. The first clockwise from E puts N at the south pole.
  assert.ok(Math.abs(nx) < 0.01 && ny > 0);
  assert.ok(Math.abs(ox) < 0.01 && oy < 0 && Math.abs(oy) > ex);
});

test('the layout respects a host routing work budget', async () => {
  const m = await host({ limits: { maxLayoutWork: 1 } });
  await assert.rejects(() => m.render('budget', doc('anchor A', 'node B', 'A --> B')), {
    code: 'LIMIT',
  });
});

test('social network matches its reference SVG geometry and accessible output', async () => {
  const m = await host();
  const [source, expected] = await Promise.all([
    readFile(
      new URL('../fixtures/pr-check/social.mmd', import.meta.resolve('mermaid-diagram-radial')),
      'utf8'
    ),
    readFile(new URL('./social.svg', import.meta.url), 'utf8'),
  ]);
  const result = await m.render('radial-social', source, { deterministic: true });
  assert.equal(result.svg + '\n', expected);
});
