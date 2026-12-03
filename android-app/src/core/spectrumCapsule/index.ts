/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * 灵动胶囊协调器（Android-only 副作用 core）：把 config 的开关同步到原生胶囊浮层，
 * 把当前歌名 / 播放态低频推给原生；频谱 PCM 走 SpectrumTap 原生通道，不经 JS
 * config 是配置真相；仅 enable/disable 走本模块命令（enable 带 overlay 权限副作用）
 * enable 先查权限再持久化，无权限发「权限请求」事件让 UI 引导授权
 */
import { AppState } from 'react-native';

import { mediaMeta } from '@/core/mediaMeta';
import { os } from '@/infra/device';
import systemGates from '@/infra/systemGates';
import { isPlaybackActive } from '@/native/audioEngine';
import { spectrumCapsule as nativeSpectrumCapsule } from '@/native/spectrumCapsule';

import type { IConfig } from '@/core/config';
import type { IPlayer } from '@/core/player';
import type { MusicItem } from '@/types';

/** 影响胶囊的配置项 */
const SPECTRUM_CAPSULE_KEYS = ['spectrumCapsule.enabled'] as const;

/** 灵动胶囊协调器端口：由 bootstrap 启动，随进程存活 */
export interface ISpectrumCapsule {
    /** 启动：订阅 config / 当前歌 / 播放态 + AppState，据 config 与权限调谐胶囊；幂等；非 Android 空操作 */
    setup(): void;
    /** 停止：退订、失效在途、隐藏胶囊；幂等（主要供测试，生产随进程存活） */
    dispose(): void;
    /** 开启：查 overlay 权限，有则持久化（订阅触发显示）、无则发权限请求事件引导；防连点；非 Android 空操作 */
    enable(): Promise<void>;
    /** 关闭：持久化 enabled=false（订阅触发收起），并作废在途 enable */
    disable(): void;
    /** 订阅「enable 无 overlay 权限、需引导授权」：返回退订 */
    subscribePermissionRequest(cb: () => void): () => void;
}

/** 构造注入依赖 */
export interface SpectrumCapsuleDeps {
    config: IConfig;
    player: IPlayer;
}

export class SpectrumCapsule implements ISpectrumCapsule {
    readonly #config: IConfig;
    readonly #player: IPlayer;

    #started = false;
    #disposed = false;
    /** 原生窗口是否已显示（仅 native show 成功后置真） */
    #isShown = false;
    /** 下次调谐需重查 overlay 权限（回前台设：权限可能在系统设置里被撤销） */
    #recheckPermission = false;
    /** 调谐是否在进行中；配合 #dirty 串行化，防异步权限查询与快速开关竞态 */
    #reconciling = false;
    #dirty = false;
    /** 在途 enable 的代次（null=无在途，兼作防连点） */
    #enablingToken: number | null = null;
    #tokenSeq = 0;
    #currentMusic: MusicItem | null = null;
    #playing = false;
    #unsubs: Array<() => void> = [];
    #permissionRequestCbs = new Set<() => void>();

    constructor(deps: SpectrumCapsuleDeps) {
        this.#config = deps.config;
        this.#player = deps.player;
    }

    setup(): void {
        if (os !== 'android' || this.#started) {
            return;
        }
        this.#started = true;
        try {
            this.#unsubs.push(
                this.#config.subscribe(SPECTRUM_CAPSULE_KEYS, () =>
                    this.#requestReconcile(),
                ),
            );
            this.#unsubs.push(
                this.#player.subscribeCurrentMusic(item => {
                    const needsReconcile =
                        (this.#currentMusic === null) !== (item === null) ||
                        !this.#isShown;
                    this.#currentMusic = item;
                    this.#pushTrack();
                    if (needsReconcile) {
                        this.#requestReconcile();
                    }
                }),
            );
            this.#unsubs.push(
                this.#player.subscribePlaybackState(state => {
                    this.#playing = isPlaybackActive(state);
                    if (this.#isShown) {
                        nativeSpectrumCapsule.setPlaying(this.#playing);
                    }
                }),
            );
            const appStateSub = AppState.addEventListener('change', state => {
                // 回前台重查权限并调谐：overlay 权限可能在系统设置里被撤销
                if (state === 'active') {
                    this.#recheckPermission = true;
                    this.#requestReconcile();
                }
            });
            this.#unsubs.push(() => appStateSub.remove());
        } catch (e) {
            this.#teardownSubs();
            this.#started = false;
            throw e;
        }
        this.#requestReconcile();
    }

    async enable(): Promise<void> {
        if (os !== 'android' || this.#disposed) {
            return;
        }
        if (this.#config.get('spectrumCapsule.enabled') ?? false) {
            return;
        }
        if (this.#enablingToken !== null) {
            return;
        }
        const token = ++this.#tokenSeq;
        this.#enablingToken = token;
        try {
            let granted: boolean;
            try {
                granted = await systemGates.canDrawOverlays();
            } catch {
                return;
            }
            if (this.#enablingToken !== token || this.#disposed) {
                return;
            }
            if (granted) {
                this.#config.set('spectrumCapsule.enabled', true);
            } else {
                this.#emitPermissionRequest();
            }
        } finally {
            if (this.#enablingToken === token) {
                this.#enablingToken = null;
            }
        }
    }

    disable(): void {
        this.#enablingToken = null;
        this.#config.set('spectrumCapsule.enabled', false);
    }

    subscribePermissionRequest(cb: () => void): () => void {
        this.#permissionRequestCbs.add(cb);
        return () => {
            this.#permissionRequestCbs.delete(cb);
        };
    }

    #emitPermissionRequest(): void {
        this.#permissionRequestCbs.forEach(cb => cb());
    }

    dispose(): void {
        this.#disposed = true;
        this.#dirty = false;
        this.#enablingToken = null;
        this.#permissionRequestCbs.clear();
        this.#teardownSubs();
        if (this.#isShown) {
            this.#isShown = false;
            nativeSpectrumCapsule.hide().catch(() => {});
        }
    }

    #teardownSubs(): void {
        this.#unsubs.forEach(u => u());
        this.#unsubs = [];
    }

    #requestReconcile(): void {
        if (this.#disposed) {
            return;
        }
        this.#dirty = true;
        if (!this.#reconciling) {
            this.#runReconcile().catch(() => {});
        }
    }

    async #runReconcile(): Promise<void> {
        this.#reconciling = true;
        try {
            while (this.#dirty && !this.#disposed) {
                this.#dirty = false;
                try {
                    await this.#reconcileOnce();
                } catch {
                    // 调谐失败：吞掉，等下次事件再试
                }
            }
        } finally {
            this.#reconciling = false;
        }
    }

    async #reconcileOnce(): Promise<void> {
        const recheck = this.#recheckPermission;
        this.#recheckPermission = false;
        if (!this.#shouldShow()) {
            await this.#ensureHidden();
            return;
        }
        if (!this.#isShown || recheck) {
            const granted = await systemGates.canDrawOverlays();
            if (this.#disposed || !this.#shouldShow()) {
                return;
            }
            if (!granted) {
                this.#config.set('spectrumCapsule.enabled', false);
                await this.#ensureHidden();
                return;
            }
        }
        if (!this.#isShown) {
            await nativeSpectrumCapsule.show();
            this.#isShown = true;
            if (this.#disposed || !this.#shouldShow()) {
                await this.#ensureHidden();
                return;
            }
            // 建窗前无窗口可推，show 成功后补推当前曲目与播放态
            this.#pushTrack();
            nativeSpectrumCapsule.setPlaying(this.#playing);
        }
    }

    /** best-effort 收起窗口（幂等） */
    async #ensureHidden(): Promise<void> {
        if (!this.#isShown) {
            return;
        }
        this.#isShown = false;
        await nativeSpectrumCapsule.hide().catch(() => {});
    }

    /** 显示条件：开关开 且 有当前歌（暂停 / 停止照显，频谱自行塌陷停帧） */
    #shouldShow(): boolean {
        return (
            (this.#config.get('spectrumCapsule.enabled') ?? false) &&
            this.#currentMusic !== null
        );
    }

    #pushTrack(): void {
        if (!this.#isShown) {
            return;
        }
        const m = this.#currentMusic;
        // 用户上传封面优先于来源默认封面（与 UI 各展示点同一条判据）
        const artwork = m
            ? (mediaMeta.getCoverOverride(m) ??
              (typeof m.artwork === 'string' ? m.artwork : ''))
            : '';
        nativeSpectrumCapsule.setTrack(
            typeof m?.title === 'string' ? m.title : '',
            typeof m?.artist === 'string' ? m.artist : '',
            artwork,
        );
    }
}

/** 裸对象 live-binding：由 app/container 装配（无 UI 消费者，仅 bootstrap 启动） */
export let spectrumCapsule: ISpectrumCapsule;

/** 仅供 app/container 调用：装配 spectrumCapsule 单例 */
export function provideSpectrumCapsule(instance: ISpectrumCapsule): void {
    spectrumCapsule = instance;
}
