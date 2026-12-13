// 自动定位 Capy 安装目录。
// 优先级：显式参数 > CAPY_APP 环境变量 > 运行中的进程 > 注册表卸载项 > 开始菜单快捷方式 > 常见安装位置。
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const isWin = process.platform === 'win32';

function runPowerShell(script) {
  if (!isWin) return '';
  try {
    return execFileSync('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  } catch {
    return '';
  }
}

// 把注册表/快捷方式里的各种写法归一成安装目录：
//   C:\...\Capy.exe,0                     -> C:\...
//   "C:\...\Uninstall Capy.exe" /current  -> C:\...
function toDir(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  s = s.replace(/^"+/, '').trim();
  const m = s.match(/^(.*?\.exe)\b/i);
  if (m) {
    s = dirname(m[1]);
  } else {
    s = s.replace(/"+$/, '').trim();
    // 只接受目录：排除 .cmd / .lnk / .bat 之类的文件路径
    if (/\.[a-z0-9]{1,6}$/i.test(basename(s))) return null;
  }
  if (!s || !isAbsolute(s)) return null;
  return s;
}

function systemCandidates() {
  const script = `
$ErrorActionPreference = 'SilentlyContinue'
function Emit($p) { if ($p) { Write-Output ([string]$p) } }
Emit((Get-Process Capy | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path))
$keys = @(
  'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
  'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
)
Get-ItemProperty $keys | Where-Object { $_.DisplayName -like 'Capy*' } | ForEach-Object {
  Emit $_.DisplayIcon
  Emit $_.InstallLocation
  Emit $_.UninstallString
}
$ws = New-Object -ComObject WScript.Shell
Get-ChildItem "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs" -Filter 'Capy*.lnk' -Recurse | ForEach-Object { $t = $ws.CreateShortcut($_.FullName).TargetPath; if ($t -like '*Capy.exe') { Emit $t } }
Get-ChildItem "$env:PUBLIC\\Desktop" -Filter 'Capy*.lnk' | ForEach-Object { $t = $ws.CreateShortcut($_.FullName).TargetPath; if ($t -like '*Capy.exe') { Emit $t } }
Get-ChildItem "$([Environment]::GetFolderPath('Desktop'))" -Filter 'Capy*.lnk' | ForEach-Object { $t = $ws.CreateShortcut($_.FullName).TargetPath; if ($t -like '*Capy.exe') { Emit $t } }
`;
  return runPowerShell(script).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
}

function knownCandidates() {
  const list = [];
  if (process.env.LOCALAPPDATA) list.push(join(process.env.LOCALAPPDATA, 'Programs', 'Capy'));
  if (process.env.ProgramFiles) list.push(join(process.env.ProgramFiles, 'Capy'));
  if (process.env['ProgramFiles(x86)']) list.push(join(process.env['ProgramFiles(x86)'], 'Capy'));
  if (process.env.ProgramData) list.push(join(process.env.ProgramData, 'Capy'));
  for (const d of 'CDEFGH') list.push(`${d}:\\Capy`);
  return list;
}

/**
 * @param {string|undefined} explicit 显式指定的目录（--app）
 * @returns {{dir: string, source: string} | null}
 */
export function findCapyApp(explicit) {
  const seen = new Set();
  const candidates = [];
  const add = (raw, source) => {
    const dir = toDir(raw);
    if (!dir) return;
    const key = dir.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ dir, source });
  };

  add(explicit, '--app 参数');
  add(process.env.CAPY_APP, 'CAPY_APP 环境变量');

  // 显式指定且有效时直接返回，避免每次启动都去调用 PowerShell。
  if (candidates.length) {
    const hit = candidates.find(c => existsSync(join(c.dir, 'Capy.exe')));
    if (hit) return { ...hit, candidates };
  }

  for (const raw of systemCandidates()) add(raw, '进程/注册表/快捷方式');
  for (const p of knownCandidates()) add(p, '常见安装位置');

  const hit = candidates.find(c => existsSync(join(c.dir, 'Capy.exe')));
  return hit ? { ...hit, candidates } : { dir: null, source: null, candidates };
}

// 直接运行时用于排查：node scripts/find-capy.mjs [--list]
const isDirect = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirect) {
  const result = findCapyApp(undefined);
  if (process.argv.includes('--list')) {
    console.log('候选路径：');
    for (const c of result.candidates || []) {
      console.log(`  [${existsSync(join(c.dir, 'Capy.exe')) ? '有效' : '无效'}] ${c.dir}  <- ${c.source}`);
    }
  }
  if (result.dir) {
    console.log(`安装目录：${result.dir}（来源：${result.source}）`);
  } else {
    console.log('未找到 Capy 安装目录');
    process.exitCode = 1;
  }
}
