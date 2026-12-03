/**
 * MusicFree_With_Waves — 非官方改进版
 * 上游：MusicFree / MusicFreeDesktop，Copyright (c) maotoumao，AGPL-3.0
 * 修改：Copyright (c) 2026 ZhiFFF
 * SPDX-License-Identifier: AGPL-3.0-only
 * 完整许可与来源说明见仓库根目录 LICENSE、NOTICE.md。
 */
//
//  NativeSharedStorage.mm
//  MusicFree —— SharedStorage TurboModule iOS 实现（New Architecture）
//
//  iOS 无 MediaStore，也无公共「下载」目录，文件落到 app 的 Documents。
//  ⚠ 当前它对用户**不可见**：Info.plist 未开 UIFileSharingEnabled，而且不能贸然开——
//  iOS 的 basePath 就是 Documents，其下已有 mmkv/、plugins/、download/ 等内部状态，
//  开启文件共享会把它们一并暴露给用户并允许删改。要让备份可见，需先把内部状态迁到
//  Library/Application Support，或改走文档导出器 / 分享面板由用户选位置。此决策待定。
//  定位方向上 iOS 无 content://，URI 到路径是平凡映射，只需还原并校验可读。
//

#import "NativeSharedStorage.h"

@implementation NativeSharedStorage

RCT_EXPORT_MODULE()

- (void)saveToDownloads:(NSString *)sourcePath
               fileName:(NSString *)fileName
               mimeType:(NSString *)mimeType
                resolve:(RCTPromiseResolveBlock)resolve
                 reject:(RCTPromiseRejectBlock)reject {
    // 拷贝可能是数十 MB，别占住调用线程
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        NSFileManager *fm = [NSFileManager defaultManager];
        if (![fm fileExistsAtPath:sourcePath]) {
            reject(@"E_SAVE_TO_DOWNLOADS",
                   [NSString stringWithFormat:@"source file not found: %@", sourcePath],
                   nil);
            return;
        }

        NSURL *dir = [[fm URLsForDirectory:NSDocumentDirectory
                                 inDomains:NSUserDomainMask] firstObject];
        if (dir == nil) {
            reject(@"E_SAVE_TO_DOWNLOADS", @"documents directory unavailable", nil);
            return;
        }

        // 让出已占用的文件名，避免覆盖用户已有文件（与 Android 侧行为一致）
        NSString *base = [fileName stringByDeletingPathExtension];
        NSString *ext = [fileName pathExtension];
        NSURL *target = [dir URLByAppendingPathComponent:fileName];
        NSUInteger serial = 1;
        while ([fm fileExistsAtPath:target.path]) {
            NSString *candidate = ext.length == 0
                ? [NSString stringWithFormat:@"%@(%lu)", base, (unsigned long)serial]
                : [NSString stringWithFormat:@"%@(%lu).%@", base, (unsigned long)serial, ext];
            target = [dir URLByAppendingPathComponent:candidate];
            serial += 1;
        }

        NSError *error = nil;
        BOOL ok = [fm copyItemAtURL:[NSURL fileURLWithPath:sourcePath]
                              toURL:target
                              error:&error];
        if (!ok) {
            reject(@"E_SAVE_TO_DOWNLOADS", error.localizedDescription, error);
            return;
        }
        resolve(target.absoluteString);
    });
}

- (void)findReadableFilePath:(NSString *)fileLocation
                     resolve:(RCTPromiseResolveBlock)resolve
                      reject:(RCTPromiseRejectBlock)reject {
    // 无 provider 可查，纯路径判定，开销极小，不必换线程
    NSString *path = nil;
    if ([fileLocation hasPrefix:@"/"]) {
        path = fileLocation;
    } else {
        NSURL *url = [NSURL URLWithString:fileLocation];
        // 仅 file:// 有对应的本地文件；其余 scheme 无路径可言
        if ([url.scheme.lowercaseString isEqualToString:@"file"]) {
            path = url.path;  // 已解码百分号转义
        }
    }
    if (path.length == 0) {
        resolve(@"");
        return;
    }

    NSFileManager *fm = [NSFileManager defaultManager];
    if (![fm isReadableFileAtPath:path]) {
        resolve(@"");
        return;
    }
    // 与 Android 的 isFile 对齐：目录、FIFO、设备节点等都不是可读取的音频文件
    NSDictionary *attrs = [fm attributesOfItemAtPath:path error:nil];
    if (![attrs[NSFileType] isEqualToString:NSFileTypeRegular]) {
        resolve(@"");
        return;
    }
    // 与 Android 的 canonicalPath 对齐：解符号链接，使同一文件恒得同一路径
    resolve([path stringByResolvingSymlinksInPath]);
}

#pragma mark - TurboModule

// iOS 无 SAF 概念：目录选择与批量导出由下载功能独有，而 iOS 暂无下载引擎，固定不支持
- (void)pickDirectory:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject {
    reject(@"E_UNSUPPORTED", @"directory picking is not supported on iOS", nil);
}

- (void)exportFiles:(NSString *)treeUri
              files:(NSArray *)files
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject {
    reject(@"E_UNSUPPORTED", @"batch export is not supported on iOS", nil);
}

// 封面编辑的正方形裁剪：file:// / 绝对路径读图，按像素坐标裁切缩放后 JPEG 写缓存
- (void)cropImage:(NSString *)sourcePath
                x:(double)x
                y:(double)y
             size:(double)size
          outSize:(double)outSize
          resolve:(RCTPromiseResolveBlock)resolve
           reject:(RCTPromiseRejectBlock)reject {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        NSString *path = sourcePath;
        if ([path hasPrefix:@"file://"]) {
            path = [[NSURL URLWithString:path] path];
        }
        UIImage *image = [UIImage imageWithContentsOfFile:path];
        if (image == nil || image.CGImage == nil) {
            reject(@"E_CROP_IMAGE",
                   [NSString stringWithFormat:@"not an image: %@", sourcePath],
                   nil);
            return;
        }
        // UIImage 坐标是点，CGImage 裁剪要乘 scale 回到像素
        CGFloat scaleFactor = image.scale;
        CGFloat pixelW = image.size.width * scaleFactor;
        CGFloat pixelH = image.size.height * scaleFactor;
        CGFloat cs = MIN(MIN(size, pixelW), pixelH);
        CGFloat cx = MIN(MAX(x, 0), pixelW - cs);
        CGFloat cy = MIN(MAX(y, 0), pixelH - cs);
        if (cs <= 0) {
            reject(@"E_CROP_IMAGE", @"empty crop region", nil);
            return;
        }
        CGImageRef cropped = CGImageCreateWithImageInRect(
            image.CGImage, CGRectMake(cx, cy, cs, cs));
        if (cropped == nil) {
            reject(@"E_CROP_IMAGE", @"crop failed", nil);
            return;
        }
        CGFloat out = MIN(MAX(outSize, 1), 2048);
        UIGraphicsBeginImageContextWithOptions(CGSizeMake(out, out), YES, 1.0);
        [[UIImage imageWithCGImage:cropped] drawInRect:CGRectMake(0, 0, out, out)];
        CGImageRelease(cropped);
        UIImage *scaled = UIGraphicsGetImageFromCurrentImageContext();
        UIGraphicsEndImageContext();
        NSData *jpeg = UIImageJPEGRepresentation(scaled, 0.92);
        NSString *outFile = [NSTemporaryDirectory() stringByAppendingPathComponent:
            [NSString stringWithFormat:@"cover_crop_%f.jpg",
                [[NSDate date] timeIntervalSince1970] * 1000]];
        if (![jpeg writeToFile:outFile atomically:YES]) {
            reject(@"E_CROP_IMAGE", @"write failed", nil);
            return;
        }
        resolve(outFile);
    });
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
    return std::make_shared<facebook::react::NativeSharedStorageSpecJSI>(params);
}

@end
