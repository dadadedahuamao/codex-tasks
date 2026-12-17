import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { Feed, makeApi } from '../src/service/api.ts'
import { setup, until } from './helpers.ts'

test('桌面客户端在线时任务交由客户端无锁接管执行并同步动态与完成状态', async () => {
  const woken: string[] = []
  let deskConn: any
  const { s, go, sent, world, Conn } = await setup({
    desktopOnline: async () => true,
    wake: async (threadId) => {
      woken.push(threadId)
      deskConn ??= new Conn(world)
      await deskConn.call('thread/resume', { threadId })
    }
  })

  const t = await go('第二页重复', { model: 'm-deep', effort: 'high', access: 'full' })
  assert.equal(t.status, 'running')
  assert.equal(t.run!.outside, true)
  assert.equal(s.hasOutsideRunning, true)
  assert.deepEqual(woken, [t.run!.thread!])
  // 写锁归属于模拟桌面客户端，而非看板后台连接
  assert.equal(world.owner.get(t.run!.thread), deskConn)
  assert.equal(s.running, 0)

  // 确认持久化写入了模型、推理强度、完全访问沙盒及禁用看板插件配置
  const saved = sent('thread/settings/update')[0]
  assert.equal(saved.model, 'm-deep')
  assert.equal(saved.effort, 'high')
  assert.equal(saved.approvalPolicy, 'never')
  assert.deepEqual(saved.sandboxPolicy, { type: 'dangerFullAccess' })
  assert.deepEqual(saved.disabledPluginIds, ['codex-tasks@codex-tasks'])

  writeFileSync(path.join(world.root, 'src/a.ts'), 'a\nb\n')
  await until(async () => {
    await s.look()
    return t.status === 'pending'
  })
  assert.equal(t.reason, 'review')
  assert.equal(s.hasOutsideRunning, false)
  assert.match(t.run!.ask!, /已经改好/)
  assert.ok(t.run!.feed.some((f) => f.text === '修改文件' || f.text === '读取文件'))
  await until(() => t.run!.files.length)
  assert.deepEqual(t.run!.files, [{ path: 'src/a.ts', add: 1, del: 0 }])
  await s.dispose()
})

test('桌面客户端未接管队列时自动撤回并无缝回退本地连接，冷却期内不重复等待', async () => {
  const woken: string[] = []
  const { s, go, sent, world } = await setup({
    desktopOnline: async () => true,
    wake: async (threadId) => {
      // 模拟客户端无响应，不消费队列
      woken.push(threadId)
    }
  })

  const t1 = await go('第一项任务', { model: 'm-fast', effort: 'low', access: 'auto' })
  assert.equal(woken.length, 1)
  assert.equal(sent('thread/queue/delete').length, 1)
  assert.equal(t1.status, 'running')
  assert.equal(t1.run!.outside, undefined)
  await until(() => t1.status === 'pending')
  assert.equal(t1.reason, 'review')
  assert.equal(world.owner.size, 0)

  // 冷却期内第二次执行直接走本地连接，不再发 wake
  const t2 = await go('第二项任务')
  assert.equal(woken.length, 1)
  await until(() => t2.status === 'pending')
  assert.equal(t2.reason, 'review')

  // 收到桌面端在线心跳后解除冷却，可重新尝试客户端接管
  s.noteDesktopOnline()
  const t3 = await go('第三项任务')
  assert.equal(woken.length, 2)
  await until(() => t3.status === 'pending')
  assert.equal(t3.reason, 'review')
  await s.dispose()
})

test('桌面客户端在线时回复与提示词建单均由客户端无锁接管并支持立即打开建单会话', async () => {
  const woken: string[] = []
  let deskConn: any
  const { s, go, input, sent, links, world, Conn } = await setup({
    desktopOnline: async () => true,
    wake: async (threadId) => {
      woken.push(threadId)
      deskConn ??= new Conn(world)
      await deskConn.call('thread/resume', { threadId })
    }
  })
  const api = makeApi(s, new Feed())

  // 1. 已结束任务在看板中继续回复，也交由客户端无锁接管
  const t = await go('初始任务')
  await until(async () => (await s.look(), t.status === 'pending'))
  await s.reply(t.id, '再改一处')
  assert.equal(t.status, 'running')
  assert.equal(t.run!.outside, true)
  await until(async () => (await s.look(), t.status === 'pending'))
  assert.equal(t.reason, 'review')
  assert.deepEqual(t.run!.messages!.filter((m) => m.role === 'user').map((m) => m.text), ['再改一处'])

  // 2. 提示词建单会话保留看板插件（disabledPluginIds 为空），客户端接管后立刻返回 opened=true 并打开链接
  const { projectId, workspaceId } = input()
  const res = (await api('prompt.start', {
    projectId,
    workspaceId,
    images: [],
    status: '执行中',
    request: '按需求建单'
  })) as { thread: string; opened: boolean; url?: string }
  assert.equal(res.opened, true)
  assert.equal(res.url, 'codex://threads/' + res.thread)
  assert.deepEqual(links, ['codex://threads/' + res.thread])
  const promptSettings = sent('thread/settings/update').at(-1)
  assert.deepEqual(promptSettings.disabledPluginIds, [])
  assert.equal(world.owner.get(res.thread), deskConn)
  assert.equal(s.running, 0)
  await s.dispose()
})
