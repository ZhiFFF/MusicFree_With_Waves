/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
package `fun`.upup.musicfree.spectrumCapsule

import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sqrt

/**
 * alwave（@apple-like-waves/core）频谱 DSP 的 Kotlin 移植：
 * RingBuffer → Hann 窗 RealFFT → BandLayout 频段聚合 → SpectrumChain 动态/包络/punch，
 * 输出归一化 [0,1] 频段值，与 JS 侧（SpectrumCapsules 组件）同一套算法与调音表。
 * 全部在主线程单线程使用，不做线程安全。
 */

private const val FFT_SIZE = 2048

/** 调音表（与 core/src/tuning.ts 的 DEFAULT_TUNING_PROFILE 一致） */
private object Tuning {
    val baseEdges = doubleArrayOf(20.0, 81.0, 170.0, 527.0, 1500.0, 4500.0, 10000.0)
    val gains = doubleArrayOf(0.706, 0.706, 0.433, 0.433, 0.339, 0.300)
    val exponents = doubleArrayOf(1.15, 0.85, 0.75, 0.85, 0.70, 0.75)
    val punch = doubleArrayOf(3.45, 2.07, 3.45, 11.5, 1.38, 1.38)
    val referenceKernel = doubleArrayOf(0.5, 0.3, 0.2)
    const val punchBase = 1.05
    const val gateLow = 0.35
    const val slowTau = 0.8
    const val deadbandLow = 0.01
    const val deadbandHigh = 0.06
    const val multiBandLowEdge = 40.0
    val windowCalibration = doubleArrayOf(1.828, 1.765, 1.324, 1.351, 1.369, 1.424)
    const val subBandTrim = 0.85
}

private class RingBuffer(private val capacity: Int = FFT_SIZE) {
    private val buffer = FloatArray(capacity)
    private var writeIndex = 0
    private var filled = 0

    fun push(samples: FloatArray) {
        val len = samples.size
        if (len == 0) return
        if (len >= capacity) {
            val start = len - capacity
            for (i in 0 until capacity) buffer[i] = samples[start + i]
            writeIndex = 0
            filled = capacity
            return
        }
        var srcOffset = 0
        var remaining = len
        while (remaining > 0) {
            val chunk = min(remaining, capacity - writeIndex)
            for (i in 0 until chunk) buffer[writeIndex + i] = samples[srcOffset + i]
            writeIndex = (writeIndex + chunk) % capacity
            srcOffset += chunk
            remaining -= chunk
        }
        filled = min(capacity, filled + len)
    }

    fun getLatest(out: FloatArray) {
        if (filled < capacity) {
            out.fill(0f)
            val start = (writeIndex - filled + capacity) % capacity
            val targetStart = capacity - filled
            for (i in 0 until filled) out[targetStart + i] = buffer[(start + i) % capacity]
            return
        }
        val start = writeIndex
        val firstChunk = capacity - start
        for (i in 0 until firstChunk) out[i] = buffer[start + i]
        for (i in 0 until start) out[firstChunk + i] = buffer[i]
    }

    fun reset() {
        buffer.fill(0f)
        writeIndex = 0
        filled = 0
    }
}

private class RealFFT(val fftSize: Int = FFT_SIZE) {
    private val halfSize = fftSize / 2
    private val magScale = (1.0 / halfSize).toFloat()
    private val window = FloatArray(fftSize)
    private val bitRev = IntArray(fftSize)
    private val cosTable = FloatArray(fftSize)
    private val sinTable = FloatArray(fftSize)
    private val real = FloatArray(fftSize)
    private val imag = FloatArray(fftSize)
    private val mags = FloatArray(halfSize)

    init {
        for (i in 0 until fftSize) {
            window[i] = (0.5 - 0.5 * cos(2.0 * Math.PI * i / fftSize)).toFloat()
        }
        val bits = Integer.numberOfTrailingZeros(fftSize)
        for (i in 0 until fftSize) {
            var rev = 0
            for (b in 0 until bits) rev = (rev shl 1) or ((i shr b) and 1)
            bitRev[i] = rev
        }
        for (i in 0 until fftSize) {
            val angle = -2.0 * Math.PI * i / fftSize
            cosTable[i] = cos(angle).toFloat()
            sinTable[i] = kotlin.math.sin(angle).toFloat()
        }
    }

    /** Hann 窗幅度谱（vDSP 标定）；输入不足 fftSize 返回空 */
    fun computeMagnitudes(samples: FloatArray): FloatArray {
        if (samples.size < fftSize) return FloatArray(0)
        val n = fftSize
        for (i in 0 until n) {
            val j = bitRev[i]
            real[j] = samples[i] * window[i]
            imag[j] = 0f
        }
        var m = 2
        while (m <= n) {
            val m2 = m shr 1
            val step = n / m
            for (j in 0 until m2) {
                val k = j * step
                val wr = cosTable[k]
                val wi = sinTable[k]
                var i = j
                while (i < n) {
                    val idx2 = i + m2
                    val tr = wr * real[idx2] - wi * imag[idx2]
                    val ti = wr * imag[idx2] + wi * real[idx2]
                    real[idx2] = real[i] - tr
                    imag[idx2] = imag[i] - ti
                    real[i] = real[i] + tr
                    imag[i] = imag[i] + ti
                    i += m
                }
            }
            m = m shl 1
        }
        mags[0] = (2.0f * hypot(real[0], real[halfSize])) * magScale
        for (k in 1 until halfSize) {
            mags[k] = (2.0f * hypot(real[k], imag[k])) * magScale
        }
        return mags
    }

    companion object {
        /** 按 layout 把幅度谱聚成频段，乘 K = 2*sqrt(8/3) */
        fun bands(
            mags: FloatArray,
            binWidth: Double,
            layout: BandLayout,
            cleanAssignment: Boolean,
        ): DoubleArray {
            val count = layout.count
            if (count <= 0 || mags.isEmpty()) return DoubleArray(0)
            val kFactor = 2.0 * sqrt(8.0 / 3.0)
            val row = DoubleArray(count)
            var band = 0
            for (k in mags.indices) {
                val f = k * binWidth
                val m = mags[k].toDouble()
                if (cleanAssignment) {
                    if (f < layout.edges[0] || f >= layout.edges[count]) continue
                    while (band + 1 < count && f >= layout.edges[band + 1]) band++
                    row[band] += m
                    continue
                }
                val lo = layout.edges[band]
                val hi = layout.edges[band + 1]
                if (f < lo || f > hi) {
                    if (band + 1 < count && f >= hi) {
                        while (band + 1 < count && f >= layout.edges[band + 1]) band++
                    }
                    row[band] += m / (hi - lo)
                } else {
                    row[band] += m
                }
            }
            for (b in 0 until count) row[b] *= kFactor
            return row
        }
    }
}

private class BandLayout(
    val edges: DoubleArray,
    val parent: IntArray,
    val binWidth: Double,
) {
    val count: Int get() = max(0, edges.size - 1)

    val centres: DoubleArray
        get() = DoubleArray(count) { sqrt(edges[it] * edges[it + 1]) }

    val widths: DoubleArray
        get() = DoubleArray(count) { edges[it + 1] - edges[it] }

    val densityScale: DoubleArray
        get() {
            val res = DoubleArray(count)
            val w = widths
            for (i in 0 until count) {
                val p = min(max(parent[i], 0), 5)
                if (binWidth <= 0) {
                    val pw = Tuning.baseEdges[p + 1] - Tuning.baseEdges[p]
                    res[i] = pw / w[i]
                } else {
                    val selfBins = binCount(edges[i], edges[i + 1])
                    val parentLo = if (p == 0) edges[0] else Tuning.baseEdges[p]
                    val parentBins = binCount(parentLo, Tuning.baseEdges[p + 1])
                    res[i] = parentBins / selfBins
                }
            }
            return res
        }

    fun binCount(lo: Double, hi: Double): Double {
        if (binWidth <= 0) return 1.0
        val first = ceil(lo / binWidth)
        val last = ceil(hi / binWidth)
        return max(1.0, last - first)
    }

    fun isWholeParentBand(index: Int): Boolean {
        if (index >= parent.size) return false
        val p = min(max(parent[index], 0), 5)
        return kotlin.math.abs(edges[index] - Tuning.baseEdges[p]) < 0.01 &&
            kotlin.math.abs(edges[index + 1] - Tuning.baseEdges[p + 1]) < 0.01
    }

    companion object {
        /** 在 6 段锚点间按 log2 频率做 smoothstep 插值 */
        fun smoothCal(v: DoubleArray, f: Double): Double {
            if (v.size < 6) return v.getOrElse(0) { 0.0 }
            val anchors = DoubleArray(6) {
                ln(sqrt(Tuning.baseEdges[it] * Tuning.baseEdges[it + 1])) / ln(2.0)
            }
            val x = ln(max(f, 1e-9)) / ln(2.0)
            if (x <= anchors[0]) return v[0]
            if (x >= anchors[5]) return v[5]
            for (i in 0 until 5) {
                if (x < anchors[i + 1]) {
                    val t = (x - anchors[i]) / (anchors[i + 1] - anchors[i])
                    val s = t * t * (3.0 - 2.0 * t)
                    return v[i] + (v[i + 1] - v[i]) * s
                }
            }
            return v[5]
        }

        /** n 频段布局：n<=6 直接用基准边；否则按八度占比细分各父段 */
        fun make(n: Int, binWidth: Double, lowEdge: Double = Tuning.multiBandLowEdge): BandLayout {
            val base = Tuning.baseEdges
            if (n <= 6) {
                return BandLayout(
                    base.copyOf(),
                    IntArray(base.size - 1) { it },
                    binWidth,
                )
            }
            val lo0 = min(max(lowEdge, 20.0), base[1] * 0.9)
            val lows = DoubleArray(6) { if (it == 0) lo0 else base[it] }

            val firstBin = { p: Int -> ceil(lows[p] / binWidth - 1e-9).toInt() }
            val lastBin = { p: Int -> ceil(base[p + 1] / binWidth - 1e-9).toInt() }

            val avail = IntArray(6) { p -> max(1, lastBin(p) - firstBin(p)) }
            val oct = DoubleArray(6) { p -> ln(base[p + 1] / lows[p]) / ln(2.0) }
            val totalOct = oct.sum()

            val ideal = DoubleArray(6) { p -> n * oct[p] / totalOct }
            val alloc = IntArray(6) { p -> min(max(1, floor(ideal[p]).toInt()), avail[p]) }
            val carry = DoubleArray(6) { p -> ideal[p] - floor(ideal[p]) }
            var delta = n - alloc.sum()

            while (delta > 0) {
                var best = -1
                var maxCarry = Double.NEGATIVE_INFINITY
                for (p in 0 until 6) {
                    if (alloc[p] < avail[p] && carry[p] > maxCarry) {
                        maxCarry = carry[p]
                        best = p
                    }
                }
                if (best == -1) break
                alloc[best] += 1
                carry[best] -= 1
                delta -= 1
            }
            while (delta < 0) {
                var best = -1
                var minCarry = Double.POSITIVE_INFINITY
                for (p in 0 until 6) {
                    if (alloc[p] > 1 && carry[p] < minCarry) {
                        minCarry = carry[p]
                        best = p
                    }
                }
                if (best == -1) break
                alloc[best] -= 1
                carry[best] += 1
                delta += 1
            }
            while (delta > 0) {
                var best = -1
                var minRatio = Double.POSITIVE_INFINITY
                for (p in 0 until 6) {
                    val ratio = oct[p] / alloc[p]
                    if (ratio < minRatio) {
                        minRatio = ratio
                        best = p
                    }
                }
                if (best == -1) break
                alloc[best] += 1
                delta -= 1
            }

            val edges = mutableListOf<Double>()
            val parent = mutableListOf<Int>()
            for (p in 0 until 6) {
                val lo = lows[p]
                val hi = base[p + 1]
                val b0 = firstBin(p)
                val b1 = lastBin(p)
                val m = max(1, min(alloc[p], max(1, b1 - b0)))

                val bounds = mutableListOf(b0)
                for (j in 1 until m) {
                    val hz = lo * (hi / lo).pow(j.toDouble() / m)
                    var b = ceil(hz / binWidth - 1e-9).toInt()
                    b = max(b, bounds.last() + 1)
                    b = min(b, b1 - (m - j))
                    bounds.add(b)
                }
                bounds.add(b1)

                for (j in 0 until m) {
                    val e = if (j == 0) lo else bounds[j] * binWidth
                    edges.add(min(max(e, lo), hi))
                    parent.add(p)
                }
            }
            edges.add(base[6])
            return BandLayout(edges.toDoubleArray(), parent.toIntArray(), binWidth)
        }
    }
}

private class SpectrumChain(layout: BandLayout) {
    val gain: DoubleArray
    val exponent: DoubleArray
    val punch: DoubleArray
    private val history: Array<DoubleArray>
    private val slow: DoubleArray
    val output: FloatArray

    init {
        val centres = layout.centres
        gain = DoubleArray(centres.size) { BandLayout.smoothCal(Tuning.gains, centres[it]) }
        exponent = DoubleArray(centres.size) { BandLayout.smoothCal(Tuning.exponents, centres[it]) }
        punch = DoubleArray(centres.size) { BandLayout.smoothCal(Tuning.punch, centres[it]) }
        val n = max(1, layout.count)
        history = arrayOf(DoubleArray(n), DoubleArray(n), DoubleArray(n))
        slow = DoubleArray(n)
        output = FloatArray(n)
    }

    fun step(acc: DoubleArray, dt: Double): FloatArray {
        val n = output.size
        if (n == 0) return output

        // 1. 逐段动态范围归一
        val value = DoubleArray(n) { i ->
            val energy = if (i < acc.size) acc[i] else 0.0
            val raw = energy * gain[i]
            max(0.0, raw).pow(exponent[i]).coerceIn(0.0, 1.0)
        }

        // 2. 慢包络（安静段检测）
        val stepDt = dt.coerceIn(0.001, 0.2)
        val alpha = 1.0 - exp(-stepDt / max(1e-6, Tuning.slowTau))
        for (i in 0 until n) slow[i] += (value[i] - slow[i]) * alpha

        // 3. 对 3 抽头参考包络的起音提升
        val smoothed = DoubleArray(n)
        for (k in Tuning.referenceKernel.indices) {
            val weight = Tuning.referenceKernel[k]
            val src = history[min(k, 2)]
            for (i in 0 until n) smoothed[i] += weight * src[i]
        }
        val low = Tuning.deadbandLow
        val high = Tuning.deadbandHigh
        for (i in 0 until n) {
            val rise = max(0.0, value[i] - smoothed[i])
            val gate = (1.0 - slow[i] / max(1e-6, Tuning.gateLow)).coerceIn(0.0, 1.0)
            val amount = punch[i] * gate + Tuning.punchBase
            val shape = if (high > low) ((rise - low) / (high - low)).coerceIn(0.0, 1.0) else 1.0
            output[i] = (value[i] + amount * rise * shape).coerceIn(0.0, 1.0).toFloat()
        }

        // 4. 历史轮换（最新在前）
        history[2] = history[1]
        history[1] = history[0]
        history[0] = value
        return output
    }

    fun reset() {
        history.forEach { it.fill(0.0) }
        slow.fill(0.0)
        output.fill(0f)
    }
}

/**
 * 高层频谱分析器：pushSamples 喂单声道 PCM，step(dt) 推进动力学并返回归一化频段值。
 * 采样率变化需重建实例（bin 宽随之变）。
 */
class SpectrumAnalyzer(
    val bandCount: Int = 6,
    val sampleRate: Double = 48000.0,
) {
    private val ringBuffer = RingBuffer()
    private val fft = RealFFT()
    private val windowBuf = FloatArray(FFT_SIZE)
    private val baseLayout: BandLayout
    private val layout: BandLayout
    private val chain: SpectrumChain
    private val binWidth = sampleRate / FFT_SIZE

    init {
        baseLayout = BandLayout(
            Tuning.baseEdges.copyOf(),
            IntArray(Tuning.baseEdges.size - 1) { it },
            binWidth,
        )
        layout = BandLayout.make(bandCount, binWidth)
        chain = SpectrumChain(layout)
    }

    fun pushSamples(pcm: FloatArray) = ringBuffer.push(pcm)

    fun step(dt: Double): FloatArray {
        ringBuffer.getLatest(windowBuf)
        val mags = fft.computeMagnitudes(windowBuf)
        if (mags.isEmpty()) return chain.step(DoubleArray(bandCount), dt)

        // 粗 6 段基线
        val baseMags = RealFFT.bands(mags, binWidth, baseLayout, false)
        val coarseSize = min(6, baseMags.size)
        val coarse = DoubleArray(coarseSize) { baseMags[it] / Tuning.windowCalibration[it] }

        val acc: DoubleArray
        if (bandCount <= 6) {
            acc = coarse
        } else {
            val rows = RealFFT.bands(mags, binWidth, layout, true)
            val weights = layout.densityScale
            acc = DoubleArray(layout.count) { i ->
                val p = min(max(layout.parent[i], 0), 5)
                val scale = Tuning.windowCalibration[p]
                if (layout.isWholeParentBand(i)) {
                    coarse[p]
                } else {
                    rows[i] * weights[i] / scale * Tuning.subBandTrim
                }
            }
        }
        return chain.step(acc, dt)
    }

    fun reset() {
        ringBuffer.reset()
        chain.reset()
    }
}
