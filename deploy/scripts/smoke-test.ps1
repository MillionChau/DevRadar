<#
.SYNOPSIS
  Kiểm tra nhanh stack DevRadar production sau khi `docker compose -f docker-compose.prod.yml up -d`.
.EXAMPLE
  .\deploy\scripts\smoke-test.ps1                                   # qua http://localhost:3000
  .\deploy\scripts\smoke-test.ps1 -BaseUrl https://devradar.example.com -AdminPassword '***'
.NOTES
  Kiểm tra: healthz Nginx/Gateway/5 service, Swagger Gateway, Login JWT, Upload avatar MinIO,
  Quality AI analyze, Crawler, SignalR negotiate + WebSocket handshake.
  Cần PowerShell 7+ (pwsh) cho phần upload multipart và WebSocket.
#>
param(
    [string]$BaseUrl = "http://localhost:3000",
    [string]$AdminUser = "admin",
    [string]$AdminPassword = $env:SEED_ADMIN_PASSWORD
)
$ErrorActionPreference = "Continue"
$script:fail = 0
function Check([string]$name, [scriptblock]$test) {
    try {
        $r = & $test
        Write-Host ("  [PASS] {0} {1}" -f $name, $r) -ForegroundColor Green
    } catch {
        $script:fail++
        Write-Host ("  [FAIL] {0}: {1}" -f $name, $_.Exception.Message) -ForegroundColor Red
    }
}
function Get-Status([string]$url) { (Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 15).StatusCode }

Write-Host "`n== Container health ==" -ForegroundColor Cyan
docker compose -f docker-compose.prod.yml ps --format "table {{.Name}}\t{{.Status}}"

Write-Host "`n== Health endpoints (qua Nginx -> Gateway) ==" -ForegroundColor Cyan
Check "nginx /healthz"              { Get-Status "$BaseUrl/healthz" }
Check "identity /healthz"           { Get-Status "$BaseUrl/identity/healthz" }
Check "community /healthz"          { Get-Status "$BaseUrl/community/healthz" }
Check "notification /healthz"       { Get-Status "$BaseUrl/notification/healthz" }
Check "crawler /health"             { Get-Status "$BaseUrl/crawler/health" }
Check "quality /api/v1/quality/health" { Get-Status "$BaseUrl/quality/api/v1/quality/health" }

Write-Host "`n== Gateway nội bộ (curl container trong mạng devradar_default) ==" -ForegroundColor Cyan
Check "gateway /healthz" {
    $o = docker run --rm --network devradar_default curlimages/curl -fsS -o /dev/null -w "%{http_code}" http://gateway-api:8080/healthz
    if ($o -ne "200") { throw "HTTP $o" }; $o
}
Check "gateway /swagger/index.html" {
    $o = docker run --rm --network devradar_default curlimages/curl -fsS -o /dev/null -w "%{http_code}" http://gateway-api:8080/swagger/index.html
    if ($o -ne "200") { throw "HTTP $o" }; $o
}
Check "swagger.json identity/community/notification" {
    foreach ($p in "identity/swagger/v1/swagger.json", "community/swagger/v1/swagger.json", "notification/swagger/v1/swagger.json", "crawler/openapi.json", "quality/openapi.json") {
        $s = Get-Status "$BaseUrl/$p"; if ($s -ne 200) { throw "$p -> $s" }
    }; "5/5"
}

Write-Host "`n== Login JWT ==" -ForegroundColor Cyan
$token = $null
if (-not $AdminPassword) {
    Write-Host "  [SKIP] Truyền -AdminPassword (hoặc env SEED_ADMIN_PASSWORD) để test login/upload" -ForegroundColor Yellow
} else {
    Check "POST /identity/api/v1/auth/login" {
        $body = @{ userNameOrEmail = $AdminUser; password = $AdminPassword } | ConvertTo-Json
        $res = Invoke-RestMethod -Method Post -Uri "$BaseUrl/identity/api/v1/auth/login" -ContentType "application/json" -Body $body
        $script:token = $res.data.accessToken
        if (-not $script:token) { throw "Không nhận được accessToken" }
        "token=" + $script:token.Substring(0, 16) + "..."
    }
    $token = $script:token
}

if ($token) {
    Check "GET /identity/api/v1/auth/me" {
        $res = Invoke-RestMethod -Uri "$BaseUrl/identity/api/v1/auth/me" -Headers @{ Authorization = "Bearer $token" }
        $res.data.userName
    }

    Write-Host "`n== Upload MinIO (avatar) ==" -ForegroundColor Cyan
    Check "POST /identity/api/v1/users/me/avatar" {
        if ($PSVersionTable.PSVersion.Major -lt 7) { throw "Cần PowerShell 7+ (pwsh) để gửi multipart" }
        $png = [Convert]::FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==")
        $tmp = Join-Path ([IO.Path]::GetTempPath()) "devradar-smoke.png"
        [IO.File]::WriteAllBytes($tmp, $png)
        $res = Invoke-RestMethod -Method Post -Uri "$BaseUrl/identity/api/v1/users/me/avatar" `
            -Headers @{ Authorization = "Bearer $token" } -Form @{ file = Get-Item $tmp }
        $url = $res.data
        if (-not $url) { throw "Không có URL ảnh trả về" }
        $s = Get-Status $url
        "$url -> HTTP $s"
    }
}

Write-Host "`n== Quality AI ==" -ForegroundColor Cyan
Check "POST /quality/api/v1/quality/analyze" {
    $body = @{ content = "Hướng dẫn cấu hình Docker Compose healthcheck cho ASP.NET Core và PostgreSQL trong môi trường production."; content_type = "post" } | ConvertTo-Json
    $res = Invoke-RestMethod -Method Post -Uri "$BaseUrl/quality/api/v1/quality/analyze" -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes($body))
    "ok"
}
Check "GET /quality/api/v1/quality/ai-status" { Get-Status "$BaseUrl/quality/api/v1/quality/ai-status" }

Write-Host "`n== Crawler ==" -ForegroundColor Cyan
Check "GET /crawler/scheduler/status" { Get-Status "$BaseUrl/crawler/scheduler/status" }

Write-Host "`n== SignalR ==" -ForegroundColor Cyan
foreach ($hub in "community/hubs/community", "notification/hubs/notifications") {
    Check "negotiate /$hub" {
        $h = @{}; if ($token) { $h.Authorization = "Bearer $token" }
        $res = Invoke-RestMethod -Method Post -Uri "$BaseUrl/$hub/negotiate?negotiateVersion=1" -Headers $h
        ($res.availableTransports | ForEach-Object { $_.transport }) -join ","
    }
}
Check "WebSocket handshake /community/hubs/community" {
    $wsUrl = ($BaseUrl -replace '^http', 'ws') + "/community/hubs/community"
    if ($token) { $wsUrl += "?access_token=$token" }
    $ws = [System.Net.WebSockets.ClientWebSocket]::new()
    $ws.ConnectAsync([Uri]$wsUrl, [Threading.CancellationToken]::None).GetAwaiter().GetResult()
    $hs = [Text.Encoding]::UTF8.GetBytes('{"protocol":"json","version":1}' + [char]0x1e)
    $ws.SendAsync([ArraySegment[byte]]::new($hs), "Text", $true, [Threading.CancellationToken]::None).GetAwaiter().GetResult()
    $buf = [byte[]]::new(1024)
    $r = $ws.ReceiveAsync([ArraySegment[byte]]::new($buf), [Threading.CancellationToken]::None).GetAwaiter().GetResult()
    $msg = [Text.Encoding]::UTF8.GetString($buf, 0, $r.Count)
    $ws.Dispose()
    if ($msg -notmatch '^\{\}') { throw "Handshake trả về: $msg" }
    "handshake OK"
}

Write-Host ""
if ($script:fail -eq 0) { Write-Host "TẤT CẢ KIỂM TRA ĐỀU PASS" -ForegroundColor Green; exit 0 }
else { Write-Host "$($script:fail) kiểm tra FAIL" -ForegroundColor Red; exit 1 }
