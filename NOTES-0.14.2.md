# 0.14.2 适配说明

适配 Capy **0.14.2.0**（2026-12-31 发布，`%LOCALAPPDATA%\Programs\Capy`）。

## 1. 主进程正则规则（`dictionary/main-rules.json`）

0.14.2 的 `out/main/main.js` 重新压缩后，临时变量名整体变了：

| 0.12.0 | 0.14.2 |
|---|---|
| `${Kr.productName}` | `${Mr.productName}` |
| `${CA}`（设备名） | `${Vo}` |
| `${Ut.getVersion()}` | `${ep(kt.getVersion())}` |
| `` `Tab ${d}` `` | `` `Tab ${l}` `` |
| `${a.windows[0]?.app ...}` | `${s.windows[0]?.app ...}` |

`dictionary/main.json` 里的字面量因此有 19 条失配（托盘/更新/配对对话框）。

新增 `dictionary/main-rules.json`：不依赖压缩变量名的正则规则（16 条），`apply.mjs` 在字面量替换后逐条应用。
例如：

```json
["`A new version of \\$\\{(\\w+)\\.productName\\} is ready to install`", "`${$1.productName} 的新版本已可安装`"]
```

同时 `main.json` 追加了 0.14.2 新增的 23 条字面量（电脑操作权限菜单、内部错误/无响应对话框、登录提示等），总数 59 → 82。

## 2. 界面词典补充（0.14.2 新增文案）

`dictionary/source.tsv` 新增 **99 条**（2574 → 2673），`dictionary/rules.json` 新增 **3 条**（189 → 192）：

- 快捷键/查找栏：Find in chat、Find in diff、Next match、Panes、Toggle pane、Annotate preview 等
- 设置：Chat text size、Markdown view、Email preferences、Sound volume、Add passkey
- 模型视图：Models view、Catalog、Zero data retention 相关说明、Custom keys 等
- 设备：This PC is offline、Offline, signed out、No API keys、Last seen 等
- 规则：`(\d+)s ago`、`(\d+)w ago`、`in (\d+)s`

## 3. `update.ps1` 版本探测修复

PowerShell 5.1 对 `application/octet-stream` 会把 `Invoke-WebRequest` 的 `.Content` 返回成 `byte[]`，
正则匹配不到 `version:`，导致脚本以为「已是最新」而跳过更新。

现在对 `byte[]` 按 UTF-8 手动解码后再解析 `latest.yml`。

## 4. 验证结果

- `更新.cmd -Repatch -Yes`：完整模式（主进程 + 界面）通过 `verify.mjs` 与启动自检
- 自动更新：已禁用（`resources/disable-auto-update`）
- 运行时 CDP 巡检：未译 122 → 61，剩余基本为用户名/机器名/模型 id/URL/代码片段/服务端下发的技能名称
- 首次重打时因 `Two permissions needed` 的替换把 `label:` 写进了三元表达式导致语法错误，启动自检失败并自动回滚；修正后再次应用通过。
