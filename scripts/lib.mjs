// Shared helpers for the Capy zh-CN patch tooling.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { findCapyApp } from './find-capy.mjs';

export const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DICT_DIR = join(PROJECT, 'dictionary');
export const BACKUP_DIR = join(PROJECT, 'backups');
export const WORK_DIR = join(PROJECT, 'work');
export const STATE_FILE = join(PROJECT, '.patch-state.json');
export const RUNTIME_ENGINE = join(PROJECT, 'runtime', 'engine.js');
export const RUNTIME_ASSET_NAME = 'capy-zh-cn.js';
export const MARKER_NAME = 'disable-auto-update';
export const SHELL_MARKER = 'data-capy-zh';

export const argv = process.argv.slice(2);
export function arg(name, fallback = undefined) {
  const i = argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = argv[i + 1];
  return v && !v.startsWith('--') ? v : true;
}
export const has = (name) => argv.includes(`--${name}`);

// 安装目录自动探测：--app / CAPY_APP / 进程 / 注册表 / 快捷方式 / 常见位置
const appArg = arg('app');
export const APP_INFO = findCapyApp(typeof appArg === 'string' ? appArg : undefined);
export const APP = APP_INFO && APP_INFO.dir ? resolve(APP_INFO.dir) : '';
export const APP_SOURCE = (APP_INFO && APP_INFO.source) || '';
if (!APP) {
  die('未找到 Capy 安装目录。请先安装 Capy，或用 --app "安装目录" 指定（也可设置 CAPY_APP 环境变量）。');
}
export const RES = join(APP, 'resources');
export const ASAR = join(RES, 'app.asar');
export const RENDERER = join(RES, 'renderer');

// ---- 自动发现界面外壳，避免大版本改文件名/目录后失效 ----
function isHtmlFile(name) { return /\.html?$/i.test(name); }

function looksLikeAppShell(text) {
  return /<\/body>/i.test(text) &&
    (/capy:\/\/app/i.test(text) || /data-tsr/i.test(text) || /\/assets\//i.test(text) || /<title[\s>]/i.test(text));
}

function makeShellInfo(file, root) {
  const assetsDir = join(root, 'assets');
  if (existsSync(assetsDir)) {
    return { file, root, assetFile: join(assetsDir, RUNTIME_ASSET_NAME), runtimeSrc: `/assets/${RUNTIME_ASSET_NAME}` };
  }
  return { file, root, assetFile: join(root, RUNTIME_ASSET_NAME), runtimeSrc: `./${RUNTIME_ASSET_NAME}` };
}

export function findShellHtml(rendererDir = RENDERER) {
  const roots = [];
  if (rendererDir && existsSync(rendererDir)) roots.push(rendererDir);
  if (existsSync(RES) && !roots.includes(RES)) roots.push(RES);

  const preferred = ['_shell.html', 'index.html', 'shell.html', 'app.html'];
  for (const root of roots) {
    for (const name of preferred) {
      const file = join(root, name);
      if (!existsSync(file)) continue;
      let text = '';
      try { text = readFileSync(file, 'utf8'); } catch { continue; }
      if (looksLikeAppShell(text)) return makeShellInfo(file, root);
    }
  }

  for (const root of roots) {
    let entries = [];
    try { entries = readdirSync(root, { withFileTypes: true }); } catch { continue; }
    const htmls = entries.filter(e => e.isFile() && isHtmlFile(e.name)).map(e => join(root, e.name));
    htmls.sort((a, b) => { try { return statSync(b).size - statSync(a).size; } catch { return 0; } });
    for (const file of htmls) {
      let text = '';
      try { text = readFileSync(file, 'utf8'); } catch { continue; }
      if (looksLikeAppShell(text)) return makeShellInfo(file, root);
    }
  }
  return null;
}

export const SHELL_INFO = findShellHtml();
export const SHELL = SHELL_INFO ? SHELL_INFO.file : '';
export const RUNTIME_ASSET = SHELL_INFO ? SHELL_INFO.assetFile : '';
export const RUNTIME_SRC = SHELL_INFO ? SHELL_INFO.runtimeSrc : '';
export const MARKER = join(RES, MARKER_NAME);

export function die(msg, code = 1) {
  console.error(`\n[错误] ${msg}`);
  process.exit(code);
}
export function info(msg) { console.log(msg); }

export function appVersion() {
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-Command',
      `(Get-Item -LiteralPath '${APP.replace(/'/g, "''")}\\Capy.exe').VersionInfo.ProductVersion`], { encoding: 'utf8' });
    return out.trim();
  } catch { return 'unknown'; }
}

export function isRunning() {
  try {
    const out = execFileSync('tasklist', ['/FI', 'IMAGENAME eq Capy.exe', '/NH'], { encoding: 'utf8' });
    return /Capy\.exe/i.test(out);
  } catch { return false; }
}

export function killApp() {
  try { execFileSync('taskkill', ['/IM', 'Capy.exe', '/F'], { stdio: 'ignore' }); } catch {}
}

export function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

export function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

export function ensureDir(p) { mkdirSync(p, { recursive: true }); return p; }

export function backupDir(name) {
  return join(ensureDir(BACKUP_DIR), name);
}

// Copy a file into backups/<tag>/<relpath> and return manifest entry.
export function backupFile(tag, file, root = APP) {
  const rel = relative(root, file);
  const dest = join(backupDir(tag), rel);
  ensureDir(dirname(dest));
  copyFileSync(file, dest);
  return { path: rel, sha256: sha256(file), size: statSync(file).size };
}

export function manifestPath(tag) { return join(backupDir(tag), 'manifest.json'); }
export function writeManifest(tag, data) { writeFileSync(manifestPath(tag), JSON.stringify(data, null, 2)); }
export function readManifest(tag) { return JSON.parse(stripBom(readFileSync(manifestPath(tag), 'utf8'))); }
export function stripBom(text) { return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text; }
export function listBackups() {
  if (!existsSync(BACKUP_DIR)) return [];
  return readdirSync(BACKUP_DIR).filter(n => /^\d{14}$/.test(n)).sort();
}
export function latestBackup() { return listBackups().at(-1); }

// Store pristine copies once per app version; reset if the app was updated.
export function ensureOriginals() {
  const ver = appVersion();
  const mf = manifestPath('_origin');
  if (existsSync(mf)) {
    const m = readManifest('_origin');
    if (m.appVersion === ver) return m;
  }
  rmSync(backupDir('_origin'), { recursive: true, force: true });
  const entries = [ASAR, SHELL].filter(Boolean).map(f => backupFile('_origin', f));
  const m = { appVersion: ver, createdAt: new Date().toISOString(), entries };
  writeManifest('_origin', m);
  return m;
}

export function atomicWrite(target, data) {
  const tmp = `${target}.capy-zh.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  try {
    renameSync(target, `${tmp}.old`);
  } catch {}
  renameSync(tmp, target);
  try { rmSync(`${tmp}.old`, { force: true }); } catch {}
}

export function atomicCopy(src, target) {
  const tmp = `${target}.capy-zh.${process.pid}.tmp`;
  copyFileSync(src, tmp);
  try { renameSync(target, `${tmp}.old`); } catch {}
  renameSync(tmp, target);
  try { rmSync(`${tmp}.old`, { force: true }); } catch {}
}

export function loadDictionary() {
  const dictPath = join(DICT_DIR, 'zh-CN.json');
  const rulesPath = join(DICT_DIR, 'rules.json');
  if (!existsSync(dictPath)) die(`缺少词典文件：${dictPath}`);
  const dict = JSON.parse(readFileSync(dictPath, 'utf8'));
  const rules = existsSync(rulesPath) ? JSON.parse(readFileSync(rulesPath, 'utf8')) : [];
  const data = { dict, rules };
  return data;
}

export function buildRuntime(dict, rules) {
  const engine = readFileSync(RUNTIME_ENGINE, 'utf8');
  const MARK = '/*__DATA__*/ { dict: {}, rules: [] }';
  if (!engine.includes(MARK)) die('runtime/engine.js 缺少数据占位符');
  const payload = JSON.stringify({ dict, rules }).replace(/</g, '\\u003c');
  return engine.replace(MARK, payload);
}

export function injectShell(html, ver = '1', src = RUNTIME_SRC) {
  let out = html.replace(/<script[^>]*data-capy-zh[^>]*>\s*<\/script>/g, '');
  const tag = `<script src="${src}?v=${ver}" defer ${SHELL_MARKER}="1"></script>`;
  out = out.replace(/<html\s+lang="[^"]*"/i, '<html lang="zh-CN"');
  if (/<\/body>/i.test(out)) out = out.replace(/<\/body>/i, `${tag}</body>`);
  else out += tag;
  return out;
}

// 在解包后的 app.asar 里找到主进程入口：优先 package.json 的 main，退化为扫描特征字符串。
export function findMainEntry(extractedDir) {
  try {
    const pkg = JSON.parse(readFileSync(join(extractedDir, 'package.json'), 'utf8'));
    if (pkg.main) {
      const m = String(pkg.main).replace(/^[.\\/]+/, '');
      const tries = [m];
      if (/\.js$/i.test(m)) tries.push(m.replace(/\.js$/i, '.cjs'), m.replace(/\.js$/i, '.mjs'));
      for (const t of tries) if (existsSync(join(extractedDir, t))) return t;
    }
  } catch { /* 没有 package.json 时继续扫描 */ }

  const hits = [];
  const walk = (dir, depth) => {
    if (depth > 5) return;
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { walk(p, depth + 1); continue; }
      if (!/\.(c|m)?js$/i.test(e.name)) continue;
      let s = '';
      try { s = readFileSync(p, 'utf8'); } catch { continue; }
      let score = 0;
      if (s.includes('feedUrl')) score += 3;
      if (s.includes('app.whenReady') || s.includes('whenReady(')) score += 2;
      if (s.includes('BrowserWindow')) score += 1;
      if (score > 0) hits.push({ p, score, size: s.length });
    }
  };
  walk(extractedDir, 0);
  hits.sort((a, b) => b.score - a.score || b.size - a.size);
  return hits.length ? relative(extractedDir, hits[0].p) : null;
}

export const MAIN_PATCH_NEEDLE = 'disable-auto-update';
export const UPDATE_GUARD = 'process.getBuiltinModule?.("node:fs").existsSync(process.resourcesPath + "/disable-auto-update")';

// 不绑定具体的压缩写法或 URL：
//   feedUrl: "https://..." / feedUrl:"https://..." / "feedUrl": 'https://...'
// 都替换成「标记文件存在则留空」的三元表达式。找不到锚点则返回 no-anchor，由调用方降级。
export function mainPatch(src) {
  if (src.includes(MAIN_PATCH_NEEDLE)) return { src, patched: false, mode: 'already', hits: 0 };
  const re = /((?:["']?feedUrl["']?)\s*:\s*)(["'])([^"']+)\2/g;
  let hits = 0;
  const out = src.replace(re, (_m, head, quote, url) => {
    hits++;
    return `${head}(${UPDATE_GUARD} ? "" : ${quote}${url}${quote})`;
  });
  if (hits) return { src: out, patched: true, mode: 'feedUrl', hits };
  return { src, patched: false, mode: 'no-anchor', hits: 0 };
}

export function tryExec(cmd, args, opts = {}) { return execFileSync(cmd, args, opts); }

export function restoreFiles(from, to) {
  copyFileSync(from, to);
}
