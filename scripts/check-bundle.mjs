#!/usr/bin/env node
// check-bundle.mjs - fails loudly when the committed index.html or sahara.js is not
// what its sources produce. A generated artefact that can go stale silently will go
// stale silently, so this runs on every push through `npm run check`.
import { emit } from '../build.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const out = await emit({ write: false });

const recorded = readFileSync(join(ROOT, 'BUILD-INPUTS.sha256'), 'utf8').trim().split(/\s+/)[0];
if (recorded !== out.digest) {
  console.error('FAIL: src/ or fonts/ has changed since the bundle was built.');
  console.error('  recorded inputs hash: ' + recorded);
  console.error('  current  inputs hash: ' + out.digest);
  console.error('  fix: node build.mjs && git add sahara.js index.html BUILD-INPUTS.sha256');
  process.exit(1);
}

for (const [name, expected] of [['sahara.js', out.js], ['index.html', out.html]]) {
  const actual = readFileSync(join(ROOT, name), 'utf8');
  if (actual !== expected) {
    console.error('FAIL: ' + name + ' is not what the sources produce.');
    console.error('  committed: ' + actual.length + ' bytes, rebuilt: ' + expected.length + ' bytes');
    console.error('  fix: node build.mjs && git add ' + name);
    process.exit(1);
  }
}
console.log('bundle check ok: sahara.js and index.html match src/ (' + out.digest.slice(0, 16) + ', ' + out.fonts + ' fonts inlined)');
