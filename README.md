# MusicFree_With_Waves

非官方改进版：Android 版 **MusicFree** 与桌面版 **MusicFreeDesktop**，加入基于 [apple-like-waves](https://github.com/kmgcc/apple-like-waves) 的频谱胶囊动效。

> 本项目与原作者无隶属关系，不代表官方发布。仓库仅包含客户端程序，不包含、不提供任何音乐内容或音源。

## 界面预览

<p align="center">
  <img src="docs/images/home.jpg" alt="主页展示" width="240" />
  <img src="docs/images/cover-edit.jpg" alt="编辑封面" width="240" />
  <img src="docs/images/lyric-timing.jpg" alt="时间打轴" width="240" />
  <br />
  <sub>主页展示 · 编辑封面 · 时间打轴</sub>
</p>

## 目录结构

| 路径 | 内容 | 许可证 |
| --- | --- | --- |
| `android-app/` | Android 版 MusicFree 改进版源码（React Native） | AGPL-3.0 |
| `desktop-app/` | 桌面版 MusicFreeDesktop 改进版源码（Electron） | AGPL-3.0 |
| `LICENSE` | GNU AGPL-3.0 全文 | AGPL-3.0 |
| `LICENSE-MIT` | MIT 许可证全文（apple-like-waves） | MIT |
| `NOTICE.md` | 来源、作者与修改声明 | — |
| `THIRD_PARTY_NOTICES.md` | 第三方组件许可清单 | — |
| `CHANGELOG.md` | 相对上游的改动摘要 | — |
| `RELEASE_CHECKLIST.md` | 发布前检查清单 | — |

## 协议与来源

| 项目 | 许可证 | 原作者 | 上游仓库 |
| --- | --- | --- | --- |
| 安卓版 MusicFree（改进） | AGPL-3.0 | **maotoumao** | <https://github.com/maotoumao/MusicFree> |
| 桌面版 MusicFreeDesktop（改进） | AGPL-3.0 | **maotoumao** | <https://github.com/maotoumao/MusicFreeDesktop> |
| apple-like-waves 频谱组件（依赖） | MIT | **kmgccc** | <https://github.com/kmgcc/apple-like-waves> |

- 两个 MusicFree 项目均由 **maotoumao** 开源，采用 AGPL-3.0。
- 安卓端内嵌 **kmgccc** 的 apple-like-waves 频谱核心（`android-app/vendor/apple-like-waves-core-1.1.0.tgz`）；
  桌面端通过 npm 依赖 `@apple-like-waves/core` 与 `@apple-like-waves/canvas`。该组件以 MIT 发布，
  因此本仓库同时保留 MIT 许可全文（`LICENSE-MIT`）。
- 本仓库是在上述项目基础上的**第三方改进版**。`MusicFree` 名称与 Logo 的相关权利归原作者所有。

## 改动概览

详见 [CHANGELOG.md](CHANGELOG.md)。主要改进：

- Android：状态栏「灵动胶囊」频谱浮层、导出音乐 / LRC、歌词时间打轴、编辑封面（拖动 + 双指缩放）、悬浮歌词纵向位置精确输入。
- 桌面端：全屏播放页与播放栏的频谱胶囊动效、Web Audio 频谱桥接、Windows Squirrel 安装包。

## 构建

### Android

需要 JDK 17 与 Android SDK：

```bash
cd android-app
npm install
cd android
./gradlew app:assembleRelease
```

产物位于 `android-app/android/app/build/outputs/apk/release/`。

### 桌面端

需要 Node.js 与对应平台的构建工具链：

```bash
cd desktop-app
npm install
npm start      # 开发运行
npm run make   # 打包安装包
```

## 合规说明

- AGPL-3.0：分发二进制时请同时提供本仓库对应的完整源码，并保留上游版权与许可声明；修改说明见 `NOTICE.md`。
- MIT：`LICENSE-MIT` 中的版权声明（kmgccc）与许可全文需随源码和二进制一并提供。
- 第三方组件：见 `THIRD_PARTY_NOTICES.md` 与 App 内「关于 → 开源许可」。

## 免责声明

- 本仓库仅包含客户端程序，**不包含、不提供任何音乐内容或音源**。
- 音乐内容与插件由用户自行添加与配置，请遵守当地法律法规与各平台服务条款。
- 软件按「现状」提供，不附带任何明示或暗示担保。
