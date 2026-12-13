// Verify patch installation (files, markers, optional live CDP check).
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  ASAR, SHELL, RUNTIME_ASSET, MARKER, STATE_FILE, WORK_DIR, has, info, loadDictionary, findMainEntry, appVersion, stripBom
} from './scripts/lib.mjs';

let ok = true;
const check = (name, pass, detail = '') => {
  info(`${pass ? '[OK]' : '[!!]'} ${name}${detail ? ' — ' + detail : ''}`);
  if (!pass) ok = false;
};
const note = (name, detail = '') => info(`[--] ${name}${detail ? ' — ' + detail : ''}`);

// 应用状态（上次打补丁时记录）
let state = null;
try { state = JSON.parse(stripBom(readFileSync(STATE_FILE, 'utf8'))); } catch { }
if (state) {
  note('上次打补丁', `v${state.appVersion} / ${state.tier === 'full' ? '完整模式' : '仅界面模式'} / ${state.updatedAt}`);
  if (state.appVersion && state.appVersion !== appVersion()) {
    note('版本变化', `已安装 ${appVersion()}，补丁记录是 ${state.appVersion}，建议重新运行 apply/更新`);
  }
}

if (!SHELL) {
  check('界面外壳存在', false, '未在 resources/renderer 下找到可注入的 HTML');
  process.exit(1);
}
check('界面外壳存在', existsSync(SHELL), SHELL);

const runtimeOk = Boolean(RUNTIME_ASSET) && existsSync(RUNTIME_ASSET);
check('运行时资源存在', runtimeOk, RUNTIME_ASSET || '(未找到)');
const runtime = runtimeOk ? readFileSync(RUNTIME_ASSET, 'utf8') : '';
check('运行时含词典数据', runtime.includes('const DATA ='));

const shell = existsSync(SHELL) ? readFileSync(SHELL, 'utf8') : '';
check('外壳已挂载脚本', /data-capy-zh/.test(shell));
check('html lang=zh-CN', /<html\s+lang="zh-CN"/i.test(shell));

// 主进程补丁是可选的：大版本结构变化时会自动降级为「仅界面」，不影响可用性
let mainRel = null;
let mainPatched = false;
try {
  const asar = await import('@electron/asar');
  const tmp = join(WORK_DIR, 'verify-asar');
  rmSync(tmp, { recursive: true, force: true });
  asar.extractAll(ASAR, tmp);
  mainRel = findMainEntry(tmp);
  if (mainRel) mainPatched = readFileSync(join(tmp, mainRel), 'utf8').includes('disable-auto-update');
} catch (e) {
  info('（无法读取 asar 主进程：' + e.message + '）');
}

if (mainRel) {
  if (mainPatched) check('主进程含自动更新开关补丁', true);
  else if (state && state.tier === 'ui') note('主进程补丁', '仅界面模式（按设计未修改主进程）');
  else note('主进程补丁', '未打补丁（应用仍可正常使用，需要时可重跑 apply）');
} else {
  note('主进程入口', '未找到，按仅界面模式处理');
}

if (state && state.tier === 'ui' && existsSync(MARKER)) {
  note('自动更新标记', '已放置但仅界面模式下不生效，建议在设置里手动关闭自动更新');
} else {
  check('自动更新标记状态', true, existsSync(MARKER) ? '已禁用自动更新' : '自动更新启用中');
}

const { dict } = loadDictionary();
check('词典可加载', Object.keys(dict).length > 0, `${Object.keys(dict).length} 条`);

if (has('live')) {
  try {
    const targets = await (await fetch('http://127.0.0.1:9222/json')).json();
    const page = targets.find(t => t.type === 'page');
    if (!page) throw new Error('无页面目标（需以 --remote-debugging-port=9222 启动）');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    let id = 0; const pending = new Map();
    ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
    const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    const r = await send('Runtime.evaluate', { expression: 'window.__CAPY_ZH__ && {v: __CAPY_ZH__.version, d: __CAPY_ZH__.dictSize, m: __CAPY_ZH__.misses.length}', returnByValue: true });
    const v = r.result?.result?.value;
    check('运行时已加载（live）', !!v, v ? `词典 ${v.d} 条，未命中 ${v.m} 条` : '未加载');
    ws.close();
  } catch (e) {
    check('运行时已加载（live）', false, e.message);
  }
}

process.exit(ok ? 0 : 1);
