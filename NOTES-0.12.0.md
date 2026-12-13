# 0.12.0 适配说明（本机改动记录）

原仓库面向 Capy 0.11.1，本机安装的是 **0.12.0**（`%LOCALAPPDATA%\Programs\Capy`）。
部署时对仓库做了以下改动，均已验证可用。

## 1. `scripts/lib.mjs` — 自动更新开关的锚点改写

原代码用打包器的压缩别名 `Vt.join(...)` 拼路径：

```js
feedUrl: ... .existsSync(Vt.join(process.resourcesPath, "disable-auto-update")) ? ...
```

`Vt` 在 0.11.1 里是 `path` 模块，但在 0.12.0 里是另一个 Effect 辅助函数，`Vt.join` 抛错，导致主进程启动即崩溃（无窗口、无渲染进程）。

改为不依赖压缩变量名：

```js
feedUrl: ... .existsSync(process.resourcesPath + "/disable-auto-update") ? "" : ...
```

## 2. `runtime/engine.js` — 两处稳定性修复

### 2.1 标题翻译死循环

原实现每收到 head 变动就把 `document.title` 改成中文；Capy 的路由会把它改回英文，观察器再次触发，形成
`翻译 → 应用改回 → 再翻译` 的死循环，渲染进程 3GB 内存、界面未响应。

现在同一英文标题只改写一次；应用改回后不再抢（`seenTitles` + 写入次数上限）。

### 2.2 隐藏窗口不翻译

原实现用 `requestAnimationFrame` 调度翻译，但 Capy 默认常驻托盘、窗口隐藏，此时 rAF 不触发，
导致界面长时间停留在英文。改为 `setTimeout(flush, 30)` 调度。

## 3. 词典补充（0.12.0 新增文案）

`dictionary/source.tsv` 新增 17 条，`dictionary/rules.json` 新增 5 条动态规则：

- Settle / Settled / Archive thread / No projects found / Manage projects
- Open PR links in / Where pull request references in chats and issues open
- Loading / Thread / Worktree / Offline / Move to cloud / Open pane / Open table / Message actions
- Jump to message: User message / `, @ to mention, / for commands`
- 规则：`Archive N threads`、`Paired device · X`、`Machine, X, worktree`、token 预算、`Ns`

改动后重新执行 `node scripts/build-dict.mjs` 并重新 `apply` 生效。当前词典 **2574 条 / 189 条规则**。

## 4. 安装目录自动探测

不再写死 `E:\Capy` 或某个固定路径。`apply / verify / restore / 更新.cmd` 共用同一套探测逻辑，优先级：

1. `--app "目录"` 参数（`更新.cmd -App "目录"`）
2. `CAPY_APP` 环境变量
3. 正在运行的 `Capy.exe` 所在目录
4. 注册表卸载项（`DisplayIcon` / `InstallLocation` / `UninstallString`）
5. 开始菜单 / 桌面快捷方式指向的目标
6. 常见位置：`%LOCALAPPDATA%\Programs\Capy`、`Program Files\Capy`、`C:\Capy`…`H:\Capy`

排查用：

```bat
node scripts\find-capy.mjs --list
```

会列出所有候选路径、是否有效、以及每个候选的来源。

## 5. 一键更新（update.ps1 / 更新.cmd）

Capy 每次升级都会覆盖安装目录里的补丁文件，所以「更新后仍是中文」需要更新后重打补丁。
本仓库提供一键脚本，桌面快捷方式：**Capy 汉化更新**。

脚本做的事：

1. 从官方更新源 `latest.yml` 读取最新版本、安装包地址与 SHA-512；
2. 下载安装包并校验 SHA-512（不匹配立即删除并中止）；
3. 关闭 Capy，静默安装（`/S`）；
4. 重新执行 `apply.mjs --kill --disable-updates`；
5. 跑 `verify.mjs` 静态校验；
6. **启动自检**：带调试端口启动 Capy，40 秒内必须出现页面目标，否则判定失败；
7. 任何一步失败 → 自动回滚到本次打补丁前（`restore.mjs --stamp <本次备份>`）并启动英文版，保证应用可用。

常用参数：

```bat
更新.cmd                  :: 正常更新；已是最新时只检查/修复汉化
更新.cmd -Repatch         :: 不换版本，只重打补丁
更新.cmd -Force           :: 版本相同也重新安装
更新.cmd -Check           :: 只显示汉化状态
更新.cmd -Yes             :: 跳过确认
更新.cmd -DownloadOnly    :: 只下载并校验安装包
```

注意：安装包约 150 MB；成功后会自动删除。若某个新版本内部结构变化太大（如 0.11.1 → 0.12.0），
脚本会自检失败并回滚为英文，此时需要像本次一样适配补丁后再运行。

### 显示/编码说明

- `更新.cmd` 固定使用 `chcp 936`：PowerShell 5.1 在 65001 代码页下会让多行文字重叠、光标不前进。
- 脚本调用 node 时先把输出重定向到临时文件，再按 UTF-8 读取；否则 PowerShell 会用 GBK 解码 node 的 UTF-8 中文，显示成乱码。
- `verify.mjs` 的输出标记改用 `[OK]` / `[!!]` / `[--]`，避免在部分控制台字体下 `✔` 显示为问号。

## 6. 大版本兼容策略（0.13+ / 结构变化）

补丁不再依赖「某个版本的具体写法」，能自动适配的部分：

| 过去写死 | 现在 |
|---|---|
| `resources/renderer/_shell.html` | 自动扫描 `resources/renderer` 与 `resources`，按 `_shell.html` → `index.html` → 最大的 HTML 找应用外壳 |
| `/assets/capy-zh-cn.js` | 有 `assets/` 就放进去，没有就放在外壳同目录，路径自动计算 |
| `feedUrl: "https://..."` 固定字面量 | 正则匹配任意 `feedUrl: '...'` / `"feedUrl":"..."`，找不到锚点则不报错 |
| `out/main/main.js` | 读 `package.json` 的 `main`，再退化为扫描含 `feedUrl` / `whenReady` / `BrowserWindow` 的 JS |
| 只支持完整模式 | 新增 `--tier auto\|full\|ui`：auto 优先完整，主进程结构不匹配时**自动降级为仅界面汉化**，应用照常启动 |

降级后：界面仍是中文，只有托盘/菜单等原生字符串保持英文，自动更新开关也不再生效。
`update.ps1` 会自动识别降级并给出提示；`verify.mjs` 也会把主进程补丁标为「按设计未修改」而不是报错。

仍然需要人工适配的情况：Capy 换了 UI 框架、外壳 HTML 结构完全变化、或主进程改用非 `feedUrl` 的更新机制。
这时脚本不会把应用弄坏，而是保持/回滚为可用状态。

## 7. 当前安装状态

- 补丁已应用到 `%LOCALAPPDATA%\Programs\Capy`
- 自动更新**已禁用**（`resources\disable-auto-update`），防止升级覆盖补丁
- 最新备份标签：`20261212194939`，初始备份：`backups\_origin`

### 常用命令

```bat
:: 重新应用（Capy 升级后需要）
node apply.mjs --kill --app "%LOCALAPPDATA%\Programs\Capy" --disable-updates

:: 校验
node verify.mjs --app "%LOCALAPPDATA%\Programs\Capy"

:: 完全还原英文（同时恢复自动更新）
node restore.mjs --kill --app "%LOCALAPPDATA%\Programs\Capy"

:: 仅恢复自动更新
node apply.mjs --app "%LOCALAPPDATA%\Programs\Capy" --enable-updates
```
