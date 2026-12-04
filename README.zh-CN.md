<div align="center">

# Anti Pro Max

Google Antigravity 桌面端模块化增强套件——不修改官方二进制文件，提供 8 套主题、Claude 风格对话进度与工作台、可切换原生中文思考、后台提示音与实时配额条。

[English](./README.md) · 简体中文 · [安装](#安装) · [模块](#模块) · [工作原理](#工作原理)

<br />

<!-- 展示图 1：主界面全景图或 30s 演示 GIF（建议 16:9，展示主题 + Claude 风格任务进度 + 右侧工作台 + 配额条） -->
<img src="./docs/assets/hero.png" alt="Anti Pro Max" width="100%" />

</div>

---

## 特性

### 主题与视觉质感
原生外观设置扩展为 8 选 1 切换，主窗口、右侧栏、左下角配额卡片与设置弹窗同步生效，各主题独立适配字体栈、圆角、边框与阴影：

- **Apple**：纯白画廊风格，卡片、右键菜单、发送按钮与侧边栏选中态采用半透明毛玻璃（Liquid Glass）与高光内描边，优先 `SF Pro`。
- **Cursor**：`#F7F7F4` 暖纸画布、1px 细线扁平层级、`#F54E00` 强调色，代码区锁定 `JetBrains Mono`。
- **Notion**：暖白文档质感、`#0075DE` 结构蓝、轻量多层微影与 `Inter` 排版层级。
- **更多预设**：`Claude`、`Morandi`、`暖纸深色`、`Onyx 深色` 与 `Antigravity 原版`。

<!-- 展示图 2：主题对比图（建议 2×2 拼接：Apple / Cursor / Notion / 暖纸深色） -->
<img src="./docs/assets/themes.png" alt="Themes" width="100%" />

### 对话流、思考与多语言体验
- **Claude 风格对话进度与任务展示**：通过规则块（`rules/AGENTS.md`）与主题样式协同，优化执行进度同步、任务步骤与多选确认卡片展示，长任务阶段清晰可读。
- **可切换原生中文思考（`zh-thinking`）**：支持在客户端按需开关原生中文思考输出，思考链路直接以中文呈现。
- **对话标题自动重命名**：按指定语言自动同步对话标题，避免历史记录中英混杂。
- **深度中文界面补全（`i18n-supplement`）**：内置 7,000+ 条基础与 ACL 覆盖词典，适配至 Antigravity `v2.38.0`（含季节性装饰、账号隐私、云端权限与动态计数翻译）。

<!-- 展示图 3：Claude 风格任务进度 + 原生中文思考 + 自动语言标题对比截图 -->
<img src="./docs/assets/conversation.png" alt="Conversation & Thinking" width="100%" />

### 原生 4-Tab 工作台（`claude-sidebar`）
挂载于右侧 Aux Pane，支持通过 `-Preset SidebarOnly` 独立安装，零注入依赖：

- **Overview**：上下文占用分布、轮次/累计缓存命中率、任务目标与连接器状态。
- **Files**：工作区文件树与代码预览。
- **Changes**：Git 变更列表、滑出式 Diff 抽屉、单文件暂存/撤销、分支与 Worktree 切换、整仓提交。
- **Servers**：本地开发端口扫描与多包管理器脚本快捷运行（`npm` / `pnpm` / `yarn` / `bun` / `uv` / `poetry` / `make`）。
- **Smart Handoff**：一键打包当前任务目标、修改文件与变更记录，用于无缝交接新对话。
- **Control Center**：内置中英双语设置面板（`⚙`），可视化开关各模块并实时预览主题。

<!-- 展示图 4：右侧工作台演示 GIF（4-Tab 切换 + Diff 抽屉 + Smart Handoff） -->
<img src="./docs/assets/sidebar.gif" alt="Sidebar Workbench" width="100%" />

### 后台提示音、效率组件与原生设置集成
- **后台任务提示音（`sound-alerts`）**：基于 Web Audio API 合成三类短音色（任务完成 / 需要审批或回答 / 运行出错），零外部音频依赖。默认仅在窗口处于后台时触发，内置 3 秒最短耗时阈值、2.5 秒冷却防抖与会话切换基线重置。
- **原生设置融合**：提示音偏好（含一键试听）、配额条样式与外观主题直接挂载在 Antigravity 原生设置弹窗内，修改即刻生效。
- **实时配额条（`quota-bar`）**：左下角展示模型配额进度与 5 小时重置倒计时，支持双环紧凑模式与 SSH 远程指标回退。
- **单轮耗时（`turn-timing`）**：显示消息发送时间与单轮响应耗时，跟随当前主题字体与次级色，支持自定义时间格式并禁用选中防止复制正文时误带时间戳。
- **小宠物（`clawd-mascot`）**：随 Agent 状态切换动态表情，窗口切后台时自动休眠。

<!-- 展示图 5：Antigravity 原生设置弹窗截图（8 段主题胶囊 + 提示音试听行 + 配额条设置） -->
<img src="./docs/assets/settings.png" alt="Native Settings" width="100%" />

---

## 安装

环境要求：Windows 10/11 · Node.js `>= 22.13` · Google Antigravity Desktop（已适配 `v2.38.0`）

```powershell
git clone https://github.com/tobbytian/antigravity-pro-max.git
cd antigravity-pro-max

# 完整安装（默认按系统语言自动选择中/英）
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full
```

常用参数：

```powershell
# 交互式安装向导
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Interactive

# 仅安装原生侧边栏（零 CDP 注入、不装守护进程）
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset SidebarOnly

# 手动指定语言（zh-CN 或 en）
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -Preset Full -Locale zh-CN

# 拉取更新后增量同步（保留本机主题、语言与模块开关）
powershell -ExecutionPolicy Bypass -File .\scripts\deploy.ps1 -SyncOnly

# 完整卸载并还原（自动备份原配置）
powershell -ExecutionPolicy Bypass -File .\scripts\uninstall.ps1 -All
```

> 关注 macOS / Linux 支持？跨平台 Node CLI 适配进度见 GitHub Issues。

---

## 模块

所有模块均支持按需启用或独立关闭：

| 模块 | 路径 | 说明 | 配置位置 |
| :--- | :--- | :--- | :--- |
| **Claude Sidebar** | `plugins/claude-sidebar` | 4-Tab 工作台、Smart Handoff、控制中心 | 右侧 Aux Pane |
| **Native ZH Thinking** | `plugins/zh-thinking` | 可切换的原生中文思考输出 | 客户端插件开关 |
| **Progress & Title Rules** | `rules/AGENTS.md` | Claude 风格对话进度同步、多选卡片与自动语言标题 | 部署按需启用 |
| **Theme Base** | `theme-patch/core` | 8 套主题质感与字体栈、Token 统计、守护进程 | 原生外观设置 / 控制中心 |
| **Sound Alerts** | `modules/sound-alerts` | Web Audio 后台任务提示音（完成 / 审批 / 报错） | 控制中心 + 原生设置 |
| **Quota Bar** | `modules/quota-bar` | 模型配额进度、5h 倒计时、双环模式 | 控制中心 + 原生设置 |
| **Turn Timing** | `modules/turn-timing` | 发送时间与单轮响应耗时 | 控制中心 |
| **Little Pet** | `modules/clawd-mascot` | 响应 Agent 状态的像素小宠物 | 控制中心 |
| **Sidebar Bridge** | `modules/sidebar-bridge` | 展开右侧边栏时自动直达工作区视图 | 自动生效 |
| **i18n Supplement** | `modules/i18n-supplement` | 界面、Toast 与 v2.38.0 词条汉化补全 | 原生设置语言切换 |

---

## 工作原理

- **零二进制修改**：不改动 `app.asar` 与官方可执行文件。工作台与中文思考作为原生插件运行，UI 增强通过热重载模块按需注入。
- **纯本地运行**：源码透明，不读取账号凭据，无任何外部数据上报。
- **自动备份与可逆**：卸载前默认备份原配置至 `%USERPROFILE%\.gemini\anti-pro-max-backups\`，执行 `uninstall.ps1 -All` 即可完全移除。

<details>
<summary>开发与本地校验</summary>

```powershell
# 重新构建自定义模块产物
node scripts/build-custom.mjs --all

# 隐私与个人路径扫描
node scripts/check-privacy.mjs

# 运行单元测试
node --test tests/*.test.mjs
```

</details>

---

## 协议与致谢

基于 [MIT License](./LICENSE) 开源，上游整合项目与第三方许可声明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。

*非官方社区项目，与 Google 或 Antigravity 团队无关联。*
