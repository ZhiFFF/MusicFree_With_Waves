/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * 打轴视图：逐行显示歌词，点行首时间钮把该行首个时间标签改为当前播放位置
 * 只动时间标签、不动文本；无标签的行点按时在行首补一个；元标签行（[ti:] 等）与空行不可打轴
 * 文本改动经 onApply 走草稿的外部改写路径（立即同步、画布重挂），保存仍走页面底部既有保存条
 */
import { useMemo } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/ui/Text';
import { player, useProgress } from '@/core/player';
import { layout, opacity, radius, space, useColors } from '@/design';
import { useT } from '@/i18n';

/** 行内时间标签：[mm:ss] / [mm:ss.xx] / [mm:ss.xxx]（分钟不限两位，兼容长时长） */
const TIME_TAG = /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/;
/** 元标签行（[ti:] [ar:] [offset:] 等）：首个方括号里不是数字即元标签 */
const META_LINE = /^\s*\[(?!\d)/;

interface TimingLine {
    raw: string;
    /** 首个时间标签的展示文本（不含括号）；无则 null */
    tag: string | null;
    /** 去掉全部时间标签后的正文 */
    text: string;
    /** 空行与元标签行不给时间钮 */
    stampable: boolean;
}

/** 秒 → LRC 时间标签文本 mm:ss.xx（厘秒） */
function formatTag(seconds: number): string {
    const total = Math.max(0, seconds);
    const m = Math.floor(total / 60);
    const s = Math.floor(total % 60);
    const cs = Math.floor((total * 100) % 100);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function TimingView({
    lyricText,
    onApply,
}: {
    /** 草稿正文快照（进入打轴前已强制同步，戳记后立即重同步） */
    lyricText: string;
    onApply: (next: string) => void;
}) {
    const t = useT();
    const colors = useColors();
    const { position } = useProgress();

    const lines = useMemo<TimingLine[]>(
        () =>
            lyricText.split('\n').map(raw => {
                const match = raw.match(TIME_TAG);
                const text = raw
                    .replace(new RegExp(TIME_TAG.source, 'g'), '')
                    .trim();
                return {
                    raw,
                    tag: match ? match[0].slice(1, -1) : null,
                    text,
                    stampable: text !== '' && !META_LINE.test(raw),
                };
            }),
        [lyricText],
    );

    const stamp = (index: number): void => {
        const target = lines[index];
        if (!target?.stampable) {
            return;
        }
        // 戳记读引擎的实时位置而非进度 atom：atom 按 tick 更新，打轴要的是按下那一刻
        const tag = `[${formatTag(player.getProgress().position)}]`;
        const next = lines.map((line, i) =>
            i === index
                ? line.tag
                    ? line.raw.replace(TIME_TAG, tag)
                    : `${tag}${line.raw}`
                : line.raw,
        );
        onApply(next.join('\n'));
    };

    return (
        <View style={styles.root}>
            {/* 播放位置参考行：引擎 tick 粒度，仅作参照；戳记用的是按下时的实时值 */}
            <View style={styles.header}>
                <Text size="sm" color="textSecondary">
                    {t('editLyric.timingHint')}
                </Text>
                <Text size="sm" color="textSecondary">
                    {formatTag(position)}
                </Text>
            </View>
            <FlatList
                data={lines}
                keyExtractor={(_, index) => String(index)}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item, index }) =>
                    item.stampable ? (
                        <View style={styles.row}>
                            <Pressable
                                onPress={() => stamp(index)}
                                accessibilityRole="button"
                                accessibilityLabel={t(
                                    'editLyric.timingStamp',
                                    { line: item.text },
                                )}
                                style={({ pressed }) => [
                                    styles.stampButton,
                                    {
                                        backgroundColor: item.tag
                                            ? colors.surfaceVariant
                                            : colors.primary,
                                    },
                                    pressed && { opacity: opacity.pressed },
                                ]}
                            >
                                <Text
                                    size="sm"
                                    color={item.tag ? 'text' : 'onPrimary'}
                                >
                                    {item.tag ?? '--:--.--'}
                                </Text>
                            </Pressable>
                            <Text style={styles.lineText} numberOfLines={1}>
                                {item.text}
                            </Text>
                        </View>
                    ) : (
                        <View style={styles.row}>
                            <View style={styles.stampPlaceholder} />
                            <Text
                                size="sm"
                                color="textDisabled"
                                style={styles.lineText}
                                numberOfLines={1}
                            >
                                {item.raw.trim()}
                            </Text>
                        </View>
                    )
                }
            />
        </View>
    );
}

const styles = StyleSheet.create({
    root: {
        flex: 1,
        width: '100%',
        maxWidth: layout.listContentMaxWidth,
        alignSelf: 'center',
        paddingHorizontal: layout.screenGutter,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: space.md,
        paddingVertical: space.sm,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.sm,
        minHeight: layout.hitTarget,
    },
    stampButton: {
        minWidth: 76,
        minHeight: 36,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: radius.sm,
        paddingHorizontal: space.sm,
    },
    // 与按钮同宽占位：元标签行的正文与歌词行对齐
    stampPlaceholder: {
        minWidth: 76,
    },
    lineText: {
        flex: 1,
    },
});
