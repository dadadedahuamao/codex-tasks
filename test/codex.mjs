// 测试用的 Codex：不联网，按任务内容演出各种情形。可以直接在内存里使用，也可以作为 app-server 运行
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const pause = (ms) => new Promise((r) => setTimeout(r, ms))
/** 会话数据，多个连接共用，对应真实 Codex 存在磁盘上的记录 */
export class World {
  threads = new Map()
  owner = new Map()
  n = 0
  clock = 1000
  constructor(root, step = 1) {
    this.root = root
    this.step = step
  }
  models = [
    { id: 'm-fast', model: 'm-fast', displayName: 'Fast', description: '', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'high' }], defaultReasoningEffort: 'low' },
    { id: 'm-deep', model: 'm-deep', displayName: 'Deep', description: '', hidden: false, supportedReasoningEfforts: [{ reasoningEffort: 'high' }], defaultReasoningEffort: 'high' }
  ]
  config = { model: 'm-fast', model_reasoning_effort: 'low' }
  account = { type: 'apiKey' }
  log = []
}

export class Conn {
  subs = []
  asks = new Map()
  dead = false
  constructor(world) {
    this.w = world
  }
  emit(method, params, id) {
    if (!this.dead) for (const fn of this.subs) fn({ method, params, ...(id === undefined ? {} : { id }) })
  }
  ask(method, params) {
    const id = 'q' + ++this.w.n
    this.emit(method, params, id)
    return new Promise((ok) => this.asks.set(id, ok))
  }
  reply(id, result) {
    this.asks.get(id)?.(result)
    this.asks.delete(id)
  }
  end() {
    this.dead = true
    for (const [t, c] of this.w.owner) if (c === this) this.w.owner.delete(t)
  }
  own(id) {
    const t = this.w.threads.get(id)
    if (!t) throw new Error(`no rollout found for thread id ${id}`)
    const who = this.w.owner.get(id)
    if (who && who !== this) throw new Error(`thread ${id} already has an active writer`)
    this.w.owner.set(id, this)
    return t
  }
  async call(method, p = {}) {
    const { w } = this
    w.log.push([method, p])
    if (w.fail?.[method]) throw new Error(w.fail[method])
    switch (method) {
      case 'initialize':
        return {}
      case 'project/list':
        return { data: w.projects ?? [{ id: 'p1', name: '商城前端', roots: [{ path: w.root }] }], nextCursor: null }
      case 'model/list':
        return { data: w.models, nextCursor: null }
      case 'config/read':
        return { config: w.config }
      case 'account/read':
        return { account: w.account, requiresOpenaiAuth: true }
      case 'thread/start': {
        const t = { id: 'th' + ++w.n, turns: [], queue: [], settings: null, cwd: p.cwd, updatedAt: ++w.clock }
        w.threads.set(t.id, t)
        w.owner.set(t.id, this)
        return { thread: { ...t, turns: [] } }
      }
      case 'thread/resume': {
        const t = this.own(p.threadId)
        if (t.queue?.length && !w.deaf) {
          const item = t.queue.shift()
          setTimeout(() => this.play(t, item.input), 5 * w.step)
        }
        return { thread: t }
      }
      case 'thread/settings/update': {
        const t = w.threads.get(p.threadId)
        if (!t) throw new Error(`no rollout found for thread id ${p.threadId}`)
        t.settings = structuredClone(p)
        return {}
      }
      case 'thread/name/set':
        w.threads.get(p.threadId).name = p.name
        return {}
      case 'thread/archive': {
        if (!w.threads.get(p.threadId) || w.threads.get(p.threadId).archived) throw new Error(`no rollout found for thread id ${p.threadId}`)
        const who = w.owner.get(p.threadId)
        if (who && who !== this) throw new Error(`thread ${p.threadId} already has an active writer`)
        w.threads.get(p.threadId).archived = true
        return {}
      }
      case 'thread/unarchive':
        if (!w.threads.get(p.threadId)?.archived) throw new Error(`no archived rollout found for thread id ${p.threadId}`)
        w.threads.get(p.threadId).archived = false
        return {}
      case 'thread/delete': {
        const id = p.threadId
        if (!id || !w.threads.has(id)) throw new Error(`thread not found: ${id}`)
        w.threads.delete(id)
        w.owner.delete(id)
        return {}
      }
      case 'thread/read':
        return { thread: structuredClone(w.threads.get(p.threadId)) }
      case 'thread/turns/list':
        return { data: structuredClone(w.threads.get(p.threadId).turns.slice(-1)) }
      case 'thread/list':
        return { data: p.includedThreadIds.map((id) => w.threads.get(id)).filter(Boolean).map(({ id, updatedAt }) => ({ id, updatedAt })) }
      case 'thread/queue/add': {
        const t = w.threads.get(p.threadId)
        if (!t) throw new Error(`no rollout found for thread id ${p.threadId}`)
        const entry = { id: 'qsub' + ++w.n, input: p.input, clientUserMessageId: p.clientUserMessageId }
        const who = w.owner.get(p.threadId)
        if (who && !w.deaf) {
          setTimeout(() => who.play(t, p.input), 5 * w.step)
        } else {
          ;(t.queue ??= []).push(entry)
        }
        return { queuedSubmission: entry }
      }
      case 'thread/queue/list': {
        const t = w.threads.get(p.threadId)
        return { data: structuredClone((t?.queue ?? []).slice(0, p.limit ?? 10)), nextCursor: null }
      }
      case 'thread/queue/delete': {
        const t = w.threads.get(p.threadId)
        const list = t?.queue ?? []
        const idx = list.findIndex((x) => x.id === p.queuedSubmissionId)
        if (idx < 0) return { deleted: false }
        list.splice(idx, 1)
        return { deleted: true }
      }
      case 'turn/start': {
        const t = this.own(p.threadId)
        return { turn: { id: this.play(t, p.input).id } }
      }
      case 'turn/steer':
        this.w.threads.get(p.threadId).turns.at(-1).steers.push(p.input)
        return {}
      case 'turn/interrupt': {
        const turn = w.threads.get(p.threadId).turns.at(-1)
        turn.stop = true
        return {}
      }
      default:
        throw new Error('method not found: ' + method)
    }
  }
  /** 开始一轮。内容里的关键字决定发生什么 */
  play(t, input) {
    const { w } = this
    // 进行中的一轮，从别的进程看是没有结束时间的「中断」
    const turn = { id: 'tu' + ++w.n, status: 'interrupted', completedAt: null, items: [], steers: [], error: null }
    t.turns.push(turn)
    t.updatedAt = ++w.clock
    const text = input[0].text
    const item = async (x, ms = 4) => {
      if (turn.stop || this.dead) throw new Error('stopped')
      const full = { id: 'i' + ++w.n, ...x }
      this.emit('item/started', { threadId: t.id, turnId: turn.id, item: full })
      await pause(ms * w.step)
      if (turn.stop || this.dead) throw new Error('stopped')
      turn.items.push(full)
      t.updatedAt = ++w.clock
      this.emit('item/completed', { threadId: t.id, turnId: turn.id, item: full })
    }
    const say = (s) => item({ type: 'agentMessage', text: s, phase: 'final_answer' })
    const exec = (command, actions = [], ms) => item({ type: 'commandExecution', command, cwd: t.cwd, commandActions: actions }, ms)
    const done = (status, error = null) => {
      Object.assign(turn, { status, error, completedAt: ++w.clock })
      t.updatedAt = w.clock
      this.emit('turn/completed', { threadId: t.id, turn: structuredClone({ ...turn, items: [] }) })
    }
    void (async () => {
      await pause(w.step)
      await item({ type: 'userMessage', content: input }, 0)
      if (/立刻失败/.test(text)) return done('failed', { message: "The 'x' model is not supported when using Codex with a ChatGPT account.", codexErrorInfo: 'modelNotFound' })
      if (/额度用完/.test(text)) return done('failed', { message: "You've hit your usage limit.", codexErrorInfo: 'usageLimitExceeded' })
      await exec('powershell.exe -Command "Get-Content src/a.ts"', [{ type: 'read', path: t.cwd + '/src/a.ts', name: 'a.ts' }])
      if (/需要授权/.test(text)) {
        const r = await this.ask('item/commandExecution/requestApproval', { threadId: t.id, turnId: turn.id, itemId: 'x', command: 'powershell.exe -Command "pnpm add lru-cache"', cwd: t.cwd, reason: '需要联网安装依赖', availableDecisions: ['accept', 'acceptForSession', 'cancel'] })
        turn.decision = r?.decision
        if (r?.decision === 'cancel') return done('interrupted')
        await exec('pnpm add lru-cache')
      }
      if (/需要回答/.test(text)) {
        const r = await this.ask('item/tool/requestUserInput', { threadId: t.id, turnId: turn.id, itemId: 'x', questions: [{ id: 'db', header: '数据库', question: '用哪个数据库？', isOther: true, isSecret: false, options: [{ label: 'PostgreSQL', description: '' }, { label: 'MySQL', description: '已有实例' }] }] })
        turn.answers = r?.answers
        await say('使用 ' + r.answers.db.answers[0])
      }
      if (/慢慢做/.test(text)) for (let i = 0; i < 200; i++) await exec(`node step.js ${i}`, [], 20)
      for (const s of turn.steers) await item({ type: 'userMessage', content: s }, 0)
      await item({ type: 'fileChange', changes: [{ path: t.cwd + '/src/a.ts', kind: { type: 'update' }, diff: '' }] })
      if (/还要确认/.test(text)) await say('方案已经写好，是否按这个方案继续？')
      else if (/只做一半/.test(text)) await say('完成了第一步。')
      else await say('已经改好，测试通过。\n\n任务已完成')
      done('completed')
    })().catch(() => {})
    return turn
  }
}

/** 给 Service 使用的内存连接 */
export const connectTo = (world) => async () => {
  const c = new Conn(world)
  return {
    call: (m, p) => c.call(m, p),
    listen: (fn) => c.subs.push(fn),
    answer: (id, r) => c.reply(id, r),
    refuse: (id) => c.reply(id, null),
    lost: (fn) => (c.crash = fn),
    close: async () => c.end(),
    conn: c
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { readFileSync, writeFileSync } = await import('node:fs')
  const world = new World(process.env.FAKE_ROOT ?? process.cwd(), 25)
  const c = new Conn(world)
  // 会话记录存进文件，其他进程才能读到
  const file = process.env.FAKE_STATE
  const load = () => {
    try {
      for (const [k, v] of JSON.parse(readFileSync(file, 'utf8'))) if (!world.owner.has(k)) world.threads.set(k, v)
    } catch {
      // 还没有记录
    }
  }
  const save = () => {
    if (!file) return
    const own = [...world.threads]
    load()
    for (const [k, v] of own) if (world.owner.has(k)) world.threads.set(k, v)
    writeFileSync(file, JSON.stringify([...world.threads]))
  }
  /** 将已删除的会话同步从持久化状态文件移除 */
  const removeSaved = (threadId) => {
    if (!file || !threadId) return
    load()
    world.threads.delete(threadId)
    writeFileSync(file, JSON.stringify([...world.threads]))
  }
  world.n = process.pid * 1000
  const send = (o) => process.stdout.write(JSON.stringify(o) + '\n')
  c.subs.push((m) => {
    if (/completed/.test(m.method)) save()
    send(m)
  })
  createInterface({ input: process.stdin }).on('line', async (l) => {
    const m = JSON.parse(l)
    if (!m.method) return c.reply(m.id, m.result)
    if (m.id === undefined) return
    if (file) load()
    try {
      const result = await c.call(m.method, m.params)
      if (m.method === 'thread/delete') removeSaved(m.params?.threadId)
      else if (/^thread\/(start|name\/set|settings\/update|queue\/add|queue\/delete)$/.test(m.method)) save()
      send({ id: m.id, result })
    } catch (e) {
      send({ id: m.id, error: { code: -32600, message: e.message } })
    }
  }).on('close', () => process.exit(0))
}
