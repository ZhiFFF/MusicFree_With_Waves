/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
import { Canvas, RoundedRect } from '@shopify/react-native-skia';
import { recommendedBandCount } from '@apple-like-waves/core';
import { useEffect, useMemo, useRef } from 'react';
import {
    useDerivedValue,
    useSharedValue,
    type SharedValue,
} from 'react-native-reanimated';

import { PlaybackState, usePlaybackState } from '@/core/player';
import { retainSpectrum } from '@/core/spectrum';

/** —— 以下弹簧/几何与 @apple-like-waves/canvas 同算法（零 DOM 依赖故就地移植） —— */

interface SpringParams {
    /** = (2π) / (8.95 / duration) */
    response: number;
    damping: number;
}

function springFromDuration(duration: number, damping: number): SpringParams {
    const omega = 8.95 / Math.max(0.01, duration);
    return { response: (2.0 * Math.PI) / omega, damping };
}

/** 播放中：0.325s / 0.83；暂停塌陷：0.6s / 1.0（与调音表一致） */
const PLAY_SPRING = springFromDuration(0.325, 0.83);
const PAUSE_SPRING = springFromDuration(0.6, 1.0);

/** 二阶阻尼谐振子精确解（欠/临界/过阻尼三段） */
function springStep(
    position: number,
    velocity: number,
    target: number,
    omega: number,
    zeta: number,
    dt: number,
): { position: number; velocity: number } {
    if (omega <= 0 || dt <= 0) {
        return { position, velocity };
    }
    const d0 = position - target;
    const edge = 0.0001;
    if (zeta < 1 - edge) {
        const omegaD = omega * Math.sqrt(Math.max(0, 1 - zeta * zeta));
        const e = Math.exp(-zeta * omega * dt);
        const cosw = Math.cos(omegaD * dt);
        const sinw = Math.sin(omegaD * dt);
        const b = (velocity + zeta * omega * d0) / Math.max(1e-12, omegaD);
        const d = e * (d0 * cosw + b * sinw);
        const v =
            e *
            (-zeta * omega * (d0 * cosw + b * sinw) +
                omegaD * (-d0 * sinw + b * cosw));
        return { position: target + d, velocity: v };
    }
    if (zeta <= 1 + edge) {
        const e = Math.exp(-omega * dt);
        const b = velocity + omega * d0;
        const d = (d0 + b * dt) * e;
        const v = (b - omega * (d0 + b * dt)) * e;
        return { position: target + d, velocity: v };
    }
    const s = Math.sqrt(Math.max(0, zeta * zeta - 1));
    const r1 = -omega * (zeta - s);
    const r2 = -omega * (zeta + s);
    const c2 = Math.abs(r2 - r1) > 1e-12 ? (velocity - r1 * d0) / (r2 - r1) : 0;
    const c1 = d0 - c2;
    const d = c1 * Math.exp(r1 * dt) + c2 * Math.exp(r2 * dt);
    const v = c1 * r1 * Math.exp(r1 * dt) + c2 * r2 * Math.exp(r2 * dt);
    return { position: target + d, velocity: v };
}

/** 多胶囊弹簧跟随器：dt 钳到 1/30s，内部以 120Hz 子步进 */
class SpringFollower {
    private positions: number[];
    private velocities: number[];

    constructor(private count: number) {
        this.positions = new Array(count).fill(0);
        this.velocities = new Array(count).fill(0);
    }

    step(targets: readonly number[], rawDt: number, spring: SpringParams): number[] {
        const dt = Math.max(0, Math.min(rawDt, 1 / 30));
        if (dt <= 0) {
            return this.positions;
        }
        const omega = (2 * Math.PI) / Math.max(0.001, spring.response);
        const zeta = spring.damping;
        let remaining = dt;
        while (remaining > 0) {
            const stepDt = Math.min(remaining, 1 / 120);
            const limit = Math.min(this.count, targets.length);
            for (let i = 0; i < limit; i++) {
                const next = springStep(
                    this.positions[i] ?? 0,
                    this.velocities[i] ?? 0,
                    targets[i] ?? 0,
                    omega,
                    zeta,
                    stepDt,
                );
                this.positions[i] = next.position;
                this.velocities[i] = next.velocity;
            }
            remaining -= stepDt;
        }
        return this.positions;
    }
}

/** 布局几何（worklet 内每帧读取，须可序列化纯数据） */
interface CapsuleGeometry {
    barWidth: number;
    spacing: number;
    minHeight: number;
    maxBarHeight: number;
    originX: number;
    centerY: number;
    widthExpansion: number;
}

function makeGeometry(
    width: number,
    height: number,
    count: number,
    capsuleWidth: number,
    capsuleSpacing: number,
    maxHeightRatio: number,
    widthExpansion: number,
): CapsuleGeometry {
    const n = Math.max(1, count);
    const totalWidth = n * capsuleWidth + Math.max(0, n - 1) * capsuleSpacing;
    return {
        barWidth: capsuleWidth,
        spacing: capsuleSpacing,
        minHeight: capsuleWidth,
        maxBarHeight: height * maxHeightRatio,
        originX: (width - totalWidth) * 0.5,
        centerY: height * 0.5,
        widthExpansion,
    };
}

interface BandProps {
    index: number;
    bars: SharedValue<number[]>;
    geom: CapsuleGeometry;
    color: string;
}

/** 单根胶囊：frame 在 UI 线程按 bars 派生，不回 JS */
function Band({ index, bars, geom, color }: BandProps) {
    const x = useDerivedValue(() => {
        'worklet';
        const v = Math.min(1, Math.max(0, bars.value[index] ?? 0));
        const w = geom.barWidth * (1 + geom.widthExpansion * v);
        const cx = geom.originX + index * (geom.barWidth + geom.spacing) + geom.barWidth * 0.5;
        return cx - w * 0.5;
    });
    const y = useDerivedValue(() => {
        'worklet';
        const v = Math.min(1, Math.max(0, bars.value[index] ?? 0));
        const h = geom.minHeight + (geom.maxBarHeight - geom.minHeight) * v;
        return geom.centerY - h * 0.5;
    });
    const width = useDerivedValue(() => {
        'worklet';
        const v = Math.min(1, Math.max(0, bars.value[index] ?? 0));
        return geom.barWidth * (1 + geom.widthExpansion * v);
    });
    const height = useDerivedValue(() => {
        'worklet';
        const v = Math.min(1, Math.max(0, bars.value[index] ?? 0));
        return geom.minHeight + (geom.maxBarHeight - geom.minHeight) * v;
    });
    const r = useDerivedValue(() => width.value * 0.5);
    return <RoundedRect x={x} y={y} width={width} height={height} r={r} color={color} />;
}

export interface SpectrumCapsulesProps {
    /** 组件宽（pt），用于布局与推荐频段数 */
    width: number;
    height: number;
    /** 频段数；缺省按宽度推荐（基线 6 根，每 28pt 加 1） */
    bandCount?: number;
    color?: string;
    capsuleWidth?: number;
    capsuleSpacing?: number;
    maxHeightRatio?: number;
}

/**
 * 苹果风胶囊频谱（alwave）：PCM 走原生旁路，FFT/包络在 JS（@apple-like-waves/core），
 * 弹簧跟随每帧回写 shared value，Skia 在 UI 线程绘制。暂停时平滑塌陷成圆点。
 */
export function SpectrumCapsules({
    width,
    height,
    bandCount,
    color = '#ffffff',
    capsuleWidth = 4,
    capsuleSpacing = 3,
    maxHeightRatio = 0.9,
}: SpectrumCapsulesProps) {
    const count = useMemo(
        () => Math.max(1, bandCount ?? recommendedBandCount(width)),
        [bandCount, width],
    );
    const geom = useMemo(
        () =>
            makeGeometry(
                width,
                height,
                count,
                capsuleWidth,
                capsuleSpacing,
                maxHeightRatio,
                0.145,
            ),
        [width, height, count, capsuleWidth, capsuleSpacing, maxHeightRatio],
    );

    const bars = useSharedValue<number[]>(new Array(count).fill(0));
    const playbackState = usePlaybackState();
    const playingRef = useRef(false);
    useEffect(() => {
        playingRef.current = playbackState === PlaybackState.Playing;
    }, [playbackState]);

    useEffect(() => {
        const session = retainSpectrum(count);
        const follower = new SpringFollower(count);
        const zeros = new Array(count).fill(0);
        let raf = 0;
        let last = performance.now();
        const tick = () => {
            const now = performance.now();
            const dt = (now - last) / 1000;
            last = now;
            const playing = playingRef.current;
            const targets = playing ? session.step(dt) : zeros;
            const positions = follower.step(
                targets,
                dt,
                playing ? PLAY_SPRING : PAUSE_SPRING,
            );
            bars.value = positions.slice();
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(raf);
            session.release();
        };
        // bars 为稳定 shared value；count 变化整体重建会话与跟随器
    }, [count, bars]);

    const indices = useMemo(() => Array.from({ length: count }, (_, i) => i), [count]);

    return (
        <Canvas style={{ width, height }}>
            {indices.map(i => (
                <Band key={i} index={i} bars={bars} geom={geom} color={color} />
            ))}
        </Canvas>
    );
}
