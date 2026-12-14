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
    [switch]$SkipVerify,
    [string]$AntigravityPath = ''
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

function Find-AntigravityExe {
    param([string]$ExplicitPath = '')

    function Resolve-ExeCandidate([string]$raw) {
        if (-not $raw) { return $null }
        $clean = $raw.Trim().Trim('"')
        if ($clean -match ',\d+$') { $clean = $clean -replace ',\d+$', '' }
        if (Test-Path -LiteralPath $clean -PathType Leaf) {
            $leaf = [IO.Path]::GetFileName($clean)
            if ($leaf -ieq 'Antigravity.exe' -or $leaf -ieq 'Antigravity - Insiders.exe') { return $clean }
        }
        if (Test-Path -LiteralPath $clean -PathType Container) {
            foreach ($name in @('Antigravity.exe', 'Antigravity - Insiders.exe')) {
                $p = Join-Path $clean $name
                if (Test-Path -LiteralPath $p -PathType Leaf) { return $p }
            }
        }
        return $null
    }

    foreach ($cand in @($ExplicitPath, $env:ANTIGRAVITY_EXE, $env:ANTIGRAVITY_DIR)) {
        $hit = Resolve-ExeCandidate $cand
        if ($hit) { return $hit }
    }

    try {
        $procs = Get-CimInstance Win32_Process -Filter "Name = 'Antigravity.exe' OR Name = 'Antigravity - Insiders.exe'" -ErrorAction SilentlyContinue
        foreach ($p in $procs) {
            $hit = Resolve-ExeCandidate $p.ExecutablePath
            if ($hit) { return $hit }
        }
    } catch {}

    $regPaths = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    foreach ($rp in $regPaths) {
        $items = Get-ItemProperty -Path $rp -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -like '*Antigravity*' }
        foreach ($item in $items) {
            foreach ($val in @($item.InstallLocation, $item.DisplayIcon)) {
                $hit = Resolve-ExeCandidate $val
                if ($hit) { return $hit }
            }
        }
    }
    foreach ($ak in @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\Antigravity.exe',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\Antigravity.exe'
    )) {
        $ap = Get-ItemProperty -Path $ak -ErrorAction SilentlyContinue
        if ($ap) {
            $hit = Resolve-ExeCandidate $ap.'(default)'
            if ($hit) { return $hit }
        }
    }

    try {
        $wsh = New-Object -ComObject WScript.Shell
        $lnkDirs = @(
            @{ dir = [Environment]::GetFolderPath('Desktop'); rec = $false },
            @{ dir = [Environment]::GetFolderPath('CommonDesktopDirectory'); rec = $false },
            @{ dir = (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'); rec = $true },
            @{ dir = (Join-Path $env:ProgramData 'Microsoft\Windows\Start Menu\Programs'); rec = $true },
            @{ dir = (Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar'); rec = $false }
        )
        foreach ($spec in $lnkDirs) {
            if (-not $spec.dir -or -not (Test-Path -LiteralPath $spec.dir)) { continue }
            $lnks = if ($spec.rec) {
                Get-ChildItem -LiteralPath $spec.dir -Filter '*.lnk' -File -Recurse -Depth 2 -ErrorAction SilentlyContinue
            } else {
                Get-ChildItem -LiteralPath $spec.dir -Filter '*.lnk' -File -ErrorAction SilentlyContinue
            }
            foreach ($lnk in $lnks) {
                try {
                    $sc = $wsh.CreateShortcut($lnk.FullName)
                    $hit = Resolve-ExeCandidate $sc.TargetPath
                    if ($hit) { return $hit }
                } catch {}
            }
        }
    } catch {}

    foreach ($cmdName in @('antigravity', 'antigravity.cmd')) {
        $cmd = Get-Command $cmdName -ErrorAction SilentlyContinue
        if ($cmd -and $cmd.Source) {
            $binDir = Split-Path -Parent $cmd.Source
            foreach ($d in @($binDir, (Split-Path -Parent $binDir))) {
                $hit = Resolve-ExeCandidate $d
                if ($hit) { return $hit }
            }
        }
    }

    $progFilesX86 = ${env:ProgramFiles(x86)}
    foreach ($std in @(
        (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity\Antigravity.exe'),
        (Join-Path $env:ProgramFiles 'Antigravity\Antigravity.exe'),
        $(if ($progFilesX86) { Join-Path $progFilesX86 'Antigravity\Antigravity.exe' }),
        (Join-Path $env:LOCALAPPDATA 'Programs\Antigravity - Insiders\Antigravity - Insiders.exe'),
        (Join-Path $env:ProgramFiles 'Antigravity - Insiders\Antigravity - Insiders.exe')
    )) {
        $hit = Resolve-ExeCandidate $std
        if ($hit) { return $hit }
    }
    return $null
}

Write-Host "=== Anti-Pro-Max Windows Installer ===" -ForegroundColor Cyan
Write-Host "Source : $RepoRoot"
Write-Host "Target : $GeminiRoot"
$detectedAntigravityExe = Find-AntigravityExe -ExplicitPath $AntigravityPath
if ($detectedAntigravityExe) {
    $env:ANTIGRAVITY_EXE = $detectedAntigravityExe
    Write-Host "Host   : $detectedAntigravityExe`n" -ForegroundColor Green
} else {
    Write-Host "Host   : Not auto-detected (will still install to ~/.gemini; pass -AntigravityPath if portable)`n" -ForegroundColor Yellow
}

# 1. Node.js check
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    throw "Node.js not found. Please install Node.js >= 22.13.0 first."
}
$nodeVer = (& node -v).Trim()
Write-Host "[1/6] Node.js: $nodeVer ($($nodeCmd.Source))" -ForegroundColor Green

if ($Locale -eq 'auto') {
    $resolvedFromLocal = $false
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
    if (-not $resolvedFromLocal) {
        $cultures = @(
            [System.Globalization.CultureInfo]::CurrentUICulture.Name,
            [System.Globalization.CultureInfo]::CurrentCulture.Name,
            [System.Globalization.CultureInfo]::InstalledUICulture.Name
        )
        $Locale = if ($cultures | Where-Object { $_ -like 'zh*' }) { 'zh-CN' } else { 'en' }
    }
}

# Resolve module flags from Preset / Interactive
$installThemePatch = $true
$enableI18n        = ($Locale -eq 'zh-CN')
$enableQuotaBar       = $true
$enableClawd          = $true
$enableSoundAlerts    = $true
$enableClaudeMotion   = $true
$enableComposerPolish = $true
$installSidebar       = $true
$installZhThinking    = ($Locale -eq 'zh-CN')
$installMigrationPack = $true
$installAgentRules    = $true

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
        $installThemePatch    = $false
        $enableI18n           = $false
        $enableQuotaBar       = $false
        $enableClawd          = $false
        $enableSoundAlerts    = $false
        $enableClaudeMotion   = $false
        $enableComposerPolish = $false
        $installSidebar       = $true
        $installZhThinking    = $false
        $installMigrationPack = $false
        $installAgentRules    = $false
    }
    'ThemeAndQuota' {
        $installThemePatch    = $true
        $enableI18n           = ($Locale -eq 'zh-CN')
        $enableQuotaBar       = $true
        $enableClawd          = $false
        $enableClaudeMotion   = $true
        $enableComposerPolish = $true
        $installSidebar       = $false
        $installZhThinking    = ($Locale -eq 'zh-CN')
        $installMigrationPack = $false
        $installAgentRules    = $false
    }
    'Minimal' {
        $installThemePatch    = $true
        $enableI18n           = ($Locale -eq 'zh-CN')
        $enableQuotaBar       = $false
        $enableClawd          = $false
        $enableClaudeMotion   = $false
        $enableComposerPolish = $false
        $installSidebar       = $false
        $installZhThinking    = $false
        $installMigrationPack = $false
        $installAgentRules    = $false
    }
    'Custom' {
        $installThemePatch = Read-YesNo "Install Theme Patch (CDP styling & metrics)?" $true
        if ($installThemePatch) {
            $enableI18n           = Read-YesNo "Enable Chinese UI dictionary (ACL)?" ($Locale -eq 'zh-CN')
            $enableQuotaBar       = Read-YesNo "Enable Quota Bar & remote metrics?" $true
            $enableClawd          = Read-YesNo "Enable Clawd pixel mascot?" $true
            $enableClaudeMotion   = Read-YesNo "Enable Claude Motion (halo, shimmer, scroll fades)?" $true
            $enableComposerPolish = Read-YesNo "Enable Composer Polish (drag glow, thinking duration)?" $true
            $enableSoundAlerts    = Read-YesNo "Enable Codex-style task sound alerts?" $true
        } else {
            $enableI18n = $false; $enableQuotaBar = $false; $enableClawd = $false; $enableClaudeMotion = $false; $enableComposerPolish = $false; $enableSoundAlerts = $false
        }
        $installSidebar       = Read-YesNo "Install Claude Sidebar native plugin?" $true
        $installZhThinking    = Read-YesNo "Install zh-thinking rule plugin?" ($Locale -eq 'zh-CN')
        $installMigrationPack = Read-YesNo "Install Claude Migration Pack plugin?" $true
        $installAgentRules    = Read-YesNo "Merge Claude-style progress rules into ~/.gemini/AGENTS.md?" $true
    }
    default {
        $enableI18n        = ($Locale -eq 'zh-CN')
        $installZhThinking = ($Locale -eq 'zh-CN')
    }
}

Write-Host "`nPlan: Preset=$Preset, Locale=$Locale, ThemePatch=$installThemePatch, Quota=$enableQuotaBar, Clawd=$enableClawd, Motion=$enableClaudeMotion, Composer=$enableComposerPolish, SoundAlerts=$enableSoundAlerts, Sidebar=$installSidebar, MigrationPack=$installMigrationPack, Rules=$installAgentRules" -ForegroundColor Cyan

# 2. Build modular custom.{js,css} if Theme Patch is enabled
$themeSrc = Join-Path $RepoRoot "theme-patch"
if ($installThemePatch) {
    $selectedCustomMods = @('turn-timing', 'turn-activity')
    if ($enableQuotaBar)       { $selectedCustomMods += 'quota-bar' }
    if ($enableClawd)          { $selectedCustomMods += 'clawd-mascot' }
    if ($enableI18n)           { $selectedCustomMods += 'i18n-supplement' }
    if ($installSidebar)       { $selectedCustomMods += 'sidebar-bridge' }
    if ($enableClaudeMotion)   { $selectedCustomMods += @('claude-motion', 'claude-micro') }
    if ($enableComposerPolish) { $selectedCustomMods += 'composer-polish' }
    if ($enableSoundAlerts)    { $selectedCustomMods += 'sound-alerts' }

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
                i18n           = [bool]$enableI18n
                quotaBar       = [bool]$enableQuotaBar
                clawdMascot    = [bool]$enableClawd
                claudeMotion   = [bool]$enableClaudeMotion
                composerPolish = [bool]$enableComposerPolish
                soundAlerts    = [bool]$enableSoundAlerts
            }) -Force
        } else {
            $cfgObj.modules.i18n = [bool]$enableI18n
            foreach ($entry in @(
                @{ Name = 'quotaBar'; Value = [bool]$enableQuotaBar },
                @{ Name = 'clawdMascot'; Value = [bool]$enableClawd },
                @{ Name = 'claudeMotion'; Value = [bool]$enableClaudeMotion },
                @{ Name = 'composerPolish'; Value = [bool]$enableComposerPolish },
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
                quotaBar       = [bool]$enableQuotaBar
                clawdMascot    = [bool]$enableClawd
                claudeMotion   = [bool]$enableClaudeMotion
                composerPolish = [bool]$enableComposerPolish
                soundAlerts    = [bool]$enableSoundAlerts
            }) -Force
        } else {
            $cfgObj.userModules.quotaBar = [bool]$enableQuotaBar
            $cfgObj.userModules.clawdMascot = [bool]$enableClawd
            foreach ($entry in @(
                @{ Name = 'claudeMotion'; Value = [bool]$enableClaudeMotion },
                @{ Name = 'composerPolish'; Value = [bool]$enableComposerPolish },
                @{ Name = 'soundAlerts'; Value = [bool]$enableSoundAlerts }
            )) {
                if (-not ($cfgObj.userModules.PSObject.Properties.Name -contains $entry.Name)) {
                    $cfgObj.userModules | Add-Member -NotePropertyName $entry.Name -NotePropertyValue $entry.Value
                } else {
                    $cfgObj.userModules.($entry.Name) = $entry.Value
                }
            }
        }
    }
    if ($detectedAntigravityExe) {
        $cfgObj | Add-Member -NotePropertyName 'antigravityExe' -NotePropertyValue $detectedAntigravityExe -Force
    }
    $cfgJson = ($cfgObj | ConvertTo-Json -Depth 6) + "`n"
    [System.IO.File]::WriteAllText($installedConfigPath, $cfgJson, $Utf8NoBom)
    Write-Host "  -> Synced user/ config, assets, and locale ($Locale)" -ForegroundColor Green
} else {
    $userDst = Join-Path $ThemeTarget "user"
    $customJsDst = Join-Path $userDst "custom.js"
    $buildScript = Join-Path $RepoRoot "scripts\build-custom.mjs"
    if ($Preset -eq 'SidebarOnly' -and (Test-Path -LiteralPath $customJsDst) -and (Test-Path -LiteralPath $buildScript)) {
        $localCfg = $null
        $installedCfgPath = Join-Path $userDst "config.json"
        if (Test-Path -LiteralPath $installedCfgPath) {
            try { $localCfg = Get-Content -LiteralPath $installedCfgPath -Raw -Encoding UTF8 | ConvertFrom-Json } catch {}
        }
        $localMods = @('turn-timing', 'turn-activity', 'sidebar-bridge')
        $modObj = if ($localCfg -and $localCfg.modules) { $localCfg.modules } else { $null }
        $hasMod = { param($name, $default) if ($modObj -and ($modObj.PSObject.Properties.Name -contains $name)) { [bool]$modObj.$name } else { $default } }
        if (& $hasMod 'quotaBar' $true)       { $localMods += 'quota-bar' }
        if (& $hasMod 'clawdMascot' $false)   { $localMods += 'clawd-mascot' }
        if (& $hasMod 'i18n' ($Locale -eq 'zh-CN')) { $localMods += 'i18n-supplement' }
        if (& $hasMod 'claudeMotion' $true)   { $localMods += @('claude-motion', 'claude-micro') }
        if (& $hasMod 'composerPolish' $true) { $localMods += 'composer-polish' }
        if (& $hasMod 'soundAlerts' $true)    { $localMods += 'sound-alerts' }
        Write-Host "`n[2-4/6] Syncing custom.{js,css} bridge for installed Theme Patch ($($localMods -join ', '))..." -ForegroundColor Yellow
        & node $buildScript "--modules=$($localMods -join ',')" "--out-dir=$userDst" | Out-Null
    } else {
        Write-Host "`n[2-4/6] Skipping Theme Patch (Preset=$Preset)" -ForegroundColor DarkGray
    }
}

# 5. Deploy native plugins
Write-Host "`n[5/6] Syncing native plugins to $PluginsTarget ..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $PluginsTarget | Out-Null
$pluginsToDeploy = @()
if ($installSidebar)       { $pluginsToDeploy += 'claude-sidebar' }
if ($installZhThinking)    { $pluginsToDeploy += 'zh-thinking' }
if ($installMigrationPack) { $pluginsToDeploy += 'claude-migration-pack' }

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
        $initSettings = (@{ lang = 'auto'; handoffLang = 'auto'; terminal = 'auto' } | ConvertTo-Json -Depth 4) + "`n"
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
