// Restore files backed up by apply.mjs.
// Usage: node restore.mjs [--stamp YYYYMMDDHHMMSS] [--kill] [--keep-marker] [--force]
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  APP, BACKUP_DIR, RUNTIME_ASSET, MARKER, STATE_FILE, arg, has, die, info, appVersion, isRunning, killApp,
  latestBackup, readManifest, restoreFiles
} from './scripts/lib.mjs';

const st = arg('stamp') || (has('latest') ? latestBackup() : '_origin') || '_origin';
if (!st) die('没有可用备份');
const mf = readManifest(st);
info(`恢复备份：${st}（应用版本 ${mf.appVersion}）`);

if (isRunning()) {
  if (has('kill')) killApp();
  else die('Capy 正在运行，请先退出或加 --kill。');
}

const cur = appVersion();
if (cur !== mf.appVersion && !has('force')) {
  die(`当前应用版本 ${cur} 与备份版本 ${mf.appVersion} 不一致，确认回滚请加 --force。`);
}

for (const e of mf.entries) {
  const from = join(BACKUP_DIR, st, e.path);
  restoreFiles(from, join(APP, e.path));
  info(`已恢复 ${e.path}`);
}

const hasShellInBackup = mf.entries.some(e => e.path.endsWith('.html'));
if (hasShellInBackup && RUNTIME_ASSET) {
  try { rmSync(RUNTIME_ASSET, { force: true }); } catch {}
  info('已移除运行时资源');
}
try { rmSync(STATE_FILE, { force: true }); } catch {}
if (!has('keep-marker')) {
  try { rmSync(MARKER, { force: true }); } catch {}
}
if ((mf.actions || []).some(a => a.includes('zh-CN.pak'))) {
  try { rmSync(join(APP, 'locales', 'zh-CN.pak'), { force: true }); } catch {}
}
info('恢复完成。');
