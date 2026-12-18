# Courtside Edge - local server
# Serves the website in .\public and proxies + caches live NBA data (ESPN + official NBA injury report PDFs).
# Run:  powershell -NoProfile -ExecutionPolicy Bypass -File .\serve.ps1   (or double-click start.bat)

param([int]$Port = 8080)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
[Net.ServicePointManager]::DefaultConnectionLimit = 48   # lets the report-existence checks run in parallel
Add-Type -AssemblyName System.Net.Http

$Root = Join-Path $PSScriptRoot 'public'
$Cache = @{}
$Allowed = '^https://(site\.api\.espn\.com|site\.web\.api\.espn\.com|sports\.core\.api\.espn\.com|content\.core\.api\.espn\.com|ak-static\.cms\.nba\.com|eu\.offering-api\.kambicdn\.com/offering/v2018/islandluck|football\.esportsbattle\.com/api)/'
$Http = New-Object System.Net.Http.HttpClient
$Http.Timeout = [TimeSpan]::FromSeconds(20)
$Http.DefaultRequestHeaders.Add('User-Agent', 'Mozilla/5.0 (CourtsideEdge local stats viewer)')

$Mime = @{
  '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'
  '.png' = 'image/png'; '.ico' = 'image/x-icon'; '.md' = 'text/markdown; charset=utf-8'
}

# How long (seconds) each kind of upstream data stays cached.
function Get-Ttl([string]$u) {
  if ($u -match 'esports_football') { return 45 }     # esports soccer lines: matches start every few minutes
  if ($u -match 'esportsbattle') { if ($u -match '/tournaments/\d+/matches$') { return 86400 } elseif ($u -match 'live=1') { return 60 } else { return 600 } }   # finished tournaments never change
  if ($u -match 'kambicdn') { return 120 }            # Island Luck odds (via Kambi): 2 min, odds move
  if ($u -match 'injur') { return 300 }               # injuries: 5 min
  if ($u -match '/news') { return 300 }               # news list + articles: 5 min
  if ($u -match 'scoreboard') { return 60 }           # today's games / live scores: 1 min
  if ($u -match 'gamelog\?season=') { return 86400 }  # past seasons only (Player vs Team)
  if ($u -match 'gamelog|schedule|scoreboard') { return 600 }
  if ($u -match 'summary') { return 21600 }           # only finished games are looked up
  if ($u -match 'standings') { return 3600 }
  if ($u -match '/statistics') { return 21600 }
  if ($u -match 'roster|depthchart') { return 21600 }
  return 86400
}

function Get-Upstream([string]$u) {
  $hit = $Cache[$u]
  if ($hit -and ((Get-Date) - $hit.At).TotalSeconds -lt $hit.Ttl) { return $hit }
  $resp = $Http.GetAsync($u).GetAwaiter().GetResult()
  if (-not $resp.IsSuccessStatusCode) { throw "Upstream returned $([int]$resp.StatusCode) for $u" }
  $bytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
  $ctype = 'application/octet-stream'
  if ($resp.Content.Headers.ContentType) { $ctype = $resp.Content.Headers.ContentType.ToString() }
  $entry = @{ At = Get-Date; Ttl = (Get-Ttl $u); Bytes = $bytes; Type = $ctype }
  $Cache[$u] = $entry
  return $entry
}

# The NBA posts its official injury report as a PDF named by Eastern time, every 15 minutes:
#   https://ak-static.cms.nba.com/referee/injury/Injury-Report_2026-12-09_05_30PM.pdf
# For one ET date, check every 15-minute slot (up to now if it's today) with tiny parallel HEAD requests and
# return the ones that exist, like the list on nba.com/players/injury-report. Reports found once are remembered,
# so later checks only ask about new slots. PDFs themselves are only downloaded when the page opens one.
$ReportSeen = @{}
function Get-InjuryReportList([string]$date, [bool]$fresh, [string]$part) {
  $inv = [Globalization.CultureInfo]::InvariantCulture
  $et = [TimeZoneInfo]::ConvertTimeBySystemTimeZoneId([DateTime]::UtcNow, 'Eastern Standard Time')
  if (-not $date) { $date = $et.ToString('yyyy-MM-dd') }
  $day = [DateTime]::ParseExact($date, 'yyyy-MM-dd', $inv)
  $isToday = $day.Date -eq $et.Date
  $key = "__reports_${date}_$part"
  $hit = $Cache[$key]
  if (-not $fresh -and $hit -and ((Get-Date) - $hit.At).TotalSeconds -lt $hit.Ttl) { return $hit.Value }

  # part=0 -> 12:00 a.m.-11:45 a.m., part=1 -> 12:00 p.m.-11:45 p.m. (matches the Cloudflare version), none -> whole day
  $from = 0; $to = 1440
  if ($part -eq '0') { $to = 720 } elseif ($part -eq '1') { $from = 720 }
  $probes = @()
  if ($day.Date -le $et.Date) {
    for ($m = $from; $m -lt $to; $m += 15) {
      $t = $day.AddMinutes($m)
      if ($isToday -and $t -gt $et) { break }
      $name = 'Injury-Report_' + $t.ToString('yyyy-MM-dd_hh_mmtt', $inv) + '.pdf'
      $url = "https://ak-static.cms.nba.com/referee/injury/$name"
      $task = $null
      if (-not $ReportSeen[$url]) {
        $req = New-Object System.Net.Http.HttpRequestMessage([System.Net.Http.HttpMethod]::Head, $url)
        $task = $Http.SendAsync($req)
      }
      $probes += @{ T = $t; Url = $url; Name = $name; Task = $task }
    }
  }
  $reports = @()
  foreach ($p in $probes) {
    $ok = $true
    if ($p.Task) {
      try { $r = $p.Task.GetAwaiter().GetResult(); $ok = $r.IsSuccessStatusCode; $r.Dispose() } catch { $ok = $false }
    }
    if ($ok) {
      $ReportSeen[$p.Url] = $true
      $ampm = if ($p.T.Hour -lt 12) { 'a.m.' } else { 'p.m.' }
      $reports += @{ time = $p.T.ToString('HH:mm', $inv); label = $p.T.ToString('h:mm', $inv) + " $ampm"; url = $p.Url; file = $p.Name }
    }
  }
  $value = @{ date = $date; label = $day.ToString('MMMM d', $inv); weekday = $day.ToString('dddd', $inv); isToday = $isToday
    todayET = $et.ToString('yyyy-MM-dd'); checkedAt = (Get-Date).ToUniversalTime().ToString('o'); reports = $reports }
  $ttl = if ($isToday) { 60 } else { 86400 }
  $Cache[$key] = @{ At = Get-Date; Ttl = $ttl; Value = $value }
  return $value
}

function Send-Bytes($ctx, [int]$code, [byte[]]$bytes, [string]$type) {
  $res = $ctx.Response
  $res.StatusCode = $code
  $res.ContentType = $type
  $res.Headers['Cache-Control'] = 'no-store'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.OutputStream.Close()
}
function Send-Json($ctx, [int]$code, $obj) {
  $json = if ($null -eq $obj) { 'null' } else { $obj | ConvertTo-Json -Depth 6 -Compress }
  Send-Bytes $ctx $code ([Text.Encoding]::UTF8.GetBytes($json)) 'application/json; charset=utf-8'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() }
catch {
  Write-Host "  Courtside Edge is already running at http://localhost:$Port/ (or the port is busy)." -ForegroundColor Yellow
  Start-Sleep -Seconds 3
  exit 0
}
Write-Host ""
Write-Host "  Courtside Edge is running at  http://localhost:$Port/" -ForegroundColor Green
Write-Host "  Press Ctrl+C to stop." -ForegroundColor DarkGray
Write-Host ""

try {
  while ($listener.IsListening) {
    $pending = $listener.GetContextAsync()
    while (-not $pending.Wait(300)) { }          # short waits keep Ctrl+C responsive
    $ctx = $pending.Result
    $path = $ctx.Request.Url.AbsolutePath
    try {
      if ($path -eq '/api/proxy') {
        $u = $ctx.Request.QueryString['u']
        if (-not $u -or $u -notmatch $Allowed) { Send-Json $ctx 400 @{ error = 'URL not allowed' }; continue }
        $e = Get-Upstream $u
        Send-Bytes $ctx 200 $e.Bytes $e.Type
      }
      elseif ($path -eq '/api/injury-reports') {
        $d = $ctx.Request.QueryString['date']
        if ($d -and $d -notmatch '^\d{4}-\d{2}-\d{2}$') { Send-Json $ctx 400 @{ error = 'date must be YYYY-MM-DD' }; continue }
        $part = $ctx.Request.QueryString['part']
        if ($part -and $part -notmatch '^[01]$') { Send-Json $ctx 400 @{ error = 'part must be 0 or 1' }; continue }
        Send-Json $ctx 200 (Get-InjuryReportList $d ($ctx.Request.QueryString['fresh'] -eq '1') $part)
      }
      else {
        if ($path -eq '/') { $path = '/index.html' }
        $file = [IO.Path]::GetFullPath((Join-Path $Root ($path.TrimStart('/') -replace '/', '\')))
        if (-not $file.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $file -PathType Leaf)) {
          Send-Json $ctx 404 @{ error = 'Not found' }; continue
        }
        $type = $Mime[[IO.Path]::GetExtension($file).ToLower()]
        if (-not $type) { $type = 'application/octet-stream' }
        Send-Bytes $ctx 200 ([IO.File]::ReadAllBytes($file)) $type
      }
      Write-Host ("{0}  {1}" -f (Get-Date -Format 'HH:mm:ss'), $ctx.Request.RawUrl.Substring(0, [Math]::Min(110, $ctx.Request.RawUrl.Length))) -ForegroundColor DarkGray
    }
    catch {
      Write-Host "ERROR $path : $($_.Exception.Message)" -ForegroundColor Red
      try { Send-Json $ctx 502 @{ error = $_.Exception.Message } } catch { }
    }
  }
}
finally {
  $listener.Stop()
  $listener.Close()
}
