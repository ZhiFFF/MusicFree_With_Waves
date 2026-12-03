# 更新日志

本文件记录相对上游项目的改动。上游来源与作者见 `NOTICE.md`。

## 2026-12 · Android 端改进版

基于 **maotoumao/MusicFree**（AGPL-3.0）。

### 新增

- **状态栏灵动胶囊**：在状态栏区域显示频谱胶囊浮层（左侧封面、右侧频谱、点按回 App），
  可加厚覆盖挖孔区域；频谱直接由原生 PCM 通道驱动，不经 JS。
- **导出音乐数据**：设置 → 下载 →「导出音乐数据」进入独立页面，按「已下载 / 本地音乐」列出歌曲，
  点单曲选择导出方式：导出音乐、导出 LRC、导出音乐和 LRC；经系统目录选择器写入所选文件夹。
- **时间打轴**：编辑歌词页 ⋮ 菜单新增「时间打轴」模式，逐行显示歌词，播放中点行首时间按钮
  把该行标记为当前播放位置；顶栏提供播放 / 暂停键，便于同页操作。
- **编辑封面**：单曲「更多」面板新增「编辑封面」，选图后进入裁剪页，在虚线框内拖动 / 双指缩放，
  确认后框内部分成为封面，并在播放页、迷你条、胶囊等处统一生效。
- **悬浮歌词纵向位置输入**：在滑杆旁增加百分数输入框，支持 0.1% 精度，与滑杆双向同步。

### 移除

- 播放页「评论」入口（封面工具行与溢出菜单）。
- 歌词页「时间偏移」入口（底层 `[offset:]` 标签解析保留，不影响既有数据）。

### 构建

- `npx tsc --noEmit` 通过。
- `gradlew app:assembleRelease` 通过，产物：`app-arm64-v8a-release.apk`、`app-universal-release.apk` 等。

## 2026-12 · 桌面端改进版（MusicFreeDesktop）

基于 **maotoumao/MusicFreeDesktop**（AGPL-3.0），<https://github.com/maotoumao/MusicFreeDesktop>。

### 新增

- **频谱胶囊动效**：全屏播放页与播放栏加入胶囊频谱，依赖 `@apple-like-waves/core` 1.1.0 与
  `@apple-like-waves/canvas` 1.1.0（MIT，kmgccc）。
- **频谱桥接**：新增 `spectrumBridge` 并接入 `audioController` 的 `play` / `setSinkId`，
  由 Web Audio 图驱动频谱，输出设备切换时同步至 `AudioContext`。
- **Windows 安装包**：`forge.config.ts` 增加 `MakerSquirrel` 配置，产物为 Setup.exe。

### 构建

- `npm install` 后使用 `npm start` 开发运行、`npm run make` 打包。
- 未改动部分保持上游原样。

## 第三方组件：apple-like-waves（MIT）

- `@apple-like-waves/core` 1.1.0（kmgccc，MIT）作为 **Android 端**的频谱分析依赖被打包引用
  （`android-app/vendor/apple-like-waves-core-1.1.0.tgz`）。
- 桌面端通过 npm 引入 `@apple-like-waves/core` 与 `@apple-like-waves/canvas`。
- 该组件以 MIT 发布，作者与许可证独立于上述两个 AGPL 项目，详见 `LICENSE-MIT` 与 `NOTICE.md`。
