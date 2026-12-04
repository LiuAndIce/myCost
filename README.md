# 月迹 · MyCost

月迹是一个面向个人的中文收支记录工具。它支持邮箱账号、游客模式、月度统计、微信/支付宝 CSV 导入、CSV 导出，以及 Android 客户端。

**在线使用：** <https://mycost.qirin.love/>

## 功能

- 邮箱注册与登录：账本按账号隔离，服务端保存并校验并发版本。
- 游客登录：不需要邮箱；账目只保存在当前浏览器标签页，退出游客模式会清除临时账本。
- 记一笔：收入、支出、日期、分类、来源和备注。
- 月度概览：收入、支出、结余、明细筛选和支出分类图。
- 账单导入：识别微信、支付宝和月迹自己的 CSV；重复交易会跳过。
- 账本导出：导出当前月份 CSV，可导入邮箱账号长期保存。
- Android 客户端：使用正式 HTTPS 站点，支持登录、游客模式和系统文件选择器。

## 快速开始

打开在线地址后选择「注册新账号」或「游客登录」。邮箱账号使用 10 至 128 位密码。游客账本适合试用，不适合作为长期备份；需要保留游客数据时先导出 CSV。

## Android 安装包

从 [Releases](https://github.com/LiuAndIce/myCost/releases) 下载 `mycost-1.0.0.apk`，或使用仓库中的 [`releases/mycost-1.0.0.apk`](releases/mycost-1.0.0.apk)。

```text
SHA-256: 5b97f64a69910123aef736641c4044decd6c4fd7ef3ac2f03c9287805fda38a2
包名: love.qirin.mycost
版本: 1.0.0 (1)
最低系统: Android 8.0 (API 26)
签名证书 SHA-256: 7878291fd5fb6ee8a55904f1eebd801c0258bbb184b0ebdb1fb0fd93402569b1
```

首次安装未知来源 APK 时，请只从本仓库 Release 获取文件并核对 SHA-256。后续版本必须使用同一发布签名，否则 Android 无法覆盖升级。

## 本地开发

网页和服务端使用 Node.js 22。服务端需要一个可写数据目录：

```bash
DATABASE=/tmp/mycost.sqlite node server.cjs
```

服务端默认监听 `127.0.0.1:18766`，网页由 Nginx 或其他 HTTPS 站点提供；接口会校验 `https://mycost.qirin.love` 的请求来源。不要在公网直接暴露服务端端口。

游客逻辑检查：

```bash
node guest-check.cjs
```

Android 构建需要 Android SDK 34、Build Tools 34.0.0、JDK 17 和一个不提交到仓库的签名密钥：

```bash
export ANDROID_HOME=/path/to/android-sdk
export MYCOST_KEYSTORE=/secure/mycost-release.p12
export MYCOST_PASSWORD_FILE=/secure/mycost-release.password
bash android/build.sh releases/mycost-1.0.0.apk
```

构建脚本会验证 APK 签名。签名密钥、密码、线上 SQLite 数据库和服务端备份禁止提交到 Git。

## 数据与隐私

邮箱账号的账目存储在服务端 SQLite 中，密码只保存为带随机盐的 scrypt 哈希，会话使用 HttpOnly、Secure、SameSite Cookie。线上数据库备份保留在服务器本机，不包含在仓库或 Release。游客账目不会写入服务端。

账单文件在导入前由客户端解析；不要把真实账单、密码、Token 或数据库文件放入课程交付包。

## 发布流程

1. 修改网页、服务端或 Android 源码并运行针对性检查。
2. 更新 `android/AndroidManifest.xml` 的版本号，使用同一签名密钥构建 APK。
3. 更新 README 中的版本、SHA-256 和 `docs/releases/` 说明。
4. 提交到 `main`，创建 `vX.Y.Z` 标签和 GitHub Release，上传 APK。
5. 线上发布前先备份 SQLite，完成邮箱账号、游客、导入导出和旧站回归验收。

## 许可证

本仓库为课程项目，暂未声明开源许可证。
