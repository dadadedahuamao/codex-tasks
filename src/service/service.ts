// 任务看板的核心逻辑：任务的保存、执行、答复和状态变化
import { randomUUID } from 'node:crypto'
import { buildPromptText, type PromptInput } from '../shared/prompt.ts'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import type { Access, Check, Codex, Decision, DeleteResult, DeleteSessionFailure, DeleteSkipped, FeedItem, Meta, Model, Project, Reason, Run, Settings, Snapshot, Task, TaskDefaults, TaskDetail, TaskInput, TaskView, Workspace } from '../shared/types.ts'
import { code, DAY } from '../shared/util.ts'
import type { Any, Connect, Link, Note } from './codex.ts'
import { codexHome } from './files.ts'
import * as gitApi from './git.ts'
import { Images } from './images.ts'
import { addActivity, addMsg, type Asked, askText, cut, describe, explain, headline, lastWords, pushFeed, toMessages, toRequest } from './items.ts'
import { normalizeTaskDefaults, type Store } from './store.ts'
import { asksQuestion, DONE_MARK, splitMark } from './text.ts'

export interface Deps {
  store: Store
  connect: Connect
  /** 推送变化给界面 */
  post: (event: 'promptRequests' | 'task' | 'removed' | 'meta' | 'notice', payload: unknown) => void
  /** 数据目录，图片和新建的工作树放在里面 */
  dir: string
  log?: (m: string) => void
  now?: () => number
  git?: typeof gitApi
  /** 用系统默认方式打开链接 */
  launch?: (url: string) => Promise<void>
  /** 判断 Codex 桌面客户端当前是否在线，用于决定是否优先交由客户端同进程执行 */
  desktopOnline?: () => Promise<boolean>
  /** 通过官方静默深链唤醒 Codex 桌面客户端接管已入队会话 */
  wake?: (threadId: string) => Promise<void>
  /** 等待时间的倍率，测试时缩短 */
  pace?: number
}
export class UserError extends Error {
  code: string
  constructor(message: string, code = 'action_failed') {
    super(message)
    this.code = code
  }
}
type Waiting = Asked & { rpc: number | string }
/** 正在由看板执行的一轮 */
interface Live {
  /** 只在独立建单会话期间持有，不写入任务库 */
  prompt?: Task
  link: Link
  run: Run
  turn: string
  /** 这一轮的全部内容，用来取最后的回复 */
  items: Any[]
  asked?: Waiting
  /** 同时出现的其他请求，逐个处理 */
  queue: Waiting[]
  /** 已经发出、Codex 还没有读到的补充要求 */
  extra: string[]
  over: boolean
}

const UNDO_FOR = 30e3
const CODEX_FOR = 5 * 6e4
const FILES_FOR = 8e3
/** 查询用的连接空闲多久后关闭 */
const READER_FOR = 12e4
/** 排队的回复多久没有开始处理就提醒用户 */
const QUEUE_WAIT = 6e4
/** 唤醒 Codex 桌面客户端后等待其消费队列的最长时间与轮询间隔 */
const WAKE_WAIT = 4500
const WAKE_POLL = 180
/** 唤醒客户端超时回退后的冷却时间，避免客户端不支持时每次重复等待 */
const WAKE_COOLDOWN = 6e4
/** 别处进行的一轮多久没有动静就不再当作进行中 */
const OUTSIDE_WAIT = 30 * 6e4
/** 普通任务会话默认禁用的看板插件编号 */
const BOARD_PLUGIN_ID = 'codex-tasks@codex-tasks'
/** 待补删会话在队列中的最长保留时间（7 天） */
const PENDING_DELETE_TTL = 7 * DAY
/** 非写锁占用类错误允许连续重试的最大次数 */
const PENDING_DELETE_MAX_ERRORS = 5
/** 会话归档失败后的重试间隔：第一小时内每 3 秒快速重试以抢占锁释放窗口，之后每 10 分钟一次，七天后放弃 */
const ARCHIVE_RETRY = 3e3
const ARCHIVE_RETRY_SLOW = 10 * 6e4
const ARCHIVE_GIVE_UP = 7 * DAY
/** 归档或恢复操作返回界面前等待首次会话同步结果的最长毫秒数 */
const ARCHIVE_SYNC_WAIT = 1500
/** 存在近期未完成的会话归档或补删待办时，守护进程保持存活的最长毫秒数（2 小时） */
const ACTIVE_SYNC_KEEP = 2 * 36e5
/** 三种权限对应的沙盒和审批方式 */
const POLICY: Record<Access, { sandbox: string; approvalPolicy: string; approvalsReviewer: string }> = {
  ask: { sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user' },
  auto: { sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'auto_review' },
  full: { sandbox: 'danger-full-access', approvalPolicy: 'never', approvalsReviewer: 'user' }
}
const PRIORITY = ['urgent', 'high', 'normal', 'low']
const textOf = (e: unknown) => String((e as Error)?.message ?? e)
const norm = (p: string) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p))
const within = (p: string, root: string) => norm(p) === norm(root) || norm(p).startsWith(norm(root) + path.sep)
/** 会话正被另一个 Codex 进程占用 */
const occupied = (e: unknown) => /active writer|already (?:has|being)|locked|in use|another process/i.test(textOf(e))

export class Service {
  projects: Project[] = []
  workspaces: Workspace[] = []
  codex: Codex = { ready: true, models: [] }
  images: Images
  /** 视图、筛选和未提交的表单，关闭看板后再打开时还原 */
  ui: unknown = null
  private d: Deps
  private now: () => number
  private git: typeof gitApi
  private pace: number
  private lives = new Map<string, Live>()
  private busy = new Set<string>()
  private posting = new Map<string, NodeJS.Timeout>()
  private filing = new Map<string, NodeJS.Timeout>()
  private undos = new Map<string, { at: number; before: Task }>()
  private metaJson = ''
  private refreshing?: Promise<void>
  private codexAt = 0
  /** 只用于查询的连接，不占用任何会话 */
  private reader?: Promise<Link>
  private readAt = 0
  private resting?: NodeJS.Timeout
  /** 会话最近一次的更新时间，没有变化就不必再读 */
  private seen = new Map<string, number>()
  private active = new Map<string, number>()
  /** 外部（客户端托管）会话中已经同步到动态流的条目编号集合，防止轮询重复计入 */
  private syncedItems = new Map<string, Set<string>>()
  /** 客户端唤醒回退后的冷却截止时间 */
  private wakeCoolUntil = 0
  private looking = false
  private flushingDeletes = false
  /** 会话归档依次执行，避免归档和撤销交错 */
  private archiveJobs: Promise<void> = Promise.resolve()
  /** 下次重试会话归档的时间，排队或执行中为无穷大 */
  private archiveRetryAt = new Map<string, number>()

  constructor(d: Deps) {
    this.d = d
    this.now = d.now ?? Date.now
    this.git = d.git ?? gitApi
    this.pace = d.pace ?? 1
    this.images = new Images(path.join(d.dir, 'images'))
  }
  get store() {
    return this.d.store
  }
  private log(m: string) {
    this.d.log?.(m)
  }
  private get treeRoot() {
    return path.join(this.d.dir, 'worktrees')
  }
  /** 正在执行或正在处理的数量，不为零时后台不能退出 */
  get running() {
    return this.lives.size + this.busy.size
  }
  /** 是否存在交由 Codex 桌面客户端运行中的任务，用于加快只读轮询与保持后台活跃 */
  get hasOutsideRunning(): boolean {
    for (const t of this.store.tasks.values()) {
      if (!t.archivedAt && t.status === 'running' && t.run?.outside) return true
    }
    return false
  }
  /** 收到前端桌面端在线信号时立即清除唤醒冷却，恢复优先交由客户端无锁执行 */
  noteDesktopOnline() {
    this.wakeCoolUntil = 0
  }
  /** 是否存在尚未完成的会话归档或延迟补删待办 */
  get hasPendingSync(): boolean {
    if (this.store.readOnly) return false
    if (this.store.pendingDeleteThreads.length > 0) return true
    for (const t of this.store.tasks.values()) if (t.run?.archiving) return true
    return false
  }
  /** 是否存在近期产生的会话归档或补删待办，用于在客户端关闭释放写锁期间保持后台守候 */
  hasActiveSync(maxAgeMs = ACTIVE_SYNC_KEEP): boolean {
    if (this.store.readOnly) return false
    const now = this.now()
    if (this.store.pendingDeleteThreads.some((x) => now - x.queuedAt < maxAgeMs)) return true
    for (const t of this.store.tasks.values()) {
      if (t.run?.archiving && now - t.run.archiving.since < maxAgeMs) return true
    }
    return false
  }

  /** 初始化存储、归档巡检、异常任务恢复以及待补删会话重试 */
  async init(resume = false) {
    await this.store.load()
    this.sweep()
    for (const t of this.store.tasks.values())
      if (!t.archivedAt && t.run && !t.run.outside && (t.status === 'running' || t.run.request)) void this.recover(t, resume)
    if (this.store.pendingDeleteThreads.length) void this.flushPendingThreadDeletes()
  }
  async dispose() {
    clearTimeout(this.resting)
    for (const x of [...this.posting.values(), ...this.filing.values()]) clearTimeout(x)
    await Promise.all([...[...this.lives.values()].map((l) => l.link.close()), this.reader?.then((l) => l.close(), () => {})])
    await this.store.flush()
  }

  /* ---------- 项目、目录与模型 ---------- */
  private read(method: string, params: unknown = {}, timeout?: number): Promise<Any> {
    this.readAt = this.now()
    if (!this.reader) {
      const p = this.d.connect()
      this.reader = p
      const drop = () => void (this.reader === p && (this.reader = undefined))
      p.then((l) => l.lost(drop), drop)
      this.rest()
    }
    return this.reader.then((l) => l.call(method, params, timeout))
  }
  private rest() {
    clearTimeout(this.resting)
    this.resting = setTimeout(() => {
      if (this.now() - this.readAt < READER_FOR) return this.rest()
      const p = this.reader
      this.reader = undefined
      void p?.then((l) => l.close(), () => {})
    }, READER_FOR / 2)
    this.resting.unref?.()
  }
  private async pages(method: string) {
    const out: Any[] = []
    let cursor: string | null = null
    do {
      const r: Any = await this.read(method, { limit: 100, cursor })
      out.push(...r.data)
      cursor = r.nextCursor
    } while (cursor && out.length < 1000)
    return out
  }
  /** force 时重新读取模型和登录状态 */
  refresh(force = false) {
    if (force) this.codexAt = 0
    this.refreshing ??= this.load().finally(() => (this.refreshing = undefined))
    return this.refreshing
  }
  private async load() {
    const stale = this.now() - this.codexAt > (this.codex.ready && this.codex.models.length ? CODEX_FOR : 1e4)
    try {
      await Promise.all([this.loadProjects(), stale && this.loadCodex()])
    } catch (e) {
      this.log('读取 Codex 信息失败：' + textOf(e))
      if (!this.projects.length) this.codex = { ...this.codex, ready: false, problem: textOf(e) }
    }
    this.postMeta()
  }
  private postMeta() {
    const json = JSON.stringify(this.meta())
    if (json === this.metaJson) return
    this.metaJson = json
    this.d.post('meta', this.meta())
  }
  private async loadProjects() {
    const own = [this.treeRoot, path.join(codexHome(), 'worktrees')]
    const found = await Promise.all(
      (await this.pages('project/list')).map(async (p) => {
        const list: Workspace[] = []
        let git = false
        const add = (dir: string, branch: string) => {
          if (!list.some((w) => norm(w.path) === norm(dir))) list.push({ id: dir, projectId: p.id, name: path.basename(dir) || dir, branch, path: dir })
        }
        for (const { path: root } of (p.roots ?? []) as { path: string }[]) {
          if (!root || !(await stat(root).then((s) => s.isDirectory(), () => false))) continue
          const trees = await this.git.trees(root)
          if (!trees) {
            add(root, '')
            continue
          }
          git = true
          const here = trees.find((x) => norm(x.path) === norm(root))
          if (here) {
            add(root, here.branch)
            // Codex 和看板自己建的工作树属于别的任务，不列出来
            for (const x of trees) if (!own.some((o) => within(x.path, o))) add(x.path, x.branch)
          } else {
            // 项目是仓库里的子目录
            const top = await this.git.top(root)
            add(root, (top && trees.find((x) => norm(x.path) === norm(top))?.branch) || '')
          }
        }
        return list.length ? { project: { id: p.id, name: p.name, git, dir: path.basename(list[0]!.path) } satisfies Project, list } : null
      })
    )
    this.projects = found.flatMap((f) => (f ? [f.project] : []))
    this.workspaces = found.flatMap((f) => f?.list ?? [])
  }
  private async loadCodex() {
    this.codexAt = this.now()
    const [models, conf] = await Promise.all([this.pages('model/list'), this.read('config/read').then((r) => r.config ?? {}, () => ({}))])
    this.codex = {
      ready: this.codex.ready || !this.codex.models.length,
      problem: this.codex.models.length ? this.codex.problem : undefined,
      models: models
        .filter((m) => !m.hidden)
        .map((m): Model => ({ id: m.model ?? m.id, name: m.displayName || m.id, note: m.description || undefined, efforts: (m.supportedReasoningEfforts ?? []).map((e: Any) => e.reasoningEffort), effort: m.defaultReasoningEffort })),
      model: conf.model ?? undefined,
      effort: conf.model_reasoning_effort ?? undefined
    }
    // 登录状态要几秒才能返回，不让界面等它
    void this.read('account/read', {}, 2e4).then(
      (a) => {
        const out = a.requiresOpenaiAuth && !a.account
        this.codex = { ...this.codex, ready: !out, problem: out ? '还没有登录 Codex。请先在 Codex 里登录，再回来执行任务。' : undefined }
        this.postMeta()
      },
      () => {}
    )
  }
  meta(): Meta {
    return { projects: this.projects, workspaces: this.workspaces, codex: this.codex, settings: this.store.settings }
  }
  async snapshot(): Promise<Omit<Snapshot, 'seq'>> {
    // 已有上次的结果时先用着，读到变化后再推送
    const wait = this.refresh()
    await (this.metaJson ? Promise.race([wait, new Promise((r) => setTimeout(r, 400 * this.pace))]) : wait)
    const tasks = [...this.store.tasks.values()]
    const last = tasks.reduce<Task | undefined>((a, b) => (a && a.no > b.no ? a : b), undefined)
    return {
      ...this.meta(),
      tasks: tasks.map((t) => this.view(t)),
      promptRequests: this.promptRequests(),
      prefer: last ? { workspaceId: last.workspaceId, model: last.model, effort: last.effort, access: last.access, worktree: last.worktree } : {},
      ui: this.ui,
      readOnly: this.store.readOnly
    }
  }
  /** 生成供前端展示的任务摘要视图，包含尚未完成的会话同步状态 */
  view(t: Task): TaskView {
    const { run: r, ...rest } = t
    if (!r) return rest
    const { startedAt, endedAt, now, calls, ask, request, thread, worktree, outside, archiving } = r
    return {
      ...rest,
      branch: r.branch,
      path: r.path,
      run: { startedAt, endedAt, now, calls, ask, request, thread, worktree, outside, ...(archiving ? { archiving } : {}) }
    }
  }
  detail(id: string): TaskDetail {
    const r = this.need(id).run
    return { id, feed: (r?.feed ?? []).map(({ names: _, ...f }) => f), files: r?.files ?? [], messages: r?.messages ?? [], result: r?.result }
  }
  private need(id: string) {
    const t = this.store.tasks.get(id)
    if (!t) throw new UserError('任务已经不存在', 'invalid_params')
    return t
  }
  private writable() {
    if (this.store.readOnly) throw new UserError('任务数据由更新版本的插件创建，请先升级插件', 'conflict')
  }

  /* ---------- 保存与推送 ---------- */
  /** lazy 用于动态等高频变化：合并写入，也不改变更新时间 */
  private touch(t: Task, lazy = false) {
    // 任务已删除或已被撤销操作替换，迟到的异步结果直接丢弃
    if (this.store.tasks.get(t.id) !== t) return t
    if (!lazy) t.updatedAt = this.now()
    this.store.put(t, lazy)
    if (!this.posting.has(t.id))
      this.posting.set(
        t.id,
        setTimeout(() => {
          this.posting.delete(t.id)
          const cur = this.store.tasks.get(t.id)
          if (cur) this.d.post('task', this.view(cur))
        }, 200 * this.pace)
      )
    return t
  }
  /** 整理界面传来的内容，只保留有效的图片编号 */
  private pics(list: unknown, max: number) {
    const ids = Array.isArray(list) ? [...new Set(list.filter(Images.valid))].slice(0, max) : []
    return ids.length ? ids : undefined
  }
  private checks(list: Check[] | undefined): Check[] {
    return (list ?? [])
      .map((a) => ({ text: String(a?.text ?? '').trim().slice(0, 300), done: !!a?.done, images: this.pics(a?.images, 4) }))
      .filter((a) => a.text || a.images)
      .slice(0, 30)
      .map((a) => ({ ...a, text: a.text || '与图片一致' }))
  }
  /** 从会话编号或 codex://threads/ 链接中提取纯 Codex 会话编号 */
  static normalizeThreadId(raw: string): string {
    const text = raw.trim()
    if (!text) return ''
    return text.replace(/^codex:\/\/threads\//i, '').trim()
  }
  /** 只读查询指定 Codex 会话详情，不发送消息也不打断原会话执行 */
  async inspectThread(rawThreadId: string): Promise<{ threadId: string; thread: Any }> {
    const threadId = Service.normalizeThreadId(rawThreadId)
    if (!threadId) throw new UserError('请提供有效的 Codex 会话编号', 'invalid_params')
    const res = await this.read('thread/read', { threadId, includeTurns: true }).catch((e) => {
      throw new UserError('未找到指定的 Codex 会话：' + textOf(e), 'invalid_params')
    })
    const thread = res?.thread
    if (!thread?.id) throw new UserError('未找到指定的 Codex 会话，请确认会话编号是否正确', 'invalid_params')
    return { threadId: String(thread.id), thread }
  }
  /** 将新建任务直接绑定到已有 Codex 会话，仅同步状态与消息而不发送新指令 */
  private async attachExistingThread(t: Task, w: Workspace, threadId: string, thread: Any): Promise<TaskView> {
    const now = this.now()
    const turns: Any[] = Array.isArray(thread.turns) ? thread.turns : []
    const lastTurn = turns.at(-1)
    const going = !!lastTurn && !lastTurn.completedAt && (lastTurn.status === 'inProgress' || lastTurn.status === 'interrupted')
    const messages = toMessages(turns, w.path)
    const lastMsg = messages.at(-1)
    const run: Run = {
      branch: w.branch,
      path: w.path,
      thread: threadId,
      turn: lastTurn?.id,
      outside: going ? true : undefined,
      startedAt: now,
      reported: true,
      now: going ? (lastMsg && lastMsg.role !== 'user' ? (lastMsg.role === 'agent' ? headline(lastMsg.text) : lastMsg.text) : 'Codex 会话正在处理') : '已关联已有会话',
      calls: [],
      feed: [],
      files: [],
      messages
    }
    run.base = await this.git.head(w.path)
    pushFeed(run, { at: now, kind: 'start', text: '关联已有 Codex 会话', detail: run.branch || run.path })
    Object.assign(t, { status: 'running', reason: undefined, doneAt: undefined, run })
    if (typeof thread.updatedAt === 'number') this.seen.set(threadId, thread.updatedAt)
    this.active.set(threadId, now)
    if (going) {
      this.touch(t)
    } else {
      this.finish(t, lastTurn)
    }
    void this.collect(t)
    this.log(`已将任务 ${code(t)} 绑定到已有 Codex 会话：${threadId}（状态：${t.status}${t.reason ? `/${t.reason}` : ''}）`)
    return this.view(t)
  }
  /** 创建或更新任务；创建时传入 threadId 可直接绑定已有 Codex 会话而不启动新会话 */
  async save(v: TaskInput): Promise<{ task: TaskView; error?: string }> {
    this.writable()
    const title = String(v.title ?? '').trim().slice(0, 120)
    if (!title) throw new UserError('请填写任务名称', 'invalid_params')
    const old = v.id ? this.need(v.id) : undefined
    const common = {
      title, desc: String(v.desc ?? '').trim().slice(0, 2e4), images: this.pics(v.images, 9), accept: this.checks(v.accept),
      priority: PRIORITY.includes(v.priority) ? v.priority : ('normal' as const), model: v.model || undefined, effort: v.effort || undefined,
      access: Object.hasOwn(POLICY, v.access) ? v.access : ('full' as const), start: v.start || undefined, due: v.due || undefined
    }
    // 执行过的任务不能再换项目和目录
    if (old && old.status !== 'todo') return { task: this.view(this.touch(Object.assign(old, common))) }

    const at = () => this.workspaces.find((x) => x.id === v.workspaceId)
    if (!at()) await this.refresh()
    const w = at()
    if (!w && old?.workspaceId !== v.workspaceId) throw new UserError('请选择一个可用的项目', 'invalid_params')
    const place = w ? { projectId: w.projectId, projectName: this.projects.find((p) => p.id === w.projectId)?.name ?? w.name, workspaceId: w.id, branch: w.branch, path: w.path } : {}
    const extra = { ...common, ...place, worktree: !!v.worktree }
    if (old) return { task: this.view(this.touch(Object.assign(old, extra))) }

    const rawThreadId = typeof v.threadId === 'string' ? v.threadId.trim() : ''
    let attached: { threadId: string; thread: Any } | undefined
    if (rawThreadId) {
      attached = await this.inspectThread(rawThreadId)
      const conflict = [...this.store.tasks.values()].find(
        (x) => !x.archivedAt && (x.status === 'running' || x.status === 'pending') && x.run?.thread === attached!.threadId
      )
      if (conflict) throw new UserError(`该会话已关联到任务 ${code(conflict)}`, 'conflict')
    }

    const now = this.now()
    const no = this.store.takeNo()
    const t = { id: `t${no}-${now.toString(36)}`, no, status: 'todo', createdAt: now, updatedAt: now, ...extra } as Task
    this.store.tasks.set(t.id, t)
    if (attached) {
      return { task: await this.attachExistingThread(t, w!, attached.threadId, attached.thread) }
    }
    this.touch(t)
    if (!v.run) return { task: this.view(t) }
    try {
      return { task: await this.run(t.id, t.worktree ? 'new' : 'here') }
    } catch (e) {
      // 任务已经创建，只是没能启动，留在未开始并告知原因
      return { task: this.view(t), error: textOf(e) }
    }
  }
  patch(id: string, p: Partial<Pick<Task, 'priority' | 'accept'>>) {
    this.writable()
    const t = this.need(id)
    const at = t.updatedAt
    if (p.priority && PRIORITY.includes(p.priority)) t.priority = p.priority
    if (p.accept) t.accept = this.checks(p.accept)
    this.touch(t)
    t.updatedAt = at
    return this.view(t)
  }

  /* ---------- 执行 ---------- */
  private async exclusive<T>(id: string, fn: () => Promise<T>): Promise<T> {
    this.writable()
    if (this.busy.has(id)) throw new UserError('上一步操作还没有完成，请稍候', 'conflict')
    this.busy.add(id)
    try {
      return await fn()
    } finally {
      this.busy.delete(id)
    }
  }
  /** 交给 Codex 的任务说明。图片随消息一起发送，正文里按顺序编号 */
  brief(t: Task) {
    const pics: string[] = []
    const label = (ids: string[]) => ids.map((id) => `图片 ${pics.push(id)}`).join('、')
    const parts = [t.title]
    if (t.desc) parts.push(t.desc)
    if (t.images?.length) parts.push(`任务图片：${label(t.images)}`)
    if (t.accept.length) parts.push('验收标准：\n' + t.accept.map((a, i) => `${i + 1}. ${a.text}${a.images?.length ? `（见${label(a.images)}）` : ''}`).join('\n'))
    if (pics.length) parts.push(`随消息附上了 ${pics.length} 张图片，按上面的编号排列。它们是需求的一部分。`)
    parts.push('完成后请用几句话说明改了什么、怎么验证的。如果需要我做决定，请直接提问并等待我的回复。')
    parts.push(`只有全部要求都做完并验证过，才在回复的最后单独写一行「${DONE_MARK}」。只完成了其中一步，或者还要等我确认才能继续时，不要写这一行。`)
    return { text: parts.join('\n\n'), pics }
  }
  private input(text: string, pics: string[] = []) {
    return [{ type: 'text', text, text_elements: [] }, ...pics.map((id) => ({ type: 'localImage', path: this.images.file(id) }))]
  }
  /** 仅向界面展示独立建单会话的待答复请求，不写入任务库 */
  private promptRequests() {
    return [...this.lives.values()].flatMap((live) => live.prompt && live.asked ? [this.view(live.prompt)] : [])
  }

  /** 新建项目会话，使用看板选定的模型与执行权限 */
  private async newSession(t: Task, link: Link, cwd: string): Promise<string> {
    const { thread } = await link.call('thread/start', { cwd, model: t.model ?? null, projectId: t.projectId, serviceName: 'codex-tasks', ...POLICY[t.access] })
    if (!thread?.id) throw new UserError('创建会话失败，未收到会话编号')
    return thread.id
  }
  /** 判断当前是否具备唤醒 Codex 桌面客户端同进程执行的条件 */
  private async canTryWake(): Promise<boolean> {
    if (!this.d.wake || this.now() < this.wakeCoolUntil) return false
    if (!this.d.desktopOnline) return true
    return this.d.desktopOnline().catch(() => false)
  }
  /** 构造供 thread/settings/update 持久化写入的沙盒策略对象 */
  private sandboxPolicyFor(access: Access, cwd: string) {
    if (access === 'full') return { type: 'dangerFullAccess' }
    return { type: 'workspaceWrite', writableRoots: [cwd], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false }
  }
  /** 将任务的模型、推理强度、沙盒权限及插件开关持久化写入会话配置，确保客户端跨进程恢复时完整继承 */
  private async saveThreadSettings(link: Link, threadId: string, cwd: string, t: Pick<Task, 'model' | 'effort' | 'access'>, allowPlugin: boolean) {
    await link
      .call('thread/settings/update', {
        threadId,
        approvalPolicy: POLICY[t.access].approvalPolicy,
        approvalsReviewer: POLICY[t.access].approvalsReviewer,
        sandboxPolicy: this.sandboxPolicyFor(t.access, cwd),
        ...(t.model ? { model: t.model } : {}),
        ...(t.effort ? { effort: t.effort } : {}),
        disabledPluginIds: allowPlugin ? [] : [BOARD_PLUGIN_ID]
      })
      .catch((e) => this.log(`持久化会话配置失败（${threadId}，将沿用默认配置）：${textOf(e)}`))
  }
  /** 无锁入队消息并静默唤醒 Codex 桌面客户端接管执行，超时未消费时安全撤回并返回回退标记 */
  private async handoffToClient(threadId: string, input: unknown, prevTurnId?: string): Promise<{ handedOff: boolean; turn?: Any }> {
    const clientMsgId = `codex-tasks-${this.now().toString(36)}-${randomUUID().slice(0, 6)}`
    let queuedId: string | undefined
    try {
      const added = await this.read('thread/queue/add', { threadId, clientUserMessageId: clientMsgId, input })
      queuedId = added?.queuedSubmission?.id
    } catch (e) {
      this.log(`入队等待客户端接管失败（${threadId}），将回退本地连接：${textOf(e)}`)
      return { handedOff: false }
    }
    const cancelQueued = async () => {
      if (!queuedId) return false
      try {
        const res = await this.read('thread/queue/delete', { threadId, queuedSubmissionId: queuedId })
        return res?.deleted === false
      } catch (e) {
        this.log(`撤回未消费队列消息异常（${threadId}）：${textOf(e)}`)
        return false
      }
    }
    try {
      await this.d.wake!(threadId)
    } catch (e) {
      this.log(`发送客户端静默唤醒失败（${threadId}），将回退本地连接：${textOf(e)}`)
      const alreadyConsumed = await cancelQueued()
      return alreadyConsumed ? { handedOff: true } : { handedOff: false }
    }
    const waitMs = Math.max(40, Math.round(WAKE_WAIT * this.pace))
    const pollMs = Math.max(8, Math.round(WAKE_POLL * this.pace))
    const deadline = Date.now() + waitMs
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, pollMs))
      const list = await this.read('thread/queue/list', { threadId, limit: 10 }).catch(() => undefined)
      const items: Any[] = Array.isArray(list?.data) ? list.data : []
      const stillQueued = queuedId ? items.some((x) => x?.id === queuedId) : items.length > 0
      if (!stillQueued) {
        const latest = await this.latest(threadId).catch(() => undefined)
        const turn = latest && latest.id !== prevTurnId ? latest : undefined
        this.log(`Codex 桌面客户端已无锁接管会话：${threadId}${turn?.id ? `（turn=${turn.id}）` : ''}`)
        return { handedOff: true, turn }
      }
    }
    const consumedOnCancel = await cancelQueued()
    if (consumedOnCancel) {
      const latest = await this.latest(threadId).catch(() => undefined)
      const turn = latest && latest.id !== prevTurnId ? latest : undefined
      this.log(`Codex 桌面客户端在撤回前完成接管：${threadId}`)
      return { handedOff: true, turn }
    }
    this.wakeCoolUntil = this.now() + WAKE_COOLDOWN
    this.log(`Codex 桌面客户端未在 ${waitMs}ms 内接管会话 ${threadId}，已撤回排队消息并回退本地连接`)
    return { handedOff: false }
  }

  /** 在已登记的工作区启动独立会话，优先交由 Codex 桌面客户端无锁接管并立即打开，客户端离线时回退本地连接 */
  async startPrompt(v: PromptInput, defaults: { model?: string; effort?: string; access: Access }, deferOpen = false) {
    this.writable()
    if (!Array.isArray(v.images) || !v.images.every(Images.valid)) throw new UserError('图片编号无效，请重新添加图片')
    if (typeof v.request !== 'string' || (!v.request.trim() && !v.images.length)) throw new UserError('请填写需求或添加图片')
    if (v.status !== '执行中' && v.status !== '待执行') throw new UserError('请选择建单状态')
    const w = this.workspaces.find((item) => item.id === v.workspaceId && item.projectId === v.projectId)
    if (!w) throw new UserError('项目或工作区已不可用，请重新选择项目')
    const agent = this.codex
    if (!agent.ready && agent.problem) throw new UserError(agent.problem)
    for (const image of v.images) {
      const file = await stat(this.images.file(image)).catch(() => null)
      if (!file?.isFile() || !file.size) throw new UserError('图片已失效，请重新添加')
    }
    const cwd = w.path
    const now = this.now()
    const projectName = this.projects.find((p) => p.id === w.projectId)?.name ?? w.name
    const text = buildPromptText({ projectName, projectPath: cwd, status: v.status, request: v.request, imageCount: v.images.length })
    // 临时对象只供本轮消息和请求处理使用，不占用任务编号、不保存、不参与看板统计
    const t: Task = {
      id: 'prompt:' + randomUUID(), no: 0, title: '提示词建单', desc: '', accept: [],
      projectId: w.projectId, projectName, workspaceId: w.id, branch: w.branch, path: cwd,
      ...defaults, priority: 'normal', worktree: false, status: 'todo', createdAt: now, updatedAt: now
    }
    const run: Run = { path: cwd, branch: w.branch, startedAt: now, now: '正在启动 Codex', calls: [], feed: [], files: [], messages: [] }
    this.log(`正在启动建单会话：${projectName}，${v.status}，图片 ${v.images.length} 张`)
    return this.exclusive(t.id, async () => {
      let link: Link | undefined
      const payload = this.input(text, v.images)
      try {
        link = await this.d.connect(cwd, { allowPlugin: true })
        run.thread = await this.newSession(t, link, cwd)
        if (await this.canTryWake()) {
          await link.call('thread/name/set', { threadId: run.thread, name: cut(`提示词建单 · ${projectName}`, 80) }).catch((e) => this.log('建单会话命名失败：' + textOf(e)))
          await this.saveThreadSettings(link, run.thread, cwd, t, true)
          await link.close()
          link = undefined
          const handoff = await this.handoffToClient(run.thread, payload)
          if (handoff.handedOff) {
            const url = `codex://threads/${run.thread}`
            if (!deferOpen) await this.d.launch?.(url).catch((e) => this.log('自动打开建单会话失败：' + textOf(e)))
            this.log(`已由 Codex 桌面客户端无锁接管建单会话：${run.thread}`)
            return { thread: run.thread, opened: true, url }
          }
          link = await this.d.connect(cwd, { allowPlugin: true })
          await link.call('thread/resume', { threadId: run.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] })
        }
        await this.begin(t, run, link, payload, true)
      } catch (error) {
        await link?.close()
        this.log(`建单会话启动失败：${(error as Error)?.name}`)
        if (error instanceof UserError) throw error
        throw new UserError('Codex 建单会话启动失败，请先检查项目会话，避免重复建单')
      }
      this.log(`已启动建单会话：${run.thread}（等待本轮结束释放写锁后自动打开）`)
      return { thread: run.thread, opened: false }
    })
  }

  /** 启动任务执行，优先预建落盘并唤醒 Codex 桌面客户端同进程无锁执行，离线或未接管时回退本地连接 */
  run(id: string, mode: 'here' | 'new') {
    return this.exclusive(id, async () => {
      const t = this.need(id)
      if (t.status === 'running') throw new UserError('任务正在执行', 'conflict')
      if (t.run?.request) throw new UserError('Codex 正在等你答复，请先处理或停止', 'conflict')
      const at = () => this.workspaces.find((x) => x.id === t.workspaceId)
      if (!at()) await this.refresh()
      const w = at()
      if (!w) throw new UserError(t.status === 'todo' ? '项目目录已经不存在，请编辑任务重新选择' : '项目目录已经不存在，可以移回「未开始」后重新选择')
      if (!this.codex.ready && this.codex.problem) throw new UserError(this.codex.problem)
      let tree: gitApi.Tree | undefined
      if (mode === 'new') {
        if (!this.projects.find((p) => p.id === w.projectId)?.git) throw new UserError('这个项目不是 Git 仓库，不能新建工作树')
        const name = code(t).toLowerCase()
        tree = await this.git.addTree(w.path, path.join(this.treeRoot, path.basename(w.path) || 'project', name), 'codex/' + name).catch((e) => {
          throw new UserError('新建工作树失败：' + textOf(e))
        })
      }
      const cwd = tree?.path ?? w.path
      const run: Run = { branch: tree?.branch ?? w.branch, path: cwd, worktree: tree?.path, startedAt: this.now(), now: '正在启动 Codex', calls: [], feed: [], files: [], messages: [] }
      let link: Link | undefined
      try {
        run.base = await this.git.head(cwd)
        if (!tree) run.baseline = this.git.baselineOf((await this.git.changes(cwd, run.base)) ?? [])
        link = await this.d.connect(cwd)
        run.thread = await this.newSession(t, link, cwd)
        await link.call('thread/name/set', { threadId: run.thread, name: cut(`${code(t)} ${t.title}`, 80) }).catch((e) => this.log('会话命名失败：' + textOf(e)))
        const { text, pics } = this.brief(t)
        const payload = this.input(text, pics)
        if (await this.canTryWake()) {
          await this.saveThreadSettings(link, run.thread, cwd, t, false)
          await link.close()
          link = undefined
          const handoff = await this.handoffToClient(run.thread, payload)
          if (handoff.handedOff) {
            this.syncedItems.delete(t.id)
            pushFeed(run, { at: run.startedAt, kind: 'start', text: '交由 Codex 客户端执行', detail: run.branch || run.path })
            Object.assign(run, {
              outside: true,
              turn: handoff.turn?.id,
              queued: handoff.turn ? undefined : this.now(),
              now: 'Codex 客户端正在处理'
            })
            Object.assign(t, { status: 'running', reason: undefined, doneAt: undefined, run })
            this.active.set(run.thread, this.now())
            this.log(`任务 ${code(t)} 已交由 Codex 桌面客户端无锁执行：${run.thread}`)
            const view = this.view(this.touch(t))
            void this.peek(t).catch(() => {})
            return view
          }
          link = await this.d.connect(cwd)
          await link.call('thread/resume', { threadId: run.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] })
        }
        pushFeed(run, { at: run.startedAt, kind: 'start', text: '启动 Codex', detail: run.branch || run.path })
        await this.begin(t, run, link, payload)
      } catch (e) {
        await link?.close()
        // 什么都还没有做，刚建好的工作树一并收回
        if (tree) await this.git.removeTree(tree.path).catch(() => {})
        throw new UserError('Codex 启动失败：' + explain({ message: textOf(e) }))
      }
      return this.view(this.touch(t))
    })
  }
  /** 启动任务或独立建单会话的一轮，保留授权通道，发送失败时恢复原状态 */
  private async begin(t: Task, run: Run, link: Link, input: unknown, isPrompt = false) {
    const live: Live = { prompt: isPrompt ? t : undefined, link, run, turn: '', items: [], queue: [], extra: [], over: false }
    const before = { status: t.status, reason: t.reason, doneAt: t.doneAt, run: t.run }
    const { endedAt, ask, outside, queued } = run
    Object.assign(run, { endedAt: undefined, ask: undefined, request: undefined, outside: undefined, queued: undefined })
    Object.assign(t, { status: 'running', reason: undefined, doneAt: undefined, run })
    this.lives.set(t.id, live)
    link.listen((n) => this.hear(t, live, n))
    link.lost((why) => {
      // 请求还没有返回时，由下面的 catch 处理
      if (live.over || !live.turn) return
      this.end(t, live)
      if (live.prompt) this.d.post('notice', '建单会话连接中断，请检查会话 ' + live.run.thread)
      this.pend(t, 'lost', `${why}\n会话仍然保留，可以继续。`, { kind: 'fail', text: 'Codex 意外退出' })
    })
    try {
      const { turn } = await link.call('turn/start', { threadId: run.thread, input, model: t.model ?? null, effort: t.effort ?? null })
      if (!turn?.id) throw new UserError('未收到首条消息回执，请先检查会话再重试')
      live.turn = run.turn = turn.id
      if (run.now.startsWith('正在')) run.now = '正在思考'
    } catch (e) {
      if (live.over) return
      this.end(t, live)
      Object.assign(run, { endedAt, ask, outside, queued })
      Object.assign(t, before)
      throw e
    }
  }
  /** 结束本轮并移除建单会话中尚未答复的请求，建单会话正常结束后等待连接完全关闭再自动打开 */
  private end(t: Task, live: Live, openAfterClose = false) {
    live.over = true
    live.run.request = undefined
    if (live.extra.length) live.run.unsent = live.extra
    if (this.lives.get(t.id) === live) this.lives.delete(t.id)
    if (live.prompt) this.d.post('promptRequests', this.promptRequests())
    const closing = live.link.close().catch(() => {})
    if (openAfterClose && live.prompt && live.run.thread && this.d.launch) {
      const threadId = live.run.thread
      const launch = this.d.launch
      void closing.then(async () => {
        try {
          await launch(`codex://threads/${threadId}`)
          this.log(`建单会话已结束并释放写锁，已自动打开会话：${threadId}`)
        } catch {
          this.log(`建单会话已结束，但未能自动打开：${threadId}`)
        }
      })
    }
  }

  private hear(t: Task, live: Live, n: Note) {
    if (live.over) return
    const r = live.run
    const p = n.params ?? {}
    if (n.id !== undefined) return this.asked(t, live, n)
    if (n.method === 'item/started') {
      const a = describe(p.item, r.path)
      // 搜索内容要到完成时才知道
      if (!a || (a.kind === 'web' && !a.target)) return
      addActivity(r, a, this.now())
      this.touch(t, true)
    } else if (n.method === 'item/completed') {
      const { item } = p
      live.items.push(item)
      if (item.type === 'agentMessage' && item.text?.trim()) r.now = headline(item.text) || r.now
      if (item.type === 'userMessage') live.extra = live.extra.filter((x) => !item.content?.some((c: Any) => c.text === x))
      if (item.type === 'webSearch') {
        const a = describe(item, r.path)
        if (a?.target) addActivity(r, a, this.now())
      }
      if (item.type === 'fileChange') this.note(r, item)
      if (item.type === 'fileChange' || item.type === 'commandExecution') this.queueFiles(t)
      // 用户说的话在发送时已经记录
      if (item.type !== 'userMessage' && addMsg((r.messages ??= []), item, r.path)) this.touch(t, true)
    } else if (n.method === 'serverRequest/resolved') {
      // 请求在别处得到处理，或已经超时
      if (live.asked?.rpc === p.requestId) this.next(t, live)
      else live.queue = live.queue.filter((x) => x.rpc !== p.requestId)
    } else if (n.method === 'turn/completed' && (!live.turn || p.turn.id === live.turn)) {
      // 极快结束的一轮，通知可能早于请求的返回
      live.turn = r.turn = p.turn.id
      this.end(t, live, !!live.prompt)
      if (live.prompt) return
      this.settle(t, p.turn, lastWords(live.items) || lastWords(p.turn.items))
    }
  }
  /** 不是 Git 目录时，从会话里记录改过的文件 */
  private note(r: Run, item: Any) {
    if (r.base) return
    for (const c of item.changes ?? []) {
      const file = path.isAbsolute(c.path) ? path.relative(r.path, c.path).replace(/\\/g, '/') : c.path
      if (!r.files.some((f) => f.path === file)) r.files.push({ path: file, add: -1, del: -1 })
    }
  }
  /** 一轮结束，决定是等确认、等验收还是失败 */
  private settle(t: Task, turn: Any, last: string) {
    const r = t.run!
    const { text, done } = splitMark(last)
    if (text) r.result = text
    r.outside = undefined
    if (turn.status === 'failed') {
      const why = explain(turn.error)
      ;(r.messages ??= []).push({ role: 'error', text: why })
      this.pend(t, 'failed', why, { kind: 'fail', text: '执行失败' })
    } else if (turn.status === 'interrupted') this.pend(t, 'stopped', '执行被中断，会话仍然保留，可以继续。', { kind: 'stop', text: '执行被中断' })
    else if (!done && asksQuestion(text)) this.pend(t, 'question', text, { kind: 'ask', text: '等你确认' })
    // 停下来却没有报告完成，多半只做完了其中一步，不能提示验收
    else if (!done && text && !r.reported) this.pend(t, 'paused', text, { kind: 'ask', text: 'Codex 停下了，没有报告任务完成' })
    else this.pend(t, 'review', text || '本轮执行已结束，请检查结果。', { kind: 'done', text: '本轮执行结束' })
    if (done && turn.status === 'completed') r.reported = true
    void this.collect(t)
  }
  private pend(t: Task, reason: Reason, ask: string, feed: Omit<FeedItem, 'at'>) {
    const r = t.run!
    const now = this.now()
    Object.assign(r, { ask, endedAt: now, queued: undefined })
    pushFeed(r, { at: now, ...feed })
    Object.assign(t, { status: 'pending', reason, doneAt: undefined })
    this.touch(t)
  }

  /* ---------- 请求与答复 ---------- */
  private asked(t: Task, live: Live, n: Note) {
    const a = toRequest(n.method, n.params ?? {}, `${n.params?.turnId ?? ''}:${n.id}`, live.run.path)
    if (!a) return live.link.refuse(n.id!)
    // 完全访问模式下自动放行所有权限审批请求，仅保留向用户提问类请求
    if (t.access === 'full' && a.request.kind !== 'question' && a.decide) {
      const reply = a.decide(a.request.session ? 'session' : 'allow')
      queueMicrotask(() => {
        if (!live.over) live.link.answer(n.id!, reply)
      })
      pushFeed(live.run, { at: this.now(), kind: 'reply', text: '已按完全访问自动放行', detail: this.what(a) })
      this.touch(t, true)
      return
    }
    const item = { ...a, rpc: n.id! }
    if (live.asked) live.queue.push(item)
    else this.show(t, live, item)
  }
  /** 展示授权或提问，独立建单会话通过专用事件通知看板 */
  private show(t: Task, live: Live, item: Waiting) {
    live.asked = item
    live.run.request = item.request
    const q = item.request.kind === 'question'
    this.pend(t, q ? 'question' : 'permission', askText(item.request), { kind: 'ask', text: q ? '提出问题' : '请求授权', detail: this.what(item) })
    if (live.prompt) this.d.post('promptRequests', this.promptRequests())
  }
  private what = (a: Asked) => (a.request.what ? cut(a.request.what.split('\n')[0]!, 160) : undefined)
  /** 处理当前请求后切到下一项或清空对应的会话请求 */
  private next(t: Task, live: Live) {
    live.asked = undefined
    live.run.request = undefined
    const more = live.queue.shift()
    if (more) return this.show(t, live, more)
    Object.assign(live.run, { ask: undefined, endedAt: undefined, now: '正在思考' })
    Object.assign(t, { status: 'running', reason: undefined })
    this.touch(t)
    if (live.prompt) this.d.post('promptRequests', this.promptRequests())
  }
  /** 校验答复与当前待处理请求一致，建单会话只从运行中的连接取回 */
  private pending(id: string, request: string) {
    this.writable()
    const live = this.lives.get(id)
    const t = live?.prompt ?? this.need(id)
    if (!live?.asked || live.asked.request.id !== request) throw new UserError('这项请求已经处理过了', 'conflict')
    return { t, live, a: live.asked }
  }
  decide(id: string, request: string, decision: Decision) {
    const { t, live, a } = this.pending(id, request)
    const text = ({ allow: '你允许了一次', session: '你允许了这次会话里的同类操作', deny: '你拒绝了请求' } as Record<string, string>)[decision]
    if (!a.decide || !text) throw new UserError('这项请求需要填写内容', 'invalid_params')
    live.link.answer(a.rpc, a.decide(decision))
    pushFeed(live.run, { at: this.now(), kind: 'reply', text, detail: this.what(a) })
    this.next(t, live)
    return this.view(t)
  }
  answer(id: string, request: string, answers: Record<string, string>) {
    const { t, live, a } = this.pending(id, request)
    if (!a.answer) throw new UserError('这项请求不需要填写内容', 'invalid_params')
    live.link.answer(a.rpc, a.answer(Object.fromEntries(Object.entries(answers ?? {}).map(([k, v]) => [k, String(v).slice(0, 4000)]))))
    pushFeed(live.run, { at: this.now(), kind: 'reply', text: '你回答了问题' })
    this.next(t, live)
    return this.view(t)
  }
  /** 让正在进行的一轮停下并关闭它的进程 */
  private async halt(t: Task, live: Live) {
    live.over = true
    await live.link.call('turn/interrupt', { threadId: live.run.thread, turnId: live.turn }, 5000).catch((e) => this.log('停止请求失败：' + textOf(e)))
    // 留一点时间保存已经产生的内容
    await new Promise((r) => setTimeout(r, 300 * this.pace))
    this.end(t, live)
  }
  stop(id: string) {
    return this.exclusive(id, async () => {
      const t = this.need(id)
      const live = this.lives.get(id)
      if (t.run?.outside) throw new UserError('这一轮在 Codex 的会话里进行，请打开会话停止')
      // 后台重启等情况下，任务可能已经没有对应的执行
      if (live) await this.halt(t, live)
      else if (t.status !== 'running') throw new UserError('任务没有在执行', 'conflict')
      this.pend(t, 'stopped', '执行已中断，会话仍然保留。请检查已经写入的改动，再决定继续会话、重新执行或标记完成。', { kind: 'stop', text: '你停止了执行' })
      void this.collect(t)
      return this.view(t)
    })
  }
  async reply(id: string, text: string, as = '你回复了 Codex') {
    const msg = String(text ?? '').trim().slice(0, 1e4)
    if (!msg) throw new UserError('请填写内容', 'invalid_params')
    return this.exclusive(id, async () => {
      const t = this.need(id)
      const r = t.run
      if (!r?.thread || t.status === 'todo' || t.archivedAt) throw new UserError('任务当前不能回复', 'conflict')
      if (r.request) throw new UserError('请先处理上面的请求', 'conflict')
      const record = (what: string) => {
        ;(r.messages ??= []).push({ role: 'user', text: cut(msg, 4000) })
        pushFeed(r, { at: this.now(), kind: 'reply', text: what, detail: cut(msg, 160) })
        return this.view(this.touch(t))
      }
      const live = this.lives.get(id)
      if (live) {
        const sent = await live.link.call('turn/steer', { threadId: r.thread, expectedTurnId: live.turn, input: this.input(msg) }).then(
          () => true,
          (e) => {
            // 恰好在这时结束，改为开始新的一轮
            if (live.over) return false
            throw new UserError('发送失败：' + textOf(e))
          }
        )
        if (sent) {
          live.extra.push(msg)
          return record('你补充了要求')
        }
      }
      if (r.outside) return this.enqueue(t, msg, record, true)
      const fullMsg = [...(r.unsent ?? []), msg].join('\n\n')
      if (await this.canTryWake()) {
        // 客户端尚未持有该会话时先同步最新任务模型与权限设置，已被客户端打开则直接入队唤醒
        const cwd = await stat(r.path).then(() => r.path, () => undefined)
        if (cwd) {
          let prep: Link | undefined
          try {
            prep = await this.d.connect(cwd)
            await prep.call('thread/resume', { threadId: r.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] })
            await this.saveThreadSettings(prep, r.thread, cwd, t, false)
          } catch (e) {
            if (!occupied(e)) this.log(`同步回复会话配置跳过（${r.thread}）：${textOf(e)}`)
          } finally {
            await prep?.close()
          }
        }
        const handoff = await this.handoffToClient(r.thread, this.input(fullMsg), r.turn)
        if (handoff.handedOff) {
          r.unsent = undefined
          Object.assign(r, {
            outside: true,
            endedAt: undefined,
            ask: undefined,
            request: undefined,
            turn: handoff.turn?.id ?? r.turn,
            queued: handoff.turn ? undefined : this.now(),
            now: 'Codex 客户端正在处理'
          })
          Object.assign(t, { status: 'running', reason: undefined, doneAt: undefined })
          this.active.set(r.thread, this.now())
          const view = record(as)
          void this.peek(t).catch(() => {})
          return view
        }
      }
      const before = r.now
      let link: Link | undefined
      try {
        link = await this.d.connect(await stat(r.path).then(() => r.path, () => undefined))
        await link.call('thread/resume', { threadId: r.thread, excludeTurns: true, model: t.model ?? null, ...POLICY[t.access] })
        r.now = '正在处理你的回复'
        // 先记录再开始，新的内容才会排在后面
        record(as)
        try {
          await this.begin(t, r, link, this.input(fullMsg))
          r.unsent = undefined
        } catch (e) {
          r.messages!.pop()
          r.feed.shift()
          throw e
        }
        return this.view(this.touch(t))
      } catch (e) {
        await link?.close()
        r.now = before
        this.touch(t)
        if (occupied(e)) return this.enqueue(t, msg, record, true)
        if (/no rollout found|not found|no such/i.test(textOf(e))) throw new UserError('原来的会话已经不在，请重新执行')
        throw new UserError('发送失败：' + explain({ message: textOf(e) }))
      }
    })
  }
  /** 会话正在 Codex 里打开：把回复放进它的队列，并按需静默唤醒客户端处理 */
  private async enqueue(t: Task, msg: string, record: (what: string) => TaskView, tryWake = false) {
    const r = t.run!
    await this.read('thread/queue/add', { threadId: r.thread, clientUserMessageId: `codex-tasks-${this.now().toString(36)}`, input: this.input(msg) }).catch((e) => {
      throw new UserError('发送失败：' + textOf(e))
    })
    if (tryWake && r.thread && (await this.canTryWake())) {
      void this.d.wake!(r.thread).catch((e) => this.log(`唤醒客户端消费补充消息失败（${r.thread}）：${textOf(e)}`))
    }
    if (t.status !== 'running') {
      Object.assign(r, { outside: true, queued: this.now(), endedAt: undefined, ask: undefined, now: '等 Codex 会话处理你的回复' })
      Object.assign(t, { status: 'running', reason: undefined, doneAt: undefined })
    }
    return record('你回复了 Codex')
  }

  /* ---------- 在 Codex 里继续的会话 ---------- */
  /** 后台重启后，核对中断时正在进行的任务 */
  private async recover(t: Task, resume: boolean) {
    const r = t.run!
    r.request = undefined
    const turn = r.thread && (await this.latest(r.thread).catch(() => undefined))
    if (t.run !== r || this.lives.has(t.id)) return
    if (turn && turn.id === r.turn && turn.completedAt && turn.status !== 'interrupted') return this.finish(t, turn)
    this.pend(t, 'lost', 'Codex 关闭时任务还没有做完。会话仍然保留，可以继续。', { kind: 'fail', text: '执行中断' })
    void this.collect(t)
    if (resume && r.thread)
      await this.reply(t.id, '刚才的执行被打断了。请先检查已经完成的部分，再接着完成任务。', '自动接着执行').catch((e) => this.log('自动继续失败：' + textOf(e)))
  }
  private async latest(thread: string): Promise<Any> {
    return (await this.read('thread/turns/list', { threadId: thread, limit: 1, sortDirection: 'desc', itemsView: 'full' })).data[0]
  }
  /** 定时检查：用户可能直接在 Codex 的会话窗口里继续了任务 */
  async look() {
    if (this.looking || this.store.readOnly) return
    const list = [...this.store.tasks.values()]
      .filter((t) => t.run?.thread && !t.archivedAt && !this.lives.has(t.id) && !this.busy.has(t.id))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 100)
    if (!list.length) return
    this.looking = true
    try {
      const { data } = await this.read('thread/list', { includedThreadIds: list.map((t) => t.run!.thread!), limit: 100 })
      const at = new Map<string, number>(data.map((x: Any) => [x.id, x.updatedAt]))
      for (const t of list) {
        const id = t.run?.thread
        const stamp = id && at.get(id)
        if (!id || !stamp) continue
        const moved = this.seen.get(id) !== stamp
        if (moved) {
          this.seen.set(id, stamp)
          this.active.set(id, this.now())
        }
        if (moved || t.run!.outside) await this.peek(t).catch((e) => this.log('读取会话失败：' + textOf(e)))
      }
    } catch (e) {
      this.log('检查会话失败：' + textOf(e))
    } finally {
      this.looking = false
    }
  }
  private async peek(t: Task) {
    const r = t.run!
    const turn = await this.latest(r.thread!)
    if (t.run !== r || this.lives.has(t.id) || this.busy.has(t.id)) return
    // 正在进行的一轮，从别的进程看是「中断」但没有结束时间
    const going = !!turn && !turn.completedAt && (turn.status === 'inProgress' || turn.status === 'interrupted')
    if (!turn || turn.id === r.turn) {
      if (!r.outside) return
      if (r.queued) {
        if (this.now() - r.queued < QUEUE_WAIT) return
        r.outside = undefined
        return this.pend(t, 'paused', '回复已经放进会话的队列，但 Codex 还没有处理。请打开会话查看。', { kind: 'ask', text: '回复还没有处理' })
      }
      if (!turn) return
      if (!going) return this.finish(t, turn)
      if (this.now() - (this.active.get(r.thread!) ?? this.now()) > OUTSIDE_WAIT) return this.finish(t, { ...turn, status: 'interrupted' })
      return this.follow(t)
    }
    r.turn = turn.id
    r.queued = undefined
    if (!going) return this.finish(t, turn)
    if (t.status !== 'running') pushFeed(r, { at: this.now(), kind: 'reply', text: '你在 Codex 会话里继续了工作' })
    Object.assign(r, { outside: true, endedAt: undefined, ask: undefined, now: 'Codex 会话正在处理' })
    Object.assign(t, { status: 'running', reason: undefined, doneAt: undefined })
    this.touch(t)
    await this.follow(t)
  }
  /** 读取会话全部轮次并同步客户端托管会话的新增工具动态与对话消息 */
  private async readTurns(r: Run): Promise<Any[]> {
    const res = await this.read('thread/read', { threadId: r.thread, includeTurns: true })
    return Array.isArray(res?.thread?.turns) ? res.thread.turns : []
  }
  /** 将客户端托管会话里新出现的工具步骤补充到任务动态和活动计数，按条目编号去重 */
  private syncOutsideActivities(t: Task, turns: Any[]): boolean {
    const r = t.run!
    let seen = this.syncedItems.get(t.id)
    if (!seen) {
      seen = new Set<string>()
      this.syncedItems.set(t.id, seen)
    }
    let changed = false
    for (const turn of turns) {
      for (const item of turn?.items ?? []) {
        const itemId = typeof item?.id === 'string' && item.id ? item.id : undefined
        if (!itemId || seen.has(itemId)) continue
        seen.add(itemId)
        if (item.type === 'fileChange') this.note(r, item)
        const act = describe(item, r.path)
        if (act && (act.kind !== 'web' || act.target)) {
          addActivity(r, act, this.now())
          changed = true
        }
      }
    }
    return changed
  }
  /** 同步会话里的新内容 */
  private async follow(t: Task) {
    const r = t.run!
    const turns = await this.readTurns(r)
    if (t.run !== r) return
    const list = toMessages(turns, r.path)
    const activityChanged = this.syncOutsideActivities(t, turns)
    const msgChanged = JSON.stringify(list) !== JSON.stringify(r.messages)
    if (!msgChanged && !activityChanged) return
    if (msgChanged) {
      r.messages = list
      const last = list.at(-1)
      if (last && last.role !== 'user') r.now = last.role === 'agent' ? headline(last.text) : last.text
    }
    this.queueFiles(t)
    this.touch(t, true)
  }
  /** 结束客户端托管轮次，补齐最终动态与消息后进入结算状态 */
  private async finish(t: Task, turn: Any) {
    const r = t.run!
    const turns = await this.readTurns(r).catch(() => undefined)
    const list = turns ? toMessages(turns, r.path) : (r.messages ?? [])
    if (t.run !== r || this.lives.has(t.id)) return
    if (turns) this.syncOutsideActivities(t, turns)
    // 失败说明由 settle 统一添加
    r.messages = turn.status === 'failed' && list.at(-1)?.role === 'error' ? list.slice(0, -1) : list
    this.settle(t, turn, lastWords(turn.items))
  }

  /** 通过系统默认方式直接打开指定 Codex 会话链接，仅允许合法的 codex://threads/ 地址 */
  async openThreadUrl(url: string) {
    if (!/^codex:\/\/threads\/[\w-]+$/i.test(String(url ?? '').trim())) throw new UserError('会话链接无效', 'invalid_params')
    await this.d.launch?.(url.trim())
  }
  /** 返回会话链接，direct 为真时由系统打开 */
  async open(id: string, direct = false) {
    const t = this.need(id)
    const r = t.run
    if (!r?.thread) throw new UserError('任务还没有会话')
    const url = `codex://threads/${r.thread}`
    this.log(`打开任务 ${code(t)} 会话（direct=${direct}，url=${url}）`)
    if (direct) await this.d.launch?.(url)
    return { url }
  }
  async locate(id: string, file: string) {
    const r = this.need(id).run
    if (!r) throw new UserError('任务还没有执行过')
    const root = (await this.git.top(r.path)) ?? r.path
    const full = path.resolve(root, String(file))
    if (!within(full, root)) throw new UserError('文件不在项目里', 'invalid_params')
    if (!(await stat(full).catch(() => null))) throw new UserError('文件已经不存在')
    return full
  }

  /* ---------- 文件变更 ---------- */
  private queueFiles(t: Task) {
    if (this.filing.has(t.id)) return
    this.filing.set(
      t.id,
      setTimeout(() => {
        this.filing.delete(t.id)
        void this.collect(t)
      }, FILES_FOR * this.pace)
    )
  }
  private async collect(t: Task) {
    const r = t.run
    if (!r?.base) return
    const list = await this.git.changes(r.path, r.base)
    if (!list || t.run !== r) return
    const files = this.git.sinceBaseline(list, r.baseline)
    if (JSON.stringify(files) === JSON.stringify(r.files)) return
    r.files = files
    this.touch(t, true)
  }
  tidy(id: string) {
    return this.exclusive(id, async () => {
      const t = this.need(id)
      const r = t.run
      if (!r?.worktree) throw new UserError('这个任务没有独立的工作树', 'conflict')
      if (t.status === 'running' || r.request) throw new UserError('任务正在执行，请先停止', 'conflict')
      // 只删除看板自己建的目录
      if (!within(r.worktree, this.treeRoot)) throw new UserError('这个目录不是任务看板创建的，不能删除')
      if (await stat(r.worktree).catch(() => null))
        await this.git.removeTree(r.worktree).catch((e) => {
          const m = textOf(e)
          throw new UserError(/modified or untracked/i.test(m) ? '工作树里还有没提交的改动，请先提交或处理后再删除' : '删除失败：' + m)
        })
      r.worktree = undefined
      pushFeed(r, { at: this.now(), kind: 'other', text: '删除了工作树', detail: `分支 ${r.branch} 仍然保留` })
      return this.view(this.touch(t))
    })
  }

  /* ---------- 完成、归档与撤销 ---------- */
  private undoable(id: string, change: (t: Task) => void) {
    this.writable()
    const t = this.need(id)
    const before = structuredClone(t)
    change(t)
    this.touch(t)
    for (const [k, u] of this.undos) if (this.now() - u.at > UNDO_FOR) this.undos.delete(k)
    const token = `${id}:${this.now()}:${this.undos.size}`
    this.undos.set(token, { at: this.now(), before })
    return { task: this.view(t), undo: token }
  }
  /** 撤销最近一次可撤销的任务状态变更，若撤销的是归档则按会话实际同步状态抵消待办或取消归档 */
  undo(token: string) {
    const u = this.undos.get(token)
    this.undos.delete(token)
    if (!u || this.now() - u.at > UNDO_FOR || this.lives.has(u.before.id)) throw new UserError('已经超过可撤销的时间')
    const cur = this.store.tasks.get(u.before.id)
    const pendingArchive = cur?.run?.archiving
    const unarchiving = !!cur?.archivedAt && !u.before.archivedAt
    this.store.tasks.set(u.before.id, u.before)
    const view = this.view(this.touch(u.before))
    if (unarchiving) {
      if (pendingArchive?.to === true && this.archiveRetryAt.get(u.before.id) !== Infinity) {
        this.archiveRetryAt.delete(u.before.id)
        this.log(`撤销任务归档：${code(u.before)}（原会话归档尚未执行，已直接取消待办）`)
      } else {
        this.log(`撤销任务归档：${code(u.before)}`)
        void this.syncThreadArchive(u.before, false)
      }
    }
    return { task: view }
  }
  private idle(id: string) {
    const t = this.need(id)
    if (t.status === 'running' || this.lives.has(id)) throw new UserError('任务正在执行，请先停止或等待结束', 'conflict')
  }
  accept(id: string) {
    this.idle(id)
    return this.undoable(id, (t) => {
      const now = this.now()
      t.run ??= { branch: t.branch, path: t.path, startedAt: now, now: '', calls: [], feed: [], files: [] }
      t.run.endedAt ??= now
      pushFeed(t.run, { at: now, kind: 'done', text: t.run.thread ? '验收通过' : '手动标记完成' })
      Object.assign(t, { status: 'done', reason: undefined, doneAt: now })
    })
  }
  reopen(id: string) {
    this.idle(id)
    return this.undoable(id, (t) => Object.assign(t, { status: 'todo', reason: undefined, doneAt: undefined, run: undefined }))
  }
  /** 归档已完成任务，并在开启同步归档会话时通过 Codex app-server 同步归档对应会话 */
  archive(id: string) {
    if (this.need(id).status !== 'done') throw new UserError('只有已完成的任务可以归档', 'conflict')
    const res = this.undoable(id, (t) => this.slim(t))
    const t = this.store.tasks.get(id)
    if (t) {
      this.log(`手动归档任务：${code(t)}`)
      void this.syncThreadArchive(t, true)
    }
    return res
  }
  /** 归档时精简记录，控制存储占用 */
  private slim(t: Task) {
    t.archivedAt = this.now()
    const r = t.run
    if (!r) return
    r.messages = r.messages?.slice(-6).map((m) => ({ ...m, text: cut(m.text, 800) }))
    r.baseline = undefined
    r.feed = r.feed.slice(0, 12).map(({ names: _, ...f }) => f)
    r.files = r.files.slice(0, 50)
  }
  /** 恢复已归档任务到看板，并在开启同步归档会话时同步取消归档对应会话 */
  restore(id: string) {
    this.writable()
    const t = this.need(id)
    const days = this.store.settings.autoArchiveDays
    t.archivedAt = undefined
    // 超过期限的任务从恢复时重新计时，否则会立刻被再次归档
    if (days && t.doneAt && this.now() - t.doneAt > days * DAY) t.doneAt = this.now()
    this.log(`恢复归档任务：${code(t)}`)
    const view = this.view(this.touch(t))
    void this.syncThreadArchive(t, false)
    return { task: view }
  }
  /** 按同步归档会话开关记下要归档或取消归档的会话并立即尝试一次，反向待办未执行时直接抵消 */
  private async syncThreadArchive(t: Task, archived: boolean) {
    if (!this.store.settings.archiveChatWithTask || !t.run?.thread) {
      if (t.run?.archiving) {
        t.run.archiving = undefined
        this.archiveRetryAt.delete(t.id)
        this.store.put(t)
        this.d.post('task', this.view(t))
      }
      return
    }
    if (t.run.archiving && t.run.archiving.to !== archived && this.archiveRetryAt.get(t.id) !== Infinity) {
      t.run.archiving = undefined
      this.archiveRetryAt.delete(t.id)
      this.store.put(t)
      this.d.post('task', this.view(t))
      this.log(`已抵消任务 ${code(t)} 尚未执行的 Codex 会话${archived ? '取消归档' : '归档'}待办`)
      return
    }
    t.run.archiving = { to: archived, since: this.now() }
    this.store.put(t)
    this.d.post('task', this.view(t))
    await this.queueThreadArchive(t.id, true)
  }
  /** 等待当前首次会话归档同步尝试完成或到达短超时，返回任务最新摘要视图 */
  async waitArchiveSync(id: string, timeoutMs = ARCHIVE_SYNC_WAIT): Promise<TaskView> {
    await Promise.race([
      this.archiveJobs.catch(() => {}),
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.max(10, timeoutMs * this.pace))
        timer.unref?.()
      })
    ])
    return this.view(this.need(id))
  }
  /** 将任务的会话归档待办排入队列，first 表示首次尝试，失败时记录原因 */
  private queueThreadArchive(id: string, first = false) {
    this.archiveRetryAt.set(id, Infinity)
    this.archiveJobs = this.archiveJobs.then(() => this.applyThreadArchive(id, first)).catch((e) => this.log('同步 Codex 会话归档异常：' + textOf(e)))
    return this.archiveJobs
  }
  /** 执行任务当前的会话归档待办，失败时保留待办等待重试，完成或放弃后清除并推送最新状态 */
  private async applyThreadArchive(id: string, first: boolean) {
    const t = this.store.tasks.get(id)
    const threadId = t?.run?.thread
    const want = t?.run?.archiving
    if (!t || !threadId || !want) return void this.archiveRetryAt.delete(id)
    const what = `任务 ${code(t)} 的 Codex 会话 ${threadId}`
    const verb = want.to ? '归档' : '取消归档'
    let note: string
    if (!this.store.settings.archiveChatWithTask) note = `「同步归档会话」已关闭，不再${verb}${what}`
    else if (want.to && [...this.store.tasks.values()].some((o) => o.id !== id && !o.archivedAt && o.run?.thread === threadId))
      note = `${what}仍被其他未归档任务使用，暂不归档`
    else
      try {
        await this.read(want.to ? 'thread/archive' : 'thread/unarchive', { threadId })
        note = `已同步${verb}${what}`
      } catch (e) {
        // 已经是目标状态或会话已被删除时，Codex 都回复找不到
        if (/no (?:archived )?rollout found|not[_\s-]*found|no such thread|does not exist/i.test(textOf(e))) note = `${what}无需${verb}，已经处理过或会话不存在`
        else {
          const waited = this.now() - want.since
          if (waited < ARCHIVE_GIVE_UP) {
            if (first) this.log(`${what}暂时无法${verb}，${occupied(e) ? '会话正在别处打开，' : ''}稍后自动重试：${textOf(e)}`)
            this.archiveRetryAt.set(id, this.now() + (waited < 36e5 ? ARCHIVE_RETRY : ARCHIVE_RETRY_SLOW))
            return
          }
          note = `放弃${verb}${what}，已重试超过 7 天：${textOf(e)}`
        }
      }
    this.log(note)
    // 执行期间可能已经撤销或再次归档，只清除本次处理的待办
    const cur = this.store.tasks.get(id)
    if (cur?.run?.archiving !== want) return
    cur.run.archiving = undefined
    this.archiveRetryAt.delete(id)
    this.store.put(cur)
    this.d.post('task', this.view(cur))
  }
  /** 重试到期的会话归档待办，force 为真时忽略冷却时间立即抢占重试 */
  retryThreadArchives(force = false) {
    if (this.store.readOnly) return
    const now = this.now()
    for (const t of this.store.tasks.values()) {
      if (!t.run?.archiving) continue
      const retryAt = this.archiveRetryAt.get(t.id) ?? 0
      if (retryAt === Infinity) continue
      if (force || retryAt <= now) void this.queueThreadArchive(t.id)
    }
  }
  /** 调用 Codex app-server 删除指定会话，若会话已不存在则幂等视为已清理 */
  private async deleteThread(threadId: string) {
    try {
      await this.read('thread/delete', { threadId }, 15e3)
    } catch (e) {
      const msg = textOf(e)
      if (/not[_\s-]*found|no such thread|does not exist/i.test(msg)) {
        this.log(`Codex 会话已不存在，幂等视为已清理：${threadId}`)
        return
      }
      throw new Error(`删除 Codex 会话 ${threadId} 失败：${msg}`)
    }
  }
  /** 清除指定任务关联的定时推送、文件收集和撤销快照，避免残留异步引用 */
  private clearTaskRefs(id: string) {
    const p = this.posting.get(id)
    if (p) {
      clearTimeout(p)
      this.posting.delete(id)
    }
    const f = this.filing.get(id)
    if (f) {
      clearTimeout(f)
      this.filing.delete(id)
    }
    for (const [k, u] of this.undos) if (u.before.id === id) this.undos.delete(k)
    this.archiveRetryAt.delete(id)
    this.syncedItems.delete(id)
  }
  /** 将被 Codex 桌面端占用的待删会话登记到持久化队列，等待写锁释放后后台自动补删 */
  private enqueuePendingThreadDelete(threadId: string, taskCode: string) {
    const existing = this.store.pendingDeleteThreads.find((x) => x.threadId === threadId)
    if (existing) {
      if (taskCode && !existing.taskCode) existing.taskCode = taskCode
      return
    }
    this.store.pendingDeleteThreads.push({ threadId, taskCode, queuedAt: this.now(), attempts: 0 })
    this.store.saveMeta()
  }
  /** 从待补删会话队列中移除指定会话并持久化元数据 */
  private dropPendingThreadDelete(threadId: string) {
    const before = this.store.pendingDeleteThreads.length
    if (!before) return
    this.store.pendingDeleteThreads = this.store.pendingDeleteThreads.filter((x) => x.threadId !== threadId)
    if (this.store.pendingDeleteThreads.length !== before) this.store.saveMeta()
  }
  /** 后台重试因写锁被占用而延迟删除的 Codex 会话，释放后自动完成清理 */
  async flushPendingThreadDeletes(): Promise<number> {
    if (this.flushingDeletes || this.store.readOnly || !this.store.pendingDeleteThreads.length) return 0
    this.flushingDeletes = true
    let cleaned = 0
    try {
      const activeThreads = new Set<string>()
      for (const t of this.store.tasks.values()) {
        if (t.run?.thread) activeThreads.add(t.run.thread)
      }
      const next: typeof this.store.pendingDeleteThreads = []
      let changed = false
      const now = this.now()
      for (const item of [...this.store.pendingDeleteThreads]) {
        if (activeThreads.has(item.threadId)) {
          this.log(`取消延迟补删 Codex 会话 ${item.threadId}（已有任务重新引用该会话）`)
          changed = true
          continue
        }
        if (now - item.queuedAt > PENDING_DELETE_TTL) {
          this.log(`放弃延迟补删 Codex 会话 ${item.threadId}（原任务 ${item.taskCode || '未知'}，等待释放已超过 7 天）`)
          changed = true
          continue
        }
        try {
          await this.deleteThread(item.threadId)
          cleaned++
          changed = true
          this.log(`后台自动补删 Codex 会话成功：${item.threadId}（原任务 ${item.taskCode || '未知'}）`)
        } catch (e) {
          if (occupied(e)) {
            next.push(item)
            continue
          }
          const attempts = item.attempts + 1
          changed = true
          if (attempts >= PENDING_DELETE_MAX_ERRORS) {
            this.log(`放弃延迟补删 Codex 会话 ${item.threadId}（连续失败 ${attempts} 次）：${textOf(e)}`)
          } else {
            this.log(`后台补删 Codex 会话失败（第 ${attempts} 次，稍后重试）：${item.threadId} - ${textOf(e)}`)
            next.push({ ...item, attempts })
          }
        }
      }
      if (changed) {
        this.store.pendingDeleteThreads = next
        this.store.saveMeta()
      }
    } finally {
      this.flushingDeletes = false
    }
    return cleaned
  }
  /** 执行任务删除及关联独占会话清理的核心逻辑，绝不删除项目代码、工作目录或工作树 */
  private async removeTasks(ids: string[], initialSkipped: DeleteSkipped[], single: boolean): Promise<DeleteResult> {
    const deletedIds: string[] = []
    const skipped: DeleteSkipped[] = [...initialSkipped]
    const removed: Task[] = []
    const imgs: string[] = []

    for (const id of ids) {
      await this.exclusive(id, async () => {
        const t = this.store.tasks.get(id)
        if (!t) {
          if (single) throw new UserError('任务已经不存在', 'invalid_params')
          return
        }
        const live = this.lives.get(id)
        if (live) {
          this.log(`删除进行中任务前中止执行：${code(t)}`)
          await this.halt(t, live)
        }
        this.clearTaskRefs(id)
        this.store.remove(id)
        removed.push(t)
        deletedIds.push(id)
        imgs.push(...this.imagesOf(t))
        this.d.post('removed', { id })
        this.log(`已删除任务：${code(t)}（${t.title}）`)
      })
    }

    if (!removed.length && skipped.length) throw new UserError('进行中的任务无法删除，请先停止', 'conflict')
    if (imgs.length) void this.cleanImages(imgs)

    // 扫描所有未被本次删除的剩余任务（含活跃与已归档任务），判定独占会话与共享会话
    const remainingThreads = new Set<string>()
    for (const rest of this.store.tasks.values()) {
      if (rest.run?.thread) remainingThreads.add(rest.run.thread)
    }
    const retainedThreads = new Set<string>()
    const exclusiveThreads = new Map<string, string>()
    for (const t of removed) {
      const threadId = t.run?.thread
      if (!threadId) continue
      if (remainingThreads.has(threadId)) {
        if (!retainedThreads.has(threadId)) {
          retainedThreads.add(threadId)
          this.log(`保留共享会话 ${threadId}（仍有其他任务关联），已解除任务 ${code(t)} 关联`)
        }
      } else if (!exclusiveThreads.has(threadId)) {
        exclusiveThreads.set(threadId, code(t))
        this.log(`标记独占会话待清理：${threadId}（关联任务 ${code(t)}）`)
      }
    }

    let deletedSessions = 0
    let queuedSessions = 0
    const sessionFailures: DeleteSessionFailure[] = []
    for (const [sessionId, taskCode] of exclusiveThreads) {
      try {
        await this.deleteThread(sessionId)
        this.dropPendingThreadDelete(sessionId)
        deletedSessions++
        this.log(`已清理任务 ${taskCode} 关联会话：${sessionId}`)
      } catch (e) {
        const message = textOf(e)
        if (occupied(e)) {
          this.enqueuePendingThreadDelete(sessionId, taskCode)
          queuedSessions++
          this.log(`任务 ${taskCode} 关联会话正被 Codex 打开，已加入后台自动补删队列（${sessionId}）：${message}`)
        } else {
          this.log(`清理任务 ${taskCode} 关联会话失败（${sessionId}）：${message}`)
          sessionFailures.push({ sessionId, taskCode, message })
        }
      }
    }

    const result: DeleteResult = {
      deletedIds,
      skipped,
      deletedSessions,
      retainedSessions: retainedThreads.size,
      ...(queuedSessions > 0 ? { queuedSessions } : {}),
      sessionFailures
    }
    this.log(
      `任务删除汇总：已删任务 ${result.deletedIds.length} 个，跳过 ${result.skipped.length} 个，已删会话 ${result.deletedSessions} 个，延迟补删会话 ${queuedSessions} 个，保留共享会话 ${result.retainedSessions} 个，会话清理失败 ${result.sessionFailures.length} 个`
    )
    return result
  }
  /** 删除单个任务并同步清理其独占关联会话，支持任意状态 */
  async delete(id: string): Promise<DeleteResult> {
    this.writable()
    const t = this.need(id)
    this.log(`开始删除单个任务：${code(t)}`)
    return this.removeTasks([id], [], true)
  }
  /** 批量删除任务并同步清理独占关联会话，支持所有任务状态 */
  async deleteMany(ids: string[]): Promise<DeleteResult> {
    this.writable()
    const unique = [...new Set((Array.isArray(ids) ? ids : []).filter((x): x is string => typeof x === 'string' && x.length > 0))]
    if (!unique.length) return { deletedIds: [], skipped: [], deletedSessions: 0, retainedSessions: 0, sessionFailures: [] }

    const targetIds: string[] = []
    for (const id of unique) {
      if (!this.store.tasks.has(id)) continue
      targetIds.push(id)
    }
    if (!targetIds.length) return { deletedIds: [], skipped: [], deletedSessions: 0, retainedSessions: 0, sessionFailures: [] }

    this.log(`开始批量删除任务：待删 ${targetIds.length} 个`)
    return this.removeTasks(targetIds, [], false)
  }
  private imagesOf(t: Partial<Pick<Task, 'images' | 'accept'>>) {
    return [...(t.images ?? []), ...(t.accept ?? []).flatMap((a) => a?.images ?? [])]
  }
  /** 清理没有任务使用的图片。复制出来的任务、可撤销的旧内容和未提交的表单也算在用 */
  async cleanImages(only?: string[]) {
    if (this.store.readOnly || only?.length === 0) return
    const used = new Set([...this.store.tasks.values(), ...[...this.undos.values()].map((u) => u.before)].flatMap((t) => this.imagesOf(t)))
    const draft = (this.ui as { modal?: { init?: Partial<TaskInput> & { line?: Check } } } | null)?.modal?.init
    if (draft) for (const id of this.imagesOf({ images: draft.images, accept: [...(draft.accept ?? []), ...(draft.line ? [draft.line] : [])] })) used.add(id)
    await this.images.clean(used, only).catch((e) => this.log('清理图片失败：' + textOf(e)))
  }
  /** 保存看板设置，支持兼容单传自动归档天数或按字段增量更新归档与新建任务默认配置 */
  saveSettings(input: number | (Partial<Omit<Settings, 'taskDefaults'>> & { taskDefaults?: TaskDefaults | null })): Settings {
    this.writable()
    const patch: Partial<Omit<Settings, 'taskDefaults'>> & { taskDefaults?: TaskDefaults | null } =
      typeof input === 'number' ? { autoArchiveDays: input } : input ?? {}
    const days = patch.autoArchiveDays ?? this.store.settings.autoArchiveDays
    if (![0, 3, 7, 30].includes(days)) throw new UserError('不支持的天数', 'invalid_params')
    const archiveChatWithTask =
      typeof patch.archiveChatWithTask === 'boolean' ? patch.archiveChatWithTask : this.store.settings.archiveChatWithTask
    const hasTaskDefaults = Object.hasOwn(patch, 'taskDefaults')
    const taskDefaults = hasTaskDefaults
      ? patch.taskDefaults === null
        ? undefined
        : normalizeTaskDefaults(patch.taskDefaults)
      : this.store.settings.taskDefaults
    this.store.settings = {
      autoArchiveDays: days,
      archiveChatWithTask,
      ...(taskDefaults ? { taskDefaults } : {})
    }
    this.store.saveMeta()
    this.log(
      `更新看板设置：autoArchiveDays=${days}，archiveChatWithTask=${archiveChatWithTask}，taskDefaults=${JSON.stringify(taskDefaults ?? null)}`
    )
    this.sweep()
    this.postMeta()
    return this.store.settings
  }
  /** 自动归档已到期的已完成任务，并按配置同步归档会话 */
  sweep() {
    const days = this.store.settings.autoArchiveDays
    if (!days || this.store.readOnly) return
    for (const t of this.store.tasks.values()) {
      if (t.status !== 'done' || t.archivedAt || !t.doneAt || this.now() - t.doneAt <= days * DAY) continue
      this.slim(t)
      this.touch(t)
      this.log(`到期自动归档任务：${code(t)}`)
      void this.syncThreadArchive(t, true)
    }
  }
}
