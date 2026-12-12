#!/usr/bin/env node
import { readFile, rename, writeFile, rm } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createMermaid } from 'mermaid/slim';
import radial from 'mermaid-diagram-radial';

function parseArgs(args) {
  const check = args[0] === '--check';
  const files = check ? args.slice(1) : args;
  return { paths: inputPaths(files), processSvg: check ? checkSvg : writeSvg };
}
function inputPaths(files) {
  if (!files.length || files.some((file) => extname(file) !== '.mmd')) {
    throw new Error('Usage: radial-docs [--check] diagram.mmd [another.mmd ...]');
  }
  return new Set(files.map((file) => resolve(file)).sort());
}
async function main(args) {
  const { paths, processSvg } = parseArgs(args);
  const host = createMermaid();
  await host.registerExternalDiagrams([radial]);
  const outputs = new Map();
  for (const path of paths) {
    outputs.set(path.slice(0, -4) + '.svg', await renderFile(host, path));
  }
  for (const [output, svg] of outputs) await processSvg(output, svg);
}
async function checkSvg(output, svg) {
  if ((await readFile(output, 'utf8')) !== svg) throw new Error('Outdated SVG: ' + output);
}
async function renderFile(host, path) {
  const source = await readFile(path, 'utf8');
  const id = basename(path, '.mmd').replace(/[^a-zA-Z0-9_-]/g, '_');
  const { svg, warnings } = await host.render('radial-' + id, source, {
    deterministic: true,
  });
  if (warnings.length)
    throw new Error(path + '\n' + warnings.map((w) => w.code + ': ' + w.message).join('\n'));
  return svg + '\n';
}
async function writeSvg(output, svg) {
  const temporary = output + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, svg, { flag: 'wx' });
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
}
main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
