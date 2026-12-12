# 日常账本

一款供个人使用的极简安卓离线记账应用，账目完全保存在手机本地。当前版本为 1.13，支持 Android 8.0 及以上，安装包仅约 200 KB。

## 下载与安装

[下载 v1.13 安卓安装包](https://github.com/cmyyy33/daily-ledger-android/releases/download/v1.13/daily-ledger-v1.13.apk) · [校验文件](https://github.com/cmyyy33/daily-ledger-android/releases/download/v1.13/SHA256SUMS.txt) · [所有版本](https://github.com/cmyyy33/daily-ledger-android/releases)

在安卓手机上打开下载的 APK 即可安装。已安装 v1.12 的用户可直接覆盖更新，保留原有账目。

## v1.13 更新

- 月度预算同步显示在首页和桌面小组件，可以查看剩余额度或超支金额。
- 备注和分类支持跨时段搜索，汇率换算结果可一键带入记账。
- 界面跟随系统切换深浅色，恢复备份时可以选择合并或覆盖。

## 功能

- **离线记账与计算器键盘**：手动记录收入和支出，金额输入支持精确四则运算，备注支持历史推荐。
- **灵活分类管理**：支持自定义、隐藏、置顶及拖动排序分类；早餐、午餐和晚餐可分开记，统计时自动合并为餐饮。
- **预算、筛选与图表**：支持设置月度支出预算（首页与桌面小组件同步展示剩余/超支），按任意时段筛选明细，搜索备注或分类（支持一键切换全时段搜索），查看趋势图与分类占比。
- **深色模式**：自动跟随系统浅色/深色外观。
- **桌面小部件**：展示本月收支、结余、预算状态与支出排行，点按即可快速记一笔。
- **汇率计算器**：支持离线缓存换算与联网检查每日参考汇率，换算结果可一键带入记账页。
- **备份与导出**：支持自动/手动备份完整账本（`.ledger`），导入时可选「合并导入」或「覆盖恢复」，并支持按筛选范围导出 CSV 明细（保存至 `Download/日常账本`）。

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

## 版本发布约定

每次正式发布时，同步更新 `main` 的安卓源码、版本号和根目录 APK，并在本页更新版本说明、安装包链接及校验文件链接。发布完成后核对标签源码与主分支，确认根目录 APK 和 Release 附件的 SHA-256 一致。

## 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
