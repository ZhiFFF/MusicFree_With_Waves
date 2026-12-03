/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * 逐首导出：一首歌的音乐文件与 / 或歌词（.lrc），复制到用户在系统选择器里选的文件夹
 *
 * 流程：先备好要出的文件（歌词取「当前生效的那份」、写缓存临时 .lrc）→ SAF 选目录 →
 * 原生批量复制。歌词取不到只影响歌词本身：音乐照出；反过来「只要歌词而没词」则整次取消
 */
import {
    CachesDirectoryPath,
    mkdir,
    unlink,
    writeFile,
} from '@dr.pogodin/react-native-fs';
import { useCallback, useState } from 'react';

import { showToast } from '@/components/overlay';
import { lyric as lyricCore } from '@/core/lyric';
import { useT } from '@/i18n';
import { exportFiles, pickDirectory } from '@/infra/sharedStorage';

import type { ExportFileItem } from '@/infra/sharedStorage';
import type { MusicItem } from '@/types';

export type ExportMode = 'music' | 'lyric' | 'both';

/** 导出对象：item 用于取词与兜底命名；filePath 是本机音乐文件（下载条目 / 本地代表文件） */
export interface ExportTarget {
    item: MusicItem;
    filePath?: string;
}

/** 容器扩展名 → MIME；拿不准的一律 octet-stream，系统按字节复制不会坏 */
const AUDIO_MIME: Record<string, string> = {
    mp3: 'audio/mpeg',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    wav: 'audio/wav',
    wma: 'audio/x-ms-wma',
};

function mimeOf(extension: string): string {
    return AUDIO_MIME[extension] ?? 'application/octet-stream';
}

/** 文件绝对路径 → 不含扩展名的基名：音乐与歌词同名相邻，播放器才能自动配上词 */
function baseNameOf(path: string): string {
    const fileName = path.split(/[\\/]/).pop() ?? 'music';
    const dot = fileName.lastIndexOf('.');
    return dot > 0 ? fileName.slice(0, dot) : fileName;
}

export function useSongExport() {
    const t = useT();
    const [exporting, setExporting] = useState(false);

    const start = useCallback(
        (target: ExportTarget, mode: ExportMode) => {
            const run = async () => {
                const files: ExportFileItem[] = [];
                const tempPaths: string[] = [];
                const wantMusic = mode !== 'lyric';
                const wantLyric = mode !== 'music';

                // 基名：有文件随文件名（同名相邻），纯歌词回退到「歌手 - 歌名」
                const base = target.filePath
                    ? baseNameOf(target.filePath)
                    : [target.item.artist, target.item.title]
                          .filter(s => typeof s === 'string' && s.trim() !== '')
                          .join(' - ')
                          .replace(/[\\/:*?"<>|]/g, '_') || 'music';

                if (wantMusic) {
                    if (!target.filePath) {
                        showToast(t('exportMusicData.noFile'), {
                            type: 'warning',
                        });
                        return;
                    }
                    const ext = target.filePath.split('.').pop() ?? '';
                    files.push({
                        sourcePath: target.filePath,
                        displayName: `${base}.${ext}`,
                        mimeType: mimeOf(ext),
                    });
                }

                if (wantLyric) {
                    let rawLrc = '';
                    try {
                        const effective = await lyricCore.getEffectiveLyric(
                            target.item,
                        );
                        rawLrc = effective.text?.rawLrc ?? '';
                    } catch {
                        // 取词失败按无词处理
                    }
                    if (!rawLrc.trim()) {
                        showToast(t('exportMusicData.noLyric'), {
                            type: 'info',
                        });
                        // 音乐照出：模式含音乐时继续，只要歌词则整次结束
                        if (!wantMusic) {
                            return;
                        }
                    } else {
                        // SAF 只能复制文件，歌词文本先落缓存临时文件
                        const dir = `${CachesDirectoryPath}/musicfree-export`;
                        await mkdir(dir);
                        const tmp = `${dir}/${target.item.platform}_${String(target.item.id).replace(/[^a-zA-Z0-9_-]/g, '_')}.lrc`;
                        await writeFile(tmp, rawLrc, 'utf8');
                        tempPaths.push(tmp);
                        files.push({
                            sourcePath: tmp,
                            displayName: `${base}.lrc`,
                            mimeType: 'text/plain',
                        });
                    }
                }

                let treeUri: string;
                try {
                    treeUri = await pickDirectory();
                } catch (e) {
                    // 用户取消是正常分支，不给回执；临时文件仍要清
                    if ((e as { code?: string } | null)?.code !== 'E_CANCELED') {
                        showToast(t('exportMusicData.failed'), { type: 'error' });
                    }
                    for (const path of tempPaths) {
                        await unlink(path).catch(() => undefined);
                    }
                    return;
                }

                try {
                    const result = await exportFiles(treeUri, files);
                    if (result.failed === 0) {
                        showToast(
                            t('exportMusicData.done', {
                                count: result.exported,
                            }),
                            { type: 'success' },
                        );
                    } else {
                        showToast(
                            t('exportMusicData.partial', {
                                exported: result.exported,
                                failed: result.failed,
                            }),
                            { type: 'warning' },
                        );
                    }
                } catch {
                    showToast(t('exportMusicData.failed'), { type: 'error' });
                } finally {
                    for (const path of tempPaths) {
                        await unlink(path).catch(() => undefined);
                    }
                }
            };

            setExporting(true);
            run()
                .catch(() =>
                    showToast(t('exportMusicData.failed'), { type: 'error' }),
                )
                .finally(() => setExporting(false));
        },
        [t],
    );

    return { exporting, start };
}
