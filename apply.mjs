// Apply the zh-CN patch to a Capy Desktop installation.
// Usage: node apply.mjs [--dry-run] [--kill] [--disable-updates|--enable-updates] [--app DIR] [--tier auto|full|ui]
//
// 模式说明：
//   full - 主进程（菜单/托盘/自动更新开关）+ 界面 全部汉化
//   ui   - 只注入界面运行时，不改 app.asar（大版本结构变化时的安全模式）
//   auto - 先尝试 full，主进程结构不匹配时自动降级为 ui（默认）
import * as asar from '@electron/asar';
import { existsSync, readFileSync, rmSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  APP, ASAR, SHELL, RUNTIME_ASSET, MARKER, RUNTIME_ASSET_NAME, WORK_DIR, PROJECT, APP_SOURCE, STATE_FILE,
  arg, has, die, info, appVersion, isRunning, killApp, sha256, stamp, ensureDir,
  backupFile, writeManifest, loadDictionary, buildRuntime, injectShell, mainPatch, findMainEntry,
  atomicCopy, atomicWrite, ensureOriginals, stripBom
} from './scripts/lib.mjs';

const dry = has('dry-run');
const reportOnly = has('report-only');
const tierArg = String(arg('tier') || 'auto').toLowerCase();
if (!['auto', 'full', 'ui'].includes(tierArg)) die(`--tier 只能是 auto / full / ui，收到：${tierArg}`);

const ver = appVersion();
info(`Capy 目录：${APP}${APP_SOURCE ? `（来源：${APP_SOURCE}）` : ''}`);
info(`应用版本：${ver}`);
info(`补丁模式：${tierArg === 'auto' ? '自动（优先完整，失败降级界面）' : tierArg}`);

for (const f of [ASAR, SHELL].filter(Boolean)) if (!existsSync(f)) die(`未找到 ${f}`);
if (!SHELL) die('未找到 Capy 的界面外壳 HTML（resources/renderer 下没有可注入的页面）。');
info(`界面外壳：${SHELL}`);
info(`安装包签名存在性检查：${existsSync(join(APP, 'Capy.exe')) ? 'ok' : '缺少 Capy.exe'}`);

const { dict, rules } = loadDictionary();
info(`词典条目：${Object.keys(dict).length}，动态规则：${rules.length}`);

if (reportOnly) process.exit(0);

if (dry) {
  info('[dry-run] 将执行：');
  info('  1) 备份 app.asar / 界面外壳');
  if (tierArg !== 'ui') info('  2) 解包 app.asar，写入「自动更新开关」补丁并回打包（找不到锚点则自动降级）');
  info('  3) 注入 runtime 资源并挂载到界面外壳');
  if (has('disable-updates')) info('  4) 创建禁用自动更新标记');
  if (has('enable-updates')) info('  4) 移除禁用自动更新标记');
  process.exit(0);
}

if (isRunning()) {
  if (has('kill')) { info('正在结束 Capy.exe…'); killApp(); }
  else die('Capy 正在运行。请先退出应用，或加 --kill 让脚本代为结束。');
}

const st = stamp();
info(`备份标签：${st}`);
ensureOriginals();

const mf = { stamp: st, appVersion: ver, tier: 'ui', createdAt: new Date().toISOString(), entries: [], actions: [] };
for (const f of [ASAR, SHELL].filter(Boolean)) mf.entries.push(backupFile(st, f));
info('已备份 app.asar 与界面外壳');

// --- 主进程补丁（可选，自动降级） ---
let usedTier = 'ui';
let mainRel = null;
const workDir = join(WORK_DIR, `apply-${st}`);

if (tierArg !== 'ui') {
  rmSync(workDir, { recursive: true, force: true });
  ensureDir(workDir);
  info('解包 app.asar…');
  asar.extractAll(ASAR, workDir);

  mainRel = findMainEntry(workDir);
  if (!mainRel) {
    info('⚠ 未在 app.asar 里找到主进程入口，跳过主进程补丁');
    if (tierArg === 'full') die('完整模式失败：找不到主进程入口（可用 --tier ui 只汉化界面）');
  } else {
    info(`主进程入口：${mainRel.replace(/\\/g, '/')}`);
    const mainFile = join(workDir, mainRel);
    let mainSrc = readFileSync(mainFile, 'utf8');
    const mp = mainPatch(mainSrc);

    if (mp.mode === 'no-anchor') {
      info('⚠ 主进程里没有找到 feedUrl 锚点，说明更新逻辑结构已变化');
      if (tierArg === 'full') die('完整模式失败：找不到 feedUrl 锚点（可用 --tier ui 只汉化界面）');
      info('已自动降级为「仅界面汉化」模式');
    } else {
      mainSrc = mp.src;
      if (mp.patched) {
        info(`已写入自动更新开关补丁（${mp.hits} 处）`);
        mf.actions.push(`patched main (${mp.hits} feedUrl)`);
      } else {
        info('自动更新开关补丁已存在，跳过');
      }

      // main-process UI strings (menus, tray, dialogs, notifications)
      const mainDictPath = join(PROJECT, 'dictionary/main.json');
      if (existsSync(mainDictPath)) {
        const pairs = JSON.parse(readFileSync(mainDictPath, 'utf8'));
        let applied = 0, already = 0; const missing = [];
        for (const [find, rep] of pairs) {
          if (!find) continue;
          if (!mainSrc.includes(find)) {
            if (rep && mainSrc.includes(rep) && rep !== find) already++;
            else missing.push(find);
            continue;
          }
          mainSrc = mainSrc.split(find).join(rep);
          applied++;
        }
        mf.actions.push(`translated ${applied}/${pairs.length} main-process strings`);
        info(`主进程字符串替换：新译 ${applied}，已译 ${already}，共 ${pairs.length}`);
        if (missing.length) info(`  注意：${missing.length} 条未命中（可能是版本差异，交给下面的正则规则兜底）：\n  - ${missing.slice(0, 5).join('\n  - ')}`);
      }

      // main-rules.json：不依赖压缩变量名的正则规则（如 ${Kr.productName} 在每个版本里字母都会变）
      const mainRulesPath = join(PROJECT, 'dictionary/main-rules.json');
      if (existsSync(mainRulesPath)) {
        const rules = JSON.parse(stripBom(readFileSync(mainRulesPath, 'utf8')));
        let hitRules = 0, totalHits = 0;
        for (const [pat, rep] of rules) {
          if (!pat) continue;
          let hit = false;
          const re = new RegExp(pat, 'g');
          mainSrc = mainSrc.replace(re, (match, ...groups) => {
            hit = true; totalHits++;
            const caps = groups.slice(0, -2); // 去掉 offset 与整串
            return String(rep).replace(/\$(\d+)/g, (_, n) => caps[Number(n) - 1] ?? '');
          });
          if (hit) hitRules++;
        }
        if (hitRules) {
          info(`主进程正则规则：命中 ${hitRules}/${rules.length} 条（共 ${totalHits} 处）`);
          mf.actions.push(`regex-translated main (${hitRules}/${rules.length} rules, ${totalHits} hits)`);
        } else {
          info(`主进程正则规则：0/${rules.length} 命中`);
        }
      }
      writeFileSync(mainFile, mainSrc);

      info('重新打包 app.asar…');
      const tmpAsar = join(WORK_DIR, `app-${st}.asar`);
      await asar.createPackageWithOptions(workDir, tmpAsar, {});
      atomicCopy(tmpAsar, ASAR);
      mf.actions.push('replaced app.asar');
      info(`app.asar 已更新（${sha256(ASAR).slice(0, 16)}…）`);
      usedTier = 'full';
    }
  }
  if (usedTier !== 'full') {
    try { rmSync(workDir, { recursive: true, force: true }); } catch {}
  }
}
mf.tier = usedTier;
info(`实际使用模式：${usedTier === 'full' ? '完整（主进程 + 界面）' : '仅界面'}`);

// --- inject renderer runtime ---
const runtime = buildRuntime(dict, rules);
mkdirSync(dirname(RUNTIME_ASSET), { recursive: true });
atomicWrite(RUNTIME_ASSET, runtime);
mf.actions.push(`installed ${relative(APP, RUNTIME_ASSET)}`);
info(`已注入运行时资源 ${relative(APP, RUNTIME_ASSET)}（${runtime.length} 字节）`);

const shell = readFileSync(SHELL, 'utf8');
const nextShell = injectShell(shell, sha256(RUNTIME_ASSET).slice(0, 10));
if (nextShell !== shell) {
  atomicWrite(SHELL, nextShell);
  mf.actions.push(`injected script tag into ${relative(APP, SHELL)}`);
  info(`已修改 ${relative(APP, SHELL)} 挂载运行时`);
} else {
  info('界面外壳已挂载，跳过');
}

// --- Chromium locale pak (date/number formatting) ---
const pakSrc = join(PROJECT, 'runtime', 'zh-CN.pak');
const pakDst = join(APP, 'locales', 'zh-CN.pak');
if (existsSync(pakSrc) && !existsSync(pakDst)) {
  ensureDir(join(APP, 'locales'));
  copyFileSync(pakSrc, pakDst);
  mf.actions.push('installed locales/zh-CN.pak');
  info('已安装 zh-CN 语言包');
}

// --- update toggle marker ---
if (has('disable-updates')) {
  writeFileSync(MARKER, JSON.stringify({ disabledAt: new Date().toISOString(), note: 'Capy 汉化项目：存在此文件即禁用自动更新' }, null, 2));
  mf.actions.push('created disable-auto-update marker');
  if (usedTier === 'full') {
    info('已禁用自动更新（删除 resources/disable-auto-update 即恢复）');
  } else {
    info('⚠ 已放置禁用标记，但仅界面模式下主进程未改，标记不会生效');
    info('  建议在 Capy 设置里手动关闭自动更新，否则后台升级会覆盖汉化');
  }
}
if (has('enable-updates') && existsSync(MARKER)) {
  rmSync(MARKER, { force: true });
  mf.actions.push('removed disable-auto-update marker');
  info('已恢复自动更新');
}

writeManifest(st, mf);
writeFileSync(STATE_FILE, JSON.stringify({
  appVersion: ver,
  tier: usedTier,
  shell: relative(APP, SHELL),
  asset: relative(APP, RUNTIME_ASSET),
  mainEntry: mainRel ? mainRel.replace(/\\/g, '/') : null,
  stamp: st,
  updatedAt: new Date().toISOString()
}, null, 2));

info(`\n完成（模式：${usedTier === 'full' ? '完整' : '仅界面'}）。词典 ${Object.keys(dict).length} 条。启动 Capy 即可看到中文界面。`);
if (usedTier !== 'full') info('提示：主进程未汉化，托盘/菜单可能仍为英文；自动更新开关也仅在完整模式下生效。');
info(`如需回滚：node restore.mjs --stamp ${st}`);
