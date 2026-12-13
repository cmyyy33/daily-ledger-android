# 日常账本

一款供个人使用的极简安卓离线记账应用，账目完全保存在手机本地。当前版本为 1.14，支持 Android 8.0 及以上，安装包仅约 200 KB。

## 下载与安装

[下载 v1.14 安卓安装包](https://github.com/cmyyy33/daily-ledger-android/releases/download/v1.14/daily-ledger-v1.14.apk) · [校验文件](https://github.com/cmyyy33/daily-ledger-android/releases/download/v1.14/SHA256SUMS.txt) · [所有版本](https://github.com/cmyyy33/daily-ledger-android/releases)

在安卓手机上打开 APK 即可安装。已安装原签名版本的用户可直接覆盖更新。

## v1.14 更新

本版支持自定义分类彻底删除、长按删除历史备注、按时段自动预选三餐与计算器运算符自动纠错；明细页新增快速翻月、分类副标题及按「餐饮」或金额搜索，导出后可一键分享；同时补齐桌面小部件与趋势图节点的深色模式适配，升级自适应桌面图标，并保持趋势图查看详情返回后的选中日期节点。下载 daily-ledger-v1.14.apk 即可安装，支持 Android 8.0 及以上，可覆盖升级原签名旧版并保留账本。SHA256SUMS.txt 用于核对安装包。

## 功能

- **离线记账与计算器键盘**：手动记录收入和支出，金额输入支持精确四则运算与运算符自动纠错，备注支持历史推荐及长按删除。
- **灵活分类管理**：支持自定义（新增、改名、删除）、隐藏、置顶及拖动排序分类；早餐、午餐和晚餐可按时段自动预选并分开记，统计时自动合并为餐饮。
- **预算、筛选与图表**：支持设置月度支出预算（首页与桌面小组件同步展示剩余/超支），一键前后翻月或按任意时段筛选明细，按备注、分类、「餐饮」或金额搜索（支持一键切换全时段搜索），查看趋势图与分类占比。
- **深色模式**：应用界面与桌面小部件均自动跟随系统浅色/深色外观。
- **桌面小部件**：展示本月收支、结余、预算状态与支出排行，点按即可快速记一笔。
- **汇率计算器**：支持离线缓存换算与联网检查每日参考汇率，换算结果可一键带入记账页。
- **备份、导出与分享**：支持自动/手动备份完整账本（`.ledger`），导入时可选「合并导入」或「覆盖恢复」，并支持按筛选范围导出 CSV 明细（保存至 `Download/日常账本`，导出后可一键分享）。

## 隐私与数据格式说明

- **完全离线记账**：应用无账号体系、无统计 SDK、不上传任何账目数据。唯一会触发联网的功能是「汇率计算器」向 `https://open.er-api.com/v6/latest/USD` 拉取公开参考汇率。
- **开放备份格式（`.ledger`）**：采用 UTF-8 编码的 JSON Lines 文本格式，第一行为格式头与版本号，随后每行一条记录（`entry` / `category` / `hidden` / `pin` / `order` / `note` / `setting`），末行为数据记录的 SHA-256 校验摘要，便于长期存档或自行编写脚本迁移。

## 本地构建与测试

支持 Windows / Linux / macOS，需要 Python 3、JDK 17+，以及 Android SDK（Build Tools 与 Platform）。将 `ANDROID_HOME`（或 `ANDROID_SDK_ROOT`）指向 SDK 根目录后运行：

```bash
python3 -X utf8 build.py
```

构建产物会生成在 `dist/日常账本.apk` 与 `dist/SHA256SUMS.txt`（默认开启 D8 `--release` 模式；如需调试构建可传 `--debug`）。首次本地构建会在 `.build/` 下创建签名密钥和密码，请自行妥善保管，后续更新需使用同一密钥才能覆盖安装。

运行前端核心逻辑单元测试（需要 Node.js 18+，无第三方依赖）：

```bash
node --test tests/model.test.mjs
```

## 发布新版本

在保存原签名的电脑上，将新版源码提交到本地 `main`。安装并登录 GitHub CLI（`gh auth login`），确保账号可向本仓库推送。下面以 1.14 为例，把版本号和更新说明换成本次内容即可。

```powershell
python -X utf8 release.py 1.14 --notes "本版的主要变化"
```

脚本在临时目录运行测试、更新版本号与 README 并签名构建。签名证书、包名和版本核对通过后，一次推送主分支和版本标签，将同一 APK 与 SHA256SUMS.txt 上传到 Release 草稿。草稿附件校验通过才公开，公开后会重新下载附件，与远端 main 的根目录 APK 逐字节比对。

- 较长的说明可用 `--notes-file 更新说明.md`。本地原签名文件位于 `.build/personal.p12` 和 `.build/personal.pass`。
- 在发布命令后加 `--dry-run` 可以试构建，不会写入远端。加 `--verify-only` 可以单独核对当前已发布版本。
- 如果推送后上传中断，重跑同一版本即可继续。已公开的版本只做核验。

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
