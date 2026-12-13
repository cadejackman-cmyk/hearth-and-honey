// Cloudflare Pages build: copies only the public site into dist/. Pages runs this on every push
// (build command "node tools/build-site.mjs", output directory "dist"). No dependencies, so the
// build needs no npm install. tools/, docs/, README.md and the like are never published.
import { cpSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist');

const PUBLIC = [
  'index.html',
  '404.html',
  'about',
  'menu',
  'order',
  'policies',
  'assets',
  'favicon.ico',
  'robots.txt',
  'sitemap.xml',
  'llms.txt',
  'site.webmanifest',
  '_headers',
];

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (const entry of PUBLIC) {
  const from = join(root, entry);
  if (!existsSync(from)) throw new Error(`build-site: missing ${entry}`);
  cpSync(from, join(out, entry), { recursive: true });
}
// Cache busting: give every CSS/JS link a ?v=<content hash> so browsers fetch a fresh copy as soon
// as a file changes, instead of reusing one they cached earlier. Only dist/ is rewritten.
const hashes = {};
for (const dir of ['assets/css', 'assets/js']) {
  for (const name of readdirSync(join(out, dir))) {
    const url = `/${dir}/${name}`;
    hashes[url] = createHash('sha256').update(readFileSync(join(out, dir, name))).digest('hex').slice(0, 10);
  }
}
const versioned = (url) => (hashes[url] ? `${url}?v=${hashes[url]}` : url);
// Module imports between our scripts (./order-core.js) must carry the same version.
for (const url of Object.keys(hashes).filter((u) => u.endsWith('.js'))) {
  const file = join(out, url);
  const src = readFileSync(file, 'utf8');
  const out2 = src.replace(/(from\s+')\.\/([\w-]+\.js)(')/g, (m, a, name, b) => `${a}./${name}?v=${hashes[`/assets/js/${name}`]}${b}`);
  if (out2 !== src) {
    writeFileSync(file, out2);
    // Re-hash after the rewrite, so a change in an imported file also changes the importer's version.
    hashes[url] = createHash('sha256').update(out2).digest('hex').slice(0, 10);
  }
}
let pages = 0;
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (name.endsWith('.html')) {
      const html = readFileSync(p, 'utf8');
      const next = html.replace(/((?:href|src)=")(\/assets\/(?:css|js)\/[\w.-]+)(")/g, (m, a, url, b) => a + versioned(url) + b);
      if (next !== html) { writeFileSync(p, next); pages++; }
    }
  }
};
walk(out);
console.log(`build-site: copied ${PUBLIC.length} entries to dist/, versioned assets in ${pages} pages`);
