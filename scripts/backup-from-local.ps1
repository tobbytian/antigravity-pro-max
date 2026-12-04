<#
.SYNOPSIS
    从本机 ~/.gemini 目录反向拉取最新生效的主题补丁、用户定制、插件与全局规则回到 anti-pro-max 项目中。
#>
$ErrorActionPreference = "Stop"

$RepoRoot      = Split-Path -Parent $PSScriptRoot
$GeminiRoot    = Join-Path $env:USERPROFILE ".gemini"
$ThemeLocal    = Join-Path $GeminiRoot "antigravity\theme-patch"
$PluginsLocal  = Join-Path $GeminiRoot "config\plugins"
$AgentsLocal   = Join-Path $GeminiRoot "AGENTS.md"

Write-Host "=== 从本机环境反向同步到 Anti-Pro-Max ===" -ForegroundColor Cyan

function Sync-CleanDirectory {
    param(
        [string]$Source,
        [string]$Destination,
        [string[]]$ExcludeNames = @('.cache', '.git', 'node_modules', '__pycache__', '.pytest_cache', 'AntigravityThemeDaemon.vbs', 'settings.json')
    )
    if (-not (Test-Path $Source)) {
        Write-Warning "跳过不存在的源目录: $Source"
        return
    }
    if (Test-Path $Destination) {
        Remove-Item -Path $Destination -Recurse -Force
    }
    New-Item -ItemType Directory -Force -Path $Destination | Out-Null
    Get-ChildItem -Path $Source -Force | ForEach-Object {
        if ($ExcludeNames -contains $_.Name) { return }
        $target = Join-Path $Destination $_.Name
        if ($_.PSIsContainer) {
            Sync-CleanDirectory -Source $_.FullName -Destination $target -ExcludeNames $ExcludeNames
        } else {
            Copy-Item -Path $_.FullName -Destination $target -Force
        }
    }
}

# 1. 同步 theme-patch
Write-Host "[1/3] 同步 theme-patch ..." -ForegroundColor Yellow
Sync-CleanDirectory -Source $ThemeLocal -Destination (Join-Path $RepoRoot "theme-patch")

# 2. 同步自定义插件
Write-Host "[2/3] 同步原生插件 (claude-sidebar, zh-thinking) ..." -ForegroundColor Yellow
foreach ($name in @("claude-sidebar", "zh-thinking")) {
    Sync-CleanDirectory -Source (Join-Path $PluginsLocal $name) -Destination (Join-Path $RepoRoot "plugins\$name")
}

# 3. 同步全局规则 AGENTS.md
Write-Host "[3/3] 同步 rules/AGENTS.md ..." -ForegroundColor Yellow
if (Test-Path $AgentsLocal) {
    $rulesDir = Join-Path $RepoRoot "rules"
    New-Item -ItemType Directory -Force -Path $rulesDir | Out-Null
    Copy-Item -Path $AgentsLocal -Destination (Join-Path $rulesDir "AGENTS.md") -Force
}

Write-Host "`n反向同步完成！" -ForegroundColor Green
