# Contributing to Anti-Pro-Max

Thank you for contributing! This project currently focuses on **Google Antigravity Desktop on Windows**.

## Prerequisites

- **OS**: Windows 10 / 11
- **Runtime**: Node.js `>= 22.13.0`
- **Shell**: PowerShell 5.1+ or PowerShell 7 (`pwsh`)
- **VCS**: Git

## Architecture Overview

- `modules/` — Modular frontend extensions (`quota-bar`, `clawd-mascot`, `sound-alerts`, `turn-timing`, `i18n-supplement`, `sidebar-bridge`)
- `scripts/build-custom.mjs` — Zero-dependency bundler assembling selected `modules/` into `theme-patch/user/custom.{js,css}`
- `plugins/claude-sidebar/` — Native Antigravity Aux Pane sidecar plugin (zero CDP dependency)
- `plugins/zh-thinking/` — Optional Simplified Chinese thinking-chain rule plugin
- `rules/AGENTS.md` — Global agent interaction rules merged idempotently by block markers
- `theme-patch/core/` — Upstream Chuanban base files (avoid direct edits here so `manifest.json` integrity stays intact)

## Local Development Workflow

1. Edit source modules under `modules/` (do **not** edit generated `theme-patch/user/custom.{js,css}` directly).
2. Rebuild `custom.{js,css}`:
   ```powershell
   node scripts/build-custom.mjs --all
   ```
3. Run syntax checks, unit tests, and the privacy scanner before committing:
   ```powershell
   node --check theme-patch/user/custom.js
   node --check plugins/claude-sidebar/sidecars/workspace/main.mjs
   node --test tests/*.test.mjs
   node scripts/check-privacy.mjs
   ```
4. To test locally inside Antigravity:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -SyncOnly
   ```

## Pull Request Checklist

- Keep changes scoped and Windows-compatible (avoid hardcoded personal paths or machine-specific secrets).
- If adding UI strings to `claude-sidebar`, provide both `en` and `zh-CN` entries in `I18N`.
- Run `node --test tests/*.test.mjs` and `node scripts/check-privacy.mjs` and confirm all checks pass.
