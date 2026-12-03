/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
import { useEffect, useRef } from 'react';
import { cn } from '@common/cn';
import { PlayerState } from '@common/constant';
import {
    createSpectrumAnalyzer,
    recommendedBandCount,
    type SpectrumAnalyzer,
} from '@apple-like-waves/core';
import { AlwaveCanvasRenderer } from '@apple-like-waves/canvas';
import spectrumBridge from '@renderer/mainWindow/core/trackPlayer/spectrumBridge';
import { usePlayerState } from '@renderer/mainWindow/core/trackPlayer/hooks';
import './index.scss';

export interface SpectrumCapsulesProps {
    className?: string;
    /** 固定频段数（默认 6）；开启 autoWidth 时作为下限 */
    bandCount?: number;
    /** 按容器宽度自动计算频段数（6–36） */
    autoWidth?: boolean;
    /** 胶囊颜色（CSS 颜色值），缺省跟随元素前景色 */
    color?: string;
    /** 封面 URL：提供时胶囊内嵌模糊封面，缺省为纯色 */
    artworkUrl?: string | null;
}

/**
 * SpectrumCapsules — alwave 胶囊频谱组件
 *
 * 自包含 rAF 驱动循环：从 spectrumBridge 读取 PCM → 分析 → 弹簧渲染。
 * 未接入音频或暂停时胶囊平滑收缩为圆点。
 */
export function SpectrumCapsules({
    className,
    bandCount = 6,
    autoWidth = false,
    color,
    artworkUrl,
}: SpectrumCapsulesProps) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const rendererRef = useRef<AlwaveCanvasRenderer | null>(null);
    const analyzerRef = useRef<SpectrumAnalyzer | null>(null);
    /** analyzer 创建时的采样率 / 频段数，漂移时重建 */
    const analyzerKeyRef = useRef('');

    const playerState = usePlayerState();
    const playingRef = useRef(false);
    playingRef.current = playerState === PlayerState.Playing;

    const colorRef = useRef(color);
    colorRef.current = color;

    // ── 渲染器与帧循环 ──
    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        const renderer = new AlwaveCanvasRenderer(canvas, { bandCount });
        rendererRef.current = renderer;

        const ensureAnalyzer = (): SpectrumAnalyzer => {
            const sampleRate = spectrumBridge.sampleRate;
            const count = renderer.bandCount;
            const key = `${count}@${sampleRate}`;
            if (!analyzerRef.current || analyzerKeyRef.current !== key) {
                analyzerRef.current = createSpectrumAnalyzer({ bandCount: count, sampleRate });
                analyzerKeyRef.current = key;
            }
            return analyzerRef.current;
        };

        const syncColor = () => {
            if (colorRef.current) {
                renderer.setColor(colorRef.current);
            } else {
                const resolved = getComputedStyle(canvas).color;
                if (resolved) renderer.setColor(resolved);
            }
        };
        syncColor();
        // 主题色可能随主题包切换，低频轮询前景色
        const colorTimer = window.setInterval(syncColor, 500);

        const resizeObserver = new ResizeObserver(() => {
            renderer.resize();
            if (autoWidth) {
                const recommended = recommendedBandCount(canvas.clientWidth || 0);
                renderer.setBandCount(Math.min(36, Math.max(bandCount, recommended)));
            }
        });
        resizeObserver.observe(canvas);

        let raf = 0;
        let lastTimestamp = performance.now();
        const loop = (timestamp: number) => {
            raf = requestAnimationFrame(loop);
            const dt = Math.max(0.001, Math.min(1 / 30, (timestamp - lastTimestamp) / 1000));
            lastTimestamp = timestamp;

            const pcm = spectrumBridge.readSamples();
            let targets: number[];
            if (pcm) {
                const analyzer = ensureAnalyzer();
                analyzer.pushSamples(pcm);
                targets = analyzer.step(dt);
            } else {
                targets = new Array(renderer.bandCount).fill(0);
            }
            renderer.render(targets, dt, playingRef.current && pcm !== null);
        };
        raf = requestAnimationFrame(loop);

        return () => {
            cancelAnimationFrame(raf);
            resizeObserver.disconnect();
            window.clearInterval(colorTimer);
            rendererRef.current = null;
            analyzerRef.current = null;
            analyzerKeyRef.current = '';
        };
    }, [bandCount, autoWidth]);

    // ── 封面模式 ──
    useEffect(() => {
        const renderer = rendererRef.current;
        if (!renderer) return;
        if (!artworkUrl) {
            renderer.setArtwork(null);
            return;
        }
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => renderer.setArtwork(img);
        img.onerror = () => renderer.setArtwork(null);
        img.src = artworkUrl;
        return () => {
            img.onload = null;
            img.onerror = null;
        };
    }, [artworkUrl, bandCount, autoWidth]);

    return <canvas ref={canvasRef} className={cn('spectrum-capsules', className)} />;
}

export default SpectrumCapsules;
