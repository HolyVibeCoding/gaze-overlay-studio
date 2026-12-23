import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'www');

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const appVersion = String(pkg.version || '1.0.0');

// Clean previous staging folder
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// Copy only public static client assets (exclude server.js, node_modules, scripts, dist)
const staticEntries = [
  'index.html',
  'offline.html',
  'styles.css',
  'manifest.json',
  'version.json',
  'sw.js',
  'icons',
  'js',
];

for (const entry of staticEntries) {
  const src = path.join(rootDir, entry);
  const dest = path.join(outDir, entry);
  if (!fs.existsSync(src)) continue;
  fs.cpSync(src, dest, { recursive: true });
}

// Stamp unified version into staged index.html & sw.js (mirroring server.js)
const v = encodeURIComponent(appVersion);
const indexPath = path.join(outDir, 'index.html');
if (fs.existsSync(indexPath)) {
  const rawHtml = fs.readFileSync(indexPath, 'utf8');
  const html = rawHtml
    .replaceAll('__APP_VERSION__', appVersion)
    .replace(/(data-app-version>)v[^<]*(<\/span>)/g, `$1v${appVersion}$2`)
    .replace(/(href="styles\.css)(?:\?v=[^"]*)?(")/, `$1?v=${v}$2`)
    .replace(
      /(<script type="module" src="js\/app\.js)(?:\?v=[^"]*)?("><\/script>)/,
      `<script>window.__APP_VERSION__=${JSON.stringify(appVersion)};</script>\n  $1?v=${v}$2`
    );
  fs.writeFileSync(indexPath, html, 'utf8');
}

const swPath = path.join(outDir, 'sw.js');
if (fs.existsSync(swPath)) {
  const rawSw = fs.readFileSync(swPath, 'utf8');
  const sw = rawSw
    .replaceAll('__APP_VERSION__', appVersion)
    .replace(/(const\s+SW_VERSION\s*=\s*')[^']*(';)/, `$1${appVersion}$2`);
  fs.writeFileSync(swPath, sw, 'utf8');
}

console.log(`Prepared Android web bundle in www/ for v${appVersion}`);
