# Codex 任务看板

Codex 桌面端插件。把各个项目的任务放在一个看板里，交给 Codex 执行，需要你决定的事会集中到「待处理」。

![看板](docs/prototype/screens/board.png)

## 能做什么

- 新建任务：写清要做什么和验收标准，选择项目、工作目录、模型、推理强度和权限，可以粘贴图片
- 执行：每个任务对应一个 Codex 会话，可以在当前目录或新建的 Git 工作树里执行
- 处理：授权、回答提问、验收、退回修改，都可以在看板里完成
- 会话：查看执行动态和文件变更，直接回复 Codex，或在 Codex 里打开原会话
- 整理：看板、列表、时间线三种视图，支持搜索、筛选、归档和撤销

也可以在 Codex 对话里说「在任务看板里新建一个任务」。

## 安装

需要 Codex 桌面端、Node.js 20 以上和 Git，`node` 要能在终端里直接运行。

```powershell
git clone https://github.com/dadadedahuamao/codex-tasks.git
```

在克隆得到的目录里执行：

```powershell
codex plugin marketplace add .
```

```powershell
codex plugin add codex-tasks@codex-tasks
```

重启 Codex 后打开「任务看板」。升级时拉取最新代码，再执行一次最后一条命令。

卸载：

```powershell
codex plugin remove codex-tasks@codex-tasks
```

任务数据在 `~/.codex/codex-tasks`，卸载和升级都不会删除。

## 使用说明

**关闭会话或 Codex 时，执行中的任务会怎样**

Codex 关闭一个会话时，会结束由它启动的插件进程。

- 还有其他会话加载着插件：自动接管，被打断的任务会接着执行
- 整个 Codex 都关闭了：任务停下并移到「待处理」，下次打开看板点「继续会话」即可，已经完成的改动都在

希望关闭 Codex 后任务也继续执行，先在终端里运行下面的命令，并保持窗口打开。看板会自动使用它：

```powershell
npm run serve
```

**右下角的输入框**

看板页面上的「随心输入」是 Codex 自带的，插件不能改变它的默认状态。把鼠标移到输入框上方的拖动条，在菜单里选择最小化，它会收成一个悬浮球，点击后展开，Codex 会记住这个选择。看板会按两种状态自动让出位置。

**权限**

| 选项 | 含义 |
| --- | --- |
| 请求批准 | 超出项目目录或需要联网时先问你 |
| 替我审批 | 同样的范围，由 Codex 自动审核，拿不准才问你 |
| 完全访问 | 不经询问就能改动任何文件、访问网络 |

## 开发

```powershell
npm install
```

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 构建并在浏览器里预览，使用真实的 Codex，任务数据放在 `.demo` |
| `npm run build` | 构建插件到 `plugins/codex-tasks/dist` |
| `npm run prototype` | 生成原型 `docs/prototype/Codex-Tasks.html` |
| `npm run check` | 构建、类型检查和测试 |

插件直接从仓库安装，所以 `dist` 需要一起提交。结构和设计取舍见 [docs/设计说明.md](docs/设计说明.md)。

## 许可

保留所有权利，详见 [LICENSE](LICENSE)。
