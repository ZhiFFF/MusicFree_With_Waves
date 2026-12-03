/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
package `fun`.upup.musicfree.spectrumCapsule

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.view.Choreographer
import android.view.View
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * 灵动胶囊里的频谱视图：PCM 经 SpectrumAnalyzer（alwave Kotlin 移植）出频段值，
 * 弹簧跟随器以 120Hz 子步进逼近目标，Choreographer 逐帧绘制圆头胶囊。
 * 暂停时平滑塌陷成圆点，全部落定后停帧（零功耗）；再播放或来新 PCM 时唤醒。
 */
class SpectrumCapsuleView(context: Context) : View(context) {

    // —— 弹簧（与 alwave canvas 同算法）——
    private class SpringParams(val response: Double, val damping: Double)

    private fun springFromDuration(duration: Double, damping: Double): SpringParams {
        val omega = 8.95 / max(0.01, duration)
        return SpringParams(2.0 * Math.PI / omega, damping)
    }

    /** 播放中 0.325s/0.83；暂停塌陷 0.6s/1.0（与调音表一致） */
    private val playSpring = springFromDuration(0.325, 0.83)
    private val pauseSpring = springFromDuration(0.6, 1.0)

    /** 二阶阻尼谐振子精确解（欠/临界/过阻尼三段） */
    private fun springStep(
        position: Double,
        velocity: Double,
        target: Double,
        omega: Double,
        zeta: Double,
        dt: Double,
    ): DoubleArray {
        if (omega <= 0 || dt <= 0) return doubleArrayOf(position, velocity)
        val d0 = position - target
        val edge = 0.0001
        if (zeta < 1 - edge) {
            val omegaD = omega * sqrt(max(0.0, 1 - zeta * zeta))
            val e = exp(-zeta * omega * dt)
            val cosw = kotlin.math.cos(omegaD * dt)
            val sinw = kotlin.math.sin(omegaD * dt)
            val b = (velocity + zeta * omega * d0) / max(1e-12, omegaD)
            val d = e * (d0 * cosw + b * sinw)
            val v = e * (-zeta * omega * (d0 * cosw + b * sinw) + omegaD * (-d0 * sinw + b * cosw))
            return doubleArrayOf(target + d, v)
        }
        if (zeta <= 1 + edge) {
            val e = exp(-omega * dt)
            val b = velocity + omega * d0
            val d = (d0 + b * dt) * e
            val v = (b - omega * (d0 + b * dt)) * e
            return doubleArrayOf(target + d, v)
        }
        val s = sqrt(max(0.0, zeta * zeta - 1))
        val r1 = -omega * (zeta - s)
        val r2 = -omega * (zeta + s)
        val c2 = if (kotlin.math.abs(r2 - r1) > 1e-12) (velocity - r1 * d0) / (r2 - r1) else 0.0
        val c1 = d0 - c2
        val d = c1 * exp(r1 * dt) + c2 * exp(r2 * dt)
        val v = c1 * r1 * exp(r1 * dt) + c2 * r2 * exp(r2 * dt)
        return doubleArrayOf(target + d, v)
    }

    /** 多胶囊弹簧跟随器：dt 钳到 1/30s，内部以 120Hz 子步进 */
    private inner class SpringFollower(val count: Int) {
        val positions = DoubleArray(count)
        private val velocities = DoubleArray(count)

        /** 返回是否还有任一根未落定（用于暂停后停帧） */
        fun step(targets: FloatArray, rawDt: Double, spring: SpringParams) {
            val dt = rawDt.coerceIn(0.0, 1.0 / 30)
            if (dt <= 0) return
            val omega = 2.0 * Math.PI / max(0.001, spring.response)
            val zeta = spring.damping
            var remaining = dt
            while (remaining > 0) {
                val stepDt = min(remaining, 1.0 / 120)
                val limit = min(count, targets.size)
                for (i in 0 until limit) {
                    val next = springStep(positions[i], velocities[i], targets[i].toDouble(), omega, zeta, stepDt)
                    positions[i] = next[0]
                    velocities[i] = next[1]
                }
                remaining -= stepDt
            }
        }
    }

    private val density = resources.displayMetrics.density
    private val barWidth = 3f * density
    private val spacing = 2f * density
    private val bandCount = 7
    private val maxHeightRatio = 0.9f
    private val widthExpansion = 0.145f

    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xFFFFFFFF.toInt() }
    private val rect = RectF()
    private val follower = SpringFollower(bandCount)
    private val zeros = FloatArray(bandCount)

    private var analyzer: SpectrumAnalyzer? = null
    private var analyzerRate = 0
    @Volatile
    private var playing = false
    private var ticking = false
    private var lastFrameNanos = 0L

    private val frameCallback = object : Choreographer.FrameCallback {
        override fun doFrame(frameTimeNanos: Long) {
            if (!ticking) return
            val dt = if (lastFrameNanos == 0L) 1.0 / 60 else (frameTimeNanos - lastFrameNanos) / 1e9
            lastFrameNanos = frameTimeNanos
            val dsp = analyzer
            val targets = if (playing && dsp != null) dsp.step(dt) else zeros
            follower.step(targets, dt, if (playing) playSpring else pauseSpring)
            invalidate()
            if (playing || !settled()) {
                Choreographer.getInstance().postFrameCallback(this)
            } else {
                // 暂停且全部塌陷落定：停帧省电，等 pushSamples/setPlaying 唤醒
                ticking = false
                lastFrameNanos = 0L
            }
        }
    }

    /** 全部频段落定为圆点（高度差不足 0.5px） */
    private fun settled(): Boolean {
        val range = height * maxHeightRatio - barWidth
        for (i in 0 until bandCount) {
            if (follower.positions[i] * range > 0.5f) return false
        }
        return true
    }

    /** SpectrumTap 主线程回调：喂 PCM，必要时按采样率重建分析器 */
    fun pushSamples(samples: FloatArray, sampleRate: Int) {
        if (sampleRate <= 0) return
        if (analyzer == null || analyzerRate != sampleRate) {
            analyzer = SpectrumAnalyzer(bandCount, sampleRate.toDouble())
            analyzerRate = sampleRate
        }
        analyzer?.pushSamples(samples)
        ensureTicking()
    }

    fun setPlaying(value: Boolean) {
        playing = value
        ensureTicking()
    }

    fun release() {
        ticking = false
        Choreographer.getInstance().removeFrameCallback(frameCallback)
        analyzer?.reset()
        analyzer = null
        analyzerRate = 0
    }

    private fun ensureTicking() {
        if (!ticking) {
            ticking = true
            lastFrameNanos = 0L
            Choreographer.getInstance().postFrameCallback(frameCallback)
        }
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        val w = (bandCount * barWidth + (bandCount - 1) * spacing).toInt()
        val h = (18 * density).toInt()
        setMeasuredDimension(
            resolveSize(w, widthMeasureSpec),
            resolveSize(h, heightMeasureSpec),
        )
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val totalWidth = bandCount * barWidth + (bandCount - 1) * spacing
        val originX = (width - totalWidth) * 0.5f
        val centerY = height * 0.5f
        val maxBarHeight = height * maxHeightRatio
        val minHeight = barWidth
        for (i in 0 until bandCount) {
            val v = follower.positions[i].coerceIn(0.0, 1.0).toFloat()
            val w = barWidth * (1 + widthExpansion * v)
            val h = minHeight + (maxBarHeight - minHeight) * v
            val cx = originX + i * (barWidth + spacing) + barWidth * 0.5f
            rect.set(cx - w * 0.5f, centerY - h * 0.5f, cx + w * 0.5f, centerY + h * 0.5f)
            canvas.drawRoundRect(rect, w * 0.5f, w * 0.5f, paint)
        }
    }
}
