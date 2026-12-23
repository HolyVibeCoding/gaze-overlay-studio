package io.github.holyvibecoding.gazestudio

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Minimal Capacitor 7 WebView helper plugin for Gaze Overlay Studio.
 * Clears Android WebView HTTP disk cache so live GitHub Pages updates apply cleanly.
 */
@CapacitorPlugin(name = "GazeSystemOverlay")
class GazeSystemOverlayPlugin : Plugin() {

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
