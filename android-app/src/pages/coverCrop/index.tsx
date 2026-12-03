/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
/**
 * 封面裁剪页：虚线方框内拖动 / 双指缩放图片，确定后框内部分成为封面
 *
 * 手势用 RN 原生触摸事件（responder）而非手势库：单指/双指切换、双指间距都在 JS 侧直接读
 * `nativeEvent.touches`，不依赖各版本手势库对 pinch 组合的行为差异。
 * 图片按 cover 比例铺满方框（scale=1 即刚好盖住），scale ∈ [1, 4]，位移钳制在「图片始终盖住方框」内。
 * 确认时把方框反算回源图像素坐标，交给原生裁切
 */
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useEffect, useRef, useState } from 'react';
import {
    Image as RNImage,
    StyleSheet,
    View,
    type GestureResponderEvent,
} from 'react-native';
import Animated, {
    useAnimatedStyle,
    useSharedValue,
} from 'react-native-reanimated';
import { useWindowDimensions } from 'react-native';

import { showToast } from '@/components/overlay';
import { AppBar } from '@/components/layout/AppBar';
import { Screen } from '@/components/layout/Screen';
import { Image } from '@/components/ui/Image';
import { Text } from '@/components/ui/Text';
import { mediaMeta } from '@/core/mediaMeta';
import { layout, space, useColors } from '@/design';
import { useBackAction } from '@/hooks/useBackAction';
import { useT } from '@/i18n';
import { persistCoverImage } from '@/infra/coverStore';
import { cropImage } from '@/infra/sharedStorage';

/** 路由参数：已复制到 app cache 的选图 + 目标歌曲身份（直接可序列化，不走 stash） */
export interface CoverCropParams {
    uri: string;
    platform: string;
    id: string;
}

/** 封面输出边长（px）：封面展示最大也就播放页一方，512 足够且文件小 */
const OUT_SIZE = 512;
/** 缩放上限：刚好盖住的 4 倍，再大都是噪点 */
const MAX_SCALE = 4;

interface Transform {
    s: number;
    x: number;
    y: number;
}

interface TouchPoint {
    id: number;
    x: number;
    y: number;
}

export default function CoverCropScreen() {
    const t = useT();
    const colors = useColors();
    const back = useBackAction();
    const { width: windowWidth } = useWindowDimensions();
    const { uri, platform, id } =
        useRoute<RouteProp<{ CoverCrop: CoverCropParams }, 'CoverCrop'>>()
            .params;

    const boxSize = Math.min(windowWidth - 64, 320);
    const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(
        null,
    );
    const [saving, setSaving] = useState(false);

    // 源图尺寸：裁剪坐标系的基准；读不到就没法裁，报错退出
    useEffect(() => {
        let alive = true;
        RNImage.getSize(
            uri,
            (w, h) => {
                if (alive) {
                    setImgSize({ w, h });
                }
            },
            () => {
                showToast(t('coverCrop.failed'), { type: 'error' });
                back.onPress();
            },
        );
        return () => {
            alive = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [uri]);

    // 当前变换的权威值放 ref（触摸事件与确认都读它），共享值只负责驱动渲染
    const tf = useRef<Transform>({ s: 1, x: 0, y: 0 });
    const scale = useSharedValue(1);
    const tx = useSharedValue(0);
    const ty = useSharedValue(0);
    /** 上次事件时的触点集合：用于识别手指数变化、重设手势锚点 */
    const lastTouches = useRef<TouchPoint[]>([]);
    /** 本次手势的起点快照 */
    const anchor = useRef<{
        mode: 'none' | 'pan' | 'pinch';
        tf: Transform;
        point?: TouchPoint;
        distance?: number;
        mid?: { x: number; y: number };
    }>({ mode: 'none', tf: { s: 1, x: 0, y: 0 } });

    // cover 铺排：短边恰好撑满方框；fit 是 源图像素 → 显示 dp 的换算率
    const fit = imgSize ? boxSize / Math.min(imgSize.w, imgSize.h) : 1;
    const dispW = imgSize ? imgSize.w * fit : 0;
    const dispH = imgSize ? imgSize.h * fit : 0;

    const applyTransform = (next: Transform) => {
        tf.current = next;
        scale.value = next.s;
        tx.value = next.x;
        ty.value = next.y;
    };

    /** 位移钳制在「图片始终盖住方框」范围内 */
    const clamp = (s: number): { x: number; y: number } => {
        const maxX = Math.max(0, (dispW * s - boxSize) / 2);
        const maxY = Math.max(0, (dispH * s - boxSize) / 2);
        return {
            x: Math.min(maxX, Math.max(-maxX, tf.current.x)),
            y: Math.min(maxY, Math.max(-maxY, tf.current.y)),
        };
    };

    const readTouches = (evt: GestureResponderEvent): TouchPoint[] =>
        evt.nativeEvent.touches.map((touch, index) => ({
            id: touch.identifier ?? index,
            x: touch.pageX,
            y: touch.pageY,
        }));

    const distanceOf = (a: TouchPoint, b: TouchPoint) =>
        Math.hypot(a.x - b.x, a.y - b.y);
    const midOf = (a: TouchPoint, b: TouchPoint) => ({
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
    });

    const onGrant = (evt: GestureResponderEvent) => {
        const touches = readTouches(evt);
        lastTouches.current = touches;
        anchor.current = { mode: 'none', tf: { ...tf.current } };
        if (touches.length >= 2) {
            const a = touches[0];
            const b = touches[1];
            if (a && b) {
                anchor.current = {
                    mode: 'pinch',
                    tf: { ...tf.current },
                    distance: distanceOf(a, b),
                    mid: midOf(a, b),
                };
            }
        } else {
            anchor.current = {
                mode: 'pan',
                tf: { ...tf.current },
                point: {
                    id: -1,
                    x: evt.nativeEvent.pageX,
                    y: evt.nativeEvent.pageY,
                },
            };
        }
    };

    const onMove = (evt: GestureResponderEvent) => {
        if (!imgSize) {
            return;
        }
        const touches = readTouches(evt);
        const prev = lastTouches.current;
        lastTouches.current = touches;
        // 手指数变化（单指↔双指）：以当前变换为新锚点重来，避免跳变
        const countChanged = touches.length !== prev.length;
        if (countChanged) {
            onGrant(evt);
            return;
        }

        if (touches.length >= 2) {
            const a = touches[0];
            const b = touches[1];
            if (!a || !b) {
                return;
            }
            const distance = distanceOf(a, b);
            const mid = midOf(a, b);
            const current = anchor.current;
            if (current.mode !== 'pinch') {
                anchor.current = {
                    mode: 'pinch',
                    tf: { ...tf.current },
                    distance,
                    mid,
                };
                return;
            }
            const startDistance = current.distance || distance || 1;
            const ratio = distance / startDistance;
            const s = Math.min(
                MAX_SCALE,
                Math.max(1, current.tf.s * ratio),
            );
            // 双指中点同时参与平移：捏合时两指整体移动也能挪图
            const startMid = current.mid ?? mid;
            const x = current.tf.x + (mid.x - startMid.x);
            const y = current.tf.y + (mid.y - startMid.y);
            tf.current = { s, x, y };
            const bounded = clamp(s);
            applyTransform({ s, x: bounded.x, y: bounded.y });
            return;
        }

        if (touches.length === 1) {
            const touch = touches[0];
            if (!touch) {
                return;
            }
            const current = anchor.current;
            if (current.mode !== 'pan') {
                anchor.current = {
                    mode: 'pan',
                    tf: { ...tf.current },
                    point: touch,
                };
                return;
            }
            const start = current.point ?? touch;
            tf.current = {
                s: current.tf.s,
                x: current.tf.x + (touch.x - start.x),
                y: current.tf.y + (touch.y - start.y),
            };
            const bounded = clamp(current.tf.s);
            applyTransform({
                s: current.tf.s,
                x: bounded.x,
                y: bounded.y,
            });
        }
    };

    const onRelease = () => {
        lastTouches.current = [];
        anchor.current = { mode: 'none', tf: { ...tf.current } };
    };

    const imageStyle = useAnimatedStyle(() => ({
        transform: [
            { translateX: tx.value },
            { translateY: ty.value },
            { scale: scale.value },
        ],
    }));

    const confirm = async () => {
        if (!imgSize || saving) {
            return;
        }
        setSaving(true);
        try {
            const { s, x, y } = tf.current;
            // 方框 → 源图像素：先除掉当前缩放回到 cover 铺排坐标，再除以 fit 回像素
            const xImg = (dispW - boxSize / s) / 2 - x / s;
            const yImg = (dispH - boxSize / s) / 2 - y / s;
            const px = Math.round(xImg / fit);
            const py = Math.round(yImg / fit);
            const size = Math.round(boxSize / s / fit);
            const cropped = await cropImage(uri, px, py, size, OUT_SIZE);
            const coverUri = await persistCoverImage(
                { platform, id },
                `file://${cropped}`,
            );
            if (!mediaMeta.setCoverOverride({ platform, id }, coverUri)) {
                throw new Error('setCoverOverride rejected');
            }
            showToast(t('musicItemOptionsPanel.coverUpdated'), {
                type: 'success',
            });
            back.onPress();
        } catch {
            showToast(t('coverCrop.failed'), { type: 'error' });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Screen>
            <AppBar
                title={t('coverCrop.title')}
                leading={back}
                contentWidth="list"
                actions={[
                    {
                        label: t('common.confirm'),
                        onPress: () => {
                            confirm().catch(() => {});
                        },
                        disabled: !imgSize || saving,
                    },
                ]}
            />
            <View style={styles.body}>
                {/* 虚线框即取景窗：框外不留图像，所见即所得 */}
                <View
                    onStartShouldSetResponder={() => true}
                    onMoveShouldSetResponder={() => true}
                    onResponderTerminationRequest={() => false}
                    onResponderGrant={onGrant}
                    onResponderMove={onMove}
                    onResponderRelease={onRelease}
                    onResponderTerminate={onRelease}
                    style={[
                        styles.box,
                        {
                            width: boxSize,
                            height: boxSize,
                            borderColor: colors.primary,
                        },
                    ]}
                >
                    {imgSize ? (
                        <Animated.View
                            pointerEvents="none"
                            style={[
                                styles.imageWrap,
                                {
                                    width: dispW,
                                    height: dispH,
                                    left: (boxSize - dispW) / 2,
                                    top: (boxSize - dispH) / 2,
                                },
                                imageStyle,
                            ]}
                        >
                            <Image
                                source={uri}
                                style={styles.fill}
                                transition={0}
                            />
                        </Animated.View>
                    ) : null}
                </View>
                <Text size="sm" color="textSecondary" style={styles.hint}>
                    {t('coverCrop.hint')}
                </Text>
            </View>
        </Screen>
    );
}

const styles = StyleSheet.create({
    body: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.lg,
        paddingHorizontal: layout.screenGutter,
    },
    box: {
        overflow: 'hidden',
        borderWidth: 2,
        borderStyle: 'dashed',
    },
    imageWrap: {
        position: 'absolute',
    },
    fill: {
        width: '100%',
        height: '100%',
    },
    hint: {
        textAlign: 'center',
    },
});
