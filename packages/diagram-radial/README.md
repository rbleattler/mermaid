# Radial relationship maps for Mermaid

An external SVG diagram plugin for Mermaid 13.0.0-beta.6. The exported diagram object owns one parser, graph model, layout and renderer. A native registry can import the same object. This preview corresponds to [Mermaid proposal #9192](https://github.com/mermaid-js/mermaid/issues/9192).

## Use in Concordance

This preview ships as an installable tarball. The workspace marks it private to keep it out of Mermaid’s first-party release pipeline while the proposal is under review.

Use Node 22.12 or later. Copy the packaged tarball into your documentation project's vendor directory. Install it alongside the matching host and commit the lockfile.

```sh
npm install --save-exact mermaid@13.0.0-beta.6 ./vendor/mermaid-diagram-radial-0.1.0.tgz
```

Save the following as `social.mmd`.

```text
radial-beta
  accTitle: Social support network
  accDescr: Sam and Lee are neighbors. Alex calls Sam. Jo knows Sam.
  anchor alex "Alex"
  node sam "Sam" ring 1 at 180
  node lee "Lee" ring 2 at 180
  node jo "Jo" at 90
  domain neighbors "Neighbors" [sam, lee]
  alex --> sam "calls"
  jo -.- sam
```

Generate `social.svg` beside the definition, then embed it with `![Social support network](social.svg)`. The docs command takes one or more explicit paths and works on Windows and Linux. Commit the source and SVG together. In CI use the second command after a lockfile install.

```sh
npx radial-docs social.mmd
npx radial-docs --check social.mmd
```

The generator treats render warnings as errors and renders every input before replacing any output. Mermaid's own CLI can also render the plugin.

```sh
npx mermaid render social.mmd --format svg --plugin mermaid-diagram-radial
```

For a page that controls its own Mermaid instance, register the plugin once before rendering.

```js
import { createMermaid } from 'mermaid/slim';
import radial from 'mermaid-diagram-radial';

const host = createMermaid();
await host.registerExternalDiagrams([radial]);
const { svg, warnings } = await host.render('social-map', source, {
  deterministic: true,
});
```

## Authoring

- Start with `radial-beta`. Declare exactly one `anchor id "Label"`. For other nodes use `node id "Label" ring 2 at 90`. Labels default to the ID, rings default to 1, and angles default to automatic placement. Degrees run clockwise from north. Occupied rings receive guides. Nodes on a common ring share its radius. Edges have no effect on placement.
- Use `---`, `-->`, `-.-`, or `-.->` between declared node IDs. An optional quoted label follows the second ID. Forward references, self-loops, parallel relationships and cycles are supported.
- Use `domain id "Label" [node1, node2]` for a disjoint set. When a circle would intersect a nonmember or its title cannot be placed, the diagram displays a member list and emits a warning. Routing and label placement also report unresolved collisions.
- IDs are case-sensitive and begin with an ASCII letter. Letters, digits and underscores can follow. Labels support Unicode and escaped double quotes or backslashes. Use one statement per line. Rings range from 1 to 1000. Pins on one ring must be at least 0.001° apart. Layout favors readable node spacing and can produce a wide diagram for close pins.
- Supply `accTitle:` and `accDescr:` or a multiline `accDescr { … }`. The renderer uses Mermaid's theme roles, font metrics, SVG text escaping and accessible root. Configure the standard Mermaid theme and limits through the host. This MVP introduces no diagram-specific configuration keys.

## Build from the checkout

Use the repository’s pinned pnpm version. From the root run `pnpm install --frozen-lockfile` and build the workspace dependencies. In this package run `pnpm test` and `pnpm pack`. Packing rewrites workspace peers to the exact versions in the checkout. The tests read the three shared definitions in the checkout’s `fixtures/pr-check` directory. Rendering is DOM-free. The `./language` export provides editor parsing, symbols, syntax categories and basic keyword completion. First-party registry integration and editor-specific highlighting goldens can follow upstream review.
