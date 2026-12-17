import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { DAY } from '../src/shared/util.ts'
import { git, memory, setup, until, wait } from './helpers.ts'

test('读取项目、目录和模型', async () => {
  const { s, world } = await setup()
  assert.deepEqual(s.projects.map((p) => [p.name, p.git]), [['商城前端', true]])
  assert.deepEqual(s.workspaces.map((w) => [w.branch, w.path]), [['main', world.root]])
  assert.equal(s.codex.model, 'm-fast')
  assert.deepEqual(s.codex.models[0]!.efforts, ['low', 'high'])
})

test('没有登录时说明原因，不能执行', async () => {
  const a = await setup()
  a.world.account = null
  await a.s.refresh(true)
  await until(() => !a.s.codex.ready)
  const r = await a.s.save(a.input({ run: true }))
  assert.match(r.error!, /登录/)
  assert.equal(r.task.status, 'todo')
})

test('执行到完成：说明、权限、动态、对话和文件变更', async () => {
  const { s, go, sent, world } = await setup()
  const t = await go('第二页重复', { model: 'm-deep', effort: 'high', access: 'auto', accept: [{ text: '不重复', done: false }] })
  assert.equal(t.status, 'running')
  writeFileSync(path.join(world.root, 'src/a.ts'), 'a\nb\n')
  await until(() => t.status === 'pending')
  assert.equal(t.reason, 'review')
  assert.equal(t.run!.ask, '已经改好，测试通过。')
  const start = sent('thread/start')[0]
  assert.deepEqual([start.cwd, start.model, start.sandbox, start.approvalPolicy, start.approvalsReviewer, start.projectId], [world.root, 'm-deep', 'workspace-write', 'on-request', 'auto_review', 'p1'])
  const turn = sent('turn/start')[0]
  assert.equal(turn.effort, 'high')
  assert.match(turn.input[0].text, /修复分页[\s\S]*第二页重复[\s\S]*1\. 不重复[\s\S]*「任务已完成」/)
  assert.equal(sent('thread/name/set')[0].name, 'CDX-001 修复分页')
  assert.deepEqual(t.run!.feed.map((f) => f.text), ['本轮执行结束', '修改文件', '读取文件', '启动 Codex'])
  assert.equal(t.run!.feed[1]!.detail, 'src/a.ts')
  assert.deepEqual(t.run!.messages!.map((m) => m.role), ['tool', 'tool', 'agent'])
  await until(() => t.run!.files.length)
  assert.deepEqual(t.run!.files, [{ path: 'src/a.ts', add: 1, del: 0 }])
  assert.equal(world.owner.size, 0, '结束后释放会话')
  assert.equal(s.running, 0)
})

test('停下来的几种含义', async () => {
  const { go } = await setup()
  for (const [desc, reason, ask] of [
    ['还要确认', 'question', /是否按这个方案继续/], ['只做一半', 'paused', /第一步/], ['立刻失败', 'failed', /换一个模型/], ['额度用完', 'failed', /额度已经用完/]
  ] as const) {
    const t = await go(desc)
    await until(() => t.status === 'pending')
    assert.equal(t.reason, reason, desc)
    assert.match(t.run!.ask!, ask)
  }
})

test('授权：展示命令，允许后继续，重复答复会被拒绝', async () => {
  const { s, go, world } = await setup()
  const t = await go('需要授权')
  await until(() => t.run!.request)
  const q = t.run!.request!
  assert.deepEqual([t.status, t.reason, q.kind, q.what, q.session, q.why], ['pending', 'permission', 'command', 'pnpm add lru-cache', true, '需要联网安装依赖'])
  assert.throws(() => s.decide(t.id, 'other', 'allow'), /已经处理/)
  await assert.rejects(s.reply(t.id, 'x'), /请先处理/)
  s.decide(t.id, q.id, 'session')
  assert.equal(t.status, 'running')
  assert.throws(() => s.decide(t.id, q.id, 'allow'), /已经处理/)
  await until(() => t.reason === 'review')
  assert.equal(world.threads.get(t.run!.thread).turns[0].decision, 'acceptForSession')
})

test('拒绝授权：不支持单独拒绝时结束这一轮', async () => {
  const { s, go } = await setup()
  const t = await go('需要授权')
  await until(() => t.run!.request)
  s.decide(t.id, t.run!.request!.id, 'deny')
  await until(() => t.reason === 'stopped')
})

test('回答 Codex 的提问', async () => {
  const { s, go, world } = await setup()
  const t = await go('需要回答')
  await until(() => t.run!.request)
  assert.equal(t.reason, 'question')
  assert.deepEqual(t.run!.request!.questions![0]!.options, [{ name: 'PostgreSQL', note: undefined }, { name: 'MySQL', note: '已有实例' }])
  s.answer(t.id, t.run!.request!.id, { db: 'MySQL' })
  await until(() => t.reason === 'review')
  assert.deepEqual(world.threads.get(t.run!.thread).turns[0].answers, { db: { answers: ['MySQL'] } })
})

test('执行中补充要求、停止、继续，没有送达的要求会补发', async () => {
  const { s, go, sent, world } = await setup()
  const t = await go('慢慢做')
  await until(() => /step/.test(t.run!.now))
  await s.reply(t.id, '改用新接口')
  assert.equal(t.status, 'running')
  assert.equal(sent('turn/steer')[0].expectedTurnId, t.run!.turn)
  await s.stop(t.id)
  assert.deepEqual([t.status, t.reason, s.running], ['pending', 'stopped', 0])
  assert.equal(world.owner.size, 0)
  await s.reply(t.id, '继续')
  assert.equal(t.status, 'running')
  assert.equal(sent('turn/start')[1].input[0].text, '改用新接口\n\n继续')
  await until(() => t.reason === 'review')
  assert.deepEqual(t.run!.messages!.filter((m) => m.role === 'user').map((m) => m.text), ['改用新接口', '继续'])
})

test('已完成的任务可以接着补充要求', async () => {
  const { s, go } = await setup()
  const t = await go('x')
  await until(() => t.status === 'pending')
  s.accept(t.id)
  assert.equal(t.status, 'done')
  await s.reply(t.id, '再改一处')
  assert.deepEqual([t.status, t.doneAt], ['running', undefined])
  await until(() => t.reason === 'review')
})

test('会话在 Codex 里打开时，回复放进它的队列', async () => {
  const { s, go, world, Conn } = await setup()
  const t = await go('x')
  await until(() => t.status === 'pending')
  const desk = new Conn(world)
  await desk.call('thread/resume', { threadId: t.run!.thread })
  await s.reply(t.id, '再改一处')
  assert.deepEqual([t.status, t.run!.outside], ['running', true])
  await until(async () => (await s.look(), t.status === 'pending'))
  await until(() => t.reason === 'review')
  assert.deepEqual(t.run!.messages!.filter((m) => m.role === 'user').map((m) => m.text), ['再改一处'])
})

test('排队的回复一直没有处理时提醒用户', async () => {
  const { s, go, world, clock, Conn } = await setup()
  const t = await go('x')
  await until(() => t.status === 'pending')
  await new Conn(world).call('thread/resume', { threadId: t.run!.thread })
  world.deaf = true
  await s.reply(t.id, '再改一处')
  await s.look()
  assert.equal(t.status, 'running')
  clock.t += 61e3
  await s.look()
  assert.deepEqual([t.status, t.reason], ['pending', 'paused'])
})

test('发现在 Codex 会话里继续的工作', async () => {
  const { s, go, world, Conn } = await setup()
  const t = await go('x')
  await until(() => t.status === 'pending')
  s.accept(t.id)
  await s.look()
  assert.equal(t.status, 'done')
  const desk = new Conn(world)
  await desk.call('turn/start', { threadId: t.run!.thread, input: [{ type: 'text', text: '慢慢做' }] })
  await wait(30)
  await s.look()
  assert.deepEqual([t.status, t.run!.outside], ['running', true])
  await assert.rejects(s.stop(t.id), /Codex 的会话里/)
  desk.play(world.threads.get(t.run!.thread), [{ type: 'text', text: '还要确认' }])
  await until(() => world.threads.get(t.run!.thread).turns.at(-1).completedAt)
  await s.look()
  await until(() => t.status === 'pending')
  assert.equal(t.reason, 'question')
})

test('Codex 意外退出', async () => {
  const { go, world } = await setup()
  const t = await go('慢慢做')
  const conn = world.owner.get(t.run!.thread)
  conn.end()
  conn.crash('Codex 意外退出')
  assert.deepEqual([t.status, t.reason], ['pending', 'lost'])
})

test('后台重启后核对中断的任务', async () => {
  const a = await setup()
  const t = await a.go('慢慢做')
  await until(() => /step/.test(t.run!.now))
  await a.s.dispose()
  const b = await setup({ kv: memory(a.kv.data), world: a.world, dir: a.dir })
  await until(() => b.task(t.id).status === 'pending')
  assert.equal(b.task(t.id).reason, 'lost')
  await b.s.reply(t.id, '继续')
  await until(() => b.task(t.id).reason === 'review')
})

test('接管意外退出的后台时自动接着执行', async () => {
  const a = await setup()
  const t = await a.go('慢慢做')
  await until(() => /step/.test(t.run!.now))
  await a.s.dispose()
  const b = await setup({ kv: memory(a.kv.data), world: a.world, dir: a.dir, resume: true })
  await until(() => b.task(t.id).reason === 'review')
  assert.ok(b.task(t.id).run!.feed.some((f) => f.text === '自动接着执行'))
  assert.equal(b.sent('turn/start').length, 2)
})

test('启动失败时留在未开始，并收回刚建的工作树', async () => {
  const { s, input, world, dir } = await setup()
  world.fail = { 'turn/start': 'boom' }
  const r = await s.save(input({ run: true, worktree: true }))
  assert.match(r.error!, /启动失败[\s\S]*boom/)
  assert.deepEqual([r.task.status, r.task.run], ['todo', undefined])
  assert.ok(!existsSync(path.join(dir, 'worktrees', path.basename(world.root), 'cdx-001')))
  assert.equal(s.running, 0)
})

test('在新工作树里执行，有改动时不删除', async () => {
  const { s, go, world } = await setup()
  const t = await go('x', { worktree: true })
  const dir = t.run!.worktree!
  assert.equal(t.run!.branch, 'codex/cdx-001')
  assert.ok(existsSync(path.join(dir, 'src/a.ts')))
  await until(() => t.status === 'pending')
  writeFileSync(path.join(dir, 'new.ts'), '1\n')
  await assert.rejects(s.tidy(t.id), /没提交的改动/)
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'y')
  await s.tidy(t.id)
  assert.ok(!existsSync(dir))
  assert.equal(t.run!.worktree, undefined)
  assert.match(git(world.root, 'branch'), /codex\/cdx-001/)
  await s.refresh()
  assert.equal(s.workspaces.length, 1)
})

test('定位文件不能超出项目', async () => {
  const { s, go, world } = await setup()
  const t = await go('x')
  assert.equal(path.resolve(await s.locate(t.id, 'src/a.ts')), path.resolve(world.root, 'src/a.ts'))
  await assert.rejects(s.locate(t.id, '../../x'), /不在项目里/)
  await assert.rejects(s.locate(t.id, 'none'), /不存在/)
})

test('打开会话', async () => {
  const { s, go, links } = await setup()
  const t = await go('x')
  assert.deepEqual(await s.open(t.id), { url: 'codex://threads/' + t.run!.thread })
  assert.equal(links.length, 0)
  await s.open(t.id, true)
  assert.equal(links.length, 1)
})

test('编辑、进行中任务直接删除并中止执行及撤销', async () => {
  const { s, go, input, posts, world, sent } = await setup()
  const t = await go('慢慢做')
  const threadId = t.run!.thread!
  const { task } = await s.save(input({ id: t.id, title: '新名称', workspaceId: 'other' }))
  assert.deepEqual([task.title, task.workspaceId], ['新名称', world.root], '执行过的任务不换目录')
  const delRes = await s.delete(t.id)
  assert.equal(world.owner.size, 0)
  assert.deepEqual(delRes.deletedIds, [t.id])
  assert.equal(delRes.deletedSessions, 1)
  assert.equal(delRes.retainedSessions, 0)
  assert.equal(delRes.sessionFailures.length, 0)
  assert.equal(sent('thread/delete').length, 1)
  assert.equal(sent('thread/delete')[0].threadId, threadId)
  assert.ok(!world.threads.has(threadId))
  assert.deepEqual(posts.at(-1), ['removed', { id: t.id }])
  const a = (await s.save(input())).task
  const { undo } = s.accept(a.id)
  assert.equal(s.undo(undo).task.status, 'todo')
  assert.throws(() => s.undo(undo), /超过/)
})

test('自动归档和恢复', async () => {
  const { s, input, clock, task } = await setup()
  const a = (await s.save(input())).task
  s.accept(a.id)
  clock.t += 8 * DAY
  s.sweep()
  assert.ok(task(a.id).archivedAt)
  s.restore(a.id)
  s.sweep()
  assert.ok(!task(a.id).archivedAt)
})

test('图片随说明一起发送，并按顺序编号', async () => {
  const { s, go, sent } = await setup()
  const put = (key: string) => s.images.put({ key, i: 0, n: 1, type: 'image/png', data: 'data:image/webp;base64,AA==\n' + Buffer.from('x').toString('base64') }) as Promise<string>
  const [a, b] = [await put('a'), await put('b')]
  await go('x', { images: [a, 'bad'], accept: [{ text: '', done: false, images: [b] }] })
  const { input } = sent('turn/start')[0]
  assert.match(input[0].text, /任务图片：图片 1\n[\s\S]*1\. 与图片一致（见图片 2）/)
  assert.deepEqual(input.slice(1).map((x: any) => [x.type, path.basename(x.path)]), [['localImage', a], ['localImage', b]])
})

test('同步归档会话默认开启，兼容旧配置，且联动 Codex 会话归档与取消归档', async () => {
  const kv = memory(new Map([['meta', { version: 1, nextNo: 1, settings: { autoArchiveDays: 7 } }]]))
  const { s, store, go, clock, sent, world } = await setup({ kv })
  assert.deepEqual(store.settings, { autoArchiveDays: 7, archiveChatWithTask: true })

  const t = await go('x')
  await until(() => t.status === 'pending')
  const threadId = t.run!.thread!
  s.accept(t.id)

  // 手动归档与撤销归档
  const { undo } = s.archive(t.id)
  await until(() => sent('thread/archive').length === 1)
  assert.equal(sent('thread/archive')[0].threadId, threadId)
  assert.equal(world.threads.get(threadId).archived, true)

  s.undo(undo)
  await until(() => sent('thread/unarchive').length === 1)
  assert.equal(sent('thread/unarchive')[0].threadId, threadId)
  assert.equal(world.threads.get(threadId).archived, false)

  // 到期自动归档与手动恢复
  clock.t += 8 * DAY
  s.sweep()
  await until(() => sent('thread/archive').length === 2)
  assert.equal(world.threads.get(threadId).archived, true)

  s.restore(t.id)
  await until(() => sent('thread/unarchive').length === 2)
  assert.equal(world.threads.get(threadId).archived, false)

  // 关闭开关后归档与恢复均不联动会话
  const saved = s.saveSettings({ archiveChatWithTask: false })
  assert.deepEqual(saved, { autoArchiveDays: 7, archiveChatWithTask: false })
  s.archive(t.id)
  s.restore(t.id)
  await wait(30)
  assert.equal(sent('thread/archive').length, 2)
  assert.equal(sent('thread/unarchive').length, 2)
  assert.equal(sent('thread/delete').length, 0)
  assert.ok(world.threads.has(threadId))
})

test('会话在别处打开时保留归档待办，后台重启后继续重试直到成功', async () => {
  const a = await setup()
  const t = await a.go('x')
  await until(() => t.status === 'pending')
  const thread = t.run!.thread!
  a.s.accept(t.id)
  // 模拟 Codex 桌面端正打开着这个会话
  const other = {}
  a.world.owner.set(thread, other)
  a.s.archive(t.id)
  await until(() => a.sent('thread/archive').length === 1)
  await wait()
  assert.equal(a.task(t.id).run!.archiving?.to, true)
  a.s.retryThreadArchives()
  await wait()
  assert.equal(a.sent('thread/archive').length, 1, '未到重试时间不重复执行')
  a.clock.t += 21e3
  a.s.retryThreadArchives()
  await until(() => a.sent('thread/archive').length === 2)
  await a.s.dispose()

  a.world.owner.delete(thread)
  const b = await setup({ kv: a.kv, dir: a.dir, world: a.world, now: a.clock.t })
  assert.equal(b.task(t.id).run!.archiving?.to, true, '待办随任务保存')
  b.s.retryThreadArchives()
  await until(() => a.world.threads.get(thread).archived)
  await until(() => !b.task(t.id).run!.archiving)
  const times = b.sent('thread/archive').length
  b.clock.t += DAY
  b.s.retryThreadArchives()
  await wait()
  assert.equal(b.sent('thread/archive').length, times, '成功后不再执行')
})

test('占用期间撤销归档以最后一次为准，重复处理视为完成，共用会话等最后一个任务归档', async () => {
  const { s, go, task, world, clock, sent } = await setup()
  const t = await go('x')
  await until(() => t.status === 'pending')
  const thread = t.run!.thread!
  s.accept(t.id)
  world.owner.set(thread, {})
  const { undo } = s.archive(t.id)
  await wait()
  s.undo(undo)
  await until(() => !task(t.id).run!.archiving)
  world.owner.delete(thread)
  clock.t += DAY
  s.retryThreadArchives()
  await wait()
  assert.ok(!world.threads.get(thread).archived, '已撤销的归档不得再执行')

  // 另一个任务共用同一会话
  const u = await go('y')
  await until(() => u.status === 'pending')
  u.run!.thread = thread
  s.accept(u.id)
  s.archive(t.id)
  await until(() => !task(t.id).run!.archiving)
  assert.ok(!world.threads.get(thread).archived)
  s.archive(u.id)
  await until(() => world.threads.get(thread).archived)

  // 一直失败超过七天后放弃
  const v = await go('z')
  await until(() => v.status === 'pending')
  s.accept(v.id)
  world.fail = { 'thread/archive': 'disk error' }
  s.archive(v.id)
  await wait()
  assert.ok(task(v.id).run!.archiving)
  clock.t += 8 * DAY
  const n = sent('thread/archive').length
  s.retryThreadArchives()
  await until(() => sent('thread/archive').length > n && !task(v.id).run!.archiving)
})

test('会话被占用时归档实时返回待归档视图，恢复直接抵消未执行待办，释放后支持强制抢占与保活判定', async () => {
  const { s, go, task, world, clock, sent } = await setup()
  const t = await go('x')
  await until(() => t.status === 'pending')
  const thread = t.run!.thread!
  s.accept(t.id)
  world.owner.set(thread, {})

  s.archive(t.id)
  const archivedView = await s.waitArchiveSync(t.id)
  assert.equal(archivedView.run?.archiving?.to, true, '界面视图应透出待归档状态')
  assert.equal(s.hasPendingSync, true)
  assert.equal(s.hasActiveSync(), true)

  // 会话仍被占用且尚未归档成功时点恢复，应直接抵消待办而不发起 thread/unarchive
  s.restore(t.id)
  const restoredView = await s.waitArchiveSync(t.id)
  assert.equal(restoredView.run?.archiving, undefined, '未执行的归档待办应直接抵消')
  assert.equal(sent('thread/unarchive').length, 0, '未归档成功时不应调用 thread/unarchive')
  assert.equal(s.hasPendingSync, false)

  // 再次归档并在未过冷却期时通过 force 立即抢占释放窗口
  s.archive(t.id)
  await s.waitArchiveSync(t.id)
  assert.equal(task(t.id).run?.archiving?.to, true)
  clock.t += 3 * 36e5
  assert.equal(s.hasActiveSync(), false, '超过保活上限后不再强制阻止空闲退出')
  assert.equal(s.hasPendingSync, true)
  world.owner.delete(thread)
  s.retryThreadArchives(true)
  await until(() => world.threads.get(thread).archived && !task(t.id).run?.archiving)
  assert.equal(s.hasPendingSync, false)
})

test('批量删除同步清理独占会话且不影响归档或未删除任务', async () => {
  const { s, go, input, sent, world, store } = await setup()
  const t1 = await go('x')
  await until(() => t1.status === 'pending')
  const t2 = await go('x')
  await until(() => t2.status === 'pending')
  const t3 = (await s.save(input({ title: '未开始任务' }))).task
  const th1 = t1.run!.thread!
  const th2 = t2.run!.thread!

  const res = await s.deleteMany([t1.id, t2.id, t3.id, t1.id])
  assert.deepEqual(res.deletedIds, [t1.id, t2.id, t3.id])
  assert.equal(res.skipped.length, 0)
  assert.equal(res.deletedSessions, 2)
  assert.equal(res.retainedSessions, 0)
  assert.equal(res.sessionFailures.length, 0)
  assert.deepEqual(sent('thread/delete').map((x: any) => x.threadId).sort(), [th1, th2].sort())
  assert.ok(!world.threads.has(th1))
  assert.ok(!world.threads.has(th2))
  assert.equal(store.tasks.size, 0)
})

test('共享会话仍被活跃或已归档任务引用时保留会话，共同删除时只删一次', async () => {
  const { s, go, sent, world, store } = await setup()
  const a = await go('x')
  await until(() => a.status === 'pending')
  const sharedThread = a.run!.thread!

  // 构造另一个活跃任务与一个已归档任务共享同一会话
  const b = await go('x')
  await until(() => b.status === 'pending')
  const oldBThread = b.run!.thread!
  b.run!.thread = sharedThread
  store.put(b)

  const c = await go('x')
  await until(() => c.status === 'pending')
  const oldCThread = c.run!.thread!
  c.run!.thread = sharedThread
  s.accept(c.id)
  s.archive(c.id)
  await wait(20)

  // 删除 a 时，b（活跃）和 c（已归档）仍引用 sharedThread，应保留不删
  const r1 = await s.delete(a.id)
  assert.deepEqual(r1.deletedIds, [a.id])
  assert.equal(r1.deletedSessions, 0)
  assert.equal(r1.retainedSessions, 1)
  assert.equal(sent('thread/delete').length, 0)
  assert.ok(world.threads.has(sharedThread))

  // 再把 b 和 c 一起批量删除时，不再有任何剩余任务引用 sharedThread，应且仅应删除一次
  const r2 = await s.deleteMany([b.id, c.id])
  assert.deepEqual(r2.deletedIds, [b.id, c.id])
  assert.equal(r2.deletedSessions, 1)
  assert.equal(r2.retainedSessions, 0)
  assert.equal(sent('thread/delete').length, 1)
  assert.equal(sent('thread/delete')[0].threadId, sharedThread)
  assert.ok(!world.threads.has(sharedThread))
  assert.ok(world.threads.has(oldBThread))
  assert.ok(world.threads.has(oldCThread))
})

test('批量删除支持所有状态（含进行中），自动中止执行并清理独占会话', async () => {
  const { s, go, input, sent, world, store } = await setup()
  const running1 = await go('慢慢做一')
  await until(() => /step/.test(running1.run!.now))
  const running2 = await go('慢慢做二')
  await until(() => /step/.test(running2.run!.now))
  const done = await go('x')
  await until(() => done.status === 'pending')
  s.accept(done.id)
  const todo = (await s.save(input({ title: '待启动' }))).task

  // 全部都是进行中任务时可直接删除
  const rOnly = await s.deleteMany([running1.id])
  assert.deepEqual(rOnly.deletedIds, [running1.id])
  assert.equal(rOnly.skipped.length, 0)
  assert.equal(rOnly.deletedSessions, 1)
  assert.ok(!store.tasks.has(running1.id))
  assert.ok(!world.threads.has(running1.run!.thread!))

  // 混合所有状态批量删除：进行中、已完成、未开始全部直接删除并清理各自独占会话
  const res = await s.deleteMany([running2.id, done.id, todo.id])
  assert.deepEqual(res.deletedIds, [running2.id, done.id, todo.id])
  assert.equal(res.skipped.length, 0)
  assert.equal(res.deletedSessions, 2)
  assert.equal(sent('thread/delete').length, 3)
  assert.ok(!store.tasks.has(running2.id))
  assert.ok(!world.threads.has(running2.run!.thread!))
  assert.ok(!store.tasks.has(done.id))
  assert.ok(!store.tasks.has(todo.id))
})

test('会话删除失败时不阻断任务删除并返回错误明细，会话不存在时幂等成功', async () => {
  const { s, go, world, store } = await setup()
  const t1 = await go('x')
  await until(() => t1.status === 'pending')
  const t2 = await go('x')
  await until(() => t2.status === 'pending')

  world.fail = { 'thread/delete': 'app-server rejected delete' }
  const r1 = await s.deleteMany([t1.id, t2.id])
  assert.deepEqual(r1.deletedIds, [t1.id, t2.id])
  assert.equal(r1.deletedSessions, 0)
  assert.equal(r1.sessionFailures.length, 2)
  assert.match(r1.sessionFailures[0]!.message, /app-server rejected delete/)
  assert.equal(store.tasks.size, 0)

  // 会话在磁盘上已提前不存在时，幂等视为已清理
  world.fail = undefined
  const t3 = await go('x')
  await until(() => t3.status === 'pending')
  world.threads.delete(t3.run!.thread!)
  const r2 = await s.delete(t3.id)
  assert.deepEqual(r2.deletedIds, [t3.id])
  assert.equal(r2.deletedSessions, 1)
  assert.equal(r2.sessionFailures.length, 0)
})

test('会话被 Codex 占用报 active writer 时自动加入持久化队列并在释放后补删', async () => {
  const a = await setup()
  const t1 = await a.go('x')
  await until(() => t1.status === 'pending')
  const th1 = t1.run!.thread!

  // 模拟 Codex 桌面端正打开该会话，持有 active writer 写锁
  a.world.fail = { 'thread/delete': `thread ${th1} already has an active writer` }
  const r1 = await a.s.delete(t1.id)
  assert.deepEqual(r1.deletedIds, [t1.id])
  assert.equal(r1.deletedSessions, 0)
  assert.equal(r1.queuedSessions, 1)
  assert.equal(r1.sessionFailures.length, 0)
  assert.equal(a.store.pendingDeleteThreads.length, 1)
  assert.equal(a.store.pendingDeleteThreads[0]!.threadId, th1)
  await a.store.flush()

  // 写锁尚未释放时重试应保持在队列中
  const c0 = await a.s.flushPendingThreadDeletes()
  assert.equal(c0, 0)
  assert.equal(a.store.pendingDeleteThreads.length, 1)
  await a.s.dispose()

  // 模拟后台重启后从 meta 恢复待补删队列，并在锁释放后自动补删
  a.world.fail = undefined
  const b = await setup({ kv: memory(a.kv.data), world: a.world, dir: a.dir })
  await until(() => b.store.pendingDeleteThreads.length === 0)
  assert.equal(b.store.pendingDeleteThreads.length, 0)
  assert.ok(b.sent('thread/delete').some((x: any) => x.threadId === th1))
})

test('新建任务默认设置持久化并在会话建单 tool.create 中生效且允许显式覆盖', async () => {
  const { s, store, kv, world } = await setup()
  const { Feed, makeApi } = await import('../src/service/api.ts')
  const api = makeApi(s, new Feed())
  s.codex = {
    ready: true,
    model: 'gpt-6-luna',
    effort: 'medium',
    models: [
      { id: 'gpt-6-luna', name: 'GPT-6-Luna', efforts: ['low', 'medium', 'high', 'xhigh'], effort: 'medium' },
      { id: 'gpt-5.6-luna', name: 'GPT-5.6-Luna', efforts: ['low', 'medium', 'high'], effort: 'medium' }
    ]
  }
  assert.equal(store.settings.taskDefaults, undefined)

  // 保存默认设置并保留已有归档配置
  const saved = await api('settings.save', {
    taskDefaults: { model: 'gpt-6-luna', effort: 'high', access: 'auto', priority: 'high' }
  })
  assert.deepEqual(saved, {
    autoArchiveDays: 7,
    archiveChatWithTask: true,
    taskDefaults: { model: 'gpt-6-luna', effort: 'high', access: 'auto', priority: 'high' }
  })

  // 仅修改归档天数时，默认配置保持不变
  const afterArchive = await api('settings.save', { autoArchiveDays: 30 })
  assert.deepEqual((afterArchive as any).taskDefaults, { model: 'gpt-6-luna', effort: 'high', access: 'auto', priority: 'high' })

  // 重启重新加载后，默认配置仍然保留
  await store.flush()
  const { Store } = await import('../src/service/store.ts')
  const reopened = new Store(kv)
  await reopened.load()
  assert.deepEqual(reopened.settings.taskDefaults, { model: 'gpt-6-luna', effort: 'high', access: 'auto', priority: 'high' })

  // 会话建单未指定项自动使用默认设置
  await api('tool.create', { title: '默认设置建单', project: world.root, run: false })
  const t1 = [...store.tasks.values()].find((t) => t.title === '默认设置建单')!
  assert.equal(t1.model, 'gpt-6-luna')
  assert.equal(t1.effort, 'high')
  assert.equal(t1.access, 'auto')
  assert.equal(t1.priority, 'high')

  // 会话建单显式传参仅影响当前任务，不改写默认设置
  await api('tool.create', {
    title: '显式覆盖建单',
    project: world.root,
    model: 'gpt-5.6-luna',
    effort: 'low',
    access: 'full',
    priority: 'urgent',
    run: false
  })
  const t2 = [...store.tasks.values()].find((t) => t.title === '显式覆盖建单')!
  assert.equal(t2.model, 'gpt-5.6-luna')
  assert.equal(t2.effort, 'low')
  assert.equal(t2.access, 'full')
  assert.equal(t2.priority, 'urgent')

  // 再次默认建单仍沿用已保存默认设置
  await api('tool.create', { title: '再次默认建单', project: world.root, run: false })
  const t3 = [...store.tasks.values()].find((t) => t.title === '再次默认建单')!
  assert.equal(t3.model, 'gpt-6-luna')
  assert.equal(t3.effort, 'high')
  assert.equal(t3.access, 'auto')
  assert.equal(t3.priority, 'high')
})

test('支持按已有 threadId 绑定建单，不发送新消息且防重复绑定', async () => {
  const { s, world, store, sent } = await setup()
  const { Feed, makeApi } = await import('../src/service/api.ts')
  const api = makeApi(s, new Feed())
  world.threads.set('thr-existing', {
    id: 'thr-existing',
    cwd: world.root,
    updatedAt: Date.now(),
    turns: [
      {
        id: 'turn-1',
        status: 'inProgress',
        items: [{ type: 'agentMessage', text: '正在执行已有会话' }]
      }
    ]
  })
  const created = (await api('tool.create', {
    title: '绑定已有 Codex 会话',
    threadId: 'codex://threads/thr-existing'
  })) as { status: string; threadId: string }
  assert.equal(created.status, '进行中')
  assert.equal(created.threadId, 'thr-existing')
  const task = [...store.tasks.values()].find((t) => t.title === '绑定已有 Codex 会话')!
  assert.equal(task.run?.thread, 'thr-existing')
  assert.equal(task.run?.outside, true)
  assert.equal(task.run?.reported, true)
  assert.deepEqual(sent('thread/start'), [], '绑定已有会话时不得启动新会话')
  assert.deepEqual(sent('turn/start'), [], '绑定已有会话时不得发送新消息')

  await assert.rejects(
    () => api('tool.create', { title: '重复绑定', threadId: 'thr-existing' }),
    /已关联到任务/
  )
})
