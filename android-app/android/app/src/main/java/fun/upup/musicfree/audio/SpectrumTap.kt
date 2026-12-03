/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
package `fun`.upup.musicfree.audio

import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * 频谱 PCM 旁路：经 TeeAudioProcessor 从音频链路复制 16-bit PCM，
 * 下混单声道并抽取到 ~22kHz，攒够一块后经主线程回传 JS。
 * 频谱 UI 不可见时保持 disabled，零拷贝直接消费掉缓冲。
 */
@UnstableApi
object SpectrumTap : TeeAudioProcessor.AudioBufferSink {
    /** 目标采样率上限：alwave 调音表最高频段边缘 10kHz，22kHz 刚好覆盖 */
    private const val TARGET_RATE = 22050
    /** 每块样本数：22050Hz 下约 21 块/秒 */
    private const val CHUNK = 1024

    interface Listener {
        fun onPcm(samples: FloatArray, sampleRate: Int)
    }

    @Volatile
    var listener: Listener? = null

    @Volatile
    var enabled: Boolean = false
        set(value) {
            field = value
            if (!value) reset()
        }

    /** 原生消费者（灵动胶囊等）：与 JS 旁路并存，任一开即处理 PCM */
    @Volatile
    var nativeListener: Listener? = null

    @Volatile
    var nativeEnabled: Boolean = false
        set(value) {
            field = value
            if (!value) reset()
        }

    private val mainHandler = Handler(Looper.getMainLooper())

    private var inputRate = 0
    private var channels = 1
    /** 抽取步长：每 step 帧取 1 帧 */
    private var step = 1
    private var stepPhase = 0
    private val pending = FloatArray(CHUNK)
    private var pendingLen = 0

    /** 输出实际采样率（抽取后），JS 据此配置 FFT。 */
    val outputRate: Int
        get() = if (inputRate <= 0) 0 else inputRate / step

    @Synchronized
    override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) {
        if (encoding != C.ENCODING_PCM_16BIT || sampleRateHz <= 0) {
            inputRate = 0
            return
        }
        inputRate = sampleRateHz
        channels = maxOf(1, channelCount)
        step = maxOf(1, Math.round(sampleRateHz.toFloat() / TARGET_RATE))
        stepPhase = 0
        pendingLen = 0
    }

    @Synchronized
    override fun handleBuffer(buffer: ByteBuffer) {
        if ((!enabled && !nativeEnabled) || inputRate <= 0) {
            // 必须整块消费，否则音频链路会卡住
            buffer.position(buffer.limit())
            reset()
            return
        }
        val shorts = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
        val frameCount = shorts.remaining() / channels
        var frame = 0
        while (frame < frameCount) {
            if (stepPhase == 0) {
                // 单帧多声道取平均（整数域，避免每样本归一化开销）
                var acc = 0
                for (c in 0 until channels) {
                    acc += shorts.get(frame * channels + c).toInt()
                }
                pending[pendingLen] = (acc / channels) / 32768f
                pendingLen++
                if (pendingLen == CHUNK) {
                    dispatchLocked()
                }
            }
            stepPhase = (stepPhase + 1) % step
            frame++
        }
        buffer.position(buffer.limit())
    }

    private fun dispatchLocked() {
        val out = pending.copyOf()
        pendingLen = 0
        val rate = outputRate
        val cb = listener
        val nativeCb = nativeListener
        if (cb != null || nativeCb != null) {
            mainHandler.post {
                cb?.onPcm(out, rate)
                nativeCb?.onPcm(out, rate)
            }
        }
    }

    @Synchronized
    private fun reset() {
        stepPhase = 0
        pendingLen = 0
    }
}
