#!/usr/bin/env node
import { readFile, rename, writeFile, rm } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createMermaid } from 'mermaid/slim';
import radial from '../dist/index.js';

async function main(args) {
  const check = args[0] === '--check';
  const files = check ? args.slice(1) : args;
  if (!files.length || files.some((file) => extname(file) !== '.mmd')) {
    throw new Error('Usage: radial-docs [--check] diagram.mmd [another.mmd ...]');
  }
  const host = createMermaid();
  await host.registerExternalDiagrams([radial]);
  const outputs = new Map();
  for (const path of new Set(files.map((file) => resolve(file)).sort())) {
    const source = await readFile(path, 'utf8');
    const id = basename(path, '.mmd').replace(/[^a-zA-Z0-9_-]/g, '_');
    const { svg, warnings } = await host.render('radial-' + id, source, {
      deterministic: true,
    });
    if (warnings.length)
      throw new Error(path + '\n' + warnings.map((w) => w.code + ': ' + w.message).join('\n'));
    outputs.set(path.slice(0, -4) + '.svg', svg + '\n');
  }
  for (const [output, svg] of outputs) {
    if (check) {
      if ((await readFile(output, 'utf8')) !== svg) throw new Error('Outdated SVG: ' + output);
    } else {
      const temporary = output + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(temporary, svg, { flag: 'wx' });
        await rename(temporary, output);
      } finally {
        await rm(temporary, { force: true });
      }
    }
  }
}
main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
