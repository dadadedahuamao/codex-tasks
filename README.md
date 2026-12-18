<div align="center">
  <img src="plugins/codex-tasks/assets/logo.svg" width="72" height="72" alt="Codex Tasks Logo" />
  <h1>Codex Tasks（任务看板）</h1>
  <p><strong>面向 OpenAI Codex 桌面端的跨项目任务看板插件</strong></p>
  <p>Codex 原生双皮肤 MCP App、三视图与拖拽流转、模型与推理强度、3 档权限审批、粘贴图片与验收标准、Git Worktree 隔离、单实例自动接管后台与常驻模式</p>
  <p>
    <a href="https://github.com/dadadedahuamao/codex-tasks"><img src="https://img.shields.io/badge/Version-v1.6.5-2563eb" height="20" alt="Version v1.6.5" /></a>
    <img src="https://img.shields.io/badge/Codex-Desktop%20MCP%20App-0f172a" height="20" alt="Codex Desktop MCP App" />
    <img src="https://img.shields.io/badge/Node.js-%3E%3D20-339933" height="20" alt="Node.js >= 20" />
    <img src="https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-475569" height="20" alt="Platform" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-All%20Rights%20Reserved-d97706" height="20" alt="License All Rights Reserved" /></a>
  </p>
  <p>
    <a href="#界面预览">界面预览</a> |
    <a href="#主要功能">主要功能</a> |
    <a href="#权限体系与后台机制">权限与后台</a> |
    <a href="#mcp-工具与自然语言协作">MCP 工具</a> |
    <a href="#安装升级与卸载">安装与卸载</a> |
    <a href="#配置快捷键与数据说明">配置与数据</a> |
    <a href="#开发与测试">开发与测试</a> |
    <a href="#更新日志">更新日志</a>
  </p>
</div>

<p align="center">
  <img src="docs/prototype/screens/board.png" alt="Codex Tasks 任务看板主界面" width="100%" />
</p>

> 原生嵌入 OpenAI Codex 桌面端的 MCP App 任务看板：把各个项目的需求写成任务交给 Codex 执行，将命令授权、交互式提问、文件变更与结果验收集中在一块看板里处理，关闭看板页面不影响正在执行的任务，所有数据仅保存在本机 `~/.codex/codex-tasks`。

---

## 界面预览

### 提示词建单

选择项目，填写需求或粘贴截图，点击「创建会话执行」。会话核对需求后逐项建单。「执行中」默认立即启动任务，「待执行」默认仅保存到看板。新会话通过 Codex 接收原生图片附件，发送后自动打开对应会话，授权和提问可在看板答复。

<p align="center">
  <img src="docs/prototype/screens/prompt.png" alt="在所选项目创建会话执行建单" width="85%" />
</p>

<table>
  <tr>
    <th width="50%">深色主题与执行动态详情抽屉</th>
    <th width="50%">新建任务：模型、推理强度、权限与粘贴图片</th>
  </tr>
  <tr>
    <td>
      <img src="docs/prototype/screens/detail-dark.png" alt="深色主题执行动态详情抽屉" width="100%" />
      <p>自动跟随 Codex 桌面端浅色/深色皮肤；右侧详情抽屉实时展示耗时、12 分钟工具调用节奏柱图、会话预览与聚合后的操作动态流。</p>
    </td>
    <td>
      <img src="docs/prototype/screens/new-task.png" alt="新建任务表单弹窗" width="100%" />
      <p>填写名称、描述与多条验收标准，支持直接粘贴图片，一站式配置项目、工作目录 / 新建独立 Git 工作树、模型、推理强度、3 档权限、优先级与排期。</p>
    </td>
  </tr>
  <tr>
    <th>交互式提问与选项答复</th>
    <th>命令授权请求卡片</th>
  </tr>
  <tr>
    <td>
      <img src="docs/prototype/screens/question.png" alt="Codex 提问交互卡片" width="100%" />
      <p>当 Codex 需要确认方案或存在多选项决策时，任务自动归入「待处理」，可在看板详情页直接点选推荐选项或输入自定义答复并提交。</p>
    </td>
    <td>
      <img src="docs/prototype/screens/permission.png" alt="命令授权请求详情" width="100%" />
      <p>触发审批权限时高亮展示具体命令与工作目录，支持直接在看板点击「允许一次 / 这次会话都允许 / 拒绝」，无需切换回原对话窗口。</p>
    </td>
  </tr>
  <tr>
    <th>Git 文件变更增量行数统计</th>
    <th>列表分组视图</th>
  </tr>
  <tr>
    <td>
      <img src="docs/prototype/screens/files.png" alt="Git 文件变更统计" width="100%" />
      <p>基于任务启动前的 Git 基线精确统计本次任务改动的文件路径与 <code>+新增 / -删除</code> 行数，自动排除启动前已有的工作区未提交改动。</p>
    </td>
    <td>
      <img src="docs/prototype/screens/list.png" alt="列表分组视图" width="100%" />
      <p>按「待处理 → 进行中 → 未开始 → 已完成」分组表格呈现任务编号、项目、分支/工作树、优先级与更新时间，行尾提供一键执行与处理入口。</p>
    </td>
  </tr>
  <tr>
    <th>周时间线排期视图</th>
    <th>归档抽屉与自动归档策略</th>
  </tr>
  <tr>
    <td>
      <img src="docs/prototype/screens/timeline.png" alt="周时间线排期视图" width="100%" />
      <p>按周一至周日甘特条直观展示已排期任务的起止跨度与当日当前时刻竖线，支持上一周、下一周翻页与一键回到本周。</p>
    </td>
    <td>
      <img src="docs/prototype/screens/archive.png" alt="归档列表与自动归档" width="100%" />
      <p>已完成任务默认 7 天后自动归档（可设为 3 / 7 / 30 天或关闭），归档抽屉支持按日期检索与一键恢复；验收、重开与归档支持 30 秒内撤销。</p>
    </td>
  </tr>
</table>

<details>
<summary><strong>点击展开查看：内置关于与 GitHub 问题反馈界面</strong></summary>
<p align="center">
  <img src="docs/prototype/screens/feedback.png" alt="问题与建议反馈弹窗" width="90%" />
</p>
</details>

---

## 主要功能

- **三种视图与拖拽流转**：提供 **看板**（四列拖拽流转：未开始 / 进行中 / 待处理 / 已完成 + 未开始列快速新建）、**列表**（按待处理优先分组表格）与 **时间线**（周排期甘特条）三种视图；支持关键词高亮搜索与项目、状态、优先级、更新时间多维筛选。
- **精细化任务配置与图片附件**：新建或编辑任务时可配置项目、执行目录 / 独立 Git Worktree、模型、动态推理强度（无 / 最低 / 低 / 中 / 高 / 超高 / 最高 / 极高）、3 档审批权限、优先级、区间排期与多条验收标准；任务描述与每条验收标准均支持直接粘贴图片（前端自动压缩、支持大图灯箱预览）。
- **独立 Git Worktree 与并发预警**：支持在当前工作目录、已有工作树或新建独立 Git 工作树中执行，避免污染主分支；若同一目录已有其他非隔离任务正在运行，启动确认弹窗会主动提示并发冲突风险；完成后支持一键「删除工作树」清理目录并保留分支。
- **同进程无锁会话与原会话联动**：桌面端在线时自动交由 Codex 客户端同进程无锁执行，进行中随时点击「打开会话」进入原会话实时查看流式输出与继续对话，客户端离线时自动回退本地执行；停下后自动按完成标记精准区分「交付待验收」「等你确认」「等你授权」「未报告完成」「执行失败」「已停止」「执行已中断」，后台持续将原会话进度同步回看板。
- **右下角「随心输入」自动避让**：看板页面上的「随心输入」由 Codex 桌面端自带；无论你将其展开为输入框还是在上方拖动条菜单中最小化为悬浮球，看板都会自动检测遮挡区域并让出底部操作区位置。
- **内置关于与 GitHub Issue 反馈**：点击顶栏「任务看板 ⌄」可进入「关于任务看板」「问题与建议」与「GitHub 仓库」，内置报告问题 / 功能建议 / 使用咨询三类 Markdown 模板，自动预填跳转 GitHub Issues（超长正文自动提供预览与一键复制）。

---

## 权限体系与后台机制

### 3 档权限控制

| 权限选项 | 内部值 | 含义与边界 |
| --- | --- | --- |
| **请求批准**（默认） | `ask` | 超出项目目录或需要联网时，先来询问并由你在看板或会话中审批 |
| **替我审批** | `auto` | 同样的范围，由 Codex 自动审核安全操作，拿不准的才来问你 |
| **完全访问** | `full` | 不经询问即可改动任何文件、访问网络（勾选时界面展示醒目风险提示） |

### 单实例后台、自动接管与常驻模式

- **单实例后台管道**：Codex 每个会话都会启动一个插件入口进程（`server.mjs`），所有进程通过带口令校验的本地管道统一连接到单个后台守护进程（`daemon.mjs`），集中调度各任务的 `codex app-server` 与本地数据。
- **避免嵌套加载**：通过看板启动的任务会话会自动停用本插件，防止任务里的 Codex 再次加载看板。
- **关闭会话或 Codex 时**：
  - **还有其他会话加载着插件**：另一会话会自动接管后台并续跑被打断的任务（30 秒内连续异常退出则停止自动接管，防止死循环）。
  - **整个 Codex 都关闭了**：任务停下并移入「待处理」，已写入的代码改动全部保留，下次打开看板点击「继续会话」即可接着执行。
- **独立常驻模式（关闭 Codex 后继续跑任务）**：先在终端运行以下命令并保持窗口打开，看板会自动复用该常驻后台：
  ```powershell
  npm run serve
  ```

---

## MCP 工具与自然语言协作

除了通过侧栏打开可视化看板，你也可以在 Codex 任意对话中直接说「打开任务看板」「把刚才讨论的内容整理成一项任务」「看看有哪些任务等我处理」。插件通过 `plugins/codex-tasks/.mcp.json` 注册了以下核心工具：

| 工具名 | 只读 | 说明 |
| --- | --- | --- |
| `open_board` | 是 | 打开全屏任务看板 MCP App（声明全局侧栏入口 `_meta["openai/ui"].entrypoints = [{ type: "global" }]`） |
| `create_task` | 否 | 根据自然语言创建任务，支持传入 `title`、`description`、`project`、`acceptance`、`priority`、`start`、`due`、`worktree`、`run`（仅明确要求立即执行时设为 `true`） |
| `list_tasks` | 是 | 列出任务看板中的任务和状态，支持按 `status`（`todo` / `running` / `pending` / `done`）筛选 |
| `board_read` / `board_call` | 只读 / 写入 | 仅看板 UI 可见（`visibility: ['app']`）的内部数据读写通道 |

---

## 安装、升级与卸载

> **环境要求**：需要 **OpenAI Codex 桌面端** 与 **Node.js 20+**（`node` 须可在终端直接运行）。默认采用**官方 Release 发行包独立安装**，无需克隆源码仓库或执行 `npm install`，安装后可直接在插件内一键自动更新；如需 Git 独立工作树与增量文件统计，需本机可用 `git`。

### 方式一：发给 Agent 自动安装（推荐）

将下面这段提示发给 Codex 或其他可执行本地命令的 Agent：

> 请帮我以独立发行包方式安装 Codex Tasks 插件：https://github.com/dadadedahuamao/codex-tasks 。先阅读 README，从 `https://github.com/dadadedahuamao/codex-tasks/releases/latest/download/update.json` 获取最新版本、ZIP 下载地址与 SHA-256，下载官方 `codex-tasks-v<版本>.zip` 并校验 SHA-256，解压到长期保留的独立托管目录 `~/.codex/codex-tasks/updates/current`（若设置了 `CODEX_HOME` 则使用 `$CODEX_HOME/codex-tasks/updates/current`），然后使用桌面端自带的 `codex` 程序执行 `codex plugin marketplace add "<托管目录>"`（若同名市场已存在先移除再添加）与 `codex plugin add codex-tasks@codex-tasks`。安装完成后核对启用状态与版本号，并提醒我重启 Codex（或在「插件 -> 管理」中重新开关启用）。

### 方式二：下载发行包手动安装（独立安装）

1. 前往 [GitHub Releases](https://github.com/dadadedahuamao/codex-tasks/releases/latest) 下载最新的 `codex-tasks-v<版本>.zip`（可对照同页 `SHA256SUMS` 校验完整性）。
2. 将压缩包解压到长期保留的独立托管目录 `~/.codex/codex-tasks/updates/current`（不要放在临时目录，Codex 本地市场会持续引用该目录；若设置了 `CODEX_HOME` 则解压到 `$CODEX_HOME/codex-tasks/updates/current`）。
3. 使用本机 Codex 命令行执行注册与安装（Windows 桌面端自带程序位于 `%LOCALAPPDATA%\OpenAI\Codex\bin\<版本>\codex.exe`，macOS 位于 `/Applications/Codex.app/Contents/Resources/codex`）：

```powershell
codex plugin marketplace add "$HOME\.codex\codex-tasks\updates\current"
codex plugin add codex-tasks@codex-tasks
```

*(若本机已注册过同名 `codex-tasks` 市场且提示已存在，先执行 `codex plugin marketplace remove codex-tasks` 后再重新添加。)*

### 打开入口与固定侧栏

- 安装完成后**重启 Codex 桌面端**，在左侧栏的 **「更多」** 中即可打开 **「任务看板」**。
- 不想重启时，前往 **「插件」->「管理」** 将其关闭再重新打开，入口也会立即出现。
- 在 **「更多」->「自定义边栏」** 中勾选 **「任务看板」** 后，入口会常驻显示在主侧栏中。

### 升级与卸载

- **插件内一键更新（推荐）**：独立安装后，插件会定期自动检测新版，也可在顶栏「任务看板 ⌄ -> 关于任务看板」点击「检查更新 / 立即更新」，自动下载校验官方发行包并热替换托管目录与 Codex 插件缓存，完整保留 `~/.codex/codex-tasks` 中的任务数据与图片。
- **手动覆盖更新**：从 [GitHub Releases](https://github.com/dadadedahuamao/codex-tasks/releases/latest) 下载新版 ZIP 覆盖解压到 `~/.codex/codex-tasks/updates/current` 后，重新执行上方两条 `codex plugin` 命令。
- **卸载**：
  ```powershell
  codex plugin remove codex-tasks@codex-tasks
  codex plugin marketplace remove codex-tasks
  ```
  卸载与升级**均不会删除** `~/.codex/codex-tasks` 中的任务数据与图片。

<details>
<summary><strong>从源码安装（开发者可选）</strong></summary>

如需基于本地源码调试，可克隆仓库到长期保留的本地目录后运行 `npm run setup`（仓库已包含预构建产物，无需先执行 `npm install`）：

```powershell
git clone https://github.com/dadadedahuamao/codex-tasks.git
cd codex-tasks
npm run setup
```

卸载可执行 `npm run setup -- --remove`。后续如需切换为独立发行包，可直接在插件「关于任务看板」点击更新或按上方独立安装方式切换。

</details>

---

## 配置、快捷键与数据说明

<details>
<summary><strong>展开查看内置设置、快捷键、环境变量与本机数据存储说明</strong></summary>

### 内置设置

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| 自动归档周期 (`autoArchiveDays`) | `完成 7 天后` | 在归档抽屉「设置」中切换：完成 `3 天` / `7 天` / `30 天` 后自动归档，或 `从不自动归档`（`0`） |
| 同步归档会话 (`archiveChatWithTask`) | `开启` | 归档或恢复任务时同步归档或取消归档对应的 Codex 会话；会话正在别处打开时由后台自动重试，释放后完成，后台重启后继续，最多重试 7 天 |
| 新建任务偏好记忆 | 自动记忆 | 自动记住上次使用的工作区、模型、推理强度、权限与是否新建工作树 |

### 快捷键一览

| 快捷键 | 作用域 | 说明 |
| --- | --- | --- |
| `/` | 看板内 | 聚焦顶部搜索框 |
| `N` | 看板内 | 快速打开「新建任务」弹窗 |
| `Esc` | 看板内 | 清空搜索框，或逐层关闭最上层浮层 / 抽屉 / 弹窗 / 灯箱 |
| `Ctrl+V`（macOS：`Cmd+V`） | 新建/编辑弹窗 | 在任务描述或验收标准中粘贴图片附件 |
| `Enter` / `Shift+Enter` | 会话弹窗 | 发送消息 / 换行 |
| `←` / `→` | 图片大图灯箱 | 切换上一张 / 下一张图片 |

### 环境变量与数据目录

| 名称 / 路径 | 说明 |
| --- | --- |
| `CODEX_TASKS_HOME`（开发/测试） | 自定义任务数据存储根目录（Codex 启动插件时不传入此变量，默认根据安装位置自动推算至 `~/.codex/codex-tasks`） |
| `CODEX_TASKS_CODEX`（开发/测试） | 显式指定 `codex` 可执行文件或模拟脚本路径 |
| `~/.codex/codex-tasks/` | 本机任务数据、归档分块、图片附件、独立工作树与后台口令存储目录（每个任务单文件先写临时文件再原子替换；卸载与升级均保留） |

</details>

---

## 开发与测试

```powershell
npm install
npm run check
```

| 命令 | 作用 |
| --- | --- |
| `npm run setup` | 安装或升级 Codex 插件（无需先运行 `npm install`） |
| `npm run setup -- --remove` | 卸载插件（保留任务数据） |
| `npm run serve` | 启动独立常驻后台守护进程（关闭 Codex 后任务继续执行） |
| `npm run dev` | 构建并在浏览器预览，使用真实 Codex，任务数据隔离在 `.demo/` |
| `npm run build` | 构建单文件界面与后台产物到 `plugins/codex-tasks/dist/` |
| `npm run prototype` | 生成 52 场景单文件交互原型 `docs/prototype/Codex-Tasks.html` |
| `npm run typecheck` | TypeScript 类型检查（`tsc --noEmit`） |
| `npm test` | 运行离线单元测试（通过 `test/codex.mjs` 模拟 Codex，不联网） |
| `npm run check` | 一键完成类型检查、构建与全部单元测试 |

> `plugins/codex-tasks/dist/` 产物随仓库提交，供构建官方发行包及源码模式开发安装使用。

- 架构与设计取舍：[docs/设计说明.md](docs/设计说明.md)
- 交互原型：[docs/prototype/Codex-Tasks.html](docs/prototype/Codex-Tasks.html)
- 第三方开源组件：Preact（MIT）、Lucide（ISC）、Geist（OFL-1.1），许可全文随产物附带于 `plugins/codex-tasks/dist/LICENSES.txt`。

---

## 更新日志

### v1.6.5
- 更新推送浮卡顶部固定展示插件名称（`Codex Tasks · 任务看板`），全状态下快速辨识待更新插件
- 修复后台已更新但前端页面停留在旧缓存时版本显示错位的问题，自动提示后台新版本并引导刷新加载
- 同步三端统一版本号至 v1.6.5

### v1.6.4
- 移除顶栏「更多操作（`...`）」菜单中重复的「新建默认设置」按钮，仅保留在「+ 新建任务」下拉菜单中
- 同步三端统一版本号至 v1.6.4

### v1.6.3
- 精简「+ 新建任务」下拉菜单中的「新建默认设置」按钮，移除按钮下方展示的配置明细
- 同步三端统一版本号至 v1.6.3

### v1.6.2
- 精简任务看板顶栏为极简单行布局并整合筛选与操作菜单
- 同步三端统一版本号至 v1.6.2

### v1.6.1
- 同步三端统一版本号至 v1.6.1（配合 Orca Tasks 补齐插件封面并上架 Orca 官方社区插件目录）

### v1.6.0
- 新增桌面端同进程无锁执行机制：Codex 客户端在线时自动预建落盘并静默唤醒客户端接管运行，进行中任务与提示词建单均可直接进入原会话零锁实时查看，客户端离线时自动回退本地连接
- 精简进行中任务卡片与操作菜单，移除冗余的「补充要求」按钮，直接通过「打开会话」在原会话内实时互动
- 新增右下角更新推送浮卡并支持忽略此版本与源码模式检查加固

### v1.5.0
- 后台改为脱离宿主进程组独立保活，支持在关闭 Codex 释放写锁后抢占完成会话归档与清理，归档与恢复时实时透出占用等待状态提示，并打破页面与后台缓存
- 修复 Windows 运行 Codex 时安装脚本刷新插件缓存被拒绝的问题
- 修复列表视图操作列与更新时间重叠问题，将「执行任务」按钮统一为白色次按钮

### v1.4.0
- 进行中任务卡片与操作菜单新增「补充要求」实时插话入口，无需中断当前任务即可追加指令
- 优化提示词建单默认采用低推理强度并精简规则提速，修复提示词建单会话占锁异常
- 归档任务遇会话被占用时保留待办并由后台自动重试，修复系统代理下 HTTPS 请求绕过隧道直连导致超时的问题

### v1.3.0
- 「提示词建单」支持在所选项目直接创建会话，按需求、截图和默认状态建单。新会话通过 Codex 接收原生图片附件，发送后自动打开对应会话，授权和提问可在看板答复。
- 编辑与预览共用「创建会话执行」入口，提交期间防止重复点击，发送失败保留草稿。

### v1.2.0
- 新增按已有 Codex 会话（`threadId`）无打扰绑定建单与自动定位工作区能力
- 同步优化默认设置按钮焦点恢复与交互原型 HTML、最新界面预览截图

### v1.1.1

**问题修复**
- 自动更新请求支持自动识别 Windows / macOS 系统代理与 `HTTPS_PROXY` / `HTTP_PROXY` 环境变量，并支持代理失败时自动直连回退，修复开启系统代理时检查更新提示无法连接 GitHub 的问题。
- 优化跨域重定向处理与异常日志细节，连接结束后立即释放底层套接字。

### v1.1.0

**新增功能**
- 支持每 2 小时后台静默自动检查更新（首次打开延迟 10 秒检测，失败 10 分钟后自动重试），采用条件请求与本地缓存减少流量。
- 支持顶栏下拉按钮蓝点、下拉菜单「有新版本」提示与关于页详情三级轻量提醒。
- 支持一键下载官方发行包、校验 SHA-256 完整性并自动更新至 Codex 插件缓存，兼容原有源码安装用户且完整保留 `~/.codex/codex-tasks` 任务数据与本地源码仓。
- 新增三端统一版本一致性校验脚本、发行包打包流程与 GitHub Releases 自动发布流水线。

**界面优化**
- 重新设计「关于任务看板」弹窗，采用浅色/深色自适应山湖插画、简洁布局与独立更新操作按钮。
- 移除版本号复制按钮，保留「问题与建议」本地编辑、预览、复制与 GitHub Issue 预填流程。

### v1.0.0

**核心发布**
- **完整插件架构与任务闭环**：交付 Codex 桌面端 MCP App 看板、单实例后台守护进程、`codex app-server` 执行调度、三视图（看板/列表/时间线）、模型与推理强度、3 档审批权限、图片附件、Git Worktree 隔离与文件变更增量统计。
- **会话接管与常驻模式**：支持多会话自动接管后台、独立常驻服务（`npm run serve`）、右下角悬浮输入框自动避让，以及执行任务时自动停用本插件避免嵌套加载。
- **安装卸载与入口打磨**：提供一键 `npm run setup` / `--remove` 安装卸载脚本（自动探测 Codex 桌面端内置程序），优化侧栏图标与界面样式。
- **关于弹窗与 GitHub 反馈闭环**：接入标题下拉菜单、关于页、三分类 GitHub Issue 预填与超长复制引导，确立源码可见（All Rights Reserved）许可条款。

---

## 同系列插件

- **[Codex Tasks](https://github.com/dadadedahuamao/codex-tasks)**：面向 OpenAI Codex 桌面端的跨项目任务看板（当前项目）
- **[Orca Tasks](https://github.com/dadadedahuamao/orca-tasks)**：面向 Orca 桌面端的跨项目任务看板
- **[Agy Tasks](https://github.com/dadadedahuamao/agy-tasks)**：面向 Antigravity 客户端与 `agy` 命令行的双端任务看板
- **[Orca Bot Groups](https://github.com/dadadedahuamao/orca-bot-groups)**：面向 Windows 版 Orca 的侧边栏 Bot 分组插件

---

## 许可协议与链接

- **许可协议**：本项目采用 **All Rights Reserved（保留所有权利 / 源码可见）** 协议，非开源软件，详见 [LICENSE](LICENSE)。
  - **允许**：个人非商业目的查看源码，以及按原样下载、安装和使用官方未修改版本。
  - **禁止**：未经作者事先书面授权，禁止任何形式的修改、二次开发、衍生作品制作、再分发及商业使用。
- **问题反馈**：[GitHub Issues](https://github.com/dadadedahuamao/codex-tasks/issues)（也可在插件顶栏「任务看板 ⌄ -> 问题与建议」直接预填提交）
