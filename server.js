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
  const zipName = `gaze-overlay-studio-v${appVersion}-FULL.zip`;
  const zipPath = path.join(__dirname, 'public', zipName);
  let finalHtml = html;
  if (fs.existsSync(zipPath)) {
    const btnSnippet = `
<a id="previewPatchDownload" href="/download/${encodeURIComponent(zipName)}" download="${zipName}" style="position:fixed;right:14px;bottom:14px;z-index:9999;display:inline-flex;align-items:center;gap:8px;padding:10px 14px;background:#082f49;color:#e0f2fe;border:1px solid #22d3ee;border-radius:4px;font:600 12px/1.2 system-ui,sans-serif;text-decoration:none;box-shadow:0 8px 24px rgba(0,0,0,0.45);cursor:pointer;">⬇ Завантажити ПОВНИЙ ZIP v${appVersion}</a>
<script>
(function(){
  var el=document.getElementById('previewPatchDownload');
  if(!el)return;
  el.addEventListener('click',function(e){
    e.preventDefault();
    var old=el.textContent;
    el.textContent='Завантаження…';
    fetch(el.getAttribute('href'))
      .then(function(r){if(!r.ok)throw new Error('HTTP '+r.status);return r.blob();})
      .then(function(b){
        var u=URL.createObjectURL(b);
        var a=document.createElement('a');
        a.href=u;
        a.download=${JSON.stringify(zipName)};
        document.body.appendChild(a);
        a.click();
        setTimeout(function(){URL.revokeObjectURL(u);a.remove();},1500);
        el.textContent='✓ ZIP завантажено';
        setTimeout(function(){el.textContent=old;},2200);
      })
      .catch(function(){
        el.textContent=old;
        window.location.href=el.getAttribute('href');
      });
  });
})();
</script>
</body>`;
    finalHtml = html.replace('</body>', btnSnippet);
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(finalHtml);
});

app.get('/download/:file', (req, res, next) => {
  const appVersion = getAppVersion();
  const zipName = `gaze-overlay-studio-v${appVersion}-FULL.zip`;
  if (req.params.file !== zipName) {
    next();
    return;
  }
  const zipPath = path.join(__dirname, 'public', zipName);
  if (!fs.existsSync(zipPath)) {
    res.status(404).send('Archive not found');
    return;
  }
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${zipName}"`);
  res.sendFile(zipPath);
});

app.get('/download/README.md', (req, res) => {
  const readmePath = path.join(__dirname, 'README.md');
  if (!fs.existsSync(readmePath)) {
    res.status(404).send('README not found');
    return;
  }
  res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="README.md"');
  res.sendFile(readmePath);
});

app.use((req, res) => {
  res.status(404).send('Not found');
});

app.listen(PORT, HOST, () => {
  console.log(`Gaze Overlay Studio v${getAppVersion()} listening on http://${HOST}:${PORT}`);
});
