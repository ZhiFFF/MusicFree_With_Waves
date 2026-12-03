/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
import { AppState } from 'react-native';
import {
    createSpectrumAnalyzer,
    type SpectrumAnalyzer,
} from '@apple-like-waves/core';

import { audioEngine } from '@/native/audioEngine';

/**
 * 频谱会话：一处频谱 UI 对应一个会话（独立 bandCount 的 analyzer）。
 * PCM 由原生旁路统一推流，桥扇出给所有会话；原生开关按引用计数 + 前后台状态同步。
 */
export interface SpectrumSession {
    /** 分析当前缓冲并推进包络动力学，返回 [0,1] 的频段目标值 */
    step(dt: number): number[];
    setBandCount(count: number): void;
    release(): void;
}

interface SessionEntry {
    bandCount: number;
    analyzer: SpectrumAnalyzer;
}

/** 原生抽取目标 22.05kHz；实际采样率以首个 onPcm 事件为准 */
const DEFAULT_SAMPLE_RATE = 22050;

const sessions = new Set<SessionEntry>();
let sampleRate = DEFAULT_SAMPLE_RATE;
let pcmSub: (() => void) | null = null;
let appStateSub: { remove(): void } | null = null;
let appActive = AppState.currentState === 'active';

function syncNativeSwitch(): void {
    audioEngine.setSpectrumEnabled(sessions.size > 0 && appActive);
}

function ensurePipeline(): void {
    if (!pcmSub) {
        pcmSub = audioEngine.onPcm((samples, rate) => {
            if (rate > 0 && rate !== sampleRate) {
                // 换歌换采样率：重建 analyzer（丢弃已缓冲历史，瞬间重铺）
                sampleRate = rate;
                for (const entry of sessions) {
                    entry.analyzer = createSpectrumAnalyzer({
                        bandCount: entry.bandCount,
                        sampleRate: rate,
                    });
                }
            }
            for (const entry of sessions) {
                entry.analyzer.pushSamples(samples);
            }
        });
    }
    if (!appStateSub) {
        // 退后台即关旁路：rAF 停了没人消费，PCM 纯浪费
        appStateSub = AppState.addEventListener('change', state => {
            appActive = state === 'active';
            syncNativeSwitch();
        });
    }
}

/** 申请一处频谱数据源；release 后计数归零即停原生旁路 */
export function retainSpectrum(bandCount: number): SpectrumSession {
    ensurePipeline();
    const entry: SessionEntry = {
        bandCount,
        analyzer: createSpectrumAnalyzer({ bandCount, sampleRate }),
    };
    sessions.add(entry);
    syncNativeSwitch();

    let released = false;
    return {
        step: dt => entry.analyzer.step(dt),
        setBandCount: count => {
            const n = Math.max(1, Math.floor(count));
            if (n === entry.bandCount) {
                return;
            }
            entry.bandCount = n;
            entry.analyzer = createSpectrumAnalyzer({
                bandCount: n,
                sampleRate,
            });
        },
        release: () => {
            if (released) {
                return;
            }
            released = true;
            sessions.delete(entry);
            syncNativeSwitch();
        },
    };
}
