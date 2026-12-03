/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/** 共享存储：app 与系统文件域之间的互操作（交付出去 / 定位交进来的 URI） */
import NativeSharedStorage from '@/native/specs/NativeSharedStorage';

/**
 * 把文件另存到系统「下载」目录，返回其在系统中的 URI
 * 同名自动改名而非覆盖；Android 9 及以下依赖已授予的存储权限，未授予则抛出
 */
export function saveToDownloads(
    sourcePath: string,
    fileName: string,
    mimeType: string,
): Promise<string> {
    return NativeSharedStorage.saveToDownloads(sourcePath, fileName, mimeType);
}

/**
 * 找出 fileLocation 背后可直接读取的本地路径；定位不到一律 null
 * 桥故障原样传播，由 core 决定记录与降级
 */
export async function findReadableFilePath(
    fileLocation: string,
): Promise<string | null> {
    const path = await NativeSharedStorage.findReadableFilePath(fileLocation);
    return path || null;
}

/** 待导出的一个文件：源绝对路径 + 目标目录里的展示名与 MIME */
export interface ExportFileItem {
    sourcePath: string;
    displayName: string;
    mimeType: string;
}

/**
 * 调系统目录选择器，返回已获持久读写授权的 tree URI
 * 用户取消抛 code = E_CANCELED，调用方静默收尾即可
 */
export function pickDirectory(): Promise<string> {
    return NativeSharedStorage.pickDirectory();
}

/** 批量导出到 treeUri 目录；单项失败不中断，返回成/败计数 */
export function exportFiles(
    treeUri: string,
    files: readonly ExportFileItem[],
): Promise<{ exported: number; failed: number }> {
    return NativeSharedStorage.exportFiles(treeUri, files);
}

/**
 * 从图片源裁出正方形并缩放，返回缓存里的 JPEG 绝对路径
 * 坐标为源图像素：左上 (x, y)、边长 size；输出 outSize 见方
 */
export function cropImage(
    sourcePath: string,
    x: number,
    y: number,
    size: number,
    outSize: number,
): Promise<string> {
    return NativeSharedStorage.cropImage(sourcePath, x, y, size, outSize);
}
