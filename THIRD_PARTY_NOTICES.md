# Third-Party Notices & Attributions

Anti-Pro-Max integrates, adapts, or distributes components from the following open-source projects. All copyrights and license terms remain with their respective authors.

---

## 1. chuanban-antigravity-theme-patch
- **Repository**: https://github.com/Anarcadia/chuanban-antigravity-theme-patch
- **Version Included**: `v6.0.4` (`theme-patch/core/*`, `theme-patch/install.mjs`)
- **License**: MIT License
- **Role**: Non-invasive CDP theme injection engine, typography presets (`absolutely`, `morandi`, `claude-warm`, `onyx`, `native`), token analytics, live telemetry pill, deadlock/cold-boot healers, and Windows daemon.

## 2. Antigravity-Chinese-Localization (ACL)
- **Repository**: https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization
- **Component Included**: `theme-patch/user/i18n.override.json` (optional Simplified Chinese UI dictionary)
- **License**: See upstream repository for full license terms.
- **Role**: Extended Simplified Chinese UI localization dictionary (optional; disabled when installing with `-Locale en`).

## 3. ghang-antigravity-local-ui
- **Repository**: https://github.com/ghang/ghang-antigravity-local-ui
- **Component Adapted**: `modules/quota-bar/quota-bar.js`, `modules/quota-bar/quota-bar.css`
- **License**: MIT License (upstream community plugin)
- **Role**: Persistent quota progress card, topbar independent pool pill, and remote SSH metrics fallback.

## 4. agy-claude-studio (Clawd Pixel Mascot)
- **Repository**: https://github.com/eosglyph/agy-claude-studio
- **Component Adapted**: `modules/clawd-mascot/clawd-mascot.js`, `modules/clawd-mascot/clawd-mascot.css`
- **License**: MIT License (pixel crab sprite sheets derived from `dsh-claude-style`)
- **Role**: Interactive pixel crab mascot mounted above the composer input box.

## 5. Anti-Claude
- **Repository**: https://github.com/hongqi7/Anti-Claude
- **Component Adapted**: `rules/AGENTS.md` (`anti-claude` block)
- **License**: See upstream repository for full license terms.
- **Role**: Claude-style interleaved progress updates, proactive step checklists, and interactive choice card rules.

## 6. corner-dots
- **Repository**: https://github.com/sentacraft/corner-dots
- **Component Adapted**: `modules/turn-activity/corner-dots.js`
- **License**: MIT License
- **Role**: Pure-SVG six-state parametric loading animation (`default`, `search`, `write`, `read`, `code`, `think`) with seam-aware hub transitions, adapted for the left indicator of the progress summary bar.
