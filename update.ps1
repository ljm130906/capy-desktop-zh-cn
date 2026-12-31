# Capy 中文补丁 - 一键更新
# 流程：检查官方最新版 -> 下载并校验 -> 静默安装 -> 重打汉化补丁 -> 启动自检
# 任何一步失败都会自动回滚到「未打补丁」状态，保证 Capy 一定能启动。
#
# 用法（在资源管理器里双击 更新.cmd 即可）：
#   update.ps1                正常更新；已是最新时只检查/修复汉化
#   update.ps1 -App "目录"    手动指定 Capy 安装目录（默认自动探测）
#   update.ps1 -Repatch       不改版本，只重新打补丁
#   update.ps1 -Force         版本相同也重新安装
#   update.ps1 -Check         只显示状态，不做修改
#   update.ps1 -Yes           跳过确认
#   update.ps1 -DownloadOnly  只下载并校验安装包

param(
  [string]$App,
  [switch]$Repatch,
  [switch]$Force,
  [switch]$Check,
  [switch]$Yes,
  [switch]$DownloadOnly
)

$ErrorActionPreference = 'Continue'
$Repo = Split-Path -Parent $MyInvocation.MyCommand.Path
$Feed = 'https://d1lfowv2t69uz0.cloudfront.net/stable/'
$DownloadDir = Join-Path $Repo 'downloads'

function Write-Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Write-Ok($msg) { Write-Host "  [OK] $msg" -ForegroundColor Green }
function Write-Warn($msg) { Write-Host "  [注意] $msg" -ForegroundColor Yellow }
function Write-Err($msg) { Write-Host "  [错误] $msg" -ForegroundColor Red }

function Get-InstalledVersion {
  $exe = Join-Path $App 'Capy.exe'
  if (-not (Test-Path $exe)) { throw "找不到 Capy：$exe（可用 CAPY_APP 环境变量指定安装目录）" }
  return (Get-Item $exe).VersionInfo.ProductVersion
}
function Normalize($v) { ((($v -split '\.') + @('0', '0', '0'))[0..2]) -join '.' }

function Stop-Capy {
  if (Get-Process Capy -ErrorAction SilentlyContinue) {
    Write-Host '  正在关闭 Capy...' -ForegroundColor Gray
    taskkill /IM Capy.exe /F /T 2>$null | Out-Null
    Start-Sleep -Seconds 2
  }
}

function Start-Capy {
  Start-Process -FilePath (Join-Path $App 'Capy.exe') | Out-Null
}

function Get-BackupStamps {
  return @(Get-ChildItem (Join-Path $Repo 'backups') -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '^\d{14}$' } | ForEach-Object { $_.Name })
}

# 运行 node 并把输出重定向到临时文件后按 UTF-8 读取。
# 不直接用 2>&1 捕获：PowerShell 5.1 会用控制台代码页（GBK）解码 node 的 UTF-8 输出，导致中文乱码。
function Invoke-Node {
  param([string[]]$NodeArgs)
  $log = Join-Path $env:TEMP ('capy-zh-' + [guid]::NewGuid().ToString('N') + '.log')
  $cmdArgs = ($NodeArgs | ForEach-Object { '"' + ([string]$_) + '"' }) -join ' '
  Push-Location $Repo
  try {
    cmd /c "node $cmdArgs > `"$log`" 2>&1"
    $code = $LASTEXITCODE
    $lines = @()
    if (Test-Path -LiteralPath $log) {
      $lines = @(Get-Content -LiteralPath $log -Encoding UTF8)
      Remove-Item -LiteralPath $log -Force -ErrorAction SilentlyContinue
    }
    return [pscustomobject]@{ Code = $code; Lines = $lines }
  } finally {
    Pop-Location
  }
}

function Invoke-Rollback($stamp) {
  if (-not $stamp) { Write-Warn '没有本次新增的备份，跳过回滚'; return $false }
  Write-Step "回滚到打补丁前的状态（备份 $stamp）"
  Stop-Capy
  $r = Invoke-Node @('restore.mjs', '--stamp', $stamp, '--force', '--app', $App)
  $r.Lines | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray }
  if ($r.Code -ne 0) { Write-Err '回滚失败，请手动在项目目录执行 restore.mjs'; return $false }
  Write-Ok '已回滚为原版（英文界面）'
  return $true
}

function Test-CapyStarts {
  $port = 9333
  Write-Host '  正在启动自检（最多 40 秒）...' -ForegroundColor Gray
  Start-Process -FilePath (Join-Path $App 'Capy.exe') -ArgumentList "--remote-debugging-port=$port" | Out-Null
  $ok = $false
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 1
    try {
      $targets = Invoke-RestMethod "http://127.0.0.1:$port/json" -TimeoutSec 2
      if (@($targets | Where-Object { $_.type -eq 'page' }).Count -gt 0) { $ok = $true; break }
    } catch { }
  }
  Stop-Capy
  return $ok
}

# ---------------- 安装目录探测 ----------------
function Get-DirFromPath($raw) {
  if (-not $raw) { return $null }
  $s = ([string]$raw).Trim().Trim('"')
  $m = [regex]::Match($s, '^(?i)(.*?\.exe)\b')
  if ($m.Success) { $s = Split-Path $m.Groups[1].Value -Parent }
  else {
    $s = $s.TrimEnd('"').Trim()
    if ([IO.Path]::GetFileName($s) -match '\.[A-Za-z0-9]{1,6}$') { return $null }
  }
  if (-not $s) { return $null }
  try { if (-not [IO.Path]::IsPathRooted($s)) { return $null } } catch { return $null }
  return $s
}

function Test-CapyDir($dir) {
  return [bool]($dir -and (Test-Path (Join-Path $dir 'Capy.exe')))
}

function Find-CapyApp {
  $cands = New-Object System.Collections.Generic.List[string]
  $add = {
    param($value)
    if (-not $value) { return }
    $d = Get-DirFromPath $value
    if ($d -and -not $cands.Contains($d)) { $cands.Add($d) }
  }
  if ($env:CAPY_APP) { & $add $env:CAPY_APP }
  $procPath = Get-Process Capy -ErrorAction SilentlyContinue | Where-Object { $_.Path } | Select-Object -First 1 -ExpandProperty Path
  if ($procPath) { & $add $procPath }
  $keys = @(
    'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
    'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
  )
  Get-ItemProperty $keys -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like 'Capy*' } | ForEach-Object {
    & $add $_.DisplayIcon
    & $add $_.InstallLocation
    & $add $_.UninstallString
  }
  try {
    $ws = New-Object -ComObject WScript.Shell
    Get-ChildItem "$env:APPDATA\Microsoft\Windows\Start Menu\Programs" -Filter 'Capy*.lnk' -Recurse -ErrorAction SilentlyContinue |
      ForEach-Object {
        $t = $ws.CreateShortcut($_.FullName).TargetPath
        if ($t -like '*Capy.exe') { & $add $t }
      }
  } catch { }
  & $add (Join-Path $env:LOCALAPPDATA 'Programs\Capy')
  & $add (Join-Path $env:ProgramFiles 'Capy')
  if (${env:ProgramFiles(x86)}) { & $add (Join-Path ${env:ProgramFiles(x86)} 'Capy') }
  foreach ($d in 'CDEFGH') { & $add "${d}:\Capy" }
  foreach ($c in $cands) { if (Test-CapyDir $c) { return $c } }
  return $null
}

if ($App) {
  if (-not (Test-CapyDir $App)) { Write-Err "指定的目录里没有 Capy.exe：$App"; exit 1 }
  $App = (Resolve-Path -LiteralPath $App).Path
} else {
  $App = Find-CapyApp
  if (-not $App) {
    Write-Err '未找到 Capy 安装目录。请确认已安装 Capy，或用 -App "安装目录" 指定。'
    exit 1
  }
}

# ---------------- 主流程 ----------------
Write-Host 'Capy 中文补丁 · 一键更新' -ForegroundColor White
Write-Host "安装目录：$App" -ForegroundColor Gray

try {
  $installed = Get-InstalledVersion
} catch {
  Write-Err $_.Exception.Message
  exit 1
}
$installedNorm = Normalize $installed
Write-Host "当前版本：$installed" -ForegroundColor Gray

if ($Check) {
  Write-Step '状态检查'
  $r = Invoke-Node @('verify.mjs', '--app', $App)
  $r.Lines | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray }
  if ($r.Code -eq 0) { Write-Ok '汉化补丁完整' } else { Write-Warn '汉化补丁不完整，可运行本脚本修复' }
  exit $r.Code
}

# 1) 官方最新版本信息
$latest = $null; $fileUrl = $null; $sha512 = $null; $size = 0
try {
  Write-Step '检查官方最新版本'
  $resp = Invoke-WebRequest ($Feed + 'latest.yml') -UseBasicParsing -TimeoutSec 30
  # PowerShell 5.1 对 application/octet-stream 等类型会把 .Content 返回成 byte[]，必须手动按 UTF-8 解码
  $yml = if ($resp.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($resp.Content) } else { [string]$resp.Content }
  $latest = ([regex]::Match($yml, '(?m)^version:\s*(\S+)')).Groups[1].Value.Trim()
  $fileName = ([regex]::Match($yml, '(?m)^path:\s*(\S+)')).Groups[1].Value
  $sha512 = ([regex]::Match($yml, '(?m)^sha512:\s*(\S+)')).Groups[1].Value
  $sizeMatch = ([regex]::Match($yml, '(?m)^\s{2}size:\s*(\d+)')).Groups[1].Value
  if ($sizeMatch) { $size = [long]$sizeMatch }
  $fileUrl = $Feed + $fileName
  Write-Ok "最新版本：$latest"
} catch {
  Write-Warn "无法获取更新信息（$($_.Exception.Message)）"
  Write-Warn '将跳过更新，只尝试修补当前版本的汉化'
}

$needInstall = [bool]($latest -and ((Normalize $latest) -ne $installedNorm -or $Force))
if ($latest -and -not $needInstall -and -not $Repatch) { Write-Ok '已经是最新版本' }

# 2) 下载 + 校验
$installer = $null
if ($needInstall -and $fileUrl) {
  Write-Step "下载 Capy $latest"
  New-Item -ItemType Directory -Force $DownloadDir | Out-Null
  $installer = Join-Path $DownloadDir $fileName
  $needDownload = -not (Test-Path $installer)
  if (-not $needDownload -and $size -gt 0 -and (Get-Item $installer).Length -eq $size) {
    Write-Ok '安装包已存在'
  } elseif (-not $needDownload) {
    Remove-Item $installer -Force -ErrorAction SilentlyContinue
    $needDownload = $true
  }
  if ($needDownload) {
    Write-Host "  下载中（约 $([math]::Round($size / 1MB)) MB），请稍候..." -ForegroundColor Gray
    $old = $ProgressPreference; $ProgressPreference = 'SilentlyContinue'
    try { Invoke-WebRequest $fileUrl -OutFile $installer -UseBasicParsing -TimeoutSec 1800 } finally { $ProgressPreference = $old }
    if (-not (Test-Path $installer)) { Write-Err '下载失败'; exit 1 }
    Write-Ok '下载完成'
  }
  Write-Host '  校验 SHA-512...' -ForegroundColor Gray
  $actual = [Convert]::ToBase64String([Security.Cryptography.SHA512]::Create().ComputeHash([IO.File]::ReadAllBytes($installer)))
  if ($actual -ne $sha512) {
    Remove-Item $installer -Force -ErrorAction SilentlyContinue
    Write-Err '安装包校验失败（SHA-512 不匹配），已删除，请重试'
    exit 1
  }
  Write-Ok '校验通过'
}

if ($DownloadOnly) { Write-Ok '仅下载模式，结束'; exit 0 }

# 3) 确认
if (-not $Yes) {
  Write-Host ''
  if ($installer) {
    Write-Warn "即将安装 Capy $latest；过程中会关闭 Capy，正在运行的后台任务可能中断"
  } else {
    Write-Warn '即将重新打汉化补丁；过程中会关闭 Capy'
  }
  $ans = Read-Host '继续？(Y/n)'
  if ($ans -and ($ans.Trim().ToLower() -notin @('y', 'yes', '是'))) { Write-Host '已取消'; exit 1 }
}

# 4) 安装
if ($installer) {
  Write-Step "安装 Capy $latest"
  Stop-Capy
  $p = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
  if ($p -and $p.ExitCode -ne 0) { Write-Warn "安装器返回代码 $($p.ExitCode)" }
  Stop-Capy
  $newVer = Normalize (Get-InstalledVersion)
  if ($newVer -eq $installedNorm -and (Normalize $latest) -ne $installedNorm) {
    Write-Err "安装后版本仍为 $installed，更新可能未生效"
    exit 1
  }
  Write-Ok "已更新到 $newVer"
}

# 5) 重打补丁（只记录本次新增的备份，回滚绝不误用旧版本备份）
Write-Step '重新打汉化补丁'
$before = Get-BackupStamps
$applyRes = Invoke-Node @('apply.mjs', '--kill', '--app', $App, '--disable-updates')
$applyRes.Lines | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray }
$applyCode = $applyRes.Code

if ($applyCode -ne 0) {
  Write-Warn '完整模式失败，改用「仅界面汉化」模式重试（不改 app.asar）...'
  $applyRes2 = Invoke-Node @('apply.mjs', '--kill', '--app', $App, '--disable-updates', '--tier', 'ui')
  $applyRes2.Lines | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray }
  $applyCode = $applyRes2.Code
}

$lastApplyOut = $applyRes.Lines
if ($applyRes2) { $lastApplyOut = $applyRes2.Lines }
$uiOnly = (($lastApplyOut -join "`n") -match '实际使用模式：仅界面')

$stamp = (Get-BackupStamps | Where-Object { $_ -notin $before } | Sort-Object | Select-Object -Last 1)

if ($applyCode -ne 0) {
  Write-Err '补丁应用失败（多半是新版本内部结构变了，需要适配）'
  if (Invoke-Rollback $stamp) { Start-Capy }
  Write-Host ''
  Write-Warn 'Capy 已按原版（英文）启动。等补丁适配后重新运行本脚本即可。'
  exit 1
}

# 6) 静态校验
Write-Step '校验补丁'
$verifyRes = Invoke-Node @('verify.mjs', '--app', $App)
$verifyRes.Lines | ForEach-Object { Write-Host "  $_" -ForegroundColor Gray }
if ($verifyRes.Code -ne 0) {
  Write-Err '校验未通过'
  if (Invoke-Rollback $stamp) { Start-Capy }
  exit 1
}

# 7) 启动自检
Write-Step '启动自检'
if (-not (Test-CapyStarts)) {
  Write-Err 'Capy 启动异常，自动回滚'
  if (Invoke-Rollback $stamp) { Start-Capy }
  Write-Warn '已回滚为原版（英文）。请把本窗口输出发给维护者适配新版本。'
  exit 1
}
Write-Ok '启动正常'

# 8) 收尾
Start-Capy
if ($installer -and (Test-Path $installer)) { Remove-Item $installer -Force -ErrorAction SilentlyContinue }

Write-Step '完成'
Write-Ok "Capy $((Normalize (Get-InstalledVersion))) 已就绪，界面为简体中文"
if ($uiOnly) {
  Write-Warn '本次使用「仅界面汉化」：托盘/菜单仍为英文，自动更新开关未生效'
  Write-Host '（新版本结构变化导致主进程补丁不可用，需要适配后可恢复完整模式）' -ForegroundColor Gray
} else {
  Write-Host '（自动更新已重新禁用，避免下次升级覆盖补丁）' -ForegroundColor Gray
}
