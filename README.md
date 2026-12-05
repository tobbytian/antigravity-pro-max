<div align="center">

# Antigravity Pro Max

**为 Google Antigravity 桌面端打造的模块化体验套件。重塑界面质感、长任务可见性与右侧研发工作台——全程零二进制修改。**

[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11-475569?style=flat-square)](#快速开始)
[![Antigravity](https://img.shields.io/badge/Antigravity-v2.38.0-334155?style=flat-square)](#快速开始)
[![Architecture](https://img.shields.io/badge/architecture-零二进制修改-0f766e?style=flat-square)](#设计边界与安全承诺)
[![License](https://img.shields.io/badge/license-MIT-64748b?style=flat-square)](./LICENSE)

[English](./README.en.md) · 简体中文 · [快速开始](#快速开始) · [核心体验](#核心体验) · [模块清单](#模块清单) · [设计边界](#设计边界与安全承诺)

<br />

<img src="./docs/assets/hero-v2.png" alt="Anti Pro Max 功能总览与 Antigravity 实机工作区" width="100%" />

<sub><i>Antigravity 实机工作区、主题选择器和 Git 变更面板。Token 分析卡使用示例数据。</i></sub>

</div>

---

## 为什么做这个项目

Google Antigravity 拥有强大的多工具 Agent 能力，但在高强度的日常研发中，默认客户端体验距离顶级harness还有很大差距：简陋的界面，很多语言没有原生支持，多步长任务常处于静默黑盒，查看 Git 变更或启停本地服务需要频繁切出窗口，原生排版质感与配额余量也缺乏直观掌控。

**Antigravity Pro Max** 在绝不触碰 `app.asar` 与官方可执行文件的前提下，以**原生插件 + 规则块协同 + 可重载 UI 模块**的方式，整合和设计了全新的agy体验，将客户端打磨成通透、有秩序感的主力工作台。所有能力完全解耦，可整套部署，也可只挑单一模块独立使用。

---

## 核心体验

### 1. 有秩序感的长任务对话流与深度汉化

<p align="center">
  <img src="./docs/assets/workflow-progress.png" alt="Claude 风格实时步骤清单、当前动作焦点与吞吐率状态栏" width="88%" />
</p>

- **Claude 风格交替式进度反馈**：通过定界规则块（`rules/AGENTS.md`）与界面样式协同，在每次工具调用前后同步简明进展，配合实时步骤勾选卡片与交互式多选卡，告别静默刷屏。
- **单轮耗时与实时速率指标**：消息流底部内嵌发送时间与单轮耗时（自动声明 `user-select: none`，复制正文时绝不误带时间戳），输入框状态栏实时显示 `tok/s` 与首字延迟 `TTFT`。
- **可切换原生中文思考（`zh-thinking`）**：以独立客户端插件形式按需开关原生中文推理链路；首轮对话自动将左侧栏标题与提问语言对齐，告别历史记录中英混杂。
- **深度中文界面补全（`i18n-supplement`）**：内置 7,000+ 条基础与 ACL 覆盖词条，完整适配至 Antigravity `v2.38.0`。

### 2. 原生挂载的claude风格侧边栏工作区（`claude-sidebar`）

直接挂载于右侧 Aux Pane，亦可通过 `-Preset SidebarOnly` **完全独立安装（零 CDP 样式注入、不装后台守护进程）**：

- **总览（Overview）** — 上下文窗口占用拆解、单轮与累计缓存命中率、当前任务目标及连接器状态。
- **文件（Files）** — 工作区文件树浏览与代码内联速览。
- **提问（ask）** — 快速打开侧边询问。
- **终端（terminal）** — 一键再本项目下打开命令行。
- **变更（Changes）** — Git 变更列表、侧滑式 Diff 抽屉、单文件暂存/回滚、分支与 Worktree 切换及整仓提交。
- **服务（Servers）** — 本地开发端口自动扫描，支持 `npm` / `pnpm` / `yarn` / `bun` / `uv` / `poetry` / `make` 脚本一键启停。
- **提炼（Smart Handoff）** — 一键打包活跃目标、已改文件与 Git 变更摘要，无缝交接至新会话继续推进。
- **控制中心（`⚙`）** — 内置中英双语面板，随时可视化开关任意子模块并实时预览主题。

<!-- 后续可选补充：<img src="./docs/assets/sidebar.gif" alt="Sidebar Workbench" width="100%" /> -->

### 3. 8 套手工调校界面主题

将原生外观设置扩展为 8 选 1 互斥选择器，主窗口、右侧工作台、左下角配额卡与原生设置弹窗全局同步独立字体栈、细线边框、圆角与阴影层级：

| 主题预设 | 视觉质感与排版特征 |
| :--- | :--- |
| **Apple** | 纯白画廊留白，卡片、右键菜单与发送键采用克制的半透明毛玻璃（Liquid Glass）与高光内描边，优先 `SF Pro`。 |
| **Cursor** | `#F7F7F4` 暖纸画布、`1px` 利落扁平细线与 `#F54E00` 强调色，代码块锁定 `JetBrains Mono`。 |
| **Notion** | 暖白文档质感、`#0075DE` 结构蓝、轻量多层微影与 `Inter` 标题层级。 |
| **Claude / Morandi** | 低眩光暖羊皮纸与莫兰迪灰绿中性色调，适合长时间代码审查与长文阅读。 |
| **暖纸深色 / Onyx 深色** | 兼顾高对比黑曜石质感（`Onyx`）与夜间低蓝光暖炭黑（`Claude Warm Dark`），并保留 **Antigravity 原版** 随时切换。 |

<!-- 后续可选补充：<img src="./docs/assets/themes.png" alt="Themes" width="100%" /> -->

### 4. 克制不打扰的后台感知与原生融合

- **零依赖后台提示音（`sound-alerts`）**：基于 Web Audio API 实时合成三类短音色（任务完成 / 待审批或提问 / 运行报错）。**默认仅在窗口处于后台且单轮耗时 ≥ 3 秒时触发**，内置 2.5 秒防抖冷却与会话切换基线重置——前台专注时不出一声，切走干别的时准时提醒。
- **常驻双进度配额条（`quota-bar`）**：左下角实时展示周限额与 5 小时滑动窗口进度及精确重置倒计时，支持紧凑双环模式与 SSH 远程环境指标回退。
- **原生设置无缝嵌入**：8 段主题切换、提示音一键试听与配额条样式直接挂载在 Antigravity 原生设置弹窗内，即改即生效。
- **状态感知像素小宠物（`clawd-mascot`）**：驻留在输入框右上角随 Agent 运行状态反馈微动作，窗口切至后台时自动休眠零占用。

<!-- 后续可选补充：<img src="./docs/assets/settings.png" alt="Native Settings" width="100%" /> -->

---

## 快速开始

**运行环境**：Windows 10/11 · Node.js `>= 22.13` · Google Antigravity Desktop（已验证适配至 `v2.38.0`）

```powershell
git clone https://github.com/tobbytian/antigravity-pro-max.git
cd antigravity-pro-max
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full
```

### 安装预设与日常维护

| 使用场景 | 执行命令 | 说明 |
| :--- | :--- | :--- |
| **完整套件** *(推荐)* | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full` | 自动识别系统语言（`zh-CN` / `en`），也可追加 `-Locale zh-CN` 或 `-Locale en` 显式指定。 |
| **纯净侧边栏模式** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset SidebarOnly` | 仅安装原生 4-Tab 工作台，零 CDP 样式注入、不注册后台守护进程。 |
| **仅主题与配额条** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset ThemeAndQuota` | 安装 8 套主题与配额监控，不安装侧边栏插件与像素小宠。 |
| **交互式按需勾选** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Interactive` | 终端向导逐项选择预设、界面语言与独立模块开关。 |
| **`git pull` 后增量热同步** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -SyncOnly` | 仅同步最新模块、插件与规则，完整保留本机已选主题与个性化开关。 |
| **一键卸载并还原** | `powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -All` | 自动备份当前配置至 `~/.gemini/anti-pro-max-backups/` 并干净移除所有改动。 |

> 关注 macOS / Linux 支持？跨平台 Node CLI 移植进度见 GitHub Issues。

---

## 模块清单

所有模块高度解耦，可在安装时筛选，也可随时在控制中心（`⚙`）或原生设置中独立启停：

| 模块 | 路径 | 核心职责 | 配置入口 |
| :--- | :--- | :--- | :--- |
| **Claude Sidebar** | `plugins/claude-sidebar` | 4-Tab 研发工作台、Smart Handoff、控制中心 | 右侧 Aux Pane |
| **Native ZH Thinking** | `plugins/zh-thinking` | 可按需开关的原生中文推理链路 | 客户端插件开关 |
| **Progress & Title Rules** | `rules/AGENTS.md` | 交替式进度同步、多选卡片、首轮标题语言对齐 | 安装脚本无损合并 |
| **Theme Base** | `theme-patch/core` | 8 套主题质感与字体栈、Token 速率统计、守护进程 | 原生设置 / 控制中心 |
| **Sound Alerts** | `modules/sound-alerts` | Web Audio 后台提示音（完成 / 审批 / 报错） | 原生设置 / 控制中心 |
| **Quota Bar** | `modules/quota-bar` | 双窗口配额进度、重置倒计时、紧凑双环模式 | 原生设置 / 控制中心 |
| **Turn Timing** | `modules/turn-timing` | 消息发送时间与单轮响应耗时统计 | 控制中心 |
| **Little Pet** | `modules/clawd-mascot` | 响应 Agent 状态的像素小宠物（后台自动休眠） | 控制中心 |
| **Sidebar Bridge** | `modules/sidebar-bridge` | 展开右侧栏时自动直达工作区视图 | 自动生效 |
| **i18n Supplement** | `modules/i18n-supplement` | 7,000+ 界面、Toast 与 `v2.38.0` 词条汉化补全 | 原生设置语言切换 |

---

## 设计边界与安全承诺

- **零二进制篡改**：绝不解包或改动 `app.asar` 与官方签名可执行文件。工作台与中文思考运行于原生插件体系；UI 增强通过热重载模块按需挂载；`AGENTS.md` 采用起止标记块无损合并，绝不覆盖你原有的个人全局规则。
- **纯本地可审计**：全量源码由可读的 JavaScript、CSS 与 PowerShell 构成，不接触任何账号凭据，无任何外部网络请求或遥测上报。
- **完整备份与可逆卸载**：执行卸载前自动创建带时间戳的配置快照至 `%USERPROFILE%\.gemini\anti-pro-max-backups\`，随时无痕回退。

<details>
<summary>开发与本地门禁校验</summary>

```powershell
# 重新构建模块化 custom.{js,css} 产物
node scripts/build-custom.mjs --all

# 隐私与本机路径泄露扫描
node scripts/check-privacy.mjs

# 运行单元测试套件
node --test tests/*.test.mjs
```

</details>

---

## 协议与致谢

基于 [MIT License](./LICENSE) 开源，上游灵感来源与第三方许可声明详见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

*独立社区开源项目，与 Google 或 Antigravity 官方团队无关联。*
