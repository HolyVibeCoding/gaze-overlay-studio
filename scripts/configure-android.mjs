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
const appVersion = String(pkg.version || '2.0.0');
const [major = 2, minor = 0, patch = 0] = appVersion
  .split(/[^0-9]+/)
  .filter(Boolean)
  .map((n) => Number.parseInt(n, 10) || 0);
const versionCode = major * 10000 + minor * 100 + patch;

const KOTLIN_VERSION = '2.0.21';
const APP_PACKAGE = 'io.github.holyvibecoding.gazestudio';
const PACKAGE_DIR = path.join(...APP_PACKAGE.split('.'));
const nativeSrcDir = path.join(rootDir, 'android-native');

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectJavaTarget(appGradleText, capGradleText) {
  const combined = `${appGradleText}\n${capGradleText}`;
  const match = combined.match(/JavaVersion\.VERSION_(1_\d+|\d+)/);
  if (!match) return '21';
  return match[1].replace('1_', '1.');
}

function insertIntoBlock(text, blockHeaderRegex, snippet, dedupeCheck) {
  if (dedupeCheck && text.includes(dedupeCheck)) return { text, changed: false };
  const match = blockHeaderRegex.exec(text);
  if (!match) return { text, changed: false };
  const insertPos = match.index + match[0].length;
  return {
    text: `${text.slice(0, insertPos)}\n${snippet}${text.slice(insertPos)}`,
    changed: true,
  };
}

// 1. Patch AndroidManifest.xml with camera & audio permissions only (no overlay/accessibility/foreground services)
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

// 2. Copy minimal WebView cache helper plugin from android-native/
const javaPkgDir = path.join(androidDir, 'app', 'src', 'main', 'java', PACKAGE_DIR);
const resDir = path.join(androidDir, 'app', 'src', 'main', 'res');
const resValuesDir = path.join(resDir, 'values');

const pluginSrc = path.join(nativeSrcDir, 'GazeSystemOverlayPlugin.kt');
if (fs.existsSync(pluginSrc)) {
  fs.mkdirSync(javaPkgDir, { recursive: true });
  fs.copyFileSync(pluginSrc, path.join(javaPkgDir, 'GazeSystemOverlayPlugin.kt'));
  console.log('Copied native Kotlin file: GazeSystemOverlayPlugin.kt');
}

// 3. Patch root android/build.gradle to add Kotlin Gradle plugin classpath
const rootGradlePath = path.join(androidDir, 'build.gradle');
if (fs.existsSync(rootGradlePath)) {
  const rootGradle = fs.readFileSync(rootGradlePath, 'utf8');
  const buildscriptDepsRe = /buildscript\s*\{[\s\S]*?dependencies\s*\{/;
  const kotlinClasspath = `        classpath "org.jetbrains.kotlin:kotlin-gradle-plugin:${KOTLIN_VERSION}"`;
  const patched = insertIntoBlock(rootGradle, buildscriptDepsRe, kotlinClasspath, 'kotlin-gradle-plugin');
  if (patched.changed) {
    fs.writeFileSync(rootGradlePath, patched.text, 'utf8');
    console.log(`Added Kotlin Gradle plugin ${KOTLIN_VERSION} classpath to android/build.gradle`);
  }
}

// 4. Sync versionCode/versionName and enable Kotlin plugin in android/app/build.gradle
const gradlePath = path.join(androidDir, 'app', 'build.gradle');
const capGradlePath = path.join(androidDir, 'app', 'capacitor.build.gradle');
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, 'utf8');
  const capGradle = fs.existsSync(capGradlePath) ? fs.readFileSync(capGradlePath, 'utf8') : '';
  const javaTarget = detectJavaTarget(gradle, capGradle);

  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${appVersion}"`);

  if (!gradle.includes('org.jetbrains.kotlin.android')) {
    const appPluginRe = /(apply plugin:\s*['"]com\.android\.application['"])/;
    if (appPluginRe.test(gradle)) {
      gradle = gradle.replace(appPluginRe, `$1\napply plugin: 'org.jetbrains.kotlin.android'`);
    } else {
      gradle = `apply plugin: 'org.jetbrains.kotlin.android'\n${gradle}`;
    }
    console.log('Enabled org.jetbrains.kotlin.android plugin in android/app/build.gradle');
  }

  if (!gradle.includes('kotlinOptions')) {
    const kotlinOpts = `    kotlinOptions {\n        jvmTarget = '${javaTarget}'\n    }`;
    const patchedAndroid = insertIntoBlock(gradle, /(^|\n)android\s*\{/, kotlinOpts, 'kotlinOptions');
    if (patchedAndroid.changed) {
      gradle = patchedAndroid.text;
      console.log(`Configured kotlinOptions.jvmTarget = '${javaTarget}' in android/app/build.gradle`);
    }
  }

  const kotlinStdlib = `    implementation "org.jetbrains.kotlin:kotlin-stdlib:${KOTLIN_VERSION}"`;
  const patchedDeps = insertIntoBlock(gradle, /(^|\n)dependencies\s*\{/, kotlinStdlib, 'kotlin-stdlib');
  if (patchedDeps.changed) {
    gradle = patchedDeps.text;
    console.log(`Added kotlin-stdlib:${KOTLIN_VERSION} to android/app/build.gradle`);
  }

  fs.writeFileSync(gradlePath, gradle, 'utf8');
  console.log(`Synced Gradle versionName="${appVersion}", versionCode=${versionCode}`);
}

// 5. Register GazeSystemOverlayPlugin in MainActivity.java BEFORE super.onCreate()
const mainActivityPath = path.join(javaPkgDir, 'MainActivity.java');
if (fs.existsSync(mainActivityPath)) {
  let java = fs.readFileSync(mainActivityPath, 'utf8');
  let javaChanged = false;

  if (!java.includes('import android.os.Bundle;')) {
    const pkgRe = new RegExp(`package\\s+${escapeRegExp(APP_PACKAGE)}\\s*;`);
    if (pkgRe.test(java)) {
      java = java.replace(pkgRe, (m) => `${m}\n\nimport android.os.Bundle;`);
      javaChanged = true;
    }
  }

  if (!java.includes('registerPlugin(GazeSystemOverlayPlugin.class)')) {
    const superOnCreateRe = /([ \t]*)super\.onCreate\(savedInstanceState\);/;
    if (superOnCreateRe.test(java)) {
      java = java.replace(
        superOnCreateRe,
        `$1registerPlugin(GazeSystemOverlayPlugin.class);\n$1super.onCreate(savedInstanceState);`
      );
      javaChanged = true;
    } else {
      const classBodyRe = /public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/;
      if (classBodyRe.test(java)) {
        const methodSnippet = `\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n        registerPlugin(GazeSystemOverlayPlugin.class);\n        super.onCreate(savedInstanceState);\n    }\n`;
        java = java.replace(classBodyRe, (m) => `${m}${methodSnippet}`);
        javaChanged = true;
      }
    }
  }

  if (javaChanged) {
    fs.writeFileSync(mainActivityPath, java, 'utf8');
    console.log('Registered GazeSystemOverlayPlugin in MainActivity.java');
  }
}

// 6. Apply dark tactical app icon safely (no conflicting adaptive XML overrides)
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

// 7. Match splash/window background color to #050d14
const colorsPath = path.join(resValuesDir, 'ic_launcher_background.xml');
if (fs.existsSync(colorsPath)) {
  let xml = fs.readFileSync(colorsPath, 'utf8');
  xml = xml.replace(
    /<color name="ic_launcher_background">[^<]*<\/color>/,
    '<color name="ic_launcher_background">#050d14</color>'
  );
  fs.writeFileSync(colorsPath, xml, 'utf8');
}
