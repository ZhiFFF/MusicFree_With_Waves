/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * 歌曲自定义封面的持久存放
 *
 * 系统选择器交付的图在 app cache（随时可被系统清掉），必须搬进持久目录才能长期引用。
 * 一歌一份定名文件：重选覆盖同一路径、不累积垃圾；返回的 uri 带时间戳 query，
 * 让按 uri 命中的图片缓存立即失效（同路径重选不刷新是这类功能的经典投诉）
 */
import {
    DocumentDirectoryPath,
    copyFile,
    mkdir,
} from '@dr.pogodin/react-native-fs';

import type { MediaRef } from '@/types';

const COVER_DIR = `${DocumentDirectoryPath}/covers`;

/** 把选中的封面图搬进持久目录，返回可长期引用的 file:// uri */
export async function persistCoverImage(
    ref: MediaRef,
    sourceUri: string,
): Promise<string> {
    await mkdir(COVER_DIR);
    const rawExt = (sourceUri.split('?')[0] ?? '').split('.').pop() ?? '';
    // 选择器按 image/* 过滤过，扩展名只作容器提示；认不出就按 jpg 存
    const ext = /^[a-zA-Z0-9]{2,5}$/.test(rawExt) ? rawExt : 'jpg';
    const safe = `${ref.platform}__${ref.id}`.replace(/[^a-zA-Z0-9_.-]/g, '_');
    const dest = `${COVER_DIR}/${safe}.${ext}`;
    await copyFile(sourceUri, dest);
    return `file://${dest}?v=${Date.now()}`;
}
