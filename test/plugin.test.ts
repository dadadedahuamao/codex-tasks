// 用构建产物跑通插件入口、后台和测试用的 Codex。先执行 npm run build
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { repo, temp, until, wait } from './helpers.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const plugin = path.join(root, 'plugins/codex-tasks')
const open: { close(): void }[] = []
after(() => open.forEach((o) => o.close()))

function client(env: Record<string, string>) {
  const p = spawn(process.execPath, ['./dist/server.mjs'], { cwd: plugin, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'inherit'] })
  const waits = new Map<number, (m: any) => void>()
  let buf = ''
  let id = 0
  p.stdout.setEncoding('utf8').on('data', (d: string) => {
    const l = (buf += d).split('\n')
    buf = l.pop()!
    for (const x of l) {
      const m = JSON.parse(x)
      waits.get(m.id)?.(m)
    }
  })
  const rpc = (method: string, params?: unknown) =>
    new Promise<any>((ok) => {
      waits.set(++id, ok)
      p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  const tool = async (name: string, args: unknown = {}) => (await rpc('tools/call', { name, arguments: args })).result
  const c = { rpc, tool, close: () => void p.stdin.end() }
  open.push(c)
  return c
}

test('插件入口、后台和执行', { skip: !existsSync(path.join(plugin, 'dist/server.mjs')) && '还没有构建' }, async () => {
  const home = temp()
  const env = { CODEX_TASKS_HOME: home, CODEX_TASKS_CODEX: path.join(root, 'test/codex.mjs'), FAKE_ROOT: repo(), FAKE_STATE: path.join(home, 'threads.json') }
  const a = client(env)
  const init = (await a.rpc('initialize', { protocolVersion: '2025-06-18' })).result
  assert.equal(init.protocolVersion, '2025-06-18')
  const { tools } = (await a.rpc('tools/list')).result
  const board = tools.find((t: any) => t.name === 'open_board')
  assert.deepEqual(board._meta['openai/ui'].entrypoints, [{ type: 'global' }])
  const page = (await a.rpc('resources/read', { uri: board._meta.ui.resourceUri })).result.contents[0]
  assert.equal(page.mimeType, 'text/html;profile=mcp-app')
  assert.ok(!/<script[^>]+src=|<link/.test(page.text), '页面不依赖外部文件')
  assert.equal((await a.rpc('nope')).error.code, -32601)

  // 两个入口同时启动时共用一个后台
  const b = client(env)
  const read = async (c: typeof a, method: string, params = {}) => (await c.tool('board_read', { method, params })).structuredContent
  const [x, y] = await Promise.all([read(a, 'snapshot'), read(b, 'snapshot')])
  assert.equal(x.value.projects[0].name, '商城前端')
  assert.equal(y.value.projects.length, 1)
  assert.match((await read(a, 'task.delete', { id: 'x' })).error.message, /不支持的读取/)

  const made = await a.tool('create_task', { title: '修复分页', description: '需要授权', project: '商城', acceptance: ['不重复'], run: true })
  assert.ok(!made.isError, JSON.stringify(made))
  assert.deepEqual([made.structuredContent.code, made.structuredContent.status], ['T-001', '进行中'])
  const of = async () => (await read(b, 'snapshot')).value.tasks[0]
  let t: any
  await until(async () => (t = await of()).run?.request, 15e3)
  const changes = await read(b, 'events', { since: y.value.seq })
  assert.ok(changes.value.list.some((c: any) => c[0] === 'task'))
  assert.match((await a.tool('list_tasks', { status: 'pending' })).structuredContent.tasks[0].waiting_for, /pnpm add lru-cache/)

  // 关闭全部入口，后台继续执行，重新打开后能接着看到
  await b.tool('board_call', { method: 'task.decide', params: { id: t.id, request: t.run.request.id, decision: 'allow' } })
  a.close()
  b.close()
  await wait(1500)
  const c = client(env)
  await until(async () => (t = (await read(c, 'snapshot')).value.tasks[0]).status === 'pending', 15e3)
  assert.equal(t.reason, 'review')
  assert.match((await c.tool('create_task', { title: 'x', project: '没有的项目' })).content[0].text, /请指定项目/)
})
