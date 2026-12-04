<#
.SYNOPSIS
    Cleanly uninstall Anti-Pro-Max plugins, AGENTS.md rule blocks, and optionally Theme Patch from ~/.gemini.
.PARAMETER PluginsOnly
    Remove only native plugins (claude-sidebar, zh-thinking).
.PARAMETER RemoveThemePatch
    Also run theme-patch uninstall (removes daemon, scheduled task, and shortcut CDP flags).
.PARAMETER RemoveRules
    Strip Anti-Pro-Max rule blocks (anti-claude, title-language-match) from ~/.gemini/AGENTS.md.
.PARAMETER All
    Uninstall plugins, AGENTS.md rule blocks, and Theme Patch together.
.PARAMETER NoBackup
    Skip creating a backup under ~/.gemini/anti-pro-max-backups/.
.PARAMETER Force
    Do not prompt for confirmation.
#>
param(
    [switch]$PluginsOnly,
    [switch]$RemoveThemePatch,
    [switch]$RemoveRules,
    [switch]$All,
    [switch]$NoBackup,
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$GeminiRoot    = Join-Path $env:USERPROFILE ".gemini"
$ThemeTarget   = Join-Path $GeminiRoot "antigravity\theme-patch"
$PluginsTarget = Join-Path $GeminiRoot "config\plugins"
$AgentsTarget  = Join-Path $GeminiRoot "AGENTS.md"
$Utf8NoBom     = New-Object System.Text.UTF8Encoding($false)

if ($All) {
    $RemoveThemePatch = $true
    $RemoveRules = $true
} elseif (-not $PluginsOnly -and -not $RemoveThemePatch -and -not $RemoveRules) {
    # Default safe full cleanup of plugins + rules (and ask or require -RemoveThemePatch for base)
    $RemoveRules = $true
}

if (-not $Force) {
    Write-Host "Anti-Pro-Max Uninstall Plan:" -ForegroundColor Yellow
    Write-Host "  - Remove plugins (claude-sidebar, zh-thinking): True"
    Write-Host "  - Strip AGENTS.md rule blocks                 : $RemoveRules"
    Write-Host "  - Uninstall Theme Patch & daemon              : $RemoveThemePatch"
    $ans = (Read-Host "Proceed? [y/N]").Trim().ToLowerInvariant()
    if ($ans -ne 'y' -and $ans -ne 'yes') {
        Write-Host "Cancelled." -ForegroundColor DarkGray
        exit 0
    }
}

# 1. Backup existing artifacts
if (-not $NoBackup) {
    $stamp = Get-Date -Format "yyyyMMdd-HHmmss"
    $backupDir = Join-Path $GeminiRoot "anti-pro-max-backups\$stamp"
    $backedUp = $false

    if ($RemoveRules -and (Test-Path $AgentsTarget)) {
        New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
        Copy-Item -Path $AgentsTarget -Destination (Join-Path $backupDir "AGENTS.md") -Force
        $backedUp = $true
    }
    foreach ($pName in @("claude-sidebar", "zh-thinking")) {
        $pPath = Join-Path $PluginsTarget $pName
        if (Test-Path $pPath) {
            New-Item -ItemType Directory -Force -Path (Join-Path $backupDir "plugins") | Out-Null
            Copy-Item -Path $pPath -Destination (Join-Path $backupDir "plugins\$pName") -Recurse -Force
            $backedUp = $true
        }
    }
    if ($RemoveThemePatch -and (Test-Path (Join-Path $ThemeTarget "user"))) {
        New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
        Copy-Item -Path (Join-Path $ThemeTarget "user") -Destination (Join-Path $backupDir "theme-patch-user") -Recurse -Force
        $backedUp = $true
    }
    if ($backedUp) {
        Write-Host "Backup saved to: $backupDir" -ForegroundColor Cyan
    }
}

# 2. Remove native plugins
foreach ($pName in @("claude-sidebar", "zh-thinking")) {
    $pPath = Join-Path $PluginsTarget $pName
    if (Test-Path $pPath) {
        Remove-Item -Path $pPath -Recurse -Force
        Write-Host "Removed plugin: $pName" -ForegroundColor Green
    }
}

# 3. Strip Anti-Pro-Max blocks from AGENTS.md
if ($RemoveRules -and (Test-Path $AgentsTarget)) {
    $content = [System.IO.File]::ReadAllText($AgentsTarget, $Utf8NoBom)
    foreach ($blockName in @("anti-claude", "title-language-match")) {
        $re = "(?s)\r?\n?<!--\s*BEGIN\s+$([regex]::Escape($blockName))\s*-->.*?<!--\s*END\s+$([regex]::Escape($blockName))\s*-->\r?\n?"
        $content = [regex]::Replace($content, $re, "`n")
    }
    $cleaned = ($content -replace "(\r?\n){3,}", "`n`n").Trim()
    if ($cleaned) {
        [System.IO.File]::WriteAllText($AgentsTarget, $cleaned + "`n", $Utf8NoBom)
        Write-Host "Cleaned Anti-Pro-Max rule blocks from AGENTS.md (other rules preserved)" -ForegroundColor Green
    } else {
        Remove-Item -Path $AgentsTarget -Force
        Write-Host "Removed empty AGENTS.md" -ForegroundColor Green
    }
}

# 4. Uninstall Theme Patch if requested
if ($RemoveThemePatch) {
    $installScript = Join-Path $ThemeTarget "install.mjs"
    if (Test-Path $installScript) {
        $nodeCmd = Get-Command node -ErrorAction SilentlyContinue
        if ($nodeCmd) {
            Write-Host "Running theme-patch uninstall..." -ForegroundColor Yellow
            & node $installScript uninstall
        } else {
            Write-Warning "Node.js not found; cannot run $installScript uninstall automatically."
        }
    } else {
        Write-Host "Theme Patch not installed at $ThemeTarget (skipped)." -ForegroundColor DarkGray
    }
}

Write-Host "`nUninstall complete. Restart Antigravity to reflect plugin changes." -ForegroundColor Cyan
