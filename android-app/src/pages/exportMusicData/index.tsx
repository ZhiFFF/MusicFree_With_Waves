/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * 导出音乐数据页：已下载 + 本地音乐的歌曲列表，点一首弹「导出音乐 / 导出 LRC / 导出音乐和 LRC」
 * 列表是只读的两个集合拼排（分区头 + 单曲行）；导出走 useSongExport（SAF 目录 + 批量复制）
 */
import { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppBar } from '@/components/layout/AppBar';
import { Screen } from '@/components/layout/Screen';
import { MediaList } from '@/components/ui/MediaList';
import { Text } from '@/components/ui/Text';
import { useDownloadedList } from '@/core/download';
import { useLocalMusicList } from '@/core/localMusic';
import { mediaMeta } from '@/core/mediaMeta';
import { layout, space } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useT } from '@/i18n';
import { MusicRow } from '@/widgets/MusicRow';
import { showActionSheetPanel } from '@/widgets/overlays/ActionSheetPanel';

import { useSongExport, type ExportTarget } from './hooks/useSongExport';

import type { MusicItem } from '@/types';

/** 列表行：分区头或一首歌（filePath 是该歌本机文件，导出音乐时作源） */
type Row =
    | { kind: 'header'; key: string; label: string }
    | { kind: 'song'; key: string; item: MusicItem; filePath?: string };

export default function ExportMusicDataScreen() {
    const t = useT();
    const back = useBackAction();
    const downloaded = useDownloadedList();
    const localList = useLocalMusicList();
    const { exporting, start } = useSongExport();

    const openSheet = useCallback(
        (target: ExportTarget) => {
            // 导出进行中不再开新一趟： SAF 挑选与复制都在途时重入会双双报错
            if (exporting) {
                return;
            }
            showActionSheetPanel({
                items: [
                    {
                        icon: 'disc-3',
                        label: t('exportMusicData.exportMusic'),
                        onPress: () => start(target, 'music'),
                    },
                    {
                        icon: 'captions',
                        label: t('exportMusicData.exportLyric'),
                        onPress: () => start(target, 'lyric'),
                    },
                    {
                        icon: 'list-music',
                        label: t('exportMusicData.exportBoth'),
                        onPress: () => start(target, 'both'),
                    },
                ],
            });
        },
        [exporting, start, t],
    );

    const rows = useMemo<Row[]>(() => {
        const next: Row[] = [];
        if (downloaded.length > 0) {
            next.push({
                kind: 'header',
                key: 'h-downloaded',
                label: t('exportMusicData.downloadedSection'),
            });
            for (const entry of downloaded) {
                next.push({
                    kind: 'song',
                    key: `d-${entry.mediaKey}`,
                    item: entry.item as MusicItem,
                    filePath: entry.file.path,
                });
            }
        }
        if (localList.length > 0) {
            next.push({
                kind: 'header',
                key: 'h-local',
                label: t('exportMusicData.localSection'),
            });
            for (const item of localList) {
                next.push({
                    kind: 'song',
                    key: `l-${item.platform}-${item.id}`,
                    item,
                    // 本地代表文件：同身份多副本取登记的第一份（与删除等判据同口径）
                    filePath: mediaMeta.getLocalFiles(item)[0]?.path,
                });
            }
        }
        return next;
    }, [downloaded, localList, t]);

    const renderRow = useCallback(
        ({ item: row }: { item: Row }) =>
            row.kind === 'header' ? (
                <View style={styles.sectionHeader}>
                    <Text size="sm" weight="medium" color="textSecondary">
                        {row.label}
                    </Text>
                </View>
            ) : (
                <MusicRow
                    item={row.item}
                    onPress={() =>
                        openSheet({ item: row.item, filePath: row.filePath })
                    }
                />
            ),
        [openSheet],
    );

    const keyExtractor = useCallback((row: Row) => row.key, []);

    return (
        <Screen edges={['bottom']}>
            <AppBar
                title={t('exportMusicData.title')}
                leading={back}
                contentWidth="list"
            />
            <MediaList
                data={rows}
                renderItem={renderRow}
                keyExtractor={keyExtractor}
                empty={{
                    icon: 'download',
                    title: t('exportMusicData.empty'),
                }}
            />
        </Screen>
    );
}

const styles = StyleSheet.create({
    sectionHeader: {
        paddingHorizontal: layout.screenGutter,
        paddingTop: space.lg,
        paddingBottom: space.xs,
    },
});
