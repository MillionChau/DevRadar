<#
.SYNOPSIS
  DevRadar - backup 3 PostgreSQL (pg_dump) + MinIO (mc mirror) trên Windows + Docker Desktop.

.DESCRIPTION
  - pg_dump định dạng custom (-Fc) chạy TRONG container DB rồi docker cp ra host
    (tránh hỏng file nhị phân do redirect của PowerShell).
  - MinIO: chạy `mc mirror` bằng image chainguard/minio, mount thư mục backup.
  - Xoay vòng: xóa bản backup cũ hơn BACKUP_RETENTION_DAYS ngày.
  - Gửi Telegram khi thành công / thất bại (nếu cấu hình TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID).

  Đặt lịch chạy hằng ngày (PowerShell Admin):
    $a = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -ExecutionPolicy Bypass -File C:\path\DevRadar\deploy\backup\backup.ps1"
    $t = New-ScheduledTaskTrigger -Daily -At 2:30am
    Register-ScheduledTask -TaskName "DevRadar Backup" -Action $a -Trigger $t -RunLevel Highest

.PARAMETER EnvFile
  Đường dẫn file .env production (mặc định: <repo>\.env)
#>
param(
    [string]$EnvFile = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) ".env")
)

$ErrorActionPreference = "Stop"

# ---------- Đọc .env ----------
$cfg = @{}
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $k, $v = $line.Split("=", 2)
            $cfg[$k.Trim()] = $v.Trim().Trim('"').Trim("'")
        }
    }
} else {
    Write-Warning "Không tìm thấy $EnvFile - dùng giá trị mặc định"
}
function Get-Cfg([string]$key, [string]$default = "") { if ($cfg.ContainsKey($key) -and $cfg[$key]) { $cfg[$key] } else { $default } }

$BackupRoot   = Get-Cfg "BACKUP_DIR" "D:\DevRadarBackups"
$Retention    = [int](Get-Cfg "BACKUP_RETENTION_DAYS" "14")
$PgUser       = Get-Cfg "POSTGRES_USER" "postgres"
$MinioUser    = Get-Cfg "MINIO_ROOT_USER" "minioadmin"
$MinioPass    = Get-Cfg "MINIO_ROOT_PASSWORD"
$DiscordUrl   = Get-Cfg "DISCORD_WEBHOOK_URL"
$TgToken      = Get-Cfg "TELEGRAM_BOT_TOKEN"
$TgChat       = Get-Cfg "TELEGRAM_CHAT_ID"
$Network      = "devradar_default"
$MinioImage   = "cgr.dev/chainguard/minio:latest"

$Stamp   = Get-Date -Format "yyyyMMdd-HHmmss"
$Target  = Join-Path $BackupRoot $Stamp
New-Item -ItemType Directory -Force -Path $Target | Out-Null
$LogFile = Join-Path $Target "backup.log"

function Log([string]$msg) { $l = "[{0}] {1}" -f (Get-Date -Format "HH:mm:ss"), $msg; Write-Host $l; Add-Content -Path $LogFile -Value $l }
function Notify([string]$text) {
    if ($DiscordUrl) {
        try {
            $payload = [Text.Encoding]::UTF8.GetBytes((@{ content = $text } | ConvertTo-Json))
            Invoke-RestMethod -Method Post -Uri $DiscordUrl -ContentType "application/json; charset=utf-8" -Body $payload | Out-Null
        } catch { Log "Không gửi được Discord: $($_.Exception.Message)" }
    }
    if ($TgToken -and $TgChat) {
        try {
            Invoke-RestMethod -Method Post -Uri "https://api.telegram.org/bot$TgToken/sendMessage" `
                -Body @{ chat_id = $TgChat; text = $text } | Out-Null
        } catch { Log "Không gửi được Telegram: $($_.Exception.Message)" }
    }
}

$databases = @(
    @{ Container = "devradar-identity-db";     Db = "devradar-identity" },
    @{ Container = "devradar-community-db";    Db = "community-postgres" },
    @{ Container = "devradar-notification-db"; Db = "notification-postgres" }
)

$errors = @()

# ---------- PostgreSQL ----------
foreach ($d in $databases) {
    try {
        $file = "$($d.Db)-$Stamp.dump"
        Log "pg_dump $($d.Db) ..."
        docker exec $d.Container pg_dump -U $PgUser -d $d.Db -Fc -Z 6 -f "/tmp/$file"
        if ($LASTEXITCODE -ne 0) { throw "pg_dump exit $LASTEXITCODE" }
        docker cp "$($d.Container):/tmp/$file" (Join-Path $Target $file)
        if ($LASTEXITCODE -ne 0) { throw "docker cp exit $LASTEXITCODE" }
        docker exec $d.Container rm -f "/tmp/$file" | Out-Null
        $size = [math]::Round((Get-Item (Join-Path $Target $file)).Length / 1MB, 2)
        Log "  OK $file ($size MB)"
    } catch {
        $errors += "$($d.Db): $($_.Exception.Message)"
        Log "  LỖI $($d.Db): $($_.Exception.Message)"
    }
}

# ---------- MinIO ----------
try {
    if (-not $MinioPass) { throw "MINIO_ROOT_PASSWORD trống" }
    $minioDir = Join-Path $Target "minio"
    New-Item -ItemType Directory -Force -Path $minioDir | Out-Null
    Log "mc mirror MinIO -> $minioDir ..."
    # MC_HOST_<alias>=http://user:pass@host:port (mật khẩu nên chỉ gồm chữ + số)
    docker run --rm --network $Network `
        -e "MC_HOST_src=http://${MinioUser}:${MinioPass}@minio:9000" `
        -v "${minioDir}:/backup" `
        --entrypoint mc $MinioImage mirror --overwrite --quiet src /backup
    if ($LASTEXITCODE -ne 0) { throw "mc mirror exit $LASTEXITCODE" }
    Log "  OK MinIO"
} catch {
    $errors += "minio: $($_.Exception.Message)"
    Log "  LỖI MinIO: $($_.Exception.Message)"
}

# ---------- Xoay vòng ----------
Get-ChildItem -Path $BackupRoot -Directory |
    Where-Object { $_.CreationTime -lt (Get-Date).AddDays(-$Retention) } |
    ForEach-Object { Log "Xóa backup cũ: $($_.Name)"; Remove-Item $_.FullName -Recurse -Force }

$totalMb = [math]::Round(((Get-ChildItem $Target -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 2)
if ($errors.Count -eq 0) {
    Log "HOÀN TẤT: $Target ($totalMb MB)"
    Notify "✅ DevRadar backup OK`n$Stamp - $totalMb MB`n$Target"
    exit 0
} else {
    Log "CÓ LỖI: $($errors -join '; ')"
    Notify "❌ DevRadar backup LỖI`n$Stamp`n$($errors -join "`n")"
    exit 1
}
