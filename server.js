import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pkgPath = path.join(__dirname, 'package.json');
function getAppVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return String(pkg.version || '1.0.0');
  } catch {
    return '1.0.0';
  }
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const MIME_TYPES = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Single-source-of-truth version endpoint
app.get('/version.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.json({ version: getAppVersion() });
});

// Serve only the public static assets of Gaze Overlay Studio
app.use('/js', express.static(path.join(__dirname, 'js'), {
  acceptRanges: true,
  dotfiles: 'ignore',
  setHeaders(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (MIME_TYPES[ext]) {
      res.setHeader('Content-Type', MIME_TYPES[ext]);
    }
  },
}));

app.use('/icons', express.static(path.join(__dirname, 'icons'), {
  acceptRanges: true,
  dotfiles: 'ignore',
  setHeaders(res, filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (MIME_TYPES[ext]) {
      res.setHeader('Content-Type', MIME_TYPES[ext]);
    }
  },
}));

app.get('/manifest.json', (req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.sendFile(path.join(__dirname, 'manifest.json'));
});

app.get('/sw.js', (req, res) => {
  const appVersion = getAppVersion();
  const raw = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  const versioned = raw
    .replaceAll('__APP_VERSION__', appVersion)
    .replace(/(const\s+SW_VERSION\s*=\s*')[^']*(';)/, `$1${appVersion}$2`);
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Service-Worker-Allowed', '/');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.send(versioned);
});

app.get('/styles.css', (req, res) => {
  res.setHeader('Content-Type', 'text/css');
  res.sendFile(path.join(__dirname, 'styles.css'));
});

app.get(['/', '/index.html'], (req, res) => {
  const appVersion = getAppVersion();
  const raw = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  const v = encodeURIComponent(appVersion);
  const html = raw
    .replaceAll('__APP_VERSION__', appVersion)
    .replace(/(data-app-version>)v[^<]*(<\/span>)/g, `$1v${appVersion}$2`)
    .replace(/(href="styles\.css)(?:\?v=[^"]*)?(")/, `$1?v=${v}$2`)
    .replace(
      /(<script type="module" src="js\/app\.js)(?:\?v=[^"]*)?("><\/script>)/,
      `<script>window.__APP_VERSION__=${JSON.stringify(appVersion)};</script>\n  $1?v=${v}$2`
    );
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

app.use((req, res) => {
  res.status(404).send('Not found');
});

app.listen(PORT, HOST, () => {
  console.log(`Gaze Overlay Studio v${getAppVersion()} listening on http://${HOST}:${PORT}`);
});
