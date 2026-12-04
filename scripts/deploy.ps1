<#
.SYNOPSIS
    Deploy Anti-Pro-Max modules, plugins, and rules to the local Windows Antigravity environment (~/.gemini).
.PARAMETER Preset
    Installation preset: Full (default), SidebarOnly, ThemeAndQuota, Minimal, Custom.
.PARAMETER Locale
    Client & plugin language preference: auto (default; detects Windows UI culture: zh* -> zh-CN, otherwise en), en, or zh-CN.
.PARAMETER Interactive
    Prompt interactively for preset, language, and individual module choices.
.PARAMETER SyncOnly
    Sync theme-patch/user/, plugins/, and rules/AGENTS.md only (skip base install & font setup).
.PARAMETER SkipFonts
    Skip automatic font check and download.
.PARAMETER SkipVerify
    Skip running `install.mjs verify` after deployment.
#>
param(
    [ValidateSet('Full', 'SidebarOnly', 'ThemeAndQuota', 'Minimal', 'Custom')]
    [string]$Preset = 'Full',
    [ValidateSet('auto', 'en', 'zh-CN')]
    [string]$Locale = 'auto',
    [switch]$Interactive,
    [switch]$SyncOnly,
    [switch]$SkipFonts,
    [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"

$RepoRoot      = Split-Path -Parent $PSScriptRoot
$GeminiRoot    = Join-Path $env:USERPROFILE ".gemini"
$ThemeTarget   = Join-Path $GeminiRoot "antigravity\theme-patch"
$PluginsTarget = Join-Path $GeminiRoot "config\plugins"
$AgentsTarget  = Join-Path $GeminiRoot "AGENTS.md"
$Utf8NoBom     = New-Object System.Text.UTF8Encoding($false)

function Read-YesNo {
    param([string]$Prompt, [bool]$Default = $true)
    $hint = if ($Default) { "[Y/n]" } else { "[y/N]" }
    $ans = (Read-Host "$Prompt $hint").Trim().ToLowerInvariant()
    if (-not $ans) { return $Default }
    return ($ans -eq 'y' -or $ans -eq 'yes')
}

function Merge-AgentRuleBlocks {
    param(
        [string]$ExistingContent,
        [string]$SourceContent
    )
    $blockPattern = '(?s)<!--\s*BEGIN\s+([a-zA-Z0-9_-]+)\s*-->.*?<!--\s*END\s+\1\s*-->'
    $matches = [regex]::Matches($SourceContent, $blockPattern)
    $result = if ($null -ne $ExistingContent) { $ExistingContent } else { "" }

    if ($matches.Count -eq 0) {
        $trimmed = $SourceContent.Trim()
        if (-not $result.Trim()) { return $trimmed + "`n" }
        return $result.TrimEnd() + "`n`n" + $trimmed + "`n"
    }

    foreach ($m in $matches) {
        $name = $m.Groups[1].Value
        $blockText = $m.Value.Trim()
        $targetRe = "(?s)<!--\s*BEGIN\s+$([regex]::Escape($name))\s*-->.*?<!--\s*END\s+$([regex]::Escape($name))\s*-->"
        if ([regex]::IsMatch($result, $targetRe)) {
            $result = [regex]::Replace($result, $targetRe, [System.Text.RegularExpressions.MatchEvaluator]{ param($x) $blockText })
        } elseif ($result.Trim()) {
            $result = $result.TrimEnd() + "`n`n" + $blockText
        } else {
            $result = $blockText
        }
    }
    return $result.TrimEnd() + "`n"
}

Write-Host "=== Anti-Pro-Max Windows Installer ===" -ForegroundColor Cyan
Write-Host "Source : $RepoRoot"
Write-Host "Target : $GeminiRoot`n"

# 1. Node.js check
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    throw "Node.js not found. Please install Node.js >= 22.13.0 first."
}
$nodeVer = (& node -v).Trim()
Write-Host "[1/6] Node.js: $nodeVer ($($nodeCmd.Source))" -ForegroundColor Green

if ($Locale -eq 'auto') {
    $resolvedFromLocal = $false
    if ($SyncOnly) {
        $existingCfgPath = Join-Path $ThemeTarget "user\config.json"
        if (Test-Path -LiteralPath $existingCfgPath) {
            try {
                $existingCfg = Get-Content -LiteralPath $existingCfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($null -ne $existingCfg) {
                    if ($existingCfg.PSObject.Properties.Name -contains 'modules' -and $null -ne $existingCfg.modules -and ($existingCfg.modules.PSObject.Properties.Name -contains 'i18n')) {
                        $Locale = if ([bool]$existingCfg.modules.i18n) { 'zh-CN' } else { 'en' }
                        $resolvedFromLocal = $true
                    } elseif ($existingCfg.installedLocale -eq 'zh-CN' -or $existingCfg.installedLocale -eq 'en') {
                        $Locale = [string]$existingCfg.installedLocale
                        $resolvedFromLocal = $true
                    }
                }
            } catch {}
        }
    }
    if (-not $resolvedFromLocal) {
        $sysCulture = [System.Globalization.CultureInfo]::CurrentUICulture.Name
        $Locale = if ($sysCulture -like 'zh*') { 'zh-CN' } else { 'en' }
    }
}

# Resolve module flags from Preset / Interactive
$installThemePatch = $true
$enableI18n        = ($Locale -eq 'zh-CN')
$enableQuotaBar    = $true
$enableClawd       = $true
$enableSoundAlerts = $true
$installSidebar    = $true
$installZhThinking = ($Locale -eq 'zh-CN')
$installAgentRules = $true

if ($Interactive) {
    Write-Host "`nSelect installation preset:" -ForegroundColor Yellow
    Write-Host "  1) Full          - Theme Patch + Quota Bar + Clawd + Claude Sidebar + Rules"
    Write-Host "  2) SidebarOnly   - Claude Sidebar plugin only (zero CDP / zero theme injection)"
    Write-Host "  3) ThemeAndQuota - Theme Patch + Quota Bar (no Clawd, no Sidebar)"
    Write-Host "  4) Minimal       - Theme Patch base only"
    Write-Host "  5) Custom        - Choose each module manually"
    $choice = (Read-Host "Preset [1-5, default 1]").Trim()
    switch ($choice) {
        '2' { $Preset = 'SidebarOnly' }
        '3' { $Preset = 'ThemeAndQuota' }
        '4' { $Preset = 'Minimal' }
        '5' { $Preset = 'Custom' }
        default { $Preset = 'Full' }
    }
    $langChoice = (Read-Host "Client UI language [en / zh-CN, default $Locale]").Trim()
    if ($langChoice -eq 'en' -or $langChoice -eq 'zh-CN') {
        $Locale = $langChoice
    }
}

switch ($Preset) {
    'SidebarOnly' {
        $installThemePatch = $false
        $enableI18n        = $false
        $enableQuotaBar    = $false
        $enableClawd       = $false
        $enableSoundAlerts = $false
        $installSidebar    = $true
        $installZhThinking = $false
        $installAgentRules = $false
    }
    'ThemeAndQuota' {
        $installThemePatch = $true
        $enableI18n        = ($Locale -eq 'zh-CN')
        $enableQuotaBar    = $true
        $enableClawd       = $false
        $installSidebar    = $false
        $installZhThinking = ($Locale -eq 'zh-CN')
        $installAgentRules = $false
    }
    'Minimal' {
        $installThemePatch = $true
        $enableI18n        = ($Locale -eq 'zh-CN')
        $enableQuotaBar    = $false
        $enableClawd       = $false
        $installSidebar    = $false
        $installZhThinking = $false
        $installAgentRules = $false
    }
    'Custom' {
        $installThemePatch = Read-YesNo "Install Theme Patch (CDP styling & metrics)?" $true
        if ($installThemePatch) {
            $enableI18n        = Read-YesNo "Enable Chinese UI dictionary (ACL)?" ($Locale -eq 'zh-CN')
            $enableQuotaBar    = Read-YesNo "Enable Quota Bar & remote metrics?" $true
            $enableClawd       = Read-YesNo "Enable Clawd pixel mascot?" $true
            $enableSoundAlerts = Read-YesNo "Enable Codex-style task sound alerts?" $true
        } else {
            $enableI18n = $false; $enableQuotaBar = $false; $enableClawd = $false; $enableSoundAlerts = $false
        }
        $installSidebar    = Read-YesNo "Install Claude Sidebar native plugin?" $true
        $installZhThinking = Read-YesNo "Install zh-thinking rule plugin?" ($Locale -eq 'zh-CN')
        $installAgentRules = Read-YesNo "Merge Claude-style progress rules into ~/.gemini/AGENTS.md?" $true
    }
    default {
        $enableI18n        = ($Locale -eq 'zh-CN')
        $installZhThinking = ($Locale -eq 'zh-CN')
    }
}

Write-Host "`nPlan: Preset=$Preset, Locale=$Locale, ThemePatch=$installThemePatch, Quota=$enableQuotaBar, Clawd=$enableClawd, SoundAlerts=$enableSoundAlerts, Sidebar=$installSidebar, Rules=$installAgentRules" -ForegroundColor Cyan

# 2. Build modular custom.{js,css} if Theme Patch is enabled
$themeSrc = Join-Path $RepoRoot "theme-patch"
if ($installThemePatch) {
    $selectedCustomMods = @('turn-timing')
    if ($enableQuotaBar)    { $selectedCustomMods += 'quota-bar' }
    if ($enableClawd)       { $selectedCustomMods += 'clawd-mascot' }
    if ($enableI18n)        { $selectedCustomMods += 'i18n-supplement' }
    if ($installSidebar)    { $selectedCustomMods += 'sidebar-bridge' }
    if ($enableSoundAlerts) { $selectedCustomMods += 'sound-alerts' }

    $userSrc = Join-Path $themeSrc "user"
    $userDst = Join-Path $ThemeTarget "user"
    New-Item -ItemType Directory -Force -Path $userDst | Out-Null

    $buildScript = Join-Path $RepoRoot "scripts\build-custom.mjs"
    if (Test-Path $buildScript) {
        Write-Host "`n[2/6] Building custom.{js,css} modules: $($selectedCustomMods -join ', ')..." -ForegroundColor Yellow
        if ($selectedCustomMods.Count -gt 0) {
            & node $buildScript "--modules=$($selectedCustomMods -join ',')" "--out-dir=$userDst" | Out-Null
        } else {
            & node $buildScript "--none" "--out-dir=$userDst" | Out-Null
        }
    }

    if (-not $SyncOnly) {
        Write-Host "`n[3/6] Installing/updating Theme Patch base & daemon..." -ForegroundColor Yellow
        if (-not $SkipFonts) {
            Write-Host "  -> Checking and installing required fonts..."
            & node (Join-Path $themeSrc "install.mjs") install-fonts --auto-download
        }
        & node (Join-Path $themeSrc "install.mjs") install
    } else {
        Write-Host "`n[3/6] SyncOnly mode: skipping base install & font setup" -ForegroundColor DarkGray
    }

    Write-Host "`n[4/6] Syncing theme-patch/user/ layer..." -ForegroundColor Yellow
    if ($enableI18n -and (Test-Path (Join-Path $userSrc "i18n.override.json"))) {
        Copy-Item -Path (Join-Path $userSrc "i18n.override.json") -Destination (Join-Path $userDst "i18n.override.json") -Force
    } elseif (-not $enableI18n -and -not $SyncOnly) {
        $dstDict = Join-Path $userDst "i18n.override.json"
        if (Test-Path $dstDict) { Remove-Item -Path $dstDict -Force }
    }

    function Merge-JsonDefaults {
        param($Base, $Template)
        if ($null -eq $Base) { return $Template }
        foreach ($prop in $Template.PSObject.Properties) {
            $name = $prop.Name
            $tVal = $prop.Value
            if (-not ($Base.PSObject.Properties.Name -contains $name)) {
                $Base | Add-Member -NotePropertyName $name -NotePropertyValue $tVal
            } elseif ($Base.$name -is [PSCustomObject] -and $tVal -is [PSCustomObject]) {
                [void](Merge-JsonDefaults -Base $Base.$name -Template $tVal)
            }
        }
        return $Base
    }

    # Update config.json cleanly without UTF-8 BOM
    $templateCfg = Get-Content -Path (Join-Path $userSrc "config.json") -Raw -Encoding UTF8 | ConvertFrom-Json
    $installedConfigPath = Join-Path $userDst "config.json"
    $cfgObj = $templateCfg
    if (Test-Path -LiteralPath $installedConfigPath) {
        try {
            $installedConfig = Get-Content -LiteralPath $installedConfigPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($null -ne $installedConfig) {
                $cfgObj = Merge-JsonDefaults -Base $installedConfig -Template $templateCfg
            }
        } catch {}
    }
    if (-not $SyncOnly) {
        $cfgObj | Add-Member -NotePropertyName 'installedLocale' -NotePropertyValue $Locale -Force
        if (-not ($cfgObj.PSObject.Properties.Name -contains 'modules') -or $null -eq $cfgObj.modules) {
            $cfgObj | Add-Member -NotePropertyName 'modules' -NotePropertyValue ([PSCustomObject]@{
                i18n        = [bool]$enableI18n
                quotaBar    = [bool]$enableQuotaBar
                clawdMascot = [bool]$enableClawd
                soundAlerts = [bool]$enableSoundAlerts
            }) -Force
        } else {
            $cfgObj.modules.i18n = [bool]$enableI18n
            foreach ($entry in @(
                @{ Name = 'quotaBar'; Value = [bool]$enableQuotaBar },
                @{ Name = 'clawdMascot'; Value = [bool]$enableClawd },
                @{ Name = 'soundAlerts'; Value = [bool]$enableSoundAlerts }
            )) {
                if (-not ($cfgObj.modules.PSObject.Properties.Name -contains $entry.Name)) {
                    $cfgObj.modules | Add-Member -NotePropertyName $entry.Name -NotePropertyValue $entry.Value
                } else {
                    $cfgObj.modules.($entry.Name) = $entry.Value
                }
            }
        }
        if (-not ($cfgObj.PSObject.Properties.Name -contains 'userModules') -or $null -eq $cfgObj.userModules) {
            $cfgObj | Add-Member -NotePropertyName 'userModules' -NotePropertyValue ([PSCustomObject]@{
                quotaBar    = [bool]$enableQuotaBar
                clawdMascot = [bool]$enableClawd
                soundAlerts = [bool]$enableSoundAlerts
            }) -Force
        } else {
            $cfgObj.userModules.quotaBar = [bool]$enableQuotaBar
            $cfgObj.userModules.clawdMascot = [bool]$enableClawd
            if (-not ($cfgObj.userModules.PSObject.Properties.Name -contains 'soundAlerts')) {
                $cfgObj.userModules | Add-Member -NotePropertyName 'soundAlerts' -NotePropertyValue ([bool]$enableSoundAlerts)
            } else {
                $cfgObj.userModules.soundAlerts = [bool]$enableSoundAlerts
            }
        }
    }
    $cfgJson = ($cfgObj | ConvertTo-Json -Depth 6) + "`n"
    [System.IO.File]::WriteAllText($installedConfigPath, $cfgJson, $Utf8NoBom)
    Write-Host "  -> Synced user/ config, assets, and locale ($Locale)" -ForegroundColor Green
} else {
    Write-Host "`n[2-4/6] Skipping Theme Patch (Preset=$Preset)" -ForegroundColor DarkGray
}

# 5. Deploy native plugins
Write-Host "`n[5/6] Syncing native plugins to $PluginsTarget ..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $PluginsTarget | Out-Null
$pluginsToDeploy = @()
if ($installSidebar)    { $pluginsToDeploy += 'claude-sidebar' }
if ($installZhThinking) { $pluginsToDeploy += 'zh-thinking' }

foreach ($pName in $pluginsToDeploy) {
    $srcPlugin = Join-Path $RepoRoot "plugins\$pName"
    if (-not (Test-Path $srcPlugin)) { continue }
    $dest = Join-Path $PluginsTarget $pName
    # Preserve user's claude-sidebar settings.json across updates
    $savedSettings = $null
    $settingsPath = Join-Path $dest "settings.json"
    if ($pName -eq 'claude-sidebar' -and (Test-Path $settingsPath)) {
        $savedSettings = [System.IO.File]::ReadAllText($settingsPath, $Utf8NoBom)
    }
    # Copy in-place so running sidecar processes locking directory handles (e.g. sidecars\workspace CWD) do not fail deployment
    New-Item -ItemType Directory -Force -Path $dest | Out-Null
    Copy-Item -Path (Join-Path $srcPlugin "*") -Destination $dest -Recurse -Force
    if ($null -ne $savedSettings) {
        [System.IO.File]::WriteAllText($settingsPath, $savedSettings, $Utf8NoBom)
    }
    Write-Host "  -> Deployed plugin: $pName" -ForegroundColor Green
}

# Seed default sidebar language when Locale=en on fresh install
if ($installSidebar) {
    $sidebarSettingsPath = Join-Path $PluginsTarget "claude-sidebar\settings.json"
    if (-not (Test-Path $sidebarSettingsPath)) {
        $initSettings = (@{ lang = $Locale; handoffLang = 'auto'; terminal = 'auto' } | ConvertTo-Json -Depth 4) + "`n"
        [System.IO.File]::WriteAllText($sidebarSettingsPath, $initSettings, $Utf8NoBom)
    }
}

# 6. Merge AGENTS.md idempotently block-by-block
if ($installAgentRules) {
    Write-Host "`n[6/6] Merging rules into $AgentsTarget ..." -ForegroundColor Yellow
    $agentsSrc = Join-Path $RepoRoot "rules\AGENTS.md"
    $srcContent = [System.IO.File]::ReadAllText($agentsSrc, $Utf8NoBom)
    $existing = if (Test-Path $AgentsTarget) { [System.IO.File]::ReadAllText($AgentsTarget, $Utf8NoBom) } else { "" }
    $merged = Merge-AgentRuleBlocks -ExistingContent $existing -SourceContent $srcContent
    New-Item -ItemType Directory -Force -Path $GeminiRoot | Out-Null
    [System.IO.File]::WriteAllText($AgentsTarget, $merged, $Utf8NoBom)
    Write-Host "  -> Merged AGENTS.md blocks idempotently" -ForegroundColor Green
} else {
    Write-Host "`n[6/6] Skipping AGENTS.md rules" -ForegroundColor DarkGray
}

# Verify Theme Patch if installed
if ($installThemePatch -and -not $SkipVerify) {
    $verifyScript = Join-Path $ThemeTarget "install.mjs"
    if (Test-Path $verifyScript) {
        Write-Host "`n=== Running theme-patch verify ===" -ForegroundColor Cyan
        & node $verifyScript verify
    }
}

Write-Host "`nDeployment complete! Restart Antigravity once if you installed native plugins for the first time." -ForegroundColor Cyan
