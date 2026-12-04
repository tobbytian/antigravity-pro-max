<div align="center">

# Antigravity Pro Max

**Crafted surfaces, transparent agent workflows, and a native 4-tab workbench for Google Antigravity Desktop — with zero binary patching.**

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-475569?style=flat-square)](#quick-start)
[![Antigravity](https://img.shields.io/badge/Antigravity-v2.38.0-334155?style=flat-square)](#quick-start)
[![Architecture](https://img.shields.io/badge/architecture-zero%20binary%20patch-0f766e?style=flat-square)](#design-guarantees)
[![License](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

English · [简体中文](./README.zh-CN.md) · [Quick Start](#quick-start) · [Highlights](#highlights) · [Modules](#modules) · [Design Guarantees](#design-guarantees)

<br />

<img src="./docs/assets/hero.jpg" alt="Antigravity Pro Max workspace overview" width="100%" />

<sub><i>Claude warm-paper theme in action — interleaved agent updates, native 4-tab workbench, dual-bar quota tracker, per-turn timing, live throughput, and state-reactive mascot.</i></sub>

</div>

---

## Why Antigravity Pro Max

Google Antigravity is a capable agentic IDE out of the box, yet daily heavy sessions expose friction in the last mile: long multi-tool runs often feel opaque, checking Git diffs or dev servers forces context switches, and surface typography or quota visibility leave room for craft.

**Antigravity Pro Max** refines the desktop experience without touching `app.asar` or official executables. Every enhancement ships as an independent native plugin, scoped agent rule block, or hot-reloadable UI module — install the full suite or pick a single capability cleanly.

---

## Highlights

### 1. Transparent Agent Flow & Localization

<p align="center">
  <img src="./docs/assets/workflow-progress.png" alt="Claude-style live step checklist, active focus indicator, and throughput bar" width="88%" />
</p>

- **Claude-style interleaved progress**: Scoped rule blocks (`rules/AGENTS.md`) pair with refined UI styling to surface concise pre-tool updates, live step checklists, and interactive choice cards instead of silent walls of tool calls.
- **Per-turn timing & live throughput**: Displays message timestamps and elapsed turn duration (`user-select: none` so copying prose never grabs metadata), alongside live `tok/s` and `TTFT` indicators.
- **Switchable native Chinese thinking (`zh-thinking`)**: An optional client plugin that toggles native Chinese reasoning chains on demand, while keeping conversation titles automatically aligned with your prompt language.
- **Deep Chinese UI overlay (`i18n-supplement`)**: 7,000+ base and ACL localization entries maintained through Antigravity `v2.38.0`.

### 2. Native 4-Tab Workbench (`claude-sidebar`)

Mounted directly inside Antigravity's right Aux Pane. Can also be deployed completely standalone via `-Preset SidebarOnly` with **zero runtime injection and no background daemon**:

- **Overview** — Context window breakdown, per-turn & cumulative cache hit rates, active goals, and MCP/connector status.
- **Files** — Workspace file tree with instant inline code preview.
- **Changes** — Live Git status, slide-over Diff drawer, per-file stage/revert, branch & worktree switching, and commit workflow.
- **Servers** — Local dev port scanner and one-click script runner across `npm`, `pnpm`, `yarn`, `bun`, `uv`, `poetry`, and `make`.
- **Smart Handoff** — Packages active goals, modified files, and Git state in one click to continue seamlessly in a fresh conversation.
- **Control Center (`⚙`)** — Built-in bilingual panel to toggle individual modules and live-preview themes on the fly.

<!-- Optional future asset: <img src="./docs/assets/sidebar.gif" alt="Sidebar Workbench" width="100%" /> -->

### 3. Eight Crafted Surface Presets

Extends the native Appearance switcher into an 8-slot mutually exclusive selector, synchronizing custom font stacks, border hairlines, corner radii, and elevation across the main window, sidebar workbench, quota card, and Settings modal:

| Preset | Surface Character & Typography |
| :--- | :--- |
| **Apple** | Gallery-white canvas with restrained Liquid Glass (`backdrop-filter` + inner specular border) on cards, menus, and controls; prioritizes `SF Pro`. |
| **Cursor** | `#F7F7F4` warm paper canvas, crisp `1px` flat hairlines, `#F54E00` accent, and `JetBrains Mono` locked for code blocks. |
| **Notion** | Warm document surface, `#0075DE` structural blue, subtle multi-layer shadows, and `Inter` heading hierarchy. |
| **Claude & Morandi** | Low-glare warm parchment and muted sage/stone palettes tuned for long reading and review sessions. |
| **Warm Dark & Onyx** | High-contrast obsidian (`Onyx`) and low-blue-light warm charcoal (`Claude Warm Dark`), plus **Antigravity Native**. |

<!-- Optional future asset: <img src="./docs/assets/themes.png" alt="Themes" width="100%" /> -->

### 4. Quiet Ambient Utilities & Native Settings Fit

- **Non-intrusive sound alerts (`sound-alerts`)**: Zero-dependency Web Audio API synthesizer with three distinct cues (*Done*, *Approval / Question*, *Error*). Defaults to **background-only** with a 3s minimum turn threshold, 2.5s cooldown, and session-switch baseline reset — silent while you are actively looking at the window.
- **Persistent quota bar (`quota-bar`)**: Tracks weekly and 5-hour rolling model quotas with exact reset countdowns, compact dual-ring mode, and SSH remote metrics fallback.
- **Native Settings integration**: Theme selection, one-click audio cue previews, and quota display preferences mount directly inside Antigravity's native Settings modal with instant effect.
- **State-reactive mascot (`clawd-mascot`)**: Subtle pixel companion on the composer border that reflects agent activity and automatically sleeps when the window is hidden.

<!-- Optional future asset: <img src="./docs/assets/settings.png" alt="Native Settings" width="100%" /> -->

---

## Quick Start

**Prerequisites**: Windows 10/11 · Node.js `>= 22.13` · Google Antigravity Desktop (verified through `v2.38.0`)

```powershell
git clone https://github.com/tobbytian/antigravity-pro-max.git
cd antigravity-pro-max
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full
```

### Deployment Presets & Maintenance

| Scenario | Command | Notes |
| :--- | :--- | :--- |
| **Full Suite** *(Recommended)* | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full` | Auto-detects Windows UI locale (`en` / `zh-CN`). Add `-Locale en` or `-Locale zh-CN` to override. |
| **Standalone Workbench Only** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset SidebarOnly` | Installs `claude-sidebar` only — zero CDP styling injection, no background daemon. |
| **Themes + Quota Bar Only** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset ThemeAndQuota` | Installs the 8 themes and quota tracker without the sidebar or mascot. |
| **Interactive Picker** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Interactive` | Step-by-step terminal prompt to choose preset, language, and individual modules. |
| **Hot-Sync After `git pull`** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -SyncOnly` | Updates modules, plugins, and rules while preserving your active theme and toggles. |
| **Clean Uninstall & Restore** | `powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -All` | Snapshots current config to `~/.gemini/anti-pro-max-backups/` and reverts cleanly. |

> Looking for macOS or Linux support? Follow the cross-platform Node CLI port in GitHub Issues.

---

## Modules

Every component is decoupled and can be toggled independently via the installer, Control Center (`⚙`), or native Settings:

| Module | Path | Role | Configured In |
| :--- | :--- | :--- | :--- |
| **Claude Sidebar** | `plugins/claude-sidebar` | 4-tab workbench, Smart Handoff, Control Center | Right Aux Pane |
| **Native ZH Thinking** | `plugins/zh-thinking` | Switchable native Chinese reasoning output | Client plugin toggle |
| **Progress & Title Rules** | `rules/AGENTS.md` | Interleaved updates, choice cards, language-matched titles | Installer (`Merge-AgentRuleBlocks`) |
| **Theme Base** | `theme-patch/core` | 8 surface presets, typography stacks, token metrics, daemon | Native Settings / Control Center |
| **Sound Alerts** | `modules/sound-alerts` | Web Audio background cues (Done / Approval / Error) | Native Settings / Control Center |
| **Quota Bar** | `modules/quota-bar` | Rolling quota bars, 5h countdown, compact dual-ring mode | Native Settings / Control Center |
| **Turn Timing** | `modules/turn-timing` | Sent timestamp and per-turn elapsed duration | Control Center |
| **Little Pet** | `modules/clawd-mascot` | State-reactive pixel companion with background sleep | Control Center |
| **Sidebar Bridge** | `modules/sidebar-bridge` | Opens Workspace view automatically when expanding right pane | Automatic |
| **i18n Supplement** | `modules/i18n-supplement` | 7,000+ UI, Toast, and `v2.38.0` Chinese localization entries | Native language switcher |

---

## Design Guarantees

- **Zero binary tampering**: Never unpacks or modifies `app.asar` or signed binaries. Plugins use Antigravity's native sidecar/plugin system; UI refinements attach via hot-reloadable runtime hooks; `AGENTS.md` rules merge non-destructively using delimited blocks without overwriting your existing instructions.
- **100% local & auditable**: Plain, readable JavaScript, CSS, and PowerShell. Zero telemetry, zero external network calls, and zero access to account credentials.
- **Cleanly reversible**: Automatic timestamped backups are written to `%USERPROFILE%\.gemini\anti-pro-max-backups\` prior to uninstallation.

<details>
<summary>Development & Local Verification</summary>

```powershell
# Rebuild modular custom.{js,css} bundles
node scripts/build-custom.mjs --all

# Scan repository for personal paths or accidental secrets
node scripts/check-privacy.mjs

# Run unit test suite
node --test tests/*.test.mjs
```

</details>

---

## License & Attributions

Released under the [MIT License](./LICENSE). Upstream inspirations and third-party notices are documented in [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

*Independent community project. Not affiliated with or endorsed by Google or the Antigravity team.*
