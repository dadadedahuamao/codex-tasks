import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ago, clock, findProjects, range, recentProjects, spark } from '../src/shared/util.ts'
import type { Msg, Run } from '../src/shared/types.ts'
import { addActivity, addMsg, askText, bare, describe, explain, toMessages, toRequest } from '../src/service/items.ts'
import { asksQuestion, splitMark } from '../src/service/text.ts'

test('去掉命令外面的解释器', () => {
  assert.equal(bare('"C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'npm test\''), 'npm test')
  assert.equal(bare("powershell.exe -NoProfile -Command \"a 'b'\""), "a 'b'")
  assert.equal(bare('/bin/zsh -lc \'echo "a b"\''), 'echo "a b"')
  assert.equal(bare(`powershell.exe -Command "if (1 "'!'"== 3) x"`), 'if (1 !== 3) x')
  assert.equal(bare('git status'), 'git status')
  assert.equal(bare("bash -lc 'a' b"), "'a' b")
})

test('操作翻译与合并', () => {
  const read = (...names: string[]) => ({ type: 'commandExecution', command: 'cat', commandActions: names.map((n) => ({ type: 'read', path: '/w/' + n, name: n })) })
  assert.equal(describe(read('a.ts'), '/w')!.now, '读取 a.ts')
  assert.equal(describe({ type: 'commandExecution', command: 'npm  test', commandActions: [{ type: 'unknown' }] }, '')!.now, '运行 npm test')
  assert.equal(describe({ type: 'commandExecution', command: 'rg x', commandActions: [{ type: 'search', query: 'x', path: 'src' }] }, '')!.now, '搜索 x')
  assert.equal(describe({ type: 'fileChange', changes: [{ path: 'C:\\w\\a.ts' }, { path: 'C:\\w\\b.ts' }] }, 'c:\\w')!.now, '修改 a.ts 等 2 个文件')
  assert.equal(describe({ type: 'mcpToolCall', server: 'db', tool: 'query' }, '')!.now, '使用 db query')
  assert.equal(describe({ type: 'agentMessage', text: 'x' }, ''), undefined)
  const run = { calls: [], feed: [] } as unknown as Run
  for (const f of ['a.ts', 'b.ts', 'a.ts']) addActivity(run, describe(read(f), '/w')!, 6e4)
  assert.deepEqual([run.feed.length, run.feed[0]!.text, run.calls[0]![1]], [1, '读取 2 个文件', 3])
})

test('对话整理', () => {
  const user = (text: string) => ({ type: 'userMessage', content: [{ type: 'text', text }] })
  const cmd = { type: 'commandExecution', command: 'npm test', commandActions: [] }
  const list = toMessages([
    { items: [user('任务说明'), cmd, cmd, { type: 'reasoning' }, { type: 'agentMessage', text: '好了\n\n任务已完成' }] },
    { items: [user('继续')], status: 'failed', error: { message: 'x' } }
  ])
  assert.deepEqual(list.map((m) => [m.role, m.text]), [['tool', '运行 2 条命令'], ['agent', '好了'], ['user', '继续'], ['error', 'x']])
  const many: Msg[] = []
  for (let i = 0; i < 99; i++) addMsg(many, { type: 'agentMessage', text: 'y'.repeat(900) })
  assert.ok(many.length <= 34)
})

test('请求翻译成界面内容和答复', () => {
  const ask = (m: string, p: object) => toRequest(m, p, 'r', 'C:\\w')!
  const net = ask('item/commandExecution/requestApproval', { networkApprovalContext: { host: 'npmjs.org' }, command: null })
  assert.deepEqual([net.request.kind, askText(net.request)], ['access', '想要访问 npmjs.org'])
  const perm = ask('item/permissions/requestApproval', { permissions: { network: { enabled: true }, fileSystem: { read: null, write: ['C:\\w\\a', 'D:\\x'] } } })
  assert.equal(perm.request.what, '访问网络；读写 a、D:/x')
  assert.deepEqual(perm.decide!('deny'), { scope: 'turn', permissions: {} })
  assert.equal((perm.decide!('session') as any).scope, 'session')
  const form = ask('mcpServer/elicitation/request', { mode: 'form', serverName: 'db', message: '选一个', requestedSchema: { type: 'object', properties: { env: { type: 'string', enum: ['dev', 'prod'] }, n: { type: 'integer' }, ok: { type: 'boolean' } } } })
  assert.deepEqual(form.answer!({ env: 'prod', n: '3', ok: '是' }), { action: 'accept', _meta: null, content: { env: 'prod', n: 3, ok: true } })
  const plain = ask('mcpServer/elicitation/request', { mode: 'form', message: '允许吗', requestedSchema: { type: 'object', properties: {} } })
  assert.deepEqual([plain.request.kind, (plain.decide!('deny') as any).action], ['other', 'decline'])
  assert.equal(toRequest('account/unknown', {}, 'r', ''), undefined)
})

test('错误说明', () => {
  assert.match(explain({ message: 'x', codexErrorInfo: { httpConnectionFailed: { httpStatusCode: null } } }), /^连接不上服务.*\nx$/)
  assert.match(explain({ message: '{"detail":"The model is not supported"}' }), /换一个模型.*\nThe model is not supported$/)
})

test('判断是否在等答复、是否报告完成', () => {
  assert.ok(asksQuestion('继续吗？') && asksQuestion('请确认效果，拍板后我开始开发。') && !asksQuestion('好了。') && !asksQuestion('已修复 `a?.b`。'))
  assert.deepEqual(splitMark('改好了。\n\n**任务已完成**'), { text: '改好了。', done: true })
  assert.equal(splitMark('任务已完成\n还有三件事\n一\n二\n三').done, false)
})

test('日期、用时和项目查找', () => {
  assert.equal(range('2026-01-13', '2026-01-16'), '1 月 13 日至 16 日')
  assert.equal(clock(3723e3), '1:02:03')
  const n = new Date(2026, 0, 14, 10).getTime()
  assert.equal(ago(n - 3e5, n), '5 分钟前')
  assert.equal(spark([[Math.floor(n / 6e4), 4]], n).at(-1), 4)
  assert.deepEqual(findProjects([{ name: '后台', dir: 'shop' }, { name: 'Shop' }], 'shop').map((p) => p.name), ['Shop', '后台'])
  assert.deepEqual(recentProjects([{ projectId: 'a', createdAt: 1 }, { projectId: 'b', createdAt: 2 }, { projectId: 'a', createdAt: 3 }]), ['a', 'b'])
})
