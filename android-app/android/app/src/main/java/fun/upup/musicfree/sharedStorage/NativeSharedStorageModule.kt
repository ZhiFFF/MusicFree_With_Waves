/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
package `fun`.upup.musicfree.sharedStorage

import android.Manifest
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.system.Os
import android.system.OsConstants
import android.system.StructStat
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.module.annotations.ReactModule
import `fun`.upup.musicfree.BuildConfig
import `fun`.upup.musicfree.specs.NativeSharedStorageSpec
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.concurrent.Executors

/**
 * 共享存储桥：app 与系统文件域之间的互操作
 * 交付出去——Android 10 起走 MediaStore（免权限）；9 及以下直写公共目录，依赖已授予的存储权限
 * 定位进来——把系统交来的 URI 落到可读的真实路径
 * NativeSharedStorageSpec 由 codegen 生成，首次 build 后才存在
 */
@ReactModule(name = NativeSharedStorageModule.NAME)
class NativeSharedStorageModule(private val reactContext: ReactApplicationContext) :
    NativeSharedStorageSpec(reactContext) {

    // 备份文件可达数十 MB，TurboModule 方法在 JS 线程被调用，拷贝必须挪到后台
    private val executor = Executors.newSingleThreadExecutor()

    // 定位另起一路：provider 查询与开 fd 同样可能阻塞，且卡死的 provider 不该把后续请求一起堵住
    private val locatorExecutor = Executors.newCachedThreadPool()

    // SAF 目录选择在途的 promise：同时只允许一趟，结果经 ActivityEventListener 回来
    private var pendingPick: Promise? = null

    private val pickListener = object : BaseActivityEventListener() {
        override fun onActivityResult(
            activity: Activity,
            requestCode: Int,
            resultCode: Int,
            data: Intent?,
        ) {
            if (requestCode != REQUEST_PICK_DIRECTORY) {
                return
            }
            val promise = pendingPick
            pendingPick = null
            if (promise == null) {
                return
            }
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                promise.reject(ERROR_CANCELED, "directory pick cancelled")
                return
            }
            // 持久化授权：重启后导出仍可用；flags 里没给的权限 take 不到，按实际授予的取
            val flags = data.flags and (
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                )
            runCatching {
                reactContext.contentResolver.takePersistableUriPermission(uri, flags)
            }
            promise.resolve(uri.toString())
        }
    }

    init {
        reactContext.addActivityEventListener(pickListener)
    }

    override fun invalidate() {
        reactContext.removeActivityEventListener(pickListener)
        executor.shutdown()
        locatorExecutor.shutdownNow()
        super.invalidate()
    }

    override fun saveToDownloads(
        sourcePath: String,
        fileName: String,
        mimeType: String,
        promise: Promise,
    ) {
        executor.execute {
            try {
                val source = File(sourcePath)
                if (!source.isFile) {
                    throw IOException("source file not found: $sourcePath")
                }
                val uri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    publishViaMediaStore(source, fileName, mimeType)
                } else {
                    publishToPublicDir(source, fileName)
                }
                promise.resolve(uri)
            } catch (e: SecurityException) {
                // 与 I/O 故障区分开，调用方据此引导授权而不是提示磁盘问题
                promise.reject(ERROR_PERMISSION, e.message, e)
            } catch (e: Exception) {
                promise.reject(ERROR_SAVE, e.message, e)
            }
        }
    }

    /** Android 10+：插入 MediaStore 再写入；IS_PENDING 置位期间只有本应用能打开 */
    private fun publishViaMediaStore(
        source: File,
        fileName: String,
        mimeType: String,
    ): String {
        val resolver = reactContext.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, fileName)
            put(MediaStore.Downloads.MIME_TYPE, mimeType)
            put(MediaStore.Downloads.IS_PENDING, 1)
        }
        val collection = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val uri = resolver.insert(collection, values)
            ?: throw IOException("MediaStore refused to create $fileName")

        try {
            val output = resolver.openOutputStream(uri)
                ?: throw IOException("cannot open output stream for $fileName")
            output.use { sink -> source.inputStream().use { it.copyTo(sink) } }

            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            // 公开这步也必须在回滚范围内，否则条目会永远停在 pending 且无人清理
            if (resolver.update(uri, values, null, null) != 1) {
                throw IOException("failed to publish $fileName")
            }
        } catch (e: Exception) {
            // 半成品条目会以 0 字节留在下载列表里误导用户，失败即撤回
            resolver.delete(uri, null, null)
            throw e
        }
        return uri.toString()
    }

    /** Android 9 及以下：公共下载目录直写，需已授予存储权限 */
    private fun publishToPublicDir(source: File, fileName: String): String {
        val granted = ContextCompat.checkSelfPermission(
            reactContext,
            Manifest.permission.WRITE_EXTERNAL_STORAGE,
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            throw SecurityException("WRITE_EXTERNAL_STORAGE not granted")
        }

        val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        if (!dir.isDirectory && !dir.mkdirs()) {
            throw IOException("cannot create ${dir.absolutePath}")
        }
        val target = reserveAvailableFile(dir, fileName)
        try {
            source.inputStream().use { input ->
                target.outputStream().use { input.copyTo(it) }
            }
        } catch (e: Exception) {
            // 残缺文件会留在用户的下载目录里冒充成功的备份
            target.delete()
            throw e
        }
        return Uri.fromFile(target).toString()
    }

    /**
     * 原子地占住一个未被使用的文件名
     * 用 createNewFile 而非先 exists 再写：两步之间被他人插入会导致覆盖用户已有文件
     * Android 10+ 由 MediaStore 自带该行为，无需此路径
     */
    private fun reserveAvailableFile(dir: File, fileName: String): File {
        val base = fileName.substringBeforeLast('.', fileName)
        val ext = fileName.substringAfterLast('.', "")
        val suffix = if (ext.isEmpty()) "" else ".$ext"
        var candidate = File(dir, fileName)
        var serial = 1
        while (!candidate.createNewFile()) {
            candidate = File(dir, "$base($serial)$suffix")
            serial += 1
        }
        return candidate
    }

    // —— SAF 目录导出 ——

    override fun pickDirectory(promise: Promise) {
        val activity = reactContext.currentActivity
        if (activity == null) {
            promise.reject(ERROR_PICK, "no foreground activity")
            return
        }
        if (pendingPick != null) {
            promise.reject(ERROR_PICK, "directory pick already in progress")
            return
        }
        pendingPick = promise
        runCatching {
            activity.startActivityForResult(
                Intent(Intent.ACTION_OPEN_DOCUMENT_TREE),
                REQUEST_PICK_DIRECTORY,
            )
        }.onFailure {
            pendingPick = null
            promise.reject(ERROR_PICK, it.message, it)
        }
    }

    override fun exportFiles(treeUri: String, files: ReadableArray, promise: Promise) {
        executor.execute {
            try {
                val tree = Uri.parse(treeUri)
                // 挑选时已 take 过持久授权；这里续取一次是防御：授权被系统回收时让整批按失败计数
                runCatching {
                    reactContext.contentResolver.takePersistableUriPermission(
                        tree,
                        Intent.FLAG_GRANT_READ_URI_PERMISSION or
                            Intent.FLAG_GRANT_WRITE_URI_PERMISSION,
                    )
                }
                val treeDocId = DocumentsContract.getTreeDocumentId(tree)
                val parent =
                    DocumentsContract.buildDocumentUriUsingTree(tree, treeDocId)
                var exported = 0
                var failed = 0
                for (i in 0 until files.size()) {
                    // 数组里混入非对象（JS 侧 bug）按失败计数，不让整批崩掉
                    val spec = files.getMap(i)
                    if (spec == null) {
                        failed += 1
                        continue
                    }
                    try {
                        copyIntoTree(
                            parent,
                            spec.getString("sourcePath") ?: "",
                            spec.getString("displayName") ?: "export",
                            spec.getString("mimeType") ?: "application/octet-stream",
                        )
                        exported += 1
                    } catch (e: Exception) {
                        // 单项失败不中断整批：一首歌的文件丢了不该拖垮其余几十首
                        failed += 1
                        if (BuildConfig.DEBUG) {
                            android.util.Log.w(NAME, "export failed", e)
                        }
                    }
                }
                promise.resolve(
                    Arguments.createMap().apply {
                        putInt("exported", exported)
                        putInt("failed", failed)
                    },
                )
            } catch (e: Exception) {
                promise.reject(ERROR_EXPORT, e.message, e)
            }
        }
    }

    // —— 图片裁剪（封面编辑）——

    override fun cropImage(
        sourcePath: String,
        x: Double,
        y: Double,
        size: Double,
        outSize: Double,
        promise: Promise,
    ) {
        executor.execute {
            try {
                val source = openImageStream(sourcePath)
                    ?: throw IOException("cannot open image: $sourcePath")
                val bitmap = source.use { BitmapFactory.decodeStream(it) }
                    ?: throw IOException("not an image: $sourcePath")
                // 以源图像素为准裁剪；越界参数夹回图内，框不出有效区域才算失败
                val cs = size.toInt().coerceAtMost(
                    minOf(bitmap.width, bitmap.height),
                )
                val cx = x.toInt().coerceIn(0, bitmap.width - cs)
                val cy = y.toInt().coerceIn(0, bitmap.height - cs)
                if (cs <= 0) {
                    throw IOException("empty crop region")
                }
                val out = outSize.toInt().coerceIn(1, 2048)
                val cropped = Bitmap.createBitmap(bitmap, cx, cy, cs, cs)
                val scaled = Bitmap.createScaledBitmap(cropped, out, out, true)
                val file = File(
                    reactContext.cacheDir,
                    "cover_crop_${System.currentTimeMillis()}.jpg",
                )
                FileOutputStream(file).use {
                    scaled.compress(Bitmap.CompressFormat.JPEG, 92, it)
                }
                promise.resolve(file.absolutePath)
            } catch (e: Exception) {
                promise.reject(ERROR_CROP, e.message, e)
            }
        }
    }

    /** 读图源：file://（可带 query）/ content:// / 裸绝对路径 */
    private fun openImageStream(src: String) = runCatching {
        when {
            src.startsWith("content://") ->
                reactContext.contentResolver.openInputStream(Uri.parse(src))
            src.startsWith("file://") ->
                Uri.parse(src).path?.let { File(it).takeIf { f -> f.exists() } }
                    ?.inputStream()
            else ->
                File(src.substringBefore('?')).takeIf { it.exists() }?.inputStream()
        }
    }.getOrNull()

    /** 把单个源文件复制进树目录；DocumentsContract.createDocument 自带同名改名的语义 */
    private fun copyIntoTree(
        parent: Uri,
        sourcePath: String,
        displayName: String,
        mimeType: String,
    ) {
        val source = File(sourcePath)
        if (!source.isFile) {
            throw IOException("source file not found: $sourcePath")
        }
        val child = DocumentsContract.createDocument(
            reactContext.contentResolver,
            parent,
            mimeType,
            displayName,
        ) ?: throw IOException("cannot create document: $displayName")
        try {
            val output = reactContext.contentResolver.openOutputStream(child)
                ?: throw IOException("cannot open output stream for $displayName")
            output.use { sink -> source.inputStream().use { it.copyTo(sink) } }
        } catch (e: Exception) {
            // 半成品会冒充成功的导出，失败即撤回
            runCatching {
                DocumentsContract.deleteDocument(reactContext.contentResolver, child)
            }
            throw e
        }
    }

    // —— 定位进来 ——

    override fun findReadableFilePath(fileLocation: String, promise: Promise) {
        locatorExecutor.execute {
            try {
                promise.resolve(locate(fileLocation))
            } catch (e: Exception) {
                promise.reject(ERROR_LOCATE, e.message, e)
            }
        }
    }

    private fun locate(fileLocation: String): String {
        // 先认裸路径：Uri.parse 会把路径里的第一个冒号当作 scheme 分隔符，绕开它才不会误判
        if (fileLocation.startsWith("/")) {
            return verifyPlainPath(fileLocation)
        }
        val uri = runCatching { Uri.parse(fileLocation) }.getOrNull() ?: return ""
        return when (uri.scheme?.lowercase()) {
            // getPath 已解码百分号转义
            "file" -> verifyPlainPath(uri.path ?: return "")
            "content" -> locateContent(uri)
            else -> ""
        }
    }

    /** 路径已知，只需确认确实是一个可读的普通文件 */
    private fun verifyPlainPath(path: String): String {
        val file = File(path)
        if (!file.isFile || !file.canRead()) {
            return ""
        }
        return runCatching { file.canonicalPath }.getOrDefault("")
    }

    /**
     * Android 没有官方的「content URI → 路径」API，故取多路候选再用内核事实校验：
     * 候选来源本身都不可靠（provider 可能乱报、docId 格式无契约），但只要校验确认候选与
     * 已打开的 fd 是同一文件，错误候选就只会被丢弃、不会返回错路径
     */
    private fun locateContent(uri: Uri): String {
        // 开 fd 既确认可读，又提供「同一文件」的判定基准；开不了说明无授权或无对应文件
        val pfd = runCatching {
            reactContext.contentResolver.openFileDescriptor(uri, "r")
        }.getOrNull() ?: return ""
        pfd.use { fd ->
            val truth = runCatching { Os.fstat(fd.fileDescriptor) }.getOrNull() ?: return ""
            // pipe / socket / memfd 等无路径可言（云盘、流式 provider 常见）
            if (!OsConstants.S_ISREG(truth.st_mode)) {
                return ""
            }
            for (candidate in candidatePaths(uri, fd)) {
                val verified = verifySameFile(candidate, truth)
                if (verified.isNotEmpty()) {
                    return verified
                }
            }
        }
        return ""
    }

    /** 惰性产出候选路径：命中即止，不做多余的 provider 查询 */
    private fun candidatePaths(uri: Uri, pfd: ParcelFileDescriptor): Sequence<String> = sequence {
        // 内核直给，与 provider 实现无关，命中率最高
        readLinkOf(pfd)?.let { yield(it) }
        // DATA 列 API 29 起不保证可用，但至今仍是 MediaStore 音频最直接的来源
        mediaStorePath(uri)?.let { yield(it) }
        // ExternalStorageProvider / DownloadsProvider 的 docId 拼路径
        documentPath(uri)?.let { yield(it) }
    }

    private fun readLinkOf(pfd: ParcelFileDescriptor): String? {
        val link = runCatching { Os.readlink("/proc/self/fd/${pfd.fd}") }.getOrNull() ?: return null
        // 非文件的 fd 形如 pipe:[1234]、anon_inode:...；文件已删除则带 " (deleted)" 后缀
        if (!link.startsWith("/") || link.endsWith(" (deleted)")) {
            return null
        }
        return link
    }

    private fun mediaStorePath(uri: Uri): String? {
        // getMediaUri 能把 ExternalStorage / MediaDocuments 的 URI 归一到 MediaStore
        val mediaUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            runCatching { MediaStore.getMediaUri(reactContext, uri) }.getOrNull()
        } else {
            null
        }
        return mediaUri?.let { queryDataColumn(it) } ?: queryDataColumn(uri)
    }

    private fun queryDataColumn(uri: Uri): String? = runCatching {
        reactContext.contentResolver.query(
            uri, arrayOf(MediaStore.MediaColumns.DATA), null, null, null,
        )?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0) else null
        }
    }.getOrNull()?.takeIf { it.isNotEmpty() }

    /**
     * 按 authority 解析 AOSP 两个已知 provider 的 docId；其余 provider 的格式无契约，不猜
     * 拼出的只是候选，最终由 verifySameFile 定夺
     */
    private fun documentPath(uri: Uri): String? {
        if (!DocumentsContract.isDocumentUri(reactContext, uri)) {
            return null
        }
        val docId = runCatching { DocumentsContract.getDocumentId(uri) }.getOrNull() ?: return null
        return when (uri.authority) {
            AUTHORITY_DOWNLOADS -> docId.removePrefix("raw:").takeIf { it != docId }
            AUTHORITY_EXTERNAL_STORAGE -> externalStoragePath(docId)
            else -> null
        }
    }

    /** ExternalStorageProvider 的 docId 形如 primary:Music/a.mp3 */
    private fun externalStoragePath(docId: String): String? {
        val parts = docId.split(':', limit = 2)
        if (parts.size != 2 || parts[1].isEmpty()) {
            return null
        }
        val (volume, relative) = parts
        val root = if (volume.equals("primary", ignoreCase = true)) {
            Environment.getExternalStorageDirectory().path
        } else {
            "/storage/$volume"
        }
        val candidate = File(root, relative)
        // relative 可能含 ..，规范化后必须仍在卷内，避免被 provider 驱动去探测任意路径
        val canonical = runCatching { candidate.canonicalPath }.getOrNull() ?: return null
        val rootCanonical = runCatching { File(root).canonicalPath }.getOrNull() ?: return null
        return canonical.takeIf { it.startsWith("$rootCanonical/") }
    }

    /**
     * 确认候选路径与已打开的 fd 确为同一文件
     * 只认 (dev, ino)：候选来源都不可信，而 (size, mtime) 相同的不同文件很常见
     * （复制、重复下载、恢复备份都会产生），拿它当证据会把 URI 映射到别的文件、
     * 进而算出错误的媒体身份。宁可定位失败降级，也不返回错路径
     */
    private fun verifySameFile(path: String, truth: StructStat): String {
        val file = File(path)
        if (!file.isFile || !file.canRead()) {
            return ""
        }
        val canonical = runCatching { file.canonicalPath }.getOrNull() ?: return ""
        val stat = runCatching { Os.stat(canonical) }.getOrNull() ?: return ""
        val sameFile = stat.st_dev == truth.st_dev && stat.st_ino == truth.st_ino
        return if (sameFile) canonical else ""
    }

    companion object {
        const val NAME = "NativeSharedStorage"
        private const val ERROR_SAVE = "E_SAVE_TO_DOWNLOADS"
        private const val ERROR_PERMISSION = "E_STORAGE_PERMISSION"
        private const val ERROR_LOCATE = "E_LOCATE_FILE"
        private const val ERROR_PICK = "E_PICK_DIRECTORY"
        private const val ERROR_CANCELED = "E_CANCELED"
        private const val ERROR_EXPORT = "E_EXPORT_FILES"
        private const val ERROR_CROP = "E_CROP_IMAGE"
        private const val REQUEST_PICK_DIRECTORY = 0x4D46 // 'MF'
        private const val AUTHORITY_DOWNLOADS = "com.android.providers.downloads.documents"
        private const val AUTHORITY_EXTERNAL_STORAGE = "com.android.externalstorage.documents"
    }
}
