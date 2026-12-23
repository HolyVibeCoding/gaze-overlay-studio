// Bridge between Gaze Overlay Studio web UI and the native Kotlin GazeSystemOverlay Capacitor plugin.
// Automatically detects whether running inside the Android APK or a standard web browser.

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap) return null;
  if (cap.Plugins?.GazeSystemOverlay) return cap.Plugins.GazeSystemOverlay;
  if (typeof cap.registerPlugin === 'function') {
    try {
      return cap.registerPlugin('GazeSystemOverlay');
    } catch {
      return null;
    }
  }
  return null;
}

export function isNativeAndroidBridgeAvailable() {
  return Boolean(getPlugin());
}

export async function getSystemOverlayStatus() {
  const plugin = getPlugin();
  if (!plugin) {
    return {
      supported: false,
      overlayPermission: false,
      accessibilityEnabled: false,
      running: false,
    };
  }
  try {
    return await plugin.getStatus();
  } catch {
    return {
      supported: true,
      overlayPermission: false,
      accessibilityEnabled: false,
      running: false,
    };
  }
}

export async function requestSystemOverlayPermission() {
  const plugin = getPlugin();
  if (!plugin) return false;
  try {
    await plugin.requestOverlayPermission();
    return true;
  } catch {
    return false;
  }
}

export async function openSystemAccessibilitySettings() {
  const plugin = getPlugin();
  if (!plugin) return false;
  try {
    await plugin.openAccessibilitySettings();
    return true;
  } catch {
    return false;
  }
}

export function sendSystemReticle(nx, ny, visible = true) {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    plugin.setReticlePosition({ x: nx, y: ny, visible });
  } catch {
    // ignore transient native bridge errors
  }
}

export function hideSystemReticle() {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    plugin.hideReticle();
  } catch {
    // ignore transient native bridge errors
  }
}

export function dispatchSystemClick(nx, ny) {
  const plugin = getPlugin();
  if (!plugin) return;
  try {
    plugin.clickAt({ x: nx, y: ny });
  } catch {
    // ignore transient native bridge errors
  }
}

export async function clearNativeWebCache() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.clearWebCache !== 'function') return false;
  try {
    const res = await plugin.clearWebCache();
    return Boolean(res?.cleared);
  } catch {
    return false;
  }
}
