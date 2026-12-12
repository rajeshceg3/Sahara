#!/usr/bin/env node
// build.mjs - emit the two files the Pages build command carries.
//
// The Cloudflare build command copies exactly `index.html` and `sahara.js`, so
// everything the app needs has to be inside those two files: the module graph is
// bundled into sahara.js, and the fonts are inlined into index.html as data URIs.
// Sources live under src/; both root files are generated and never edited by hand.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname, basename } from 'node:path';

const ROOT = process.cwd();
const SRC = join(ROOT, 'src');
const OUT_JS = join(ROOT, 'sahara.js');
const OUT_HTML = join(ROOT, 'index.html');
const HASH_FILE = join(ROOT, 'BUILD-INPUTS.sha256');

const MIME = { '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf' };

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, acc);
    else acc.push(p);
  }
  return acc;
}

function inputsHash(files) {
  const h = createHash('sha256');
  for (const f of files) {
    h.update(relative(ROOT, f));
    h.update('\0');
    h.update(readFileSync(f));
    h.update('\0');
  }
  return h.digest('hex');
}

export async function emit({ write = true } = {}) {
  const srcFiles = walk(SRC).sort();
  const fontDir = join(ROOT, 'fonts');
  const fontFiles = existsSync(fontDir) ? walk(fontDir).filter(f => MIME[extname(f)]).sort() : [];
  const digest = inputsHash([...srcFiles, ...fontFiles]);

  // 1. the bundle
  const res = await build({
    entryPoints: [join(SRC, 'sahara.js')],
    bundle: true, format: 'esm', target: 'es2022', write: false,
    legalComments: 'none', logLevel: 'silent',
  });
  const js = `// GENERATED FILE - do not edit. Source: src/. Rebuild: node build.mjs\n// inputs: ${digest}\n` + res.outputFiles[0].text;

  // 2. the page, with every font inlined
  let html = readFileSync(join(SRC, 'index.html'), 'utf8');
  const fontCss = fontFiles.map(f => {
    const rel = './' + relative(ROOT, f).split('\\').join('/');
    const data = readFileSync(f).toString('base64');
    return { rel, url: `url('data:${MIME[extname(f)]};base64,${data}')` };
  });
  let inlined = 0;
  for (const { rel, url } of fontCss) {
    const re = new RegExp("url\\(['\"]?" + rel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + "['\"]?\\)", 'g');
    const before = html;
    html = html.replace(re, url);
    if (html !== before) inlined++;
  }
  const banner = `<!-- GENERATED FILE - do not edit. Source: src/index.html + fonts/. Rebuild: node build.mjs -->\n`;
  html = banner + html;

  if (write) {
    writeFileSync(OUT_JS, js);
    writeFileSync(OUT_HTML, html);
    writeFileSync(HASH_FILE, digest + '  src/ fonts/\n');
  }
  return { digest, js, html, fonts: fontFiles.length, inlined, srcFiles: srcFiles.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const out = await emit();
  console.log('sahara.js', out.js.length, 'bytes; index.html', out.html.length, 'bytes;',
    out.fonts, 'font files,', out.inlined, 'inlined;', out.srcFiles, 'source files; digest', out.digest.slice(0, 16));
}
