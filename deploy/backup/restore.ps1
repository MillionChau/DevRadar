<#
.SYNOPSIS
  Khôi phục DevRadar từ 1 thư mục backup do backup.ps1 tạo ra.
.EXAMPLE
  .\deploy\backup\restore.ps1 -BackupPath D:\DevRadarBackups\20261129-023000
  .\deploy\backup\restore.ps1 -BackupPath D:\DevRadarBackups\20261129-023000 -SkipMinio
.NOTES
  pg_restore --clean --if-exists sẽ GHI ĐÈ dữ liệu hiện tại. Nên dừng các API trước:
    docker compose -f docker-compose.prod.yml stop identity-api community-api notification-api watchtower
#>
param(
    [Parameter(Mandatory = $true)][string]$BackupPath,
    [string]$EnvFile = (Join-Path (Split-Path -Parent (Split-Path -Parent $PSScriptRoot)) ".env"),
    [switch]$SkipMinio
)
$ErrorActionPreference = "Stop"

$cfg = @{}
Get-Content $EnvFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) { $k, $v = $line.Split("=", 2); $cfg[$k.Trim()] = $v.Trim().Trim('"') }
}
$PgUser = if ($cfg["POSTGRES_USER"]) { $cfg["POSTGRES_USER"] } else { "postgres" }

$map = @{
    "devradar-identity"     = "devradar-identity-db"
    "community-postgres"    = "devradar-community-db"
    "notification-postgres" = "devradar-notification-db"
}

foreach ($db in $map.Keys) {
    $dump = Get-ChildItem $BackupPath -Filter "$db-*.dump" | Select-Object -First 1
    if (-not $dump) { Write-Warning "Không có file dump cho $db"; continue }
    $c = $map[$db]
    Write-Host "Restore $db từ $($dump.Name) ..."
    docker cp $dump.FullName "${c}:/tmp/restore.dump"
    docker exec $c pg_restore -U $PgUser -d $db --clean --if-exists --no-owner /tmp/restore.dump
    docker exec $c rm -f /tmp/restore.dump | Out-Null
}

if (-not $SkipMinio) {
    $minioDir = Join-Path $BackupPath "minio"
    if (Test-Path $minioDir) {
        Write-Host "Restore MinIO ..."
        docker run --rm --network devradar_default `
            -e "MC_HOST_dst=http://$($cfg['MINIO_ROOT_USER']):$($cfg['MINIO_ROOT_PASSWORD'])@minio:9000" `
            -v "${minioDir}:/backup" `
            --entrypoint mc cgr.dev/chainguard/minio:latest mirror --overwrite /backup dst
    }
}
Write-Host "Xong. Khởi động lại: docker compose -f docker-compose.prod.yml up -d"
