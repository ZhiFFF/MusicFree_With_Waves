/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * SpectrumBridge — 音频频谱桥（单例）
 *
 * 把 WebAudioController 的 HTMLAudioElement 接入 Web Audio 图：
 *   MediaElementSource → AnalyserNode → AudioContext.destination
 * 对外只暴露时域 PCM 读取能力，不持有任何分析状态；
 * 各频谱组件（全屏播放页 / 底部播放栏）各自维护独立的 analyzer 实例。
 *
 * 注意：createMediaElementSource 之后元素的输出永久改道 Web Audio 图，
 * AudioContext 若处于 suspended 状态会导致无声，因此 attach 必须与 resume 配对。
 */
class SpectrumBridge {
    private audioCtx: AudioContext | null = null;
    private analyserNode: AnalyserNode | null = null;
    private sourceNode: MediaElementAudioSourceNode | null = null;
    private attachedElement: HTMLAudioElement | null = null;
    private pcmBuffer: Float32Array<ArrayBuffer> | null = null;

    /** 是否已接入 Web Audio 图 */
    get isAttached(): boolean {
        return this.attachedElement !== null;
    }

    /** 分析采样率（未 attach 时返回 48000 占位） */
    get sampleRate(): number {
        return this.audioCtx?.sampleRate ?? 48000;
    }

    /**
     * 把 audio 元素接入 Web Audio 图（幂等，仅首次生效）。
     * 应在用户手势上下文（如 play()）中调用，以保证 AudioContext 能立即 resume。
     */
    attach(audio: HTMLAudioElement): void {
        if (this.attachedElement === audio) {
            this.resume();
            return;
        }
        if (this.attachedElement) return; // 已绑定其他元素，不重复接入

        const AudioContextClass =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextClass) return;

        this.audioCtx = new AudioContextClass();
        this.analyserNode = this.audioCtx.createAnalyser();
        // alwave 自行做标定 FFT，这里只要原始时域数据
        this.analyserNode.fftSize = 2048;
        this.analyserNode.smoothingTimeConstant = 0;

        this.sourceNode = this.audioCtx.createMediaElementSource(audio);
        this.sourceNode.connect(this.analyserNode);
        this.analyserNode.connect(this.audioCtx.destination);

        this.pcmBuffer = new Float32Array(this.analyserNode.fftSize);
        this.attachedElement = audio;

        // 播放事件与全局手势兜底 resume，避免 suspended 导致无声
        audio.addEventListener('playing', this.resume);
        window.addEventListener('pointerdown', this.resume);
        window.addEventListener('keydown', this.resume);

        this.resume();
    }

    /** 恢复 AudioContext（自动播放策略下可能被挂起） */
    resume = (): void => {
        if (this.audioCtx && this.audioCtx.state !== 'running') {
            this.audioCtx.resume().catch(() => {});
        }
    };

    /**
     * 读取当前时域 PCM（浮点 [-1, 1]）。
     * 未 attach 时返回 null，调用方应渲染静止状态。
     */
    readSamples(target?: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> | null {
        if (!this.analyserNode) return null;
        const buf = target ?? this.pcmBuffer!;
        this.analyserNode.getFloatTimeDomainData(buf);
        return buf;
    }

    /** 输出设备切换转发到 AudioContext（元素 setSinkId 在接入图后不再生效） */
    setSinkId(deviceId: string): void {
        const ctx = this.audioCtx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
        if (ctx && typeof ctx.setSinkId === 'function') {
            ctx.setSinkId(deviceId).catch(() => {});
        }
    }
}

const spectrumBridge = new SpectrumBridge();
export default spectrumBridge;
