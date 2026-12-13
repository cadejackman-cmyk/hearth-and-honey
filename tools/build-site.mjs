// Cloudflare Pages build: copies only the public site into dist/. Pages runs this on every push
// (build command "node tools/build-site.mjs", output directory "dist"). No dependencies, so the
// build needs no npm install. tools/, docs/, README.md and the like are never published.
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';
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
console.log(`build-site: copied ${PUBLIC.length} entries to dist/`);
