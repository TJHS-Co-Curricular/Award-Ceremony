# 不用 OBS 输出 NDI：每个屏幕开一个 Tractus HtmlToNdi（https://github.com/tractusevents/Tractus.HtmlToNdi）。
# 用法：双击 start-ndi.bat。说明见 README.md「NDI 输出（不用 OBS）」。
# 屏幕和密钥：同一台电脑读上一层的 config.json；服务端在别的电脑时，把输出页网址一行一个写进「网址.txt」。
param([string]$AppDir = "$PSScriptRoot\app", [string]$ConfigFile = "$PSScriptRoot\..\config.json", [string]$UrlFile = "$PSScriptRoot\网址.txt", [int]$BasePort = 9999)
$ErrorActionPreference = 'Stop'
$Host.UI.RawUI.WindowTitle = '表扬大会 · NDI 输出（Tractus）'

function Stop-WithError($msg) { Write-Host "[错误] $msg" -ForegroundColor Red; exit 1 }
function Test-Port($port) {
  $c = New-Object Net.Sockets.TcpClient
  try { $c.Connect('127.0.0.1', $port); $true } catch { $false } finally { $c.Close() }
}
# Tractus 的浏览器缓存里会有名字和照片，用完清掉（只清它自己的 cache 文件夹）
function Clear-TractusCache($exe) {
  $dir = Join-Path (Split-Path $exe) 'cache'
  if (Test-Path -LiteralPath $dir) { Remove-Item -LiteralPath $dir -Recurse -Force -ErrorAction SilentlyContinue }
}

$exe = Get-ChildItem -LiteralPath $AppDir -Filter 'Tractus.HtmlToNdi.exe' -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
if (-not $exe) { Stop-WithError "找不到 Tractus.HtmlToNdi.exe。请：把下载的 zip 全部解压到 $AppDir" }

# 1. 要输出哪些屏幕
$list = @()
if (Test-Path -LiteralPath $UrlFile) {
  foreach ($line in Get-Content -LiteralPath $UrlFile -Encoding UTF8) {
    $u = $line.Trim(); if (-not $u -or $u.StartsWith(';')) { continue }
    if ($u -notmatch '[?&]res=(\d+)x(\d+)') { Stop-WithError '网址.txt 里有一行没有 res=宽x高。请：从控制端「输出页地址」重新复制。' }
    $list += @{ W = [int]$Matches[1]; H = [int]$Matches[2]; Url = $u }
  }
} elseif (Test-Path -LiteralPath $ConfigFile) {
  $cfg = Get-Content -LiteralPath $ConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($s in $cfg.screens) {
    # 名称后面加「·NDI」：大屏程序认得这个写法，会套用这个屏幕自己的效果设定
    $n = [uri]::EscapeDataString("$($s.name)·NDI")
    $list += @{ W = [int]$s.width; H = [int]$s.height; Url = "http://127.0.0.1:$($cfg.port)/display?k=$($cfg.displayKey)&res=$($s.width)x$($s.height)&name=$n" }
  }
}
if (-not $list.Count) { Stop-WithError '不知道要输出哪些屏幕。请：把输出页网址写进「网址.txt」，一行一个。' }

# 2. 先确认服务端开着、端口没被占用
$first = [uri]$list[0].Url
try { [void](Invoke-WebRequest -Uri $list[0].Url -UseBasicParsing -TimeoutSec 5) }
catch { Stop-WithError "打不开输出页（$($first.Host):$($first.Port)）。请：先启动颁奖系统，再确认网址和密钥没有换过。" }
for ($i = 0; $i -lt $list.Count; $i++) { if (Test-Port ($BasePort + $i)) { Stop-WithError "端口 $($BasePort + $i) 已被占用。请：关掉已经打开的 Tractus 窗口再试。" } }
Clear-TractusCache $exe

# 3. 每个屏幕开一个。Tractus 的 --url 遇到「=」会把网址切断，所以先开空白页，再用 /seturl 送网址
$started = @()
try {
  for ($i = 0; $i -lt $list.Count; $i++) {
    $s = $list[$i]; $port = $BasePort + $i
    $ndi = 'AWARD-' + $(if ($i -eq 0) { 'MAIN' } elseif ($i -eq 1) { 'SIDE' } else { "SCREEN$($i + 1)" })
    $p = Start-Process -FilePath $exe -ArgumentList "--ndiname=$ndi", "--port=$port", "--w=$($s.W)", "--h=$($s.H)", '--url=about:blank' -WindowStyle Minimized -PassThru
    $started += $p
    $until = (Get-Date).AddSeconds(40)
    while (-not (Test-Port $port)) {
      if ($p.HasExited) { throw "$ndi 启动后自己关掉了。请看「文档」文件夹里的 Tractus.HtmlToNdi_log 日志。" }
      if ((Get-Date) -gt $until) { throw "$ndi 40 秒还没启动好。" }
      Start-Sleep -Milliseconds 300
    }
    $body = [Text.Encoding]::UTF8.GetBytes((@{ url = $s.Url } | ConvertTo-Json -Compress))
    [void](Invoke-RestMethod -Uri "http://127.0.0.1:$port/seturl" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 10)
    Write-Host "  已输出 NDI：$ndi  $($s.W)x$($s.H)" -ForegroundColor Green
  }
  Write-Host ''
  Write-Host '  控制端「已连接的输出页」应该看到这些屏幕。'
  [void](Read-Host '  要停止 NDI 输出，在这里按 Enter')
} catch { Write-Host "[错误] $($_.Exception.Message)" -ForegroundColor Red; $failed = $true }
finally {
  foreach ($p in $started) { if (-not $p.HasExited) { & taskkill.exe /PID $p.Id /T /F | Out-Null } }
  Start-Sleep -Milliseconds 500
  Clear-TractusCache $exe
}
if ($failed) { exit 1 }
