// 插件入口：把看板页面和工具提供给 Codex，实际工作交给后台
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { READS } from '../shared/methods.ts'
import { dataDir, homeOf } from './files.ts'
import { daemonScript, lines, Wire } from './wire.ts'

const dist = path.dirname(fileURLToPath(import.meta.url))
const home = homeOf(dist)
if (home) process.env.CODEX_HOME ||= home
const wire = new Wire(dataDir(), daemonScript(dist), APP_VERSION)
/** 计算看板页面内容短指纹，避免客户端按旧版本号强缓存过期 HTML */
const boardHash = (() => {
  try {
    return createHash('sha256').update(readFileSync(path.join(dist, 'board.html'))).digest('hex').slice(0, 8)
  } catch {
    return 'live'
  }
})()
const BOARD = `ui://codex-tasks/board-${APP_VERSION}-${boardHash}`
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
/** 读取指定侧栏 SVG 并封装为带明暗主题标记的 MCP 图标项 */
const svgIcon = async (file: string, theme: 'light' | 'dark') => ({
  src: 'data:image/svg+xml;base64,' + (await readFile(path.join(dist, '..', 'assets', file))).toString('base64'),
  mimeType: 'image/svg+xml',
  sizes: ['any'],
  theme
})
/** 返回同时包含浅色与深色版本的 MCP 侧栏图标列表 */
const icon = () => Promise.all([svgIcon('sidebar.svg', 'light'), svgIcon('sidebar-dark.svg', 'dark')])

const call = (description: string) => ({ type: 'object', properties: { method: { type: 'string', description }, params: { type: 'object', additionalProperties: true } }, required: ['method'] })
const appOnly = { ui: { resourceUri: BOARD, visibility: ['app'] } }
const tools = async () => [
  {
    name: 'open_board', title: '任务看板', icons: await icon(),
    description: '打开任务看板，查看和管理各个项目的任务。',
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: BOARD }, 'openai/ui': { entrypoints: [{ type: 'global' }] } }
  },
  {
    name: 'create_task', title: '新建任务',
    description: '在任务看板里新建一项任务。支持按条目批量逐项建单；建单时不查库、不搜代码、不预设结论，标题写对象和目标，描述用一句话写清交付物和必要约束；只有用户明确要求立即执行时才把 run 设为 true',
    inputSchema: {
      type: 'object', required: ['title'],
      properties: {
        title: { type: 'string', description: '简短任务标题，写明对象和要做的事，不预设结论' },
        description: { type: 'string', description: '一句话写清范围、交付物和必要约束，不提前写分析或方案' },
        project: { type: 'string', description: '项目名称或目录。用户没有说明时传当前工作目录' },
        acceptance: { type: 'array', items: { type: 'string' }, description: '用户明确给出的验收标准，未提及则不填' },
        priority: { type: 'string', enum: ['urgent', 'high', 'normal', 'low'], description: '任务优先级，不填则使用默认设置' },
        model: { type: 'string', description: '指定执行模型，不填则使用默认设置' },
        effort: { type: 'string', description: '指定推理强度，不填则使用默认设置' },
        access: { type: 'string', enum: ['ask', 'auto', 'full'], description: '执行权限；未明确要求受限时不要传此字段，默认沿用看板默认设置（默认完全访问）' },
        start: { type: 'string', description: '开始日期，格式 2026-01-31' },
        due: { type: 'string', description: '截止日期，格式 2026-01-31' },
        worktree: { type: 'boolean', description: '是否在独立的 Git 工作树里执行' },
        run: { type: 'boolean', description: '创建后立即交给 Codex 执行' },
        threadId: { type: 'string', description: '已有 Codex 会话编号（支持纯 ID 或 codex://threads/*）；传入后直接绑定追踪该会话，不发送新消息、不打断原会话执行' }
      }
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }
  },
  {
    name: 'list_tasks', title: '查看任务',
    description: '列出任务看板里的任务和状态。',
    inputSchema: { type: 'object', properties: { status: { type: 'string', enum: ['todo', 'running', 'pending', 'done'], description: '只看某种状态：未开始、进行中、待处理、已完成' } } },
    annotations: { readOnlyHint: true, openWorldHint: false }
  },
  { name: 'board_read', title: '读取看板', description: '供看板界面读取数据。', inputSchema: call('读取的内容'), annotations: { readOnlyHint: true, openWorldHint: false }, _meta: appOnly },
  { name: 'board_call', title: '操作看板', description: '供看板界面执行用户的操作。', inputSchema: call('执行的操作'), annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false }, _meta: appOnly }
]

const text = (s: string) => [{ type: 'text', text: s }]
async function run(name: string, args: Record<string, any>) {
  if (name === 'open_board') return { content: text('任务看板已打开。') }
  if (name === 'board_read' || name === 'board_call') {
    const method = String(args.method ?? '')
    try {
      if (name === 'board_read' && !READS.has(method)) throw new Error('不支持的读取 ' + method)
      return { content: [], structuredContent: { value: await wire.call(method, args.params) } }
    } catch (e) {
      const { message, code } = e as Error & { code?: string }
      return { content: text(message), structuredContent: { error: { message, code } } }
    }
  }
  const method = { create_task: 'tool.create', list_tasks: 'tool.list' }[name]
  if (!method) throw Object.assign(new Error('没有这个工具 ' + name), { rpc: -32602 })
  try {
    const r = await wire.call(method, args)
    return { content: text(JSON.stringify(r)), structuredContent: r }
  } catch (e) {
    return { isError: true, content: text((e as Error).message) }
  }
}

const handlers: Record<string, (p: any) => unknown> = {
  initialize: async (p) => ({
    protocolVersion: VERSIONS.includes(p?.protocolVersion) ? p.protocolVersion : VERSIONS[0],
    capabilities: { tools: {}, resources: {} },
    serverInfo: { name: 'codex-tasks', title: '任务看板', version: APP_VERSION, icons: await icon() }
  }),
  ping: () => ({}),
  'tools/list': async () => ({ tools: await tools() }),
  'tools/call': (p) => run(p.name, p.arguments ?? {}),
  'resources/list': () => ({ resources: [{ uri: BOARD, name: '任务看板', mimeType: 'text/html;profile=mcp-app' }] }),
  'resources/templates/list': () => ({ resourceTemplates: [] }),
  'resources/read': async (p) => {
    if (p.uri !== BOARD) throw Object.assign(new Error('没有这个资源'), { rpc: -32002 })
    return {
      contents: [{
        uri: BOARD, mimeType: 'text/html;profile=mcp-app', text: await readFile(path.join(dist, 'board.html'), 'utf8'),
        _meta: { ui: { prefersBorder: false }, 'openai/ui': { availableDisplayModes: ['fullscreen'], preferredDisplayMode: 'fullscreen' } }
      }]
    }
  }
}
const send = (o: unknown) => void process.stdout.write(JSON.stringify(o) + '\n')
lines(process.stdin, async (m) => {
  if (m.id === undefined || !m.method) return
  const fn = Object.hasOwn(handlers, m.method) ? handlers[m.method] : undefined
  if (!fn) return send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } })
  try {
    send({ jsonrpc: '2.0', id: m.id, result: await fn(m.params) })
  } catch (e) {
    send({ jsonrpc: '2.0', id: m.id, error: { code: (e as { rpc?: number }).rpc ?? -32603, message: (e as Error).message } })
  }
})
process.stdin.on('end', () => {
  wire.close()
  process.exit(0)
})
process.stdout.on('error', () => process.exit(0))
