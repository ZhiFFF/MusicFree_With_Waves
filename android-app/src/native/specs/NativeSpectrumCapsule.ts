/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
import { TurboModuleRegistry, type TurboModule } from 'react-native';

/**
 * 灵动胶囊悬浮窗（Android-only）：屏幕顶部黑底胶囊，左歌名 marquee + 右频谱。
 * 频谱 PCM 走 SpectrumTap 原生通道（DSP 全在原生），JS 只低频推歌名与播放态
 */
export interface Spec extends TurboModule {
    /** 创建胶囊浮层并开始接收 PCM；无悬浮窗权限 reject（core 已先查，此为兜底） */
    show(): Promise<void>;
    /** 销毁胶囊浮层并断开 PCM 通道 */
    hide(): Promise<void>;
    /** 推送当前曲目（歌名 / 歌手 / 封面地址，空串 = 无）；fire-and-forget */
    setTrack(title: string, artist: string, artwork: string): void;
    /** 推送播放态（false 时频谱平滑塌陷成圆点后停帧） */
    setPlaying(playing: boolean): void;
}

// Android-only：用 get（iOS 无此模块，getEnforcing 在 import 期即抛）；桥按平台守卫
export default TurboModuleRegistry.get<Spec>('NativeSpectrumCapsule');
