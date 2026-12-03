# 第三方组件许可说明

本项目包含或依赖以下第三方组件。发布源码与二进制时，请一并保留本说明及相应许可文本。

## 1. 频谱核心（Android / 桌面端依赖）

| 组件 | 版本 | 许可证 | 作者 / 来源 |
| --- | --- | --- | --- |
| `@apple-like-waves/core`（频谱分析核心） | 1.1.0 | MIT | kmgccc · <https://github.com/kmgcc/apple-like-waves> |
| `@apple-like-waves/canvas`（Canvas 胶囊渲染） | 1.1.0 | MIT | kmgccc · 同上 |

> Android 端以 `android-app/vendor/apple-like-waves-core-1.1.0.tgz` 打包引用；桌面端通过 npm 依赖引入。

## 2. Android 运行时与框架（代表性清单）

| 组件 | 许可证 |
| --- | --- |
| AndroidX（Core / Activity / Media3 ExoPlayer、MediaSession、DataSource） | Apache-2.0 |
| React Native、React | MIT |
| Expo 模块（expo-image、expo-document-picker、expo-clipboard 等） | MIT |
| react-native-gesture-handler / reanimated / screens / safe-area-context / svg / pager-view 等 | MIT |
| @shopify/flash-list | MIT |
| @shopify/react-native-skia | BSD-3-Clause |
| react-native-mmkv | BSD-3-Clause |
| lucide 图标集（lucide-static / SVG 资源） | ISC |
| @dr.pogodin/react-native-fs | MIT |
| react-native-nitro-modules | MIT |

> 上表为代表性组件，非完整清单。完整依赖与许可证文本由脚本
> `scripts/licenses.mjs` 生成，运行时可在 App 内「关于 → 开源许可」查看
> （数据源：`src/utils/thirdPartyLicenses.generated.ts`）。

> 另：`android-app/cpp/taglib-engine/third_party/taglib` 内置 TagLib 源码，
> 采用 LGPL-2.1 / MPL-1.1，许可全文见该目录下 `COPYING.LGPL`、`COPYING.MPL`。

## 3. 桌面端（MusicFreeDesktop 改版）

- 基于 **maotoumao/MusicFreeDesktop**（AGPL-3.0）修改，<https://github.com/maotoumao/MusicFreeDesktop>。
- 桌面端依赖以其 `desktop-app/package.json` 与锁文件为准；除上表频谱组件外，主要为 Electron、
  React 及 Electron Forge（MIT）等，发布时需同步提供对应源码与许可文本。
- 完整依赖与许可证可在 `desktop-app` 内按上游方式生成/查看。

## 4. 二进制分发注意事项

1. **Apache-2.0**（AndroidX / Media3）：分发 APK 时需保留许可文本与 NOTICE（如上游提供）。
2. **MIT / ISC / BSD**：在应用内提供可访问的许可清单页面即视为满足署名要求；本 App 已内置该页面。
3. **AGPL-3.0**：见根目录 `LICENSE` 与 `NOTICE.md`，需同时提供完整对应源码。
4. 若增删依赖，请在发布前重新生成许可清单（`npm run licenses`）并更新本文件。

## 5. 无音乐内容声明

本项目不包含任何音乐、音频文件或音源服务；所有内容均由用户通过插件自行配置，与上述组件无关。
