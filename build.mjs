#!/usr/bin/env node
// build.mjs - emit the single-file sahara.js bundle that the Pages build command
// carries (`cp index.html sahara.js dist/`).
//
// The Cloudflare build command copies exactly two files, so everything the app
// imports has to be inside sahara.js. Sources live under src/; the bundle at the
// repo root is generated and must never be edited by hand.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const OUT = join(ROOT, 'sahara.js');
const HASH_FILE = join(ROOT, 'BUILD-INPUTS.sha256');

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

await build({
  entryPoints: [join(SRC, 'sahara.js')],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: OUT,
  legalComments: 'none',
  logLevel: 'warning',
});

const banner = `// GENERATED FILE - do not edit. Source: src/. Rebuild: node build.mjs\n// inputs: ${digest}\n`;
writeFileSync(OUT, banner + readFileSync(OUT, 'utf8'));
writeFileSync(HASH_FILE, digest + '  src/\n');
console.log('built sahara.js', statSync(OUT).size, 'bytes; inputs', inputs.length, 'files; digest', digest.slice(0, 16));
