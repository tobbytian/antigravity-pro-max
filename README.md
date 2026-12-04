<div align="center">

# Anti Pro Max

A modular, non-invasive enhancement suite for Google Antigravity Desktop — zero binary patching, bringing 8 refined themes, Claude-style conversation progress & 4-tab workbench, switchable native Chinese thinking, background sound alerts, and a persistent quota bar.

English · [简体中文](./README.zh-CN.md) · [Install](#install) · [Modules](#modules) · [How It Works](#how-it-works)

<br />

<!-- Preview 1: Hero screenshot or 30s demo GIF (16:9 recommended: theme + Claude-style task progress + sidebar + quota bar) -->
<img src="./docs/assets/hero.png" alt="Anti Pro Max" width="100%" />

</div>

---

## Features

### Themes & Surface Craft
Extends the native Appearance switcher to an 8-slot mutually exclusive selector, synced across the main window, sidebar workbench, quota card, and Settings modal with per-theme typography, borders, radii, and elevation:

- **Apple**: Gallery-minimal white canvas with restrained Liquid Glass (`backdrop-filter` blur + inner specular highlight) on cards, context menus, send button, and selected sidebar rows, prioritizing `SF Pro`.
- **Cursor**: `#F7F7F4` warm paper surface, flat 1px hairlines, `#F54E00` accent, and `JetBrains Mono` in code blocks.
- **Notion**: Warm document surface, `#0075DE` structural blue, subtle multi-layer shadows, and `Inter` heading hierarchy.
- **More presets**: `Claude`, `Morandi`, `Claude Warm (Dark)`, `Onyx (Dark)`, and `Antigravity Native`.

<!-- Preview 2: Theme comparison grid (2x2 recommended: Apple / Cursor / Notion / Claude Warm Dark) -->
<img src="./docs/assets/themes.png" alt="Themes" width="100%" />

### Conversation Flow, Thinking & Localization
- **Claude-style progress & task display**: Combines block-delimited agent rules (`rules/AGENTS.md`) with UI styling for clean step progress, thinking collapse, and structured choice cards.
- **Switchable native Chinese thinking (`zh-thinking`)**: Optional toggleable plugin for native Chinese reasoning output.
- **Auto-rename conversation titles**: Automatically keeps conversation titles aligned with your chosen language.
- **Deep Chinese UI overlay (`i18n-supplement`)**: 7,000+ base and ACL localization entries updated through Antigravity `v2.38.0` (including Seasonal touches, Account privacy, Cloud permissions, and dynamic counters).

<!-- Preview 3: Claude-style progress + native Chinese thinking + auto-renamed conversation titles -->
<img src="./docs/assets/conversation.png" alt="Conversation & Thinking" width="100%" />

### Native 4-Tab Workbench (`claude-sidebar`)
Mounted in Antigravity's native Aux Pane. Can be installed completely standalone via `-Preset SidebarOnly` with zero runtime injection:

- **Overview**: Context breakdown, per-turn & cumulative cache hit rate, goals, and connectors.
- **Files**: Workspace file tree with quick code preview.
- **Changes**: Git status list, slide-over Diff drawer, per-file stage/revert, branch & worktree switching, and commit flow.
- **Servers**: Local dev port scanner and multi-runner script launcher (`npm` / `pnpm` / `yarn` / `bun` / `uv` / `poetry` / `make`).
- **Smart Handoff**: One-click export of active goals, modified files, and Git changes for seamless handoff to a fresh session.
- **Control Center**: Built-in bilingual settings panel (`⚙`) to toggle modules and live-preview themes.

<!-- Preview 4: Sidebar workbench GIF (4 tabs + slide-over diff drawer + Smart Handoff) -->
<img src="./docs/assets/sidebar.gif" alt="Sidebar Workbench" width="100%" />

### Background Sound Alerts, Utilities & Native Settings Integration
- **Task sound alerts (`sound-alerts`)**: Zero-dependency Web Audio API synth with three tones (Done / Approval or Question / Error). Defaults to background-only with a 3s minimum turn duration, 2.5s cooldown, and session-switch baseline reset.
- **Native Settings integration**: Sound preferences (with instant preview), quota bar options, and the 8-theme selector mount directly inside Antigravity's native Settings modal with zero-delay updates.
- **Persistent quota bar (`quota-bar`)**: Model quota progress, 5-hour reset countdown, compact dual-ring mode, and SSH remote metrics fallback.
- **Per-turn timing (`turn-timing`)**: Shows sent time and elapsed turn duration in the active theme's font and muted tone, with `user-select: none` to keep text selection clean.
- **Little Pet (`clawd-mascot`)**: Pixel mascot reacting to agent states, automatically pausing when the window is hidden.

<!-- Preview 5: Antigravity native Settings modal (8-slot theme selector + sound alerts preview + quota bar options) -->
<img src="./docs/assets/settings.png" alt="Native Settings" width="100%" />

---

## Install

Prerequisites: Windows 10/11 · Node.js `>= 22.13` · Google Antigravity Desktop (tested up to `v2.38.0`)

```powershell
git clone https://github.com/tobbytian/antigravity-pro-max.git
cd antigravity-pro-max

# Full install (auto-detects Windows UI language: en or zh-CN)
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full
```

Common options:

```powershell
# Interactive installer
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Interactive

# Standalone 4-tab sidebar only (zero CDP injection, no daemon)
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset SidebarOnly

# Explicit locale (en or zh-CN)
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full -Locale en

# Hot-sync after pulling updates (preserves local theme, locale, and module toggles)
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -SyncOnly

# Complete uninstall and restore (creates automatic backup)
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -All
```

> Interested in macOS / Linux support? Track the cross-platform Node CLI port in GitHub Issues.

---

## Modules

Every module can be enabled or disabled independently:

| Module | Path | Description | Configured In |
| :--- | :--- | :--- | :--- |
| **Claude Sidebar** | `plugins/claude-sidebar` | 4-tab workbench, Smart Handoff, Control Center | Right Aux Pane |
| **Native ZH Thinking** | `plugins/zh-thinking` | Switchable native Chinese thinking output | Client plugin toggle |
| **Progress & Title Rules** | `rules/AGENTS.md` | Claude-style progress sync, choice cards, language-synced titles | Installer option |
| **Theme Base** | `theme-patch/core` | 8 theme presets, typography, token analytics, daemon | Native Settings / Control Center |
| **Sound Alerts** | `modules/sound-alerts` | Web Audio background alerts (Done / Approval / Error) | Control Center + Native Settings |
| **Quota Bar** | `modules/quota-bar` | Model quota progress, 5h countdown, dual-ring mode | Control Center + Native Settings |
| **Turn Timing** | `modules/turn-timing` | Sent timestamp and per-turn elapsed duration | Control Center |
| **Little Pet** | `modules/clawd-mascot` | Agent-reactive pixel mascot | Control Center |
| **Sidebar Bridge** | `modules/sidebar-bridge` | Auto-opens Workspace view when expanding right sidebar | Automatic |
| **i18n Supplement** | `modules/i18n-supplement` | UI, Toast, and v2.38.0 Chinese localization overlay | Native language switcher |

---

## How It Works

- **Zero binary patching**: Never modifies `app.asar` or official executables. The workbench and thinking rules run as native plugins; UI modules load via hot-reloadable runtime hooks.
- **Local only**: Transparent source code, zero credential access, no external telemetry.
- **Reversible**: Automatic backups are saved to `%USERPROFILE%\.gemini\anti-pro-max-backups\` before uninstalling; run `uninstall.ps1 -All` to revert cleanly.

<details>
<summary>Development & Local Verification</summary>

```powershell
# Rebuild modular custom.{js,css}
node scripts/build-custom.mjs --all

# Privacy & personal path leak check
node scripts/check-privacy.mjs

# Run unit tests
node --test tests/*.test.mjs
```

</details>

---

## License & Attributions

Licensed under the [MIT License](./LICENSE). See [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) for upstream projects and license terms.

*Unofficial community project. Not affiliated with or endorsed by Google or the Antigravity team.*
