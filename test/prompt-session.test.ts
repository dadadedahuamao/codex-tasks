import assert from 'node:assert/strict'
import test from 'node:test'
import { Feed, makeApi } from '../src/service/api.ts'
import { buildAppServerArgs, type ConnectOptions } from '../src/service/codex.ts'
import { Service } from '../src/service/service.ts'
import { Store } from '../src/service/store.ts'
import { memory, repo, setup, temp, until } from './helpers.ts'
// @ts-expect-error 测试用的脚本没有类型声明
import { connectTo, World } from './codex.mjs'

test('独立建单会话在选定项目按默认配置发送文字和多图，授权后结束且不产生额外任务', async () => {
  const { s, store, world, input, sent, links, posts } = await setup()
  const api = makeApi(s, new Feed())
  const { projectId, workspaceId } = input()
  const images = []
  for (const data of ['YWJj', 'ZGVm']) {
    images.push(await s.images.put({ key: data, i: 0, n: 1, type: 'image/png', data: 'data:image/webp;base64,AAAA\n' + data }))
  }
  s.saveSettings({ taskDefaults: { model: 'm-deep', effort: 'high', access: 'auto' } })
  const res = await api('prompt.start', { projectId, workspaceId, images, status: '待执行', request: '需要授权\n核对两张图' }) as { thread: string }
  assert.ok(res.thread)
  assert.equal(store.tasks.size, 0)
  assert.equal(sent('turn/start').length, 1)
  const first = sent('turn/start')[0]
  const parts = first.input
  assert.match(parts[0].text, /create_task/)
  assert.match(parts[0].text, /待执行.*run=false.*2 张图片/)
  assert.match(parts[0].text, /需要授权\n核对两张图/)
  assert.ok(parts[0].text.includes(world.root.replaceAll('\\', '/')))
  const start = sent('thread/start')[0]
  assert.deepEqual([start.cwd, start.projectId, start.model, start.approvalsReviewer, first.effort], [world.root, projectId, 'm-deep', 'auto_review', 'high'])
  assert.deepEqual(parts.slice(1), images.map((id) => ({ type: 'localImage', path: s.images.file(id!) })))
  // 会话仍在执行并持有写锁期间，不提前打开桌面端会话，避免出现「已在另一个应用中打开」
  assert.deepEqual(links, [])
  await until(() => posts.some(([k, v]) => k === 'promptRequests' && v.length))
  const { promptRequests } = await api('snapshot', {}) as any
  assert.equal(promptRequests.length, 1)
  const pending = promptRequests[0]
  await api('task.decide', { id: pending.id, request: pending.run.request.id, decision: 'allow' })
  await until(() => !s.running && links.length)
  assert.deepEqual(links, ['codex://threads/' + res.thread])
  assert.deepEqual((await api('snapshot', {}) as any).promptRequests, [])
  assert.equal(store.tasks.size, 0)
  assert.ok(!posts.some(([k]) => k === 'task'))

  await s.dispose()
})

test('仅上传图片时自动补充建单指令并接收新会话编号', async () => {
  const { s, store, input, sent, links } = await setup()
  const { projectId, workspaceId } = input()
  const image = await s.images.put({ key: 'only', i: 0, n: 1, type: 'image/png', data: 'data:image/webp;base64,AAAA\nYWJj' })
  const api = makeApi(s, new Feed())
  const result = await api('prompt.start', { projectId, workspaceId, request: ' ', status: '执行中', images: [image] }) as { thread: string }
  assert.ok(result.thread)
  const parts = sent('turn/start')[0].input
  assert.equal(parts.length, 2)
  assert.match(parts[0].text, /run=true.*1 张图片[\s\S]*请根据图片内容建单/)
  await until(() => !s.running && links.length)
  assert.equal(store.tasks.size, 0)
  await s.dispose()
})

test('空需求、项目错配或失效图片不启动会话，发送失败不重发', async () => {
  const { s, input, store, sent, links, world } = await setup()
  const api = makeApi(s, new Feed())
  const { projectId, workspaceId } = input()
  const v = { projectId, workspaceId, request: '分析接口', status: '执行中', images: [] }
  const before = sent('thread/start').length
  await assert.rejects(api('prompt.start', { ...v, request: ' ' }), /需求/)
  await assert.rejects(api('prompt.start', { ...v, projectId: 'missing' }), /工作区/)
  await assert.rejects(api('prompt.start', { ...v, images: ['../bad.png'] }), /图片/)
  await assert.rejects(api('prompt.start', { ...v, images: ['missing-1.png'] }), /图片/)
  assert.equal(sent('thread/start').length, before)
  world.fail = { 'turn/start': 'boom' }
  await assert.rejects(api('prompt.start', v), /失败/)
  assert.equal(sent('turn/start').length, 1)
  assert.match(sent('turn/start')[0].input[0].text, /run=true/)
  assert.deepEqual(links, [])
  assert.equal(store.tasks.size, 0)
  assert.equal(s.running, 0)
  await s.dispose()
})

test('未配置默认设置时提示词建单与工具建单默认完全访问，且完全访问下权限请求自动放行', async () => {
  const { s, store, world, input, sent, posts } = await setup()
  const api = makeApi(s, new Feed())
  const { projectId, workspaceId } = input()

  // 未配置 taskDefaults 时，tool.create 默认采用 full 权限
  await api('tool.create', { title: '默认放行任务', project: world.root, run: false })
  const created = [...store.tasks.values()].find((t) => t.title === '默认放行任务')!
  assert.equal(created.access, 'full')

  // 未配置 taskDefaults 时，prompt.start 默认使用 danger-full-access / never，且遇到权限请求自动放行不挂起
  const res = await api('prompt.start', { projectId, workspaceId, images: [], status: '执行中', request: '需要授权\n批量建单' }) as { thread: string }
  assert.ok(res.thread)
  const start = sent('thread/start').at(-1)
  assert.deepEqual([start.sandbox, start.approvalPolicy], ['danger-full-access', 'never'])
  await until(() => !s.running)
  assert.deepEqual((await api('snapshot', {}) as any).promptRequests, [])
  assert.ok(!posts.some(([k, v]) => k === 'promptRequests' && v.length > 0))

  await s.dispose()
})

test('提示词建单会话保留看板插件且仅在释放连接后打开，缓存命中时不重复全量刷新', async () => {
  assert.deepEqual(buildAppServerArgs(), ['app-server', '-c', 'plugins.codex-tasks@codex-tasks.enabled=false'])
  assert.deepEqual(buildAppServerArgs({ allowPlugin: true }), ['app-server'])

  const world = new World(repo())
  const store = new Store(memory())
  const connectCalls: (ConnectOptions | undefined)[] = []
  const order: string[] = []
  const rawConnect = connectTo(world)
  const s = new Service({
    store,
    dir: temp(),
    pace: 0.02,
    post: () => {},
    launch: async (url) => {
      order.push('launch:' + url)
    },
    connect: async (cwd, options) => {
      connectCalls.push(options)
      const link = await rawConnect(cwd)
      const origClose = link.close.bind(link)
      link.close = async () => {
        await origClose()
        if (options?.allowPlugin) order.push('closed')
      }
      return link
    }
  })
  await s.init()
  await s.refresh()
  const api = makeApi(s, new Feed())
  const projectListBefore = world.log.filter((x: any[]) => x[0] === 'project/list').length

  const res = await api('prompt.start', {
    projectId: 'p1',
    workspaceId: world.root,
    images: [],
    status: '待执行',
    request: '创建一个任务'
  }) as { thread: string; opened: boolean }
  assert.equal(res.opened, false)
  assert.deepEqual(connectCalls.at(-1), { allowPlugin: true })
  assert.equal(world.log.filter((x: any[]) => x[0] === 'project/list').length, projectListBefore)

  await until(() => order.some((x) => x.startsWith('launch:')))
  assert.deepEqual(order, ['closed', 'launch:codex://threads/' + res.thread])

  // 缓存命中时 tool.create 也不重复拉取全部项目
  await api('tool.create', { title: '秒级建单', project: world.root, run: false })
  assert.equal(world.log.filter((x: any[]) => x[0] === 'project/list').length, projectListBefore)

  // 默认配置使用高推理强度时，建单会话优先采用低推理强度提速，实际建出的任务仍沿用默认高强度
  s.saveSettings({ taskDefaults: { model: 'm-fast', effort: 'high', access: 'full' } })
  const fastRes = await api('prompt.start', {
    projectId: 'p1',
    workspaceId: world.root,
    images: [],
    status: '待执行',
    request: '快速拆单'
  }) as { thread: string }
  assert.ok(fastRes.thread)
  const promptTurn = world.log.filter((x: any[]) => x[0] === 'turn/start').at(-1)[1]
  assert.equal(promptTurn.model, 'm-fast')
  assert.equal(promptTurn.effort, 'low')
  await until(() => !s.running)

  await api('tool.create', { title: '沿用高推理任务', project: world.root, run: false })
  const highTask = [...store.tasks.values()].find((t) => t.title === '沿用高推理任务')!
  assert.equal(highTask.model, 'm-fast')
  assert.equal(highTask.effort, 'high')

  await s.dispose()
})
