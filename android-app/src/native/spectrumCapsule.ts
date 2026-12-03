/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * 灵动胶囊原生桥适配层：包裹裸 codegen spec（`./specs/NativeSpectrumCapsule`）。
 * 纯桥、无副作用；正式代码经 core/spectrumCapsule 用，禁直接 import `./specs`
 * Android-only：非 Android 桥为 no-op；Android 缺模块（注册/打包错误）调用时抛错暴露、不静默
 */
import { Platform } from 'react-native';

import Native from './specs/NativeSpectrumCapsule';

const supported = Platform.OS === 'android';

/** Android 上取原生模块；缺失（注册/打包错误）抛错暴露，不静默 */
function requireNative(): NonNullable<typeof Native> {
    if (!Native) {
        throw new Error(
            'NativeSpectrumCapsule 未注册：Android 期望存在此 TurboModule',
        );
    }
    return Native;
}

/** 灵动胶囊桥把手：Android 透传原生；非 Android no-op */
export const spectrumCapsule = {
    show: (): Promise<void> =>
        supported ? requireNative().show() : Promise.resolve(),
    hide: (): Promise<void> =>
        supported ? requireNative().hide() : Promise.resolve(),
    setTrack: (title: string, artist: string, artwork: string): void => {
        if (supported) {
            requireNative().setTrack(title, artist, artwork);
        }
    },
    setPlaying: (playing: boolean): void => {
        if (supported) {
            requireNative().setPlaying(playing);
        }
    },
};
