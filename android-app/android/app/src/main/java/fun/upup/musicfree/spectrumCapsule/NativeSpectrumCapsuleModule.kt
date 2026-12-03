/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 频谱部分改编自 apple-like-waves，Copyright (c) kmgccc，MIT（见 LICENSE-MIT）
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
package `fun`.upup.musicfree.spectrumCapsule

import android.provider.Settings
import androidx.media3.common.util.UnstableApi
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.module.annotations.ReactModule
import `fun`.upup.musicfree.specs.NativeSpectrumCapsuleSpec

/**
 * 灵动胶囊 TurboModule：show/hide 管控悬浮窗（show 前置校验悬浮窗权限），
 * setTrack/setPlaying 为低频内容推送；频谱 PCM 走 SpectrumTap 原生通道，不过 JS。
 * NativeSpectrumCapsuleSpec 由 codegen 生成，首次 build 后才存在
 */
@UnstableApi
@ReactModule(name = NativeSpectrumCapsuleModule.NAME)
class NativeSpectrumCapsuleModule(reactContext: ReactApplicationContext) :
    NativeSpectrumCapsuleSpec(reactContext) {

    private var window: SpectrumCapsuleWindow? = null

    override fun show(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                if (!Settings.canDrawOverlays(reactApplicationContext)) {
                    promise.reject(
                        "spectrum_capsule_no_permission",
                        "未授予悬浮窗权限",
                    )
                    return@runOnUiThread
                }
                ensureWindow().show()
                promise.resolve(null)
            } catch (e: Exception) {
                promise.reject("spectrum_capsule_show_failed", e)
            }
        }
    }

    override fun hide(promise: Promise) {
        UiThreadUtil.runOnUiThread {
            try {
                window?.hide()
                promise.resolve(null)
            } catch (e: Exception) {
                promise.reject("spectrum_capsule_hide_failed", e)
            }
        }
    }

    override fun setTrack(title: String, artist: String, artwork: String) {
        UiThreadUtil.runOnUiThread {
            // 胶囊只展示封面；歌名 / 歌手参数保留给 spec 兼容
            window?.setTrack(artwork)
        }
    }

    override fun setPlaying(playing: Boolean) {
        UiThreadUtil.runOnUiThread {
            window?.setPlaying(playing)
        }
    }

    private fun ensureWindow(): SpectrumCapsuleWindow =
        window ?: SpectrumCapsuleWindow(reactApplicationContext).also { window = it }

    override fun invalidate() {
        UiThreadUtil.runOnUiThread {
            window?.dispose()
            window = null
        }
        super.invalidate()
    }

    companion object {
        const val NAME = "NativeSpectrumCapsule"
    }
}
