/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
package `fun`.upup.musicfree.spectrumCapsule

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Outline
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.Gravity
import android.view.View
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader
import `fun`.upup.musicfree.MainActivity
import `fun`.upup.musicfree.audio.SpectrumTap
import java.io.File
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlin.math.max

/**
 * 灵动胶囊悬浮窗：压满状态栏高度的黑底胶囊（盖住居中挖孔），
 * 左封面图 + 中间镜头空档 + 右频谱；镜头区不排内容（挖孔本就显示不了画面）。
 * PCM 直连 SpectrumTap 原生通道（nativeListener），频谱 DSP 全在原生，不过 JS；
 * 封面 / 播放态由 JS 低频推送。点按胶囊回 App。
 */
@UnstableApi
@SuppressLint("DiscouragedApi")
class SpectrumCapsuleWindow(private val context: Context) {
    private val windowManager =
        context.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val handler = Handler(Looper.getMainLooper())
    private val density = context.resources.displayMetrics.density
    /** 胶囊厚到占满状态栏：挖孔垂直居中于状态栏，这样才能盖住镜头 */
    private val capsuleHeight = statusBarHeight()
    /** 封面块比胶囊矮一截、四周留空，不贴边缘（参考系统灵动胶囊的排版） */
    private val coverSize = capsuleHeight - (14 * density).toInt()

    private val spectrumView = SpectrumCapsuleView(context)

    /** 封面加载器：与通知栏 / 小组件同款（media3 DefaultDataSource，http(s)/file/content 通吃） */
    private val bitmapLoader: DataSourceBitmapLoader =
        DataSourceBitmapLoader.Builder(context).build()

    private val coverPlaceholder = GradientDrawable().apply {
        setColor(0x33FFFFFF)
        cornerRadius = 6 * density
    }

    private val coverView = ImageView(context).apply {
        scaleType = ImageView.ScaleType.CENTER_CROP
        outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setRoundRect(0, 0, view.width, view.height, 6 * density)
            }
        }
        clipToOutline = true
        setImageDrawable(coverPlaceholder)
    }

    /** 镜头空档：宽度随 displayCutout  boundingRect 调整，无挖孔信息时给固定间距 */
    private val cameraSpacer = View(context)

    /** 胶囊容器：黑底圆角 pill，横向 封面 + 镜头空档 + 频谱 */
    private val capsule = LinearLayout(context).apply {
        orientation = LinearLayout.HORIZONTAL
        gravity = Gravity.CENTER_VERTICAL
        background = GradientDrawable().apply {
            setColor(0xD9000000.toInt())
            cornerRadius = capsuleHeight / 2f
        }
        val edgePad = (8 * density).toInt()
        addView(
            coverView,
            LinearLayout.LayoutParams(coverSize, coverSize).apply {
                marginStart = edgePad
            },
        )
        addView(
            cameraSpacer,
            LinearLayout.LayoutParams(defaultSpacerWidth(), 1),
        )
        addView(
            spectrumView,
            LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                capsuleHeight - (10 * density).toInt(),
            ).apply { marginEnd = (12 * density).toInt() },
        )
        setOnClickListener { bringAppToFront() }
    }

    private val layoutParams = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT,
        capsuleHeight,
        overlayType(),
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or
            WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
        y = 0
        // 窗口伸进挖孔区，才拿得到 displayCutout 的 boundingRects
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            @Suppress("DEPRECATION")
            layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
    }

    private var added = false

    /** 封面缓存与代次：切歌快时丢弃迟到的解码结果 */
    private val artworkCache = HashMap<String, Bitmap>()
    private var artworkToken = 0

    /** 频谱 PCM 原生通道：SpectrumTap 已在主线程回传，直接喂视图 */
    private val pcmListener = object : SpectrumTap.Listener {
        override fun onPcm(samples: FloatArray, sampleRate: Int) {
            spectrumView.pushSamples(samples, sampleRate)
        }
    }

    init {
        // 挖孔实际宽度下发后调整镜头空档：内容排在孔两侧，孔位不画东西
        capsule.setOnApplyWindowInsetsListener { v, insets ->
            val hole = pickCameraHole(insets)
            if (hole != null) {
                val w = hole.width() + (16 * density).toInt()
                val lp = cameraSpacer.layoutParams
                if (lp.width != w) {
                    lp.width = w
                    cameraSpacer.layoutParams = lp
                }
            }
            v.onApplyWindowInsets(insets)
        }
    }

    /** 取顶部状态栏一带、最接近屏幕水平中心的挖孔块；没有挖孔返回 null */
    private fun pickCameraHole(insets: android.view.WindowInsets): Rect? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return null
        val rects = insets.displayCutout?.boundingRects ?: return null
        val screenCenterX = context.resources.displayMetrics.widthPixels / 2
        return rects
            .filter { it.top < capsuleHeight * 2 }
            .minByOrNull { kotlin.math.abs(it.centerX() - screenCenterX) }
    }

    private fun statusBarHeight(): Int {
        val resId = context.resources.getIdentifier("status_bar_height", "dimen", "android")
        val fromRes = if (resId > 0) context.resources.getDimensionPixelSize(resId) else 0
        return if (fromRes > 0) fromRes else (28 * density).toInt()
    }

    /** 无挖孔信息时的封面/频谱间距（仍按需求隔开两者） */
    private fun defaultSpacerWidth(): Int = (28 * density).toInt()

    fun show() {
        if (added) return
        windowManager.addView(capsule, layoutParams)
        added = true
        SpectrumTap.nativeListener = pcmListener
        SpectrumTap.nativeEnabled = true
    }

    fun hide() {
        SpectrumTap.nativeEnabled = false
        if (SpectrumTap.nativeListener === pcmListener) {
            SpectrumTap.nativeListener = null
        }
        spectrumView.release()
        artworkToken++
        if (added) {
            added = false
            windowManager.removeView(capsule)
        }
    }

    fun setTrack(artwork: String) {
        loadArtwork(artwork)
    }

    fun setPlaying(playing: Boolean) {
        spectrumView.setPlaying(playing)
    }

    /** 销毁（幂等）；Module invalidate 时调 */
    fun dispose() {
        runCatching { hide() }
    }

    /**
     * 封面异步加载：与通知栏 / 桌面小组件同一个 media3 加载器（DataSourceBitmapLoader），
     * 它内部走 DefaultDataSource，http(s)（含重定向、UA、代理）、file、content 都能读，
     * 与「同一个 artworkUri 在通知栏能显示」这条既有事实对齐；解码结果压到封面尺寸量级后内存缓存
     */
    private fun loadArtwork(src: String) {
        if (src.isBlank()) {
            artworkToken++
            coverView.setImageDrawable(coverPlaceholder)
            return
        }
        artworkCache[src]?.let {
            coverView.setImageBitmap(it)
            return
        }
        val token = ++artworkToken
        coverView.setImageDrawable(coverPlaceholder)
        thread {
            val bmp = decodeArtwork(src)
            handler.post {
                if (token != artworkToken) return@post
                if (bmp != null) {
                    artworkCache[src] = bmp
                    coverView.setImageBitmap(bmp)
                }
            }
        }
    }

    private fun decodeArtwork(src: String): Bitmap? {
        val result = runCatching {
            // 裸路径（本地缓存封面）没有 scheme，转成 file:// 再交给媒体加载器
            val uri = if (src.contains("://")) {
                Uri.parse(src)
            } else {
                Uri.fromFile(File(src.substringBefore('?')))
            }
            val loaded = bitmapLoader.loadBitmap(uri).get(8, TimeUnit.SECONDS)
            // 源图可能 2000² 以上：缩到封面 4 倍以内再缓存，20 首就够省
            val target = max(coverSize * 4, 256)
            if (loaded.width > target || loaded.height > target) {
                val scale = target.toFloat() / max(loaded.width, loaded.height)
                Bitmap.createScaledBitmap(
                    loaded,
                    (loaded.width * scale).toInt().coerceAtLeast(1),
                    (loaded.height * scale).toInt().coerceAtLeast(1),
                    true,
                )
            } else {
                loaded
            }
        }
        // release 也留痕：胶囊封面是悬浮窗，出问题时只能靠 logcat
        if (result.getOrNull() == null) {
            Log.w(NAME, "artwork load failed: $src", result.exceptionOrNull())
        }
        return result.getOrNull()
    }

    /** 点按回 App：MainActivity singleTask，已有实例直接带回前台 */
    private fun bringAppToFront() {
        val intent = Intent(context, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { context.startActivity(intent) }
    }

    private fun overlayType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

    private companion object {
        const val NAME = "SpectrumCapsule"
    }
}
