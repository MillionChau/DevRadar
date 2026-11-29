<#
.SYNOPSIS
  Commit và push toàn bộ thay đổi ở các Git Submodules (services/*) trước,
  sau đó cập nhật con trỏ submodule và push repo gốc DevRadar.

.EXAMPLE
  .\deploy\scripts\push-all.ps1 -DryRun
  .\deploy\scripts\push-all.ps1 -Message "feat(deploy): add production config and RBAC updates"
#>
[CmdletBinding()]
param(
    [string]$Message = "",
    [switch]$DryRun,
    [switch]$SkipConfirm
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Submodules = @(
    "services/CommunityService",
    "services/CrawlerGithubService",
    "services/IdentityService",
    "services/NotificationService",
    "services/QualityService"
)

$ConventionalRegex = '^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\(.+\))?:\ .+'

function Invoke-Git {
    param(
        [string]$WorkDir,
        [string[]]$GitArgs
    )
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        $output = & git -C $WorkDir @GitArgs 2>&1
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $prevEap
    }
    if ($exitCode -ne 0) {
        throw "git $($GitArgs -join ' ') failed in $WorkDir`n$($output -join "`n")"
    }
    return $output
}

function Get-DirtyLines {
    param([string]$WorkDir)
    $lines = Invoke-Git -WorkDir $WorkDir -GitArgs @("status", "--porcelain")
    return @($lines | Where-Object {
        $_.Trim() -ne "" -and $_ -notmatch '~\$[^\\/]+$'
    })
}

Write-Host "`n=== DevRadar Multi-Repo Push ===" -ForegroundColor Cyan
if ($DryRun) {
    Write-Host "[DRY-RUN] Chỉ kiểm tra, không commit hay push." -ForegroundColor Yellow
}

# 1. Quét trạng thái các submodules và repo gốc
$allRepoStatuses = @()
$pendingSubmodules = @()
foreach ($sub in $Submodules) {
    $subPath = Join-Path $RepoRoot $sub
    if (-not (Test-Path $subPath)) { continue }
    $dirty = Get-DirtyLines -WorkDir $subPath
    $branch = (Invoke-Git -WorkDir $subPath -GitArgs @("rev-parse", "--abbrev-ref", "HEAD")).Trim()
    $ahead = 0
    try {
        $aheadRaw = & git -C $subPath rev-list --count "@{u}..HEAD" 2>$null
        if ($LASTEXITCODE -eq 0 -and $aheadRaw) { $ahead = [int]$aheadRaw }
    } catch {}

    $info = [pscustomobject]@{
        Name   = $sub
        Path   = $subPath
        Branch = $branch
        Dirty  = $dirty
        Ahead  = $ahead
    }
    $allRepoStatuses += $info
    if ($dirty.Count -gt 0 -or $ahead -gt 0) {
        $pendingSubmodules += $info
    }
}

$rootBranch = (Invoke-Git -WorkDir $RepoRoot -GitArgs @("rev-parse", "--abbrev-ref", "HEAD")).Trim()
$rootDirty = Get-DirtyLines -WorkDir $RepoRoot
$rootAhead = 0
try {
    $aheadRaw = & git -C $RepoRoot rev-list --count "@{u}..HEAD" 2>$null
    if ($LASTEXITCODE -eq 0 -and $aheadRaw) { $rootAhead = [int]$aheadRaw }
} catch {}

Write-Host "`n--- Nhánh hiện tại của toàn bộ repo ---" -ForegroundColor Cyan
Write-Host ("  [Root]      {0,-32} nhánh: {1} -> origin/{1} (changed: {2}, unpushed: {3})" -f "DevRadar", $rootBranch, $rootDirty.Count, $rootAhead) -ForegroundColor White
foreach ($item in $allRepoStatuses) {
    $color = if ($item.Dirty.Count -gt 0 -or $item.Ahead -gt 0) { "Yellow" } else { "DarkGray" }
    Write-Host ("  [Submodule] {0,-32} nhánh: {1} -> origin/{1} (changed: {2}, unpushed: {3})" -f $item.Name, $item.Branch, $item.Dirty.Count, $item.Ahead) -ForegroundColor $color
}

if ($pendingSubmodules.Count -eq 0 -and $rootDirty.Count -eq 0 -and $rootAhead -eq 0) {
    Write-Host "`nKhông có thay đổi hoặc commit chưa push nào ở repo gốc và các submodules." -ForegroundColor Green
    exit 0
}

$lockFiles = @(Invoke-Git -WorkDir $RepoRoot -GitArgs @("status", "--porcelain") | Where-Object { $_ -match '~\$[^\\/]+$' })
if ($lockFiles.Count -gt 0) {
    Write-Host "`n[Bỏ qua] Phát hiện file lock Office (~`$*) sẽ không được stage:" -ForegroundColor Yellow
    $lockFiles | ForEach-Object { Write-Host "  $_" -ForegroundColor DarkYellow }
}

if ($DryRun) {
    Write-Host "`n[DRY-RUN] Hoàn tất kiểm tra." -ForegroundColor Yellow
    exit 0
}

# 2. Nhập & kiểm tra commit message nếu có file chưa commit
$hasUncommitted = ($pendingSubmodules | Where-Object { $_.Dirty.Count -gt 0 }).Count -gt 0 -or ($rootDirty.Count -gt 0)
if ($hasUncommitted) {
    if ([string]::IsNullOrWhiteSpace($Message)) {
        $Message = Read-Host "`nNhập commit message (chuẩn Conventional Commits, vd: feat(deploy): update prod config)"
    }
    if ([string]::IsNullOrWhiteSpace($Message)) {
        throw "Commit message không được để trống."
    }
    if ($Message -notmatch $ConventionalRegex) {
        Write-Host "[Cảnh báo] Message '$Message' chưa đúng chuẩn Conventional Commits (CI có thể từ chối)." -ForegroundColor Yellow
        if (-not $SkipConfirm) {
            $ans = Read-Host "Tiếp tục với message này? (y/N)"
            if ($ans -notin @("y", "Y")) { exit 1 }
        }
    }
}

if (-not $SkipConfirm) {
    $confirm = Read-Host "`nXác nhận commit & push theo thứ tự Submodules -> Root? (y/N)"
    if ($confirm -notin @("y", "Y")) {
        Write-Host "Đã hủy." -ForegroundColor Yellow
        exit 0
    }
}

# 3. Commit & Push từng Submodule trước
foreach ($item in $pendingSubmodules) {
    Write-Host "`n==> Xử lý $($item.Name) [$($item.Branch)]..." -ForegroundColor Cyan
    if ($item.Branch -eq "HEAD") {
        throw "Submodule $($item.Name) đang ở trạng thái detached HEAD. Hãy checkout nhánh trước khi push."
    }
    if ($item.Dirty.Count -gt 0) {
        Invoke-Git -WorkDir $item.Path -GitArgs @("add", "-A") | Out-Null
        Invoke-Git -WorkDir $item.Path -GitArgs @("commit", "-m", $Message) | Out-Null
        Write-Host "  Committed: $Message" -ForegroundColor Green
    }
    Invoke-Git -WorkDir $item.Path -GitArgs @("push", "origin", $item.Branch) | Out-Null
    Write-Host "  Pushed origin/$($item.Branch)" -ForegroundColor Green
}

# 4. Stage lại con trỏ submodule + thay đổi ở Root (trừ ~$* lock files), commit & push Root
Write-Host "`n==> Xử lý repo gốc DevRadar [$rootBranch]..." -ForegroundColor Cyan
$rootDirtyNow = Get-DirtyLines -WorkDir $RepoRoot
if ($rootDirtyNow.Count -gt 0) {
    $pathsToAdd = @()
    foreach ($line in $rootDirtyNow) {
        $p = $line.Substring(3).Trim()
        if ($p -match ' -> ') { $p = ($p -split ' -> ')[-1] }
        $p = $p.Trim('"')
        $pathsToAdd += $p
    }
    if ($pathsToAdd.Count -gt 0) {
        Invoke-Git -WorkDir $RepoRoot -GitArgs (@("add", "--") + $pathsToAdd) | Out-Null
        Invoke-Git -WorkDir $RepoRoot -GitArgs @("commit", "-m", $Message) | Out-Null
        Write-Host "  Committed: $Message" -ForegroundColor Green
    }
}
Invoke-Git -WorkDir $RepoRoot -GitArgs @("push", "origin", $rootBranch) | Out-Null
Write-Host "  Pushed origin/$rootBranch" -ForegroundColor Green

Write-Host "`nHoàn tất push toàn bộ submodules và repo DevRadar!" -ForegroundColor Green
