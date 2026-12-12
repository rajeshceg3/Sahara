#!/usr/bin/env node
// check-bundle.mjs - fails loudly when the committed sahara.js is not the bundle
// its src/ inputs produce. A bundle that can go stale silently will go stale
// silently, so this runs on every push via `npm run check`.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}

const inputs = walk(SRC).sort();
const h = createHash('sha256');
for (const f of inputs) {
  h.update(relative(ROOT, f));
  h.update('\0');
  h.update(readFileSync(f));
  h.update('\0');
}
const digest = h.digest('hex');

const recorded = readFileSync(join(ROOT, 'BUILD-INPUTS.sha256'), 'utf8').trim().split(/\s+/)[0];
if (recorded !== digest) {
  console.error('FAIL: src/ has changed since sahara.js was built.');
  console.error('  recorded inputs hash: ' + recorded);
  console.error('  current  inputs hash: ' + digest);
  console.error('  fix: node build.mjs && git add sahara.js BUILD-INPUTS.sha256');
  process.exit(1);
}

const result = await build({
  entryPoints: [join(SRC, 'sahara.js')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  write: false,
  legalComments: 'none',
  logLevel: 'silent',
});
const expected = `// GENERATED FILE - do not edit. Source: src/. Rebuild: node build.mjs\n// inputs: ${digest}\n` + result.outputFiles[0].text;
const actual = readFileSync(join(ROOT, 'sahara.js'), 'utf8');
if (actual !== expected) {
  console.error('FAIL: sahara.js is not the bundle these sources produce.');
  console.error('  committed: ' + actual.length + ' bytes, rebuilt: ' + expected.length + ' bytes');
  console.error('  fix: node build.mjs && git add sahara.js');
  process.exit(1);
}
console.log('bundle check ok: sahara.js matches src/ (' + digest.slice(0, 16) + ', ' + actual.length + ' bytes)');
