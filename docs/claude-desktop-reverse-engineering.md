# Claude Code 桌面端逆向分析与 Antigravity 实现映射

> 本文档记录基于 **Claude Desktop `6.28899.6.0`**（`ion-dist.asar` 与 `app.asar`）的只读逆向分析结论，以及实机视觉校准过程中提炼的设计规律与 `anti-pro-max` 在**零二进制修改**约束下的完整工程实现映射。

---

## 一、Claude Code 桌面端逆向核心发现

### 1. CDS（Claude Design System）视觉令牌与色阶体系

从 `ion-dist.asar/assets/v1/c6a992d55-8S23x7Br.css` 中可提取出 **994 个 `--cds-*` 语义令牌**与 **145 个 `@keyframes`**。其视觉克制感来自三点：

1. **微阶中性面分层（`surface-0` ~ `surface-3`）**
   - 浅色体系使用极微弱的暖白/暖灰阶梯区分主画布、左侧栏、浮层卡片与细线边界，避免高对比切割。
   - 深色体系采用暖炭黑阶梯（`#141413` / `#151515` / `#1c1c1b` / `#20201f` / `#242422`）搭配低透明度白色描边（`rgba(255, 255, 255, 0.08)`），降低夜间长时阅读眩光。
2. **品牌陶土色（`--cds-clay`）的极度克制**
   - `#d97757`（强调态 `#ba5b3c`）在通用 CDS 中是核心品牌色，但在新版 **Claude Code 桌面端** 实际界面中，95% 以上区域保持纯粹黑白灰中性秩序，仅在运行呼吸点、状态流光或少量关键焦点处点睛，Diff 增删行数与上下文进度条则使用功能语义色（绿 `#16a34a` / `#32d74b`、红 `#dc2626` / `#ff2c56`、琥珀 `#a16207` / `#ffd014`）。
3. **光学字重阶梯与双声部字体**
   - 正文：`--cds-font-wght-body: 360 ~ 380`（略轻于常规 `400`，长文更透气）
   - 交互控件：`--cds-font-wght-control: 395 ~ 420`
   - 标题：`--cds-font-wght-header: 480 ~ 500`（克制中等字重，避免粗暴 `700` 跳变）
   - 支持无衬线 UI 框架（`--cds-font-sans`）与可选衬线回答声部（`--cds-font-voice`）的组合。

### 2. 统一物理动效曲线与五大签名 `@keyframes`

CDS 收敛了全站动效时长与缓动函数，消除不同组件各自为政的顿挫感：

- **5 档时长**：`--cds-dur-fast: 60ms` / `snap: 120ms` / `base: 200ms` / `sheet: 300ms` / `slow: 450ms`
- **3 条缓动**：
  - `--cds-ease-out: cubic-bezier(.165, .84, .44, 1)`
  - `--cds-ease-snap: cubic-bezier(.32, .72, 0, 1)`
  - `--cds-ease-overshoot: cubic-bezier(.34, 1.3, .64, 1)`

实测提取的核心签名动画：

| `@keyframes` 名称 | 机制摘要 | 体感作用 |
| :--- | :--- | :--- |
| `cds-working-dot-halo` | `50% { opacity: .3; transform: scale(1.5) }` | 陶土色呼吸工作点，替代冰冷旋转菊花 |
| `cds-shimmer-text-shine` | `cubic-bezier(.714,.121,.211,.888)` 驱动高光带从 `83.3%` 扫向 `16.7%` | 运行中单行状态文字呈现自然流动感 |
| `cds-scroll-fade-top/bottom` | 滚动驱动 `--cds-scroll-fade-top-raw` 配合 `--cds-scroll-fade-strip-color` | 消息流与长工具输出边缘自动柔焦渐隐 |
| `cds-resolve-square` | `stroke-dashoffset: 52px -> 0` 后填充勾选 | 工具/步骤完成时的干脆描边反馈 |
| `cds-reveal-in` / `cds-pill-pop-up` | `translateY(4px) -> none`；悬浮胶囊轻弹性弹出 | 新消息与回底胶囊入场克制不突兀 |

### 3. 对话流信息架构与展示逻辑

从前端渲染 chunk（`c15d0fe8c`、`c16d365b5`、`2bbd7a7e`）逆向可见：

- **单行动态摘要与 `ToolGroup`**：连续只读/搜索/编辑工具调用被归并进同一个 `ToolGroup`，运行中通过 `tool_use_summary` 展示单行流光状态，结束后收敛为极简灰字摘要行（带增删行数 `+N -M` 与轻箭头 `>`），点击才展开细节。
- **思考过程渐进披露**：思考块默认折叠为单行轻量胶囊并标注真实耗时（如 `思考了 X 分 Y 秒`），避免与最终回答抢视觉权重。
- **工具输出限高约束**：展开后的命令输出、代码块与 Diff 区域统一锁定在 `--tool-cell-body-max-h: 35rem` 内，边缘带柔焦渐隐。
- **回底悬浮胶囊（`jumpRidesPillRow`）**：向上翻阅历史记录时，Composer 上方平滑浮现回底胶囊。

### 4. 输入框（Composer）、审阅批注与检查点机制

- **拖拽物理光环**：拖入文件/图片时触发 `2px` 内描边环（`--cds-shadow-drop-ring`）与 `24px` 柔光内晕（`--cds-shadow-drop-glow`）。
- **排队与插队（Queue & Steer）**：运行中支持继续输入进入紧凑队列条，支持取消、编辑或插队改向。
- **行级内联批注与检查点回退**：Plan 与 Diff 支持行级琥珀高亮批注（`--cds-bg-editor-comment`）汇总回传；会话消息支持 `/rewind` 节点安全回退。
- **低噪交互性格**：常规工具调用由 UI 静音消化，汇报遵循结论先行、短段加粗引导、双列表格与严格区分“通过 / 失败 / 未运行”。

### 5. WorkingMark 六态点阵与微交互细节（二期逆向）

- **WorkingMark 六态参数化点阵**：从 Claude 客户端提取的 `var(--cds-clay)` 陶土色点阵状态标记（原版 20×20px，48×48 viewBox），包含 `default` / `search` / `write` / `read` / `code` / `think` 六种语义态与 seam-aware hub 平滑过渡状态机，依据当前工具（含 MCP 工具名关键词）与思考阶段自动映射状态；在 Antigravity 14px 字号 / 1.4 行高下实机校准为 **16×16px**（四点正方最大上下跨度约 11px，居中不顶格）。
- **6 项微交互源码发现**（从 `ion-dist.asar` 共 136 个 CDS 组件、332 组 `@keyframes` 中提炼）：
  1. **状态文案竖向滚动切换**（`cds-pill-roll-in-up` / `cds-pill-roll-out`）：进度摘要文案切换时旧文案向上淡出、新文案自 `translateY(70%)` 滚入，与左侧点阵切换联动。
  2. **按钮物理弹簧按压反馈**（`--cds-btn-spring`）：基于 CSS `linear()` 弹簧曲线，按下微缩、松手轻微过冲回弹，零 JS 开销。
  3. **用户消息弹性入场**（`cds-um-enter` / `code-user-bubble-enter`）：新发送气泡以右下角为原点执行 `scale(.92) translateY(6px)` 到 `none` 的 450ms 过冲入场，历史消息与切会话不重播。
  4. **胶囊与步骤行柔化交错入场**（`cds-chip-in` / `cvc-tool-step-enter`）：缩略图/附件胶囊带 `blur(2px)` + `scale(.8)` 柔化入场，展开后的工具步骤行带 6px 上浮交错出现。
  5. **操作栏不对称显隐与复制确认描边**（`cds-message-actions-reveal` / `cds-resolve-square`）：消息操作栏悬停延迟 100ms 显露、移出 60ms 快速收起以防误触闪烁；点击复制弹出陶土色描边方框填充对勾。
  6. **长回复吸顶提问条**（`epitaxy-sticky-prompt-clip`）：长回复将原提问滚出视口后顶部滑出单行微阴影提问条，悬停展开最多 5 行、点击跳回原提问（暂未落地，列为后续独立模块候选）。

---

## 二、实机视觉校准关键发现（从“旧版暖米色+青蓝”到“极净微暖白”）

在首轮实现后对照实机 Claude Code 桌面端截图，定位到两条关键视觉校准规律：

1. **避免把可选 `aqua` 主题混色当成默认气泡色**
   - `ion-dist.asar` 中存在多套可选气泡混色（如 `color-mix(in oklab, aqua/blue 10%, transparent)`），直接套用会让用户气泡偏青蓝。
   - 实机新版 Claude Code 桌面端默认用户气泡是**无边框纯净中性暖灰**（`#F1F0EC`），行内代码与文件胶囊也保持中性灰调。
2. **主画布的“微暖白质感”与单行活动降噪**
   - 主画布采用带一丝暖纸质感的 **`#FCFCFA`**（而非偏黄的 `#F9F9F7` 或刺眼的纯 `#FFFFFF`），左侧栏使用 **`#F6F5F1`**，边框使用 **`#EAE9E3`**。
   - 在 `claude-native` 下，收敛大面积橙色（发送键、主链接回归 `#1A1A18` 中性黑炭，仅运行呼吸点保留 `#D97757`），去掉右侧栏多余嵌套卡片边框，并将 `turn-activity` 折叠态降噪为**无框纯灰字单行摘要**。

---

## 三、`anti-pro-max` 四层实现架构映射

在**绝不修改 `app.asar` 与官方二进制**的前提下，本仓库通过四层架构协同落地上述体验，同时遵循**原生优先**原则（Antigravity 原生已有的 `update_steps`、`ask_question`、内置计划模式与快捷键均保留原生行为不做破坏性覆盖）：

| 体验维度 | `anti-pro-max` 实现层 | 对应源码路径 | 实现说明 |
| :--- | :--- | :--- | :--- |
| **独立 CDS 浅/深预设与设置开关** | Layer 1: `theme-patch` | `theme-patch/core/theme.css`<br>`theme-patch/core/runtime.js`<br>`theme-patch/core/daemon.mjs`<br>`theme-patch/core/i18n.json`<br>`theme-patch/user/config.json` | 新增独立预设 `claude-native` / `claude-native-dark`（完全隔离莫兰迪青绿规则，不影响原有 8 套主题）；注册 `claudeMotion`、`composerPolish`、`serifVoice` 开关；通过 `manifest.json` 校验哈希完整性。 |
| **呼吸点、流光、滚边缘渐隐与回底胶囊** | Layer 2: `modules` | `modules/claude-motion/claude-motion.css`<br>`modules/claude-motion/claude-motion.js` | 为原生运行态注入 `cds-working-dot-halo` 与 `cds-shimmer-text-shine`；为主对话区与长输出挂载滚动边缘渐隐及回底悬浮胶囊；支持 `prefers-reduced-motion` 与后台页面自动暂停。 |
| **拖拽光环、思考耗时与胶囊精修** | Layer 2: `modules` | `modules/composer-polish/composer-polish.css`<br>`modules/composer-polish/composer-polish.js` | 监听原生输入框 `dragenter`/`dragleave`/`drop` 触发内发光环；向原生折叠思考块追加本地计时耗时（`思考了 X 秒` / `Thought for Xs`）；圆角化原生队列条与底部选择器。 |
| **Timeline 活动流与 `35rem` 输出限高** | Layer 2: `modules` | `modules/turn-activity/turn-activity.css`<br>`modules/turn-activity/turn-activity.js`<br>`modules/turn-activity/corner-dots.js` | 复用 `turn-activity-model.js` 分组状态机，升级 Timeline 导引线、`cds-resolve-square` 完成描边勾选、长输出 `35rem` 限高柔焦及一键展开全量，并在进度摘要左侧集成 16×16px 六态 `WorkingMark` 点阵动画；在 `claude-native` 下自动切换为无框纯灰字单行摘要。 |
| **微交互增强（状态滚切、弹簧按压等 5 项）** | Layer 2: `modules` | `modules/claude-micro/claude-micro.css`<br>`modules/claude-micro/claude-micro.js` | 独立封装状态文案竖向滚动、按钮弹簧按压、用户消息弹性入场、胶囊与步骤行交错入场、操作栏不对称显隐与复制描边 5 项微交互，并在 `theme-patch/user/config.json` 中提供总开关及 `captionRoll`、`buttonSpring`、`userBubbleEnter`、`chipAndStepEnter`、`actionRevealAndResolve` 独立分项开关。 |
| **Diff 行级批注与轻量检查点回退** | Layer 3: `plugins` | `plugins/claude-sidebar/sidecars/workspace/index.html`<br>`plugins/claude-sidebar/sidecars/workspace/main.mjs` | 在 Changes Diff 抽屉增加点击代码行添加琥珀色批注并一键汇总发送至对话；在服务端新增 `/api/git/checkpoint/{list,create,restore,delete}`，基于 `git stash create` + `refs/anti-checkpoints/*` 实现无损快照回退。 |
| **可独立开关的 Claude 交互性格插件** | Layer 3: `plugins` | `plugins/claude-migration-pack/plugin.json`<br>`plugins/claude-migration-pack/rules/AGENTS.md`<br>`plugins/claude-migration-pack/skills/plan-review/SKILL.md` | 以 Antigravity 原生插件形态提供结论先行、工具静默、结构化两列表格、严格验收区分及计划审阅工作流。 |
| **构建打包、部署与回归门禁** | 工具链与测试 | `scripts/build-custom.mjs`<br>`scripts/deploy.ps1`<br>`tests/claude-native-integration.test.mjs`<br>`tests/claude-sidebar.test.mjs` | 将全部 9 个运行时模块与 3 个原生插件接入构建打包、增量同步与自动化单元测试。 |

---

## 四、刻意保留边界与未完全复刻项说明

为保证零二进制修改稳定性与尊重原生操作习惯，以下能力采用近似替代或明确跳过：

1. **快捷键体系（刻意跳过）**：保留 Antigravity 原生快捷键，不做键位覆盖。
2. **商业字体文件本体（版权边界）**：仅配置字体栈与光学字重阶梯，不从第三方安装包提取打包商业字体文件；本机已安装对应字体时自动命中，否则回退至 `Google Sans Flex` / `AgSarasaUI` / 系统衬线体。
3. **主引擎排队插队调度与上下文 `/rewind`（架构边界）**：Antigravity 原生队列调度与历史对话树截断封装在宿主内部，前端仅做队列条视觉对齐，并通过右侧工作台的 **Git 检查点** 承担代码层的安全回退。
4. **主对话流内 Plan 卡片行内批注（近似替代）**：行级批注落在右侧工作台 Changes Diff 抽屉中，可跨文件批注并一键汇总回传主输入框。
