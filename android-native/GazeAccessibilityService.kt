package io.github.holyvibecoding.gazestudio

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.DisplayMetrics
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent

/**
 * Native Kotlin AccessibilityService that draws a floating precision gaze reticle
 * over ALL Android apps and dispatches real OS-level taps via GestureDescription.
 *
 * Activated strictly by the user in Android Settings -> Accessibility -> Gaze Overlay Studio.
 */
class GazeAccessibilityService : AccessibilityService() {

    private var windowManager: WindowManager? = null
    private var reticleView: ReticleOverlayView? = null
    private var layoutParams: WindowManager.LayoutParams? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    private var currentX: Float = 0f
    private var currentY: Float = 0f
    private var isVisible: Boolean = false
    private var screenW: Int = 1080
    private var screenH: Int = 2400

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        windowManager = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        updateDisplayMetrics()
        currentX = screenW * 0.5f
        currentY = screenH * 0.5f
        ensureOverlayAttached()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        // Intentionally empty — this service does not inspect or log content of other apps.
    }

    override fun onInterrupt() {
        hideReticleInternal()
    }

    override fun onDestroy() {
        super.onDestroy()
        removeOverlay()
        if (instance === this) {
            instance = null
        }
    }

    private fun updateDisplayMetrics() {
        val wm = windowManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            screenW = bounds.width().coerceAtLeast(1)
            screenH = bounds.height().coerceAtLeast(1)
        } else {
            val dm = DisplayMetrics()
            @Suppress("DEPRECATION")
            wm.defaultDisplay.getRealMetrics(dm)
            screenW = dm.widthPixels.coerceAtLeast(1)
            screenH = dm.heightPixels.coerceAtLeast(1)
        }
    }

    private fun ensureOverlayAttached() {
        mainHandler.post {
            if (reticleView != null) return@post
            val wm = windowManager ?: return@post
            val sizePx = (48 * resources.displayMetrics.density).toInt().coerceAtLeast(48)
            val view = ReticleOverlayView(this)
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY
            } else {
                @Suppress("DEPRECATION")
                WindowManager.LayoutParams.TYPE_PHONE
            }
            val params = WindowManager.LayoutParams(
                sizePx,
                sizePx,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                    WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                    WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                    WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
                PixelFormat.TRANSLUCENT
            ).apply {
                gravity = Gravity.TOP or Gravity.START
                x = (currentX - sizePx * 0.5f).toInt()
                y = (currentY - sizePx * 0.5f).toInt()
            }
            try {
                wm.addView(view, params)
                view.visibility = if (isVisible) View.VISIBLE else View.GONE
                reticleView = view
                layoutParams = params
            } catch (_: Exception) {
                reticleView = null
                layoutParams = null
            }
        }
    }

    private fun removeOverlay() {
        mainHandler.post {
            val view = reticleView ?: return@post
            try {
                windowManager?.removeView(view)
            } catch (_: Exception) {
                // ignore if already detached
            }
            reticleView = null
            layoutParams = null
        }
    }

    fun moveReticleNormalized(nx: Float, ny: Float, visible: Boolean) {
        updateDisplayMetrics()
        val clampedX = nx.coerceIn(0.01f, 0.99f)
        val clampedY = ny.coerceIn(0.01f, 0.99f)
        currentX = clampedX * screenW
        currentY = clampedY * screenH
        isVisible = visible
        mainHandler.post {
            val view = reticleView
            val params = layoutParams
            val wm = windowManager
            if (view == null || params == null || wm == null) {
                ensureOverlayAttached()
                return@post
            }
            val half = params.width * 0.5f
            params.x = (currentX - half).toInt()
            params.y = (currentY - half).toInt()
            view.visibility = if (visible) View.VISIBLE else View.GONE
            try {
                wm.updateViewLayout(view, params)
            } catch (_: Exception) {
                // ignore layout update failure during rotation/shutdown
            }
        }
    }

    fun hideReticleInternal() {
        isVisible = false
        mainHandler.post {
            reticleView?.visibility = View.GONE
        }
    }

    fun dispatchClickNormalized(nx: Float, ny: Float): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false
        updateDisplayMetrics()
        val tx = (nx.coerceIn(0.01f, 0.99f) * screenW)
        val ty = (ny.coerceIn(0.01f, 0.99f) * screenH)

        mainHandler.post { reticleView?.triggerFlash() }

        val tapPath = Path().apply { moveTo(tx, ty) }
        val stroke = GestureDescription.StrokeDescription(tapPath, 0L, 45L)
        val gesture = GestureDescription.Builder().addStroke(stroke).build()
        return dispatchGesture(gesture, null, null)
    }

    private class ReticleOverlayView(context: Context) : View(context) {
        private val density = context.resources.displayMetrics.density
        private var flash = false
        private val resetFlash = Runnable {
            flash = false
            invalidate()
        }

        private val haloPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.argb(210, 5, 13, 20)
            strokeWidth = 3.5f * density
        }
        private val ringPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.parseColor("#22d3ee")
            strokeWidth = 1.9f * density
        }
        private val tickPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            color = Color.parseColor("#e6f6fa")
            strokeWidth = 1.5f * density
        }
        private val dotPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = Color.parseColor("#22d3ee")
        }

        fun triggerFlash() {
            flash = true
            invalidate()
            removeCallbacks(resetFlash)
            postDelayed(resetFlash, 240L)
        }

        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val cx = width * 0.5f
            val cy = height * 0.5f
            val r = (width.coerceAtMost(height) * 0.36f)
            val accent = if (flash) Color.parseColor("#f59e0b") else Color.parseColor("#22d3ee")
            ringPaint.color = accent
            dotPaint.color = accent

            canvas.drawCircle(cx, cy, r, haloPaint)
            canvas.drawCircle(cx, cy, r, ringPaint)

            val outer = r + 5f * density
            val inner = r - 5f * density
            canvas.drawLine(cx, cy - outer, cx, cy - inner, tickPaint)
            canvas.drawLine(cx, cy + inner, cx, cy + outer, tickPaint)
            canvas.drawLine(cx - outer, cy, cx - inner, cy, tickPaint)
            canvas.drawLine(cx + inner, cy, cx + outer, cy, tickPaint)
            canvas.drawCircle(cx, cy, 2.2f * density, dotPaint)
        }
    }

    companion object {
        @Volatile
        private var instance: GazeAccessibilityService? = null

        fun isRunning(): Boolean = instance != null

        fun moveReticle(nx: Float, ny: Float, visible: Boolean): Boolean {
            val svc = instance ?: return false
            svc.moveReticleNormalized(nx, ny, visible)
            return true
        }

        fun hideReticle() {
            instance?.hideReticleInternal()
        }

        fun clickAt(nx: Float, ny: Float): Boolean {
            val svc = instance ?: return false
            return svc.dispatchClickNormalized(nx, ny)
        }
    }
}
