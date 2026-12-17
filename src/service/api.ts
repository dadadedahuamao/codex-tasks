// 界面和 Codex 可以调用的全部方法，以及推送给界面的变化
import type { PromptInput } from '../shared/prompt.ts'
import type { Access, Change, Changes, Priority, Status, Task, TaskDefaults, TaskInput } from '../shared/types.ts'
import { code, findProjects } from '../shared/util.ts'
import type { ImagePart } from './images.ts'
import { type Service, UserError } from './service.ts'
import type { Updater } from './updater.ts'

type Params = Record<string, any>
export type Api = (method: string, params: Params) => Promise<unknown>

/** 保留最近的变化，界面用序号取之后的部分 */
export class Feed {
  private list: { seq: number; change: Change }[] = []
  // 用时间作起点，后台重启后旧序号一定对不上，界面会重新读取
  private seq = Date.now() * 1000
  push(...change: Change) {
    this.list.push({ seq: ++this.seq, change })
    if (this.list.length > 400) this.list.splice(0, 200)
  }
  get last() {
    return this.seq
  }
  since(n: unknown): Changes {
    const from = Number(n)
    const first = this.list[0]?.seq ?? this.seq + 1
    if (!(from <= this.seq) || from < first - 1) return { seq: this.seq, list: [], reset: true }
    const out: Change[] = []
    const seen = new Set<string>()
    // 同一任务只取最新的一次
    for (const { seq, change } of [...this.list].reverse()) {
      if (seq <= from) break
      const key = change[0] === 'task' || change[0] === 'removed' ? change[1].id : change[0] === 'meta' ? 'meta' : change[0] === 'update' ? 'update' : String(seq)
      if (!seen.has(key)) out.unshift(change)
      seen.add(key)
    }
    return { seq: this.seq, list: out }
  }
}

export function makeApi(s: Service, feed: Feed, saveUi: (ui: unknown) => void = () => {}, updater?: Updater): Api {
  const table: Record<string, (p: Params) => unknown> = {
    snapshot: async () => {
      // 先取序号，读取期间的变化会再推送一次
      const seq = feed.last
      return { ...(await s.snapshot()), seq }
    },
    events: (p) => feed.since(p.since),
    refresh: async () => {
      await s.refresh(true)
      return s.meta()
    },
    detail: (p) => s.detail(p.id),
    'ui.save': (p) => {
      s.ui = p
      saveUi(p)
      return null
    },
    'settings.save': (p) =>
      s.saveSettings({
        ...(typeof p.autoArchiveDays === 'number' ? { autoArchiveDays: p.autoArchiveDays } : {}),
        ...(typeof p.archiveChatWithTask === 'boolean' ? { archiveChatWithTask: p.archiveChatWithTask } : {}),
        ...(Object.hasOwn(p, 'taskDefaults') ? { taskDefaults: p.taskDefaults } : {})
      }),
    // 优先复用已缓存的工作区与模型列表，仅在未命中时全量刷新，并采用低推理强度加速建单
    'prompt.start': async (p) => {
      const hit = s.workspaces.some((item) => item.id === p.workspaceId && item.projectId === p.projectId)
      if (!hit || !s.codex.models.length) await s.refresh()
      const defaults = s.store.settings.taskDefaults
      return s.startPrompt(p as PromptInput, { ...promptModelFor(s, defaults), access: accessFor(defaults) }, !!p.inApp)
    },
    'prompt.open': async (p) => {
      await s.openThreadUrl(String(p.url ?? ''))
      return null
    },
    'task.save': (p) => s.save(p as TaskInput),
    'task.patch': (p) => s.patch(p.id, p),
    'task.run': (p) => s.run(p.id, p.mode === 'new' ? 'new' : 'here'),
    'task.stop': (p) => s.stop(p.id),
    'task.reply': (p) => s.reply(p.id, p.text),
    'task.decide': (p) => s.decide(p.id, p.request, p.decision),
    'task.answer': (p) => s.answer(p.id, p.request, p.answers),
    'task.open': (p) => s.open(p.id, !!p.direct),
    'task.tidy': (p) => s.tidy(p.id),
    'task.accept': (p) => s.accept(p.id),
    'task.reopen': (p) => s.reopen(p.id),
    'task.archive': async (p) => {
      const res = s.archive(p.id)
      return { ...res, task: await s.waitArchiveSync(p.id) }
    },
    'task.restore': async (p) => {
      s.restore(p.id)
      return { task: await s.waitArchiveSync(p.id) }
    },
    'task.delete': (p) => s.delete(p.id),
    'task.deleteMany': (p) => s.deleteMany(p.ids),
    'task.undo': async (p) => {
      const res = s.undo(p.token)
      return { task: await s.waitArchiveSync(res.task.id) }
    },
    'image.put': (p) => s.images.put(p as ImagePart),
    'image.thumb': (p) => s.images.thumb(p.id),
    'image.read': (p) => s.images.read(p.id, Number(p.i) || 0),
    'file.locate': (p) => s.locate(p.id, p.path),
    'update.status': () => updater?.status() ?? { phase: 'idle', currentVersion: typeof APP_VERSION === 'string' ? APP_VERSION : '1.1.0', available: false },
    'update.check': (p) => updater?.check({ force: !!p.force, silent: !!p.silent }) ?? { phase: 'idle', currentVersion: typeof APP_VERSION === 'string' ? APP_VERSION : '1.1.0', available: false },
    'update.install': (p) => updater?.install({ forceStandalone: !!p.forceStandalone }) ?? { phase: 'idle', currentVersion: typeof APP_VERSION === 'string' ? APP_VERSION : '1.1.0', available: false },
    'update.dismiss': (p) => updater?.dismiss(typeof p.version === 'string' ? p.version : undefined) ?? { phase: 'idle', currentVersion: typeof APP_VERSION === 'string' ? APP_VERSION : '1.1.0', available: false },
    'tool.create': (p) => create(s, p),
    'tool.list': (p) => list(s, p)
  }
  return async (method, params) => {
    const fn = Object.hasOwn(table, method) ? table[method] : undefined
    if (!fn) throw new UserError(`不支持的操作 ${method}`, 'invalid_params')
    return fn(params ?? {})
  }
}

/* ---------- 供 Codex 在对话里使用 ---------- */
const STATUS: Record<Status, string> = { todo: '未开始', running: '进行中', pending: '待处理', done: '已完成' }
const line = (t: Task) => ({ code: code(t), title: t.title, project: t.projectName, status: STATUS[t.status], priority: t.priority, due: t.due, waiting_for: t.status === 'pending' ? t.run?.ask?.slice(0, 300) : undefined })

const PRIORITIES = new Set<Priority>(['urgent', 'high', 'normal', 'low'])
const ACCESS_SET = new Set<Access>(['ask', 'auto', 'full'])

/** 按显式传参与新建任务默认设置解析本次建单使用的模型与推理强度 */
function modelFor(s: Service, defaults: TaskDefaults | undefined, requested: { model?: string; effort?: string }) {
  const { models, model: codexDefault } = s.codex
  const findModel = (val?: string) => {
    const q = val?.trim()
    if (!q) return undefined
    return models.find((m) => m.id === q || m.name.toLowerCase() === q.toLowerCase())
  }
  const has = (id?: string) => models.some((m) => m.id === id)
  const reqModel = findModel(requested.model)
  const defModel = defaults?.model && has(defaults.model) ? defaults.model : undefined
  let model: string | undefined
  if (reqModel) model = reqModel.id
  else if (defModel) model = defModel
  else if (!models.length || !codexDefault || has(codexDefault)) model = undefined
  else model = models[0]!.id

  const targetObj = findModel(model ?? codexDefault)
  const validEffort = (val?: string) => {
    const q = val?.trim()
    if (!q) return undefined
    if (!targetObj?.efforts.length || targetObj.efforts.includes(q)) return q
    return undefined
  }
  const effort = validEffort(requested.effort) ?? (reqModel && reqModel.id !== defModel ? undefined : validEffort(defaults?.effort))
  return { model, effort }
}

/** 解析提示词建单会话使用的模型与低推理强度，减少拆单环节的思考耗时 */
function promptModelFor(s: Service, defaults: TaskDefaults | undefined) {
  const base = modelFor(s, defaults, {})
  const targetId = base.model ?? s.codex.model
  const targetObj = targetId
    ? s.codex.models.find((m) => m.id === targetId || m.name.toLowerCase() === targetId.toLowerCase())
    : undefined
  const efforts = targetObj?.efforts ?? []
  const effort = !efforts.length
    ? 'low'
    : efforts.includes('low')
      ? 'low'
      : efforts.includes('minimal')
        ? 'minimal'
        : base.effort
  return { model: base.model, effort }
}

/** 解析本次建单的执行权限，优先显式传参，否则使用默认设置，未配置时默认完全访问 */
function accessFor(defaults: TaskDefaults | undefined, requested?: string): Access {
  const pick = (val?: string): Access | undefined => (val && ACCESS_SET.has(val as Access) ? (val as Access) : undefined)
  return pick(requested?.trim()) ?? pick(defaults?.access) ?? 'full'
}

/** 按目录、项目名或最近任务偏好解析目标工作区 */
function resolveWorkspace(s: Service, want: string, wantInput: string) {
  const flat = (x: string) => x.replace(/[\\/]+/g, '/').replace(/\/$/, '').toLowerCase()
  const byPath = s.workspaces.filter((w) => want && (flat(want) + '/').startsWith(flat(w.path) + '/')).sort((a, b) => b.path.length - a.path.length)[0]
  const named = want && !byPath ? findProjects(s.projects, want) : []
  const exact = named.filter((x) => x.name.toLowerCase() === want.toLowerCase())
  const pick = exact.length === 1 ? exact[0] : named.length === 1 ? named[0] : undefined
  let lastWorkspaceId: string | undefined
  let maxNo = -1
  for (const t of s.store.tasks.values()) {
    if (t.no > maxNo) {
      maxNo = t.no
      lastWorkspaceId = t.workspaceId
    }
  }
  const w = byPath ?? (pick && s.workspaces.find((x) => x.projectId === pick.id)) ?? (wantInput ? undefined : s.workspaces.find((x) => x.id === lastWorkspaceId) ?? s.workspaces[0])
  return { w, named }
}

/** 供会话工具调用创建任务，支持路径、项目名、已有会话绑定及默认设置 */
async function create(s: Service, p: Params) {
  const rawThreadId = typeof p.threadId === 'string' && p.threadId.trim() ? p.threadId.trim() : ''
  const rawWant = String(p.project ?? '').trim()
  const wantInput = rawWant === '当前会话项目' || rawWant.toLowerCase() === 'current' ? '' : rawWant
  const inspected = rawThreadId ? await s.inspectThread(rawThreadId) : undefined
  const want = wantInput || (typeof inspected?.thread?.cwd === 'string' ? inspected.thread.cwd : '')
  let matched = resolveWorkspace(s, want, wantInput)
  if (!matched.w || !s.codex.models.length) {
    await s.refresh()
    matched = resolveWorkspace(s, want, wantInput)
  }
  const { w, named } = matched
  const defaults = s.store.settings.taskDefaults
  if (!w) throw new UserError(`请指定项目。可选：${(named.length ? named : s.projects).slice(0, 30).map((x) => x.name).join('、') || '还没有项目，请先在 Codex 里添加'}`, 'invalid_params')
  const rawPriority = typeof p.priority === 'string' ? (p.priority as Priority) : undefined
  const priority: Priority = rawPriority && PRIORITIES.has(rawPriority) ? rawPriority : defaults?.priority ?? 'normal'
  const chosenModel = modelFor(s, defaults, {
    model: typeof p.model === 'string' ? p.model : undefined,
    effort: typeof p.effort === 'string' ? p.effort : undefined
  })
  const access = accessFor(defaults, typeof p.access === 'string' ? p.access : undefined)
  const r = await s.save({
    title: p.title, desc: p.description ?? '', accept: (Array.isArray(p.acceptance) ? p.acceptance : []).map((text: unknown) => ({ text: String(text), done: false })),
    projectId: w.projectId, workspaceId: w.id, ...chosenModel, access, priority,
    worktree: !!p.worktree, start: p.start, due: p.due, run: rawThreadId ? false : !!p.run,
    ...(rawThreadId ? { threadId: inspected?.threadId ?? rawThreadId } : {})
  })
  const created = s.store.tasks.get(r.task.id)!
  console.info(
    `codex-tasks tool.create 已建单：${code(created)} ${created.title}（${created.projectName}，model=${created.model ?? 'default'}，effort=${created.effort ?? 'default'}，access=${created.access}，priority=${created.priority}，run=${!rawThreadId && !!p.run}${rawThreadId ? `，threadId=${created.run?.thread ?? rawThreadId}` : ''}）`
  )
  return { ...line(created), ...(rawThreadId ? { threadId: created.run?.thread ?? rawThreadId } : {}), error: r.error }
}
function list(s: Service, p: Params) {
  const all = [...s.store.tasks.values()].filter((t) => !t.archivedAt && (!p.status || t.status === p.status)).sort((a, b) => b.updatedAt - a.updatedAt)
  return { total: all.length, tasks: all.slice(0, 50).map(line) }
}
