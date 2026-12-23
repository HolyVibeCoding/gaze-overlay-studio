import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const androidDir = path.join(rootDir, 'android');

if (!fs.existsSync(androidDir)) {
  console.error('android/ folder not found. Run "npx cap add android" first.');
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const appVersion = String(pkg.version || '1.0.0');
const [major = 1, minor = 0, patch = 0] = appVersion
  .split(/[^0-9]+/)
  .filter(Boolean)
  .map((n) => Number.parseInt(n, 10) || 0);
const versionCode = major * 10000 + minor * 100 + patch;

// 1. Patch AndroidManifest.xml with camera, microphone & optional hardware features
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  const additions = [
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
    '<uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
    '<uses-feature android:name="android.hardware.camera" android:required="false" />',
    '<uses-feature android:name="android.hardware.camera.front" android:required="false" />',
    '<uses-feature android:name="android.hardware.microphone" android:required="false" />',
  ];

  const missingLines = additions.filter((line) => {
    const match = line.match(/android:name="([^"]+)"/);
    return match && !manifest.includes(`android:name="${match[1]}"`);
  });

  if (missingLines.length > 0) {
    const block = `\n    ${missingLines.join('\n    ')}\n`;
    manifest = manifest.replace('</manifest>', `${block}</manifest>`);
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log(`Added ${missingLines.length} Android permissions/features to AndroidManifest.xml`);
  }
}

// 2. Sync versionCode & versionName from package.json into android/app/build.gradle
const gradlePath = path.join(androidDir, 'app', 'build.gradle');
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${appVersion}"`);
  fs.writeFileSync(gradlePath, gradle, 'utf8');
  console.log(`Synced Gradle versionName="${appVersion}", versionCode=${versionCode}`);
}

// 3. Apply dark tactical app icon safely (no conflicting adaptive XML overrides)
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
const icon512 = path.join(rootDir, 'icons', 'pwa-512x512.png');
const icon192 = path.join(rootDir, 'icons', 'pwa-192x192.png');
if (fs.existsSync(resDir) && fs.existsSync(icon512) && fs.existsSync(icon192)) {
  const anyDpiDir = path.join(resDir, 'mipmap-anydpi-v26');
  if (fs.existsSync(anyDpiDir)) {
    fs.rmSync(anyDpiDir, { recursive: true, force: true });
  }
  const mipmaps = [
    ['mipmap-mdpi', icon192],
    ['mipmap-hdpi', icon192],
    ['mipmap-xhdpi', icon192],
    ['mipmap-xxhdpi', icon512],
    ['mipmap-xxxhdpi', icon512],
  ];
  for (const [folder, srcIcon] of mipmaps) {
    const dir = path.join(resDir, folder);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(srcIcon, path.join(dir, 'ic_launcher.png'));
    fs.copyFileSync(srcIcon, path.join(dir, 'ic_launcher_round.png'));
  }
  console.log('Applied Gaze Overlay Studio launcher icons across Android mipmap densities.');
}

// 4. Match splash/window background color to #050d14
const colorsPath = path.join(resDir, 'values', 'ic_launcher_background.xml');
if (fs.existsSync(colorsPath)) {
  let xml = fs.readFileSync(colorsPath, 'utf8');
  xml = xml.replace(/<color name="ic_launcher_background">[^<]*<\/color>/, '<color name="ic_launcher_background">#050d14</color>');
  fs.writeFileSync(colorsPath, xml, 'utf8');
}
