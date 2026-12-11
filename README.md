# 月迹 · MyCost

月迹是一个面向个人的中文收支记录工具。它支持邮箱账号、游客模式、月度统计、微信/支付宝账单导入、CSV 导出、收入计算器，以及 Android 客户端。

**在线使用：** <https://mycost.qirin.love/>

## 功能

- 邮箱注册与登录：账本按账号隔离，服务端保存并校验并发版本。
- 游客登录：不需要邮箱；账目只保存在当前浏览器标签页，退出游客模式会清除临时账本。
- 记一笔：收入、支出、日期、分类、来源和备注。
- 月度概览：收入、支出、结余、明细筛选和可展开的支出分类明细。未识别的记录保留在「其他-未分类」，可以逐笔修改。
- 账单导入：支持微信、支付宝 CSV，以及 `.xlsx` / `.xls` 工作簿和月迹 CSV 备份；预览后确认，重复或无效交易会跳过。普通表格至少需要日期、收支类型和金额列。
- 智能分类：模型服务配置可用时，在导入预览中主动点击「智能分类」；按商户、商品和备注推荐类别，可逐笔修改。服务不可用时沿用规则分类。
- 账本导出：导出当前月份 CSV，可导入邮箱账号长期保存。
- 收入计算器：月薪/日薪、固定工作日、周末计薪、上下班与午休时间、餐补/交通/房补等补贴、实时估算和 PNG 截图。
- Android 客户端：使用正式 HTTPS 站点，支持登录、游客模式和系统文件选择器。

## 快速开始

打开在线地址后选择「注册新账号」或「游客登录」。邮箱账号使用 10 至 128 位密码。游客账本适合试用，不适合作为长期备份；需要保留游客数据时先导出 CSV。

## Android 安装包

Android 安装包仍为 **v1.0.0**。从 [v1.0.0 Release](https://github.com/LiuAndIce/myCost/releases/tag/v1.0.0) 下载 `mycost-1.0.0.apk`，或使用仓库中的 [`releases/mycost-1.0.0.apk`](releases/mycost-1.0.0.apk)。v1.1.0 是网站和服务端更新，没有新 APK。

```text
SHA-256: 5b97f64a69910123aef736641c4044decd6c4fd7ef3ac2f03c9287805fda38a2
包名: love.qirin.mycost
版本: 1.0.0 (1)
最低系统: Android 8.0 (API 26)
签名证书 SHA-256: 7878291fd5fb6ee8a55904f1eebd801c0258bbb184b0ebdb1fb0fd93402569b1
```

首次安装未知来源 APK 时，请只从本仓库 Release 获取文件并核对 SHA-256。后续版本必须使用同一发布签名，否则 Android 无法覆盖升级。

## 本地开发

网页是仓库根目录中的静态文件，可直接打开 `index.html` 检查游客界面；账号接口需要 Node.js 22 与 HTTPS 反向代理。服务端需要一个可写数据目录：

```bash
DATABASE=/tmp/mycost.sqlite node server.cjs
```

智能分类可选配置（OpenAI 兼容 chat completions 接口）：在服务端环境设置 `CLASSIFY_API_URL`、`CLASSIFY_API_KEY` 和 `CLASSIFY_MODEL`，例如通义兼容接口 `https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions`。密钥仅在服务端使用，配置后重启 API 容器。每次最多分析 25 笔、12 秒超时，接口设有调用额度；大量账单可能需要分批操作。

服务端默认监听 `127.0.0.1:18766`，网页由 Nginx 或其他 HTTPS 站点提供；接口会校验 `https://mycost.qirin.love` 的请求来源。本地直接打开页面时，账号接口不可用，游客模式和计算器仍可使用。不要在公网直接暴露服务端端口。

游客逻辑检查：

```bash
node guest-check.cjs
```

浏览器回归检查（Python 3、Playwright、openpyxl）：

```bash
python -m pip install -r tests/requirements.txt
python -m playwright install chromium
python tests/verify_upgrade.py
```

已有 Edge/Chrome 时可通过 `MYCOST_BROWSER` 指定浏览器可执行文件。测试使用虚构账单和游客会话；设置 `MYCOST_URL=https://mycost.qirin.love/` 可检查已部署网站。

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

账单文件在浏览器本地解析，确认导入后账号账目才会提交给服务端。点击智能分类时，收支方向、商户、商品和备注会经服务端发送给模型服务商；金额、日期、账号和完整账单文件不会用于分类请求。模型可能判断错误，导入前请检查预览。收入计算器设置只保存在当前浏览器 `localStorage`，估算值不会自动写入账本。周末额外计薪选项按本月已过的每个周末都出勤估算，不适合零星加班的精确结算。

不要把真实账单、密码、Token 或数据库文件放入仓库或课程交付包。

`vendor/` 内包含 [SheetJS CE 0.20.3](https://sheetjs.com/)（Apache-2.0）和 [html2canvas 1.4.1](https://html2canvas.hertzen.com/)（MIT），许可证分别见 `vendor/LICENSE.sheetjs` 和 `vendor/LICENSE.html2canvas`。

## 发布流程

1. 修改网页、服务端或 Android 源码并运行针对性检查。
2. 若发布 Android 版本，更新 `android/AndroidManifest.xml`，使用同一签名密钥构建 APK，并记录 SHA-256；网站更新不需要重建 APK。
3. 更新 README 和 `docs/releases/` 说明，明确网站与 APK 版本。
4. 提交到 `main`，创建 `vX.Y.Z` 标签和 GitHub Release；有新版 APK 时才上传它。
5. 线上发布前先备份 SQLite，完成邮箱账号、游客、导入导出和旧站回归验收。详见 [`docs/deployment.md`](docs/deployment.md)。

## 许可证

本仓库为课程项目，暂未声明开源许可证。
