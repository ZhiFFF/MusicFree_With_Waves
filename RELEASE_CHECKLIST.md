# 发布前检查清单

发布 GitHub Release 前逐项确认。

## 协议与署名

- [ ] 根目录存在 `LICENSE`（AGPL-3.0 全文）与 `LICENSE-MIT`（MIT 全文）
- [ ] `README.md` 明确标注上游项目与作者：maotoumao（MusicFree、MusicFreeDesktop，均 AGPL-3.0）、kmgccc（apple-like-waves，MIT）
- [ ] 说明 apple-like-waves 仅为 Android 端频谱依赖，不属于桌面端代码
- [ ] `NOTICE.md` 包含修改声明（修改日期、修改内容）与非官方声明
- [ ] 未删除上游版权头与来源链接
- [ ] App 内「关于」页可打开源码地址与开源许可页

## 源码与二进制

- [ ] Release 同时提供源码仓库地址（AGPL 对应源码），Android 与桌面端各自可获取
- [ ] 桌面端（MusicFreeDesktop 改版）同步发布其修改后的完整源码
- [ ] APK 命名包含版本号与架构（如 `app-arm64-v8a-release_vX.Y.Z.apk`）
- [ ] 校验 `npx tsc --noEmit` 与 `gradlew app:assembleRelease` 均通过
- [ ] 未上传签名私钥、`local.properties`、用户数据、日志
- [ ] 发布说明引用 `CHANGELOG.md`

## 第三方组件

- [ ] 依赖有增删时重新生成许可清单：`npm run licenses`
- [ ] `THIRD_PARTY_NOTICES.md` 与实际依赖一致
- [ ] Apache-2.0 组件（AndroidX / Media3）的许可可在应用内查看
- [ ] MIT 频谱组件（`@apple-like-waves/core`）的许可文本随源码分发（`LICENSE-MIT`）

## 内容合规

- [ ] 仓库不含任何音乐文件、音源地址或破解内容
- [ ] 发布说明声明「仅客户端，不含音乐内容」
- [ ] 不将本仓库描述为原作者官方版本
