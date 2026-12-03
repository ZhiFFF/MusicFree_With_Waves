# 来源与修改声明（NOTICE）

本仓库为第三方改进版，包含 MusicFree（Android / 桌面）改进代码，并内嵌 apple-like-waves 频谱组件。
按 AGPL-3.0 与 MIT 的要求，特此声明来源、作者与修改情况。

## 1. 上游项目与作者

### 1.1 Android 版 MusicFree

- 项目名称：MusicFree
- 原作者：**maotoumao**
- 上游仓库：<https://github.com/maotoumao/MusicFree>
- 许可证：GNU Affero General Public License v3.0（全文见本目录 `LICENSE`）
- 本仓库用途：基于上游代码的 **Android 端改进版**

### 1.2 桌面版 MusicFreeDesktop

- 项目名称：MusicFreeDesktop
- 原作者：**maotoumao**
- 上游仓库：<https://github.com/maotoumao/MusicFreeDesktop>
- 许可证：GNU Affero General Public License v3.0（全文见本目录 `LICENSE`）
- 本仓库用途：基于上游代码的 **桌面端改进版**（源码位于本仓库 `desktop-app/`）

### 1.3 apple-like-waves 频谱组件（依赖）

- 项目名称：apple-like-waves（发布名 Alwave）
- 原作者：**kmgccc**
- 上游仓库：<https://github.com/kmgcc/apple-like-waves>
- 许可证：MIT（全文见本目录 `LICENSE-MIT`）
- 使用方式：
  - Android 端作为频谱核心依赖被打包引用（`android-app/vendor/apple-like-waves-core-1.1.0.tgz`），
    并参考其动效与频谱算法思路移植到原生实现；
  - 桌面端通过 npm 依赖 `@apple-like-waves/core`、`@apple-like-waves/canvas` 使用。
  - 该组件不是本仓库的发布主体，仅作为依赖出现。

## 2. AGPL-3.0 修改声明

依据 AGPL-3.0 第 5 条（a），对上游 MusicFree（Android）与 MusicFreeDesktop 的修改说明如下：

- **修改日期**：2026 年 12 月起
- **修改主体**：ZhiFFF（第三方改进版作者，<https://github.com/ZhiFFF/MusicFree_With_Waves>）
- **修改内容**：详见本目录 `CHANGELOG.md`，主要为客户端功能改进：
  - 状态栏「灵动胶囊」频谱悬浮窗（频谱、封面、点按回 App）
  - 悬浮歌词设置中的纵向位置精确输入
  - 播放页移除评论入口、歌词页移除时间偏移入口
  - 编辑歌词新增「时间打轴」模式（顶栏播放 / 暂停）
  - 「导出音乐数据」：按歌曲逐首导出音乐文件与 `.lrc` 歌词
  - 单曲「编辑封面」：选图后在虚线框内拖动 / 缩放裁切，全端封面统一生效
  - 桌面端（MusicFreeDesktop）：全屏播放页与播放栏频谱胶囊、Web Audio 频谱桥接、
    Windows Squirrel 安装包配置（详见 `CHANGELOG.md`）
- **对应源码**：本仓库 `android-app/` 与 `desktop-app/` 即完整对应源码；
  发布二进制时请同时提供本仓库地址。
- **保留声明**：未移除上游版权头、许可文件与 README 中的来源链接。

## 3. MIT 声明

apple-like-waves（Alwave）以 MIT 许可证发布，版权归 kmgccc 所有：

> Copyright (c) kmgccc

本仓库保留了该项目的版权声明与许可全文（`LICENSE-MIT`）。对 MIT 部分代码的任何修改、合并或再分发，
均需在副本或实质部分中保留上述版权声明与许可声明。

说明：上游快照中未附带 `LICENSE` 文件，MIT 全文依据其 README「本项目基于 MIT 许可证发布」的声明复现于此。

## 4. 非官方声明

- 本仓库**不是**官方发布，与原作者的官方仓库、官网、应用市场版本无关。
- `MusicFree` 名称与 Logo 的权利归原作者 **maotoumao** 所有；`apple-like-waves / Alwave` 名称归 **kmgccc** 所有。
- 请勿将本仓库的二进制描述为官方版本。

## 5. 联系方式

如原作者对署名方式或分发方式有异议，请通过本仓库 Issue 联系，我们会及时调整或停止分发。
