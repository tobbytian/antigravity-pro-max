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

Google Antigravity 拥有强大的多工具 Agent 能力，但在高强度的日常研发中，默认客户端体验距离顶级 harness 还有很大差距：简陋的界面，很多语言没有原生支持，多步长任务常处于静默黑盒，查看 Git 变更或启停本地服务需要频繁切出窗口，原生排版质感与配额余量也缺乏直观掌控。

**Antigravity Pro Max** 在绝不触碰 `app.asar` 与官方可执行文件的前提下，以**原生插件 + 规则块协同 + 可重载 UI 模块**的方式，整合和设计了全新的 agy 体验，将客户端打磨成通透、有秩序感的主力工作台。所有能力完全解耦，可整套部署，也可只挑单一模块独立使用。

---

## 核心体验

### 1. 有秩序感的长任务对话流与深度汉化

<p align="center">
  <img src="./docs/assets/workflow-progress.png" alt="Claude 风格实时步骤清单、当前动作焦点与吞吐率状态栏" width="88%" />
</p>

- **有重点的进度反馈**：定界规则块（`rules/AGENTS.md`）在关键发现、方向变化、待决策和验证结果时更新；常规工具调用留在工具记录里，原生步骤清单和交互式选择卡照常使用。
- **轮次活动摘要**：运行时默认收起工具明细；一轮结束后汇总已确认的文件操作、命令和失败。点摘要展开逐条明细，原生代码与命令输出再点开查看；审批、清单和回答保留。需要主题补丁，不影响纯侧栏模式。
- **单轮耗时与实时速率指标**：消息流底部内嵌发送时间与单轮耗时（自动声明 `user-select: none`，复制正文时绝不误带时间戳），输入框状态栏实时显示 `tok/s` 与首字延迟 `TTFT`。
- **可切换原生中文思考（`zh-thinking`）**：以独立客户端插件形式按需开关原生中文推理链路；首轮对话自动将左侧栏标题与提问语言对齐，告别历史记录中英混杂。
- **深度中文界面补全（`i18n-supplement`）**：内置 7,000+ 条基础与 ACL 覆盖词条，完整适配至 Antigravity `v2.38.0`。

### 2. 原生挂载的 Claude 风格侧边栏工作区（`claude-sidebar`）

直接挂载于右侧 Aux Pane，亦可通过 `-Preset SidebarOnly` **完全独立安装（零 CDP 样式注入、不装后台守护进程）**：

- **总览（Overview）** — 一键查看本会话记录的 Agent 改动，另有上下文窗口占用、缓存命中率、当前目标及连接器状态。
- **文件（Files）** — 工作区文件树浏览与代码内联速览。
- **提问（Ask）** — 快速打开侧边询问。
- **终端（Terminal）** — 一键在当前项目目录下打开命令行。
- **变更（Changes）** — Git 变更列表、侧滑式 Diff 抽屉、单文件暂存/回滚、分支与 Worktree 切换及整仓提交。
- **服务（Servers）** — 本地开发端口自动扫描，支持 `npm` / `pnpm` / `yarn` / `bun` / `uv` / `poetry` / `make` 脚本一键启停。
- **提炼（Smart Handoff）** — 一键打包活跃目标、已改文件与 Git 变更摘要，无缝交接至新会话继续推进。
- **工作区设置（`⚙`）** — 只管默认终端、交接语言和自动刷新。主题和全局增强在 Antigravity 原生设置里调整。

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

- **零依赖后台提示音（`sound-alerts`）**：通过 Web Audio 区分回复完成、待审批或提问、运行报错。默认仅在后台播放；完成音还须确认原生回复已完成，且本轮已运行至少 3 秒。停止、切换会话或状态不明时不播完成音。
- **常驻双进度配额条（`quota-bar`）**：左下角实时展示周限额与 5 小时滑动窗口进度及精确重置倒计时，支持紧凑双环模式与 SSH 远程环境指标回退。
- **原生设置无缝嵌入**：8 段主题切换、提示音一键试听与配额条样式直接挂载在 Antigravity 原生设置弹窗内，即改即生效。
- **状态感知像素小宠物（`clawd-mascot`）**：驻留在输入框右上角随 Agent 运行状态反馈微动作，窗口切至后台时自动休眠零占用。

<!-- 后续可选补充：<img src="./docs/assets/settings.png" alt="Native Settings" width="100%" /> -->

---

## 快速开始

**运行环境**：Windows 10/11 · Node.js `>= 22.13` · Google Antigravity Desktop（已验证适配至 `v2.38.0`）

### 方式一：复制提示词给 AI 自动安装（推荐）

将下方提示词直接复制发给 **Antigravity / Claude Code / Codex / Cursor** 等 AI 工具，AI 会自动检查环境、探测本机任意位置的 Antigravity 安装路径并完成全部部署与校验：

````markdown
请帮我在当前 Windows 电脑上安装并配置 Antigravity Pro Max（仓库：https://github.com/tobbytian/antigravity-pro-max ）：
1. 检查 Node.js 版本是否 >= 22.13.0；若未安装或版本过低，请先提示我安装后再继续。
2. 自动探测本机 Google Antigravity 的安装位置（注意我可能安装在任意盘符、自定义目录或便携目录中：先检查运行中的 Antigravity.exe 进程、注册表、桌面/开始菜单/任务栏快捷方式，以及标准路径）；若仍未找到，请暂停并询问我 Antigravity.exe 的实际路径。
3. 拉取仓库到合适目录（如 `git clone https://github.com/tobbytian/antigravity-pro-max.git`，若本机无 git 则从 GitHub Releases 下载最新 `antigravity-pro-max-*-windows.zip` 解压）。
4. 运行 `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full`（如探测到自定义路径，追加 `-AntigravityPath "<实际路径>"`）。
5. 确认部署脚本与 `node theme-patch/install.mjs verify` 校验通过后，汇总安装结果，并提醒我重启一次 Antigravity 生效。
````

### 方式二：下载 Release 一键安装包（免 Git）

1. 前往 [GitHub Releases](https://github.com/tobbytian/antigravity-pro-max/releases/latest) 下载最新的 `antigravity-pro-max-v*-windows.zip`。
2. 解压到任意文件夹，双击运行根目录的 **`install.bat`**（会自动探测本机任意安装位置的 Antigravity 并完成部署；如需卸载，双击 **`uninstall.bat`**）。
3. 若你使用的是未注册快捷方式的便携版 Antigravity，可在命令行运行：
   ```powershell
   .\install.bat -AntigravityPath "D:\YourPath\Antigravity"
   ```

### 方式三：Git 命令行部署

```powershell
git clone https://github.com/tobbytian/antigravity-pro-max.git
cd antigravity-pro-max
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full
```

### 安装预设与日常维护

| 使用场景 | 执行命令 | 说明 |
| :--- | :--- | :--- |
| **完整套件** *(推荐)* | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full` | 自动识别系统语言（`zh-CN` / `en`）与任意安装路径，也可追加 `-Locale zh-CN` 或 `-Locale en`。 |
| **指定自定义安装目录** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full -AntigravityPath "D:\Apps\Antigravity"` | 适用于便携版或未创建快捷方式的自定义盘符安装位置。 |
| **纯净侧边栏模式** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset SidebarOnly` | 仅安装原生 4-Tab 工作台，零 CDP 样式注入、不注册后台守护进程。 |
| **仅主题与配额条** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset ThemeAndQuota` | 安装 8 套主题与配额监控，不安装侧边栏插件与像素小宠。 |
| **交互式按需勾选** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Interactive` | 终端向导逐项选择预设、界面语言与独立模块开关。 |
| **`git pull` 后增量热同步** | `powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -SyncOnly` | 仅同步最新模块、插件与规则，完整保留本机已选主题与个性化开关。 |
| **一键卸载并还原** | `powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -All` | 自动备份当前配置至 `~/.gemini/anti-pro-max-backups/` 并干净移除所有改动。 |

> 关注 macOS / Linux 支持？跨平台 Node CLI 移植进度见 GitHub Issues。

---

## 模块清单

各模块可在安装时筛选。日常在 Antigravity 的「设置 → 外观 → AntiProMax 界面增强」中启停；侧栏齿轮只管工作区偏好：

| 模块 | 路径 | 核心职责 | 配置入口 |
| :--- | :--- | :--- | :--- |
| **Claude Sidebar** | `plugins/claude-sidebar` | 4-Tab 研发工作台、Smart Handoff、工作区设置 | 右侧 Aux Pane |
| **Native ZH Thinking** | `plugins/zh-thinking` | 可按需开关的原生中文推理链路 | 客户端插件开关 |
| **Progress & Title Rules** | `rules/AGENTS.md` | 交替式进度同步、多选卡片、首轮标题语言对齐 | 安装脚本无损合并 |
| **Theme Base** | `theme-patch/core` | 8 套主题质感与字体栈、Token 速率统计、守护进程 | 原生设置 |
| **Sound Alerts** | `modules/sound-alerts` | Web Audio 后台提示音（完成 / 审批 / 报错） | 原生设置 |
| **Quota Bar** | `modules/quota-bar` | 双窗口配额进度、重置倒计时、紧凑双环模式 | 原生设置 |
| **Turn Timing** | `modules/turn-timing` | 消息发送时间与单轮响应耗时统计 | 原生设置 → 外观 |
| **Little Pet** | `modules/clawd-mascot` | 响应 Agent 状态的像素小宠物；轻动画只在状态切换时播一遍，偶尔播放空闲彩蛋 | 原生设置 → 外观 → 桌宠动画 |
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
