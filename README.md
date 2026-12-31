# Capy 桌面端简体中文汉化（Windows）

面向 **Capy Desktop（Windows / Electron）** 的简体中文汉化补丁：**不整体替换业务 JS bundle**，以「运行时词典注入 + 主进程定点替换 + Chromium 中文语言包」实现界面中文化，所有改动自动备份、可校验、可一键回滚。

当前适配 **Capy 0.14.2**（兼容 0.12.0）：**2673 条词条、192 条动态规则、82 条主进程字面量替换 + 16 条主进程正则规则**，覆盖主要页面、设置项、菜单、对话框与托盘。

> **来源**：本仓库修改自 **[j5tv9nfzhn-hue/capy-desktop-zh-cn](https://github.com/j5tv9nfzhn-hue/capy-desktop-zh-cn)**（作者 **j5tv9nfzhn-hue / Nekoha Shizuku**）的 Capy Windows 汉化补丁。
> 原始工程提供词表、运行时注入与主进程替换思路；本仓库在其基础上完成 0.12.0 / 0.14.2 适配、安装目录自动探测、大版本自动降级与一键更新脚本。
>
> **0.12.0 / 0.14.2 适配与自动化部分**：由 **DeepSeek V4.1 Flash Free（OpenCode）** 完成。
> 本项目为非官方汉化，与 Scrapybara, Inc. 无关。

## 特性

- **一键更新**：双击 `更新.cmd`，自动完成「检查官方最新版 → 下载并 SHA-512 校验 → 静默安装 → 重打汉化补丁 → 启动自检」；任意一步失败都会自动回滚，保证 Capy 能正常启动。
- **安装目录自动探测**：依次尝试 `--app` / `CAPY_APP` / 运行中的进程 / 注册表 / 快捷方式 / 常见安装位置，不用手改任何路径。
- **跨版本兼容**：自动发现界面外壳 HTML 与主进程入口，`feedUrl` 用正则匹配，主进程文案另有不依赖压缩变量名的正则规则兜底；把 `--tier` 设为 `auto`（默认）时，若新版本主进程结构变化，会自动降级为「仅界面汉化」而不影响启动。
- **自动更新开关**：完成汉化后默认禁用应用内自动更新（创建 `resources\disable-auto-update`），避免升级覆盖补丁；删除该文件或执行 `node apply.mjs --enable-updates` 即恢复。
- **安全可回滚**：改动前自动备份 `app.asar` 与界面外壳；支持 `--dry-run` 预览、`verify.mjs` 校验、`restore.mjs` 回滚（初始 / 最近 / 指定时间戳）。

## 快速开始

1. 安装 **Node.js 18+**，在本目录执行一次 `npm install`（安装 `@electron/asar`）；
2. 双击 **`更新.cmd`**：自动升级到官方最新版并应用汉化；若已是最新，则只检查/重打补丁；
3. 仅重打补丁：`更新.cmd -Repatch -Yes`；只检查状态：`更新.cmd -Check`；
4. 更多用法与参数见下方 [使用](#使用)。

> 0.14.2 适配细节见 [NOTES-0.14.2.md](NOTES-0.14.2.md)，0.12.0 适配细节见 [NOTES-0.12.0.md](NOTES-0.12.0.md)。

## 工作原理

路线参考开源项目 [SAKURA1175/claude-code-desktop-zh-cn](https://github.com/SAKURA1175/claude-code-desktop-zh-cn)：**不整体替换业务 JS bundle**（避免黑屏与版本脆断），而是以“可备份、可回滚、可预览”的补丁方式本地化界面；Capy 没有 i18n catalog，因此本工程把该路线落地为：

1. **运行时词典注入**：向应用外壳 HTML 注入一个独立脚本，以“文本/属性精确匹配 + 动态规则”方式翻译界面，不改动任何业务 chunk；
2. **主进程少量定点替换**：菜单、托盘、系统对话框、通知等原生字符串，按精确字面量替换（主进程无法运行 DOM 词典），并用正则规则兜底压缩变量名变化；
3. **Chromium 语言包**：补装 `locales/zh-CN.pak`，让日期/数字格式跟随简体中文。

所有改动前自动备份，支持 dry-run、校验、一键回滚。

## 效果截图

> 原始英文界面（汉化前）：

![汉化前](docs/captures/before.png)

> 汉化后（设置 / 问题 / 探索 / 快捷键等页面）：

![通用设置](docs/captures/settings-general.png)
![模型设置](docs/captures/settings-models.png)
![外观设置](docs/captures/settings-appearance.png)
![快捷键](docs/captures/settings-shortcuts.png)
![问题页](docs/captures/page-issues.png)
![探索页](docs/captures/page-explore2.png)
![安全设置](docs/captures/page-security.png)
![拉取请求](docs/captures/final-pulls.png)

> 菜单与对话框同样已本地化：

![命令菜单](docs/captures/dialog-command-menu.png)
![新建问题](docs/captures/dialog-new-issue.png)
![模型选择器](docs/captures/dialog-model-picker.png)
![标签页菜单](docs/captures/menu-tab.png)
![账户菜单](docs/captures/menu-user.png)

## 适用环境

- Windows 10/11，已安装 **Capy Desktop**（Electron / electron-builder NSIS 安装包）。
- 安装目录**自动探测**，不需要手动改路径；特殊安装位置可用 `--app "目录"` 或 `CAPY_APP` 环境变量指定。
- Node.js 18+；首次使用先执行 `npm install`（安装 `@electron/asar`）。
- 需要在 Capy 退出时执行（或加 `--kill`）。
- 已在 **Capy 0.12.0、0.14.2** 上验证；更早版本（如 0.11.1）请自行验证。

## 使用

```bat
:: 首次使用：安装依赖
npm install

:: 汉化（默认不改自动更新状态）
node apply.mjs --kill

:: 汉化并禁用自动更新（推荐；创建 resources\disable-auto-update 标记）
node apply.mjs --kill --disable-updates

:: 预览改动，不落盘
node apply.mjs --dry-run

:: 恢复自动更新（删除标记）
node apply.mjs --enable-updates

:: 校验
node verify.mjs
node verify.mjs --live        :: 需以 --remote-debugging-port=9222 启动

:: 回滚到初始备份
node restore.mjs --kill        :: 默认使用 _origin 初始备份
node restore.mjs --stamp 20261209013142 --kill   :: 回滚到某次应用前
node restore.mjs --latest --kill                 :: 回滚到最近一次应用前
```

也可以直接双击 `apply.cmd`、`restore.cmd`。

## 自动更新开关

- `--disable-updates` 在当前 Capy 安装目录的 `resources\disable-auto-update` 写入标记（路径自动探测）；存在该文件时，主进程把更新 feed 置空，检查更新立即返回空闲、不会提示/下载/退出安装。
- 删除该文件（或 `node apply.mjs --enable-updates`）即恢复。
- 应用升级会覆盖 `app.asar` 与 `renderer`，需要重新执行 `apply.mjs`；升级时标记文件可能保留，但补丁需重打。

## 目录

| 路径 | 说明 |
|---|---|
| `dictionary/source.tsv` | 翻译源（英文 ⇥ 中文），`\n` 转义换行 |
| `dictionary/zh-CN.json` | 构建产物，**请勿手改** |
| `dictionary/rules.json` | 动态字符串规则（时间、计数器、配置/选择等） |
| `dictionary/main.json` | 主进程字面量替换对（菜单/托盘/对话框/通知） |
| `dictionary/main-rules.json` | 主进程正则替换规则（不依赖压缩变量名，跨版本兜底） |
| `runtime/engine.js` | 运行时注入器（MutationObserver + 词典 + 属性翻译） |
| `runtime/zh-CN.pak` | Electron 45.3.3 的 Chromium 简体中文语言包 |
| `scripts/` | 提取、构建、巡检、CDP 工具 |
| `backups/_origin` | 首次应用前的原始 `app.asar` 与 `_shell.html` |
| `backups/<时间戳>` | 每次应用的备份与清单 |
| `docs/` | 路线说明与截图 |

## 覆盖说明

- 已对全部静态路由与常见弹出层做过 CDP 巡检；除设计规范页（`/design`）的示例长文、代码片段、云凭证页的 CLI 命令令牌、模型名/品牌名/统计数字外，界面文案均已中文化。
- 日期、相对时间、计数、筛选运算符、日历热力图（星期/月份/触达次数）等动态格式由规则生成中文。

- AI 回复、用户输入、代码块、终端（xterm）、编辑器（Monaco/CodeMirror）、`contenteditable` 输入框**不翻译**。
- 服务端下发的动态内容（插件市场描述等）只有收录进词典的固定文案会翻译；品牌/模型名、版本号、统计数字保留原文。
- 网页内嵌的第三方页面（浏览器标签里的外部站点）不翻译，仅应用外壳（`capy://app`）生效。
- 应用内自动更新后需重新应用；补丁不修改安装包签名，asar 完整性校验未启用（fuse 读取确认），回滚安全。

## 维护词典

1. 在 `dictionary/source.tsv` 增加 `英文<TAB>中文` 行；
2. 运行 `node scripts/build-dict.mjs`；
3. 以 `--remote-debugging-port=9222` 启动应用，`node scripts/report-misses.mjs --walk` 生成未命中报告；
4. `node scripts/coverage.mjs --missing` 查看离线候选缺口；
5. 重新 `node apply.mjs --kill --disable-updates` 生效。

## 来源与致谢

| 角色 | 说明 |
|---|---|
| 原始项目 | [j5tv9nfzhn-hue/capy-desktop-zh-cn](https://github.com/j5tv9nfzhn-hue/capy-desktop-zh-cn)（作者 **j5tv9nfzhn-hue / Nekoha Shizuku**）——本仓库在其基础上修改 |
| 路线参考 | [SAKURA1175/claude-code-desktop-zh-cn](https://github.com/SAKURA1175/claude-code-desktop-zh-cn) |
| 本仓库 | [ljm130906/capy-desktop-zh-cn](https://github.com/ljm130906/capy-desktop-zh-cn) |
| 0.12.0 / 0.14.2 适配 / 自动探测 / 自动降级 / 一键更新 | **DeepSeek V4.1 Flash Free（OpenCode）** |

在原始补丁基础上新增或修改的内容：

1. 适配 Capy **0.12.0**（去除写死的压缩别名、修复标题翻译死循环与隐藏窗口不翻译）；
2. 安装目录**自动探测**（参数 / 环境变量 / 进程 / 注册表 / 快捷方式 / 常见位置）；
3. 补丁分级 `--tier auto|full|ui`，主进程结构变化时**自动降级为仅界面汉化**；
4. 一键更新脚本 `update.ps1` / `更新.cmd`：下载 → SHA-512 校验 → 静默安装 → 重打补丁 → 启动自检 → 失败自动回滚；
5. 适配 Capy **0.14.2**（新增 `dictionary/main-rules.json` 正则替换主进程文案、修复 `latest.yml` 字节解码、补充新版界面与主进程词条）；
6. 词典扩充至 **2673 条 / 192 条规则**，主进程 82 条字面量 + 16 条正则规则。

## 许可

本工程代码 MIT；Capy 资源版权归 Scrapybara, Inc.。原始汉化工程版权归 j5tv9nfzhn-hue 所有。
