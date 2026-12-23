package io.github.holyvibecoding.gazestudio

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Capacitor 7 bridge exposing Android system-wide gaze overlay and Accessibility click dispatch
 * to Gaze Overlay Studio's web layer.
 */
@CapacitorPlugin(name = "GazeSystemOverlay")
class GazeSystemOverlayPlugin : Plugin() {

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val overlayOk = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Settings.canDrawOverlays(context)
        } else {
            true
        }
        val ret = JSObject().apply {
            put("supported", true)
            put("overlayPermission", overlayOk)
            put("accessibilityEnabled", GazeAccessibilityService.isRunning())
            put("running", GazeAccessibilityService.isRunning())
        }
        call.resolve(ret)
    }

    @PluginMethod
    fun requestOverlayPermission(call: PluginCall) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(context)) {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}")
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(intent)
        }
        call.resolve(JSObject().put("opened", true))
    }

    @PluginMethod
    fun openAccessibilitySettings(call: PluginCall) {
        val intent = Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
        call.resolve(JSObject().put("opened", true))
    }

    @PluginMethod
    fun setReticlePosition(call: PluginCall) {
        val x = (call.getDouble("x") ?: 0.5).toFloat()
        val y = (call.getDouble("y") ?: 0.5).toFloat()
        val visible = call.getBoolean("visible") ?: true
        val ok = GazeAccessibilityService.moveReticle(x, y, visible)
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun hideReticle(call: PluginCall) {
        GazeAccessibilityService.hideReticle()
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun clickAt(call: PluginCall) {
        val x = (call.getDouble("x") ?: 0.5).toFloat()
        val y = (call.getDouble("y") ?: 0.5).toFloat()
        val ok = GazeAccessibilityService.clickAt(x, y)
        call.resolve(JSObject().put("ok", ok))
    }

    @PluginMethod
    fun clearWebCache(call: PluginCall) {
        val webView = bridge?.webView
        if (webView == null) {
            call.resolve(JSObject().put("cleared", false))
            return
        }
        webView.post {
            try {
                webView.clearCache(true)
                call.resolve(JSObject().put("cleared", true))
            } catch (_: Exception) {
                call.resolve(JSObject().put("cleared", false))
            }
        }
    }
}
