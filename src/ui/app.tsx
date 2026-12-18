import { Help, UpdateToast } from './help.tsx'
import type { PromptInput } from '../shared/prompt.ts'
import { clearSentPrompt, PromptModal } from './prompt.tsx'
// 应用根组件：载入数据、接收推送、执行操作、保存界面状态
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Decision, DeleteResult, Meta, Settings, Snapshot, Status, Task, TaskDefaults, TaskInput, TaskView, UpdateState } from '../shared/types.ts'
import { UPDATE_INITIAL_DELAY_MS, UPDATE_POLL_TICK_MS } from '../shared/update.ts'
import { addDays, code, dayKey, monday, range, recentProjects } from '../shared/util.ts'

declare const APP_VERSION: string
import { type Anchor, Icon, MI, Pop, rectOf, surfaceOpen, TriCheck, type TriState } from './base.tsx'
import { Answer, Archive } from './drawer.tsx'
import { type Api, db, defaultsSummary, env } from './env.ts'
import { bindImages, upload } from './images.tsx'
import { Confirm, CONFIRM, type ConfirmType, DefaultsModal, DeleteConfirm, type Draft, Policy, Reject, RunModal, TaskForm } from './forms.tsx'
import { FilterPop, PrioPop, ProjectPop, TaskMenu } from './menus.tsx'
import { type BatchState, Board, EMPTY, type Filter, List, matches, Timeline } from './views.tsx'

export type ModalState =
  | { type: 'new'; init?: Partial<Draft>; schedule?: boolean }
  | { type: 'edit'; id: string; init?: Partial<Draft> }
  | { type: 'reject'; id: string; text?: string }
  | { type: 'run' | 'delete' | ConfirmType; id: string }
  | { type: 'deleteMany'; ids: string[] }
  | { type: 'policy' | 'about' | 'feedback' | 'prompt' | 'defaults' }
export interface PopState {
  type: 'project' | 'filter' | 'menu' | 'priority' | 'more' | 'actions' | 'create'
  anchor: Anchor
  id?: string
  inDrawer?: boolean
}
interface Toast {
  text: string
  undo?: string
  bad?: boolean
  k: number
}
export interface Actions {
  busy: boolean
  filtered: boolean
  open(id: string): void
  close(): void
  modal(m: ModalState): void
  closeModal(): void
  pop(p: PopState): void
  closePop(): void
  menu(id: string, anchor: Anchor, inDrawer?: boolean): void
  drag(t: TaskView | null): void
  canDrop(t: TaskView, s: Status): boolean
  drop(t: TaskView, s: Status): void
  draft(v: unknown): void
  /** 提示一条问题，不影响当前操作 */
  warn(text: string): void
  patch(t: TaskView, p: Partial<Pick<Task, 'priority' | 'accept'>>): void
  save(v: TaskInput): void
  run(t: TaskView, mode: 'here' | 'new'): void
  accept(t: TaskView): void
  reopen(t: TaskView): void
  confirm(t: TaskView): void
  resume(t: TaskView): void
  reply(t: TaskView, text: string, msg?: string): void
  /** 处理 Codex 的授权请求 */
  decide(t: TaskView, request: string, decision: Decision): void
  /** 回答 Codex 的提问 */
  answer(t: TaskView, request: string, answers: Record<string, string>): void
  /** 在 Codex 的会话窗口里打开 */
  thread(t: TaskView): void
  /** 在 Codex 里打开任务改动过的文件，客户端不支持时为空 */
  file?: (t: TaskView, path: string) => void
  sure(type: ConfirmType, t: TaskView): void
  /** 统一执行单个或批量任务删除并同步清理独占关联会话 */
  deleteTasks(ids: string[]): void
  /** 保存归档设置，支持部分字段增量更新 */
  policy(settings: Partial<Settings>, opts?: { close?: boolean; toast?: string }): void
  /** 保存新建任务默认设置并持久化到后台 */
  saveDefaults(taskDefaults: TaskDefaults | null): void
}
type View = 'board' | 'list' | 'timeline'
/** 交给后台暂存的界面状态，重新打开看板时还原 */
interface UiState {
  view: View
  f: Filter
  drawer: 'archive' | null
  modal: ModalState | null
}
/** 演示模式用来直接定位到某个界面 */
export interface Stage {
  x: Actions
  root: HTMLElement
  setView(v: View): void
  setF(p: Partial<Filter>): void
  setDrawer(id: 'archive' | null): void
  setModal(m: ModalState | null): void
  setPop(p: PopState | null): void
}
/** Codex 悬浮输入框遮住的区域，相对于看板左上角 */
export interface Rect { x: number; y: number; width: number; height: number }
/** 让开 Codex 的悬浮输入框。收成小球时只避开按钮，横条在上方或下方留白，展开成小窗时在右侧留白 */
export const clearance = (cover: Rect[], { w, h }: { w: number; h: number }) => {
  const most = (fit: (o: Rect) => boolean, of: (o: Rect) => number) => Math.round(Math.max(0, ...cover.filter(fit).map(of))) + 'px'
  const low = (o: Rect) => o.height <= h * 0.4
  const ball = (o: Rect) => o.width <= 80 && o.height <= 80 && w >= 780
  const below = (o: Rect) => o.y + o.height / 2 > h / 2
  return {
    '--lift': most((o) => low(o) && !ball(o) && below(o), (o) => h - o.y),
    '--drop': most((o) => low(o) && !below(o), (o) => o.y + o.height),
    '--side': most((o) => !low(o) && o.x > w * 0.45, (o) => w - o.x),
    '--ball': most((o) => ball(o) && below(o) && o.x > w / 2, (o) => w - o.x)
  }
}
const VIEWS: [View, string, string][] = [['board', 'columns-3', '看板'], ['list', 'list', '列表'], ['timeline', 'gantt-chart', '时间线']]

const Illustration = () => (
  <svg width="176" height="108" viewBox="0 0 176 108" fill="none" aria-hidden="true">
    <rect x="10" y="22" width="60" height="72" rx="11" fill="var(--idle-soft)" />
    <rect x="106" y="22" width="60" height="72" rx="11" fill="var(--idle-soft)" />
    <rect x="18" y="32" width="44" height="22" rx="6" fill="var(--surface)" stroke="var(--line-2)" />
    <rect x="25" y="40" width="24" height="5" rx="2.5" fill="var(--ink-4)" />
    <rect x="114" y="32" width="44" height="22" rx="6" fill="var(--surface)" stroke="var(--line-2)" />
    <circle cx="123" cy="43" r="4" fill="var(--done-dot)" />
    <rect x="131" y="40.5" width="20" height="5" rx="2.5" fill="var(--ink-4)" />
    <g transform="rotate(-5 88 46)">
      <rect x="56" y="30" width="64" height="34" rx="9" fill="var(--raised)" stroke="var(--line-2)" />
      <rect x="66" y="39" width="34" height="5.5" rx="2.75" fill="var(--ink)" />
      <circle cx="69" cy="53" r="3" fill="var(--run)" />
      <rect x="76" y="50.5" width="26" height="5" rx="2.5" fill="var(--run-line)" />
    </g>
  </svg>
)
const messageOf = (e: unknown) => {
  const { code: c, message } = (e ?? {}) as { code?: string; message?: string }
  if (c === 'timeout') return '操作超时，请稍后查看任务状态'
  if (c === 'unavailable') return '任务看板的后台没有响应'
  return message || '操作没有成功'
}

export function App({ api, stage }: { api: Api; stage?: (s: Stage) => void }) {
  bindImages(api)
  const [phase, setPhase] = useState<'loading' | 'slow' | 'ready' | 'broken'>('loading')
  const [tasks, setTasks] = useState<TaskView[]>([])
  const [promptRequests, setPromptRequests] = useState<TaskView[]>([])
  const [, repaint] = useState(0)
  const [readOnly, setReadOnly] = useState(false)
  const [view, setView] = useState<View>('board')
  const [f, setF0] = useState<Filter>(EMPTY)
  const [week, setWeek] = useState(() => monday(dayKey(env.now())))
  const [drawer, setDrawer] = useState<'archive' | null>(null)
  const [modal, setModal] = useState<ModalState | null>(null)
  const [pop, setPop] = useState<PopState | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [dragging, setDrag] = useState<TaskView | null>(null)
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [searchOpen, setSearchOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [cover, setCover] = useState<Rect[]>([])
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [update, setUpdate] = useState<UpdateState>({ phase: 'idle', currentVersion: APP_VERSION, available: false })
  const root = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const draft = useRef<unknown>(null)
  const working = useRef(false)

  const setF = (p: Partial<Filter>) => setF0((o) => ({ ...o, ...p }))
  const say = (text: string, undo?: string) => setToast({ text, undo, k: Math.random() })
  const fail = (e: unknown) => setToast({ text: messageOf(e), bad: true, k: Math.random() })
  const put = (t: TaskView) => setTasks((l) => (l.some((o) => o.id === t.id) ? l.map((o) => (o.id === t.id ? t : o)) : [...l, t]))
  /** 合并并刷新后台元数据，兼容旧版本缺失 archiveChatWithTask 与 taskDefaults 字段 */
  const applyMeta = (m: Partial<Meta>) => {
    const nextSettings: Settings = m.settings
      ? {
          autoArchiveDays: typeof m.settings.autoArchiveDays === 'number' ? m.settings.autoArchiveDays : db.settings.autoArchiveDays,
          archiveChatWithTask: typeof m.settings.archiveChatWithTask === 'boolean' ? m.settings.archiveChatWithTask : true,
          ...(m.settings.taskDefaults ? { taskDefaults: m.settings.taskDefaults } : {})
        }
      : db.settings
    Object.assign(db, m, { settings: nextSettings })
    repaint((n) => n + 1)
  }

  /* ---------- 载入与推送 ---------- */
  const restored = useRef(false)
  const load = async (quiet = false) => {
    if (!quiet) setPhase('loading')
    const slow = quiet ? 0 : window.setTimeout(() => setPhase((p) => (p === 'loading' ? 'slow' : p)), 300)
    // 后台可能还在启动，先重试几次再报错
    for (let i = 0; ; i++) {
      try {
        const s: Snapshot = await api.request('snapshot')
        const { tasks: list, promptRequests = [], ui, readOnly: ro, ...meta } = s
        setPromptRequests(promptRequests)
        applyMeta(meta)
        setTasks(list)
        setReadOnly(!!ro)
        if (!restored.current && ui) restoreUi(ui as UiState, list)
        restored.current = true
        setPhase('ready')
        break
      } catch {
        if (quiet) break
        if (i >= 3) {
          setPhase('broken')
          break
        }
        await new Promise((r) => setTimeout(r, 700))
      }
    }
    clearTimeout(slow)
  }
  const restoreUi = (u: UiState, list: TaskView[]) => {
    const exists = (id: string) => list.some((t) => t.id === id)
    setView(u.view)
    setF0({ ...EMPTY, ...u.f })
    if (u.drawer === 'archive') setDrawer('archive')
    if (u.modal && (!('id' in u.modal) || exists(u.modal.id))) setModal(u.modal)
  }
  useEffect(() => {
    const off = [
      api.on('task', put),
      api.on('promptRequests', setPromptRequests),
      api.on('removed', ({ id }: { id: string }) => setTasks((l) => l.filter((t) => t.id !== id))),
      api.on('meta', applyMeta),
      api.on('update', (next: UpdateState) => next && setUpdate(next)),
      api.on('notice', (text: string) => fail({ message: text })),
      api.on('reset', () => void load(true)),
      api.on('cover', setCover)
    ]
    void load()
    void api.request('update.status').then((s: UpdateState | null) => s && setUpdate(s), () => {})
    return () => off.forEach((fn) => fn())
  }, [])
  // 首次打开 10 秒后后台静默检测更新，此后按 2 小时冷却周期检查并在窗口恢复或联网时补检
  useEffect(() => {
    if (env.frozen) return
    const checkSilent = () => void api.request('update.check', { force: false, silent: true }).then((s: UpdateState | null) => s && setUpdate(s), () => {})
    const initTimer = window.setTimeout(checkSilent, UPDATE_INITIAL_DELAY_MS)
    const tick = window.setInterval(checkSilent, UPDATE_POLL_TICK_MS)
    const onVisible = () => document.visibilityState === 'visible' && checkSilent()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', checkSilent)
    return () => {
      clearTimeout(initTimer)
      clearInterval(tick)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', checkSilent)
    }
  }, [])

  // 看板打开期间可能在 Codex 里添加了项目，新建时重新读取
  const creating = modal?.type === 'prompt' || modal?.type === 'new'
  useEffect(() => {
    if (creating && restored.current) void load(true)
  }, [creating])
  // 时间文案每 30 秒刷新一次；标签页重新可见时补齐期间的变化
  useEffect(() => {
    if (env.frozen) return
    const i = setInterval(() => repaint((n) => n + 1), 3e4)
    const back = () => document.visibilityState === 'visible' && restored.current && void load(true)
    document.addEventListener('visibilitychange', back)
    return () => {
      clearInterval(i)
      document.removeEventListener('visibilitychange', back)
    }
  }, [])
  const noProject = phase === 'ready' && !db.projects.length && !tasks.length
  useEffect(() => {
    if (!noProject || env.frozen) return
    const i = setInterval(() => void load(true), 4000)
    return () => clearInterval(i)
  }, [noProject])

  /* ---------- 界面状态暂存 ---------- */
  const ui = useRef<UiState | null>(null)
  const saving = useRef(0)
  const saveUi = () => {
    if (!restored.current || env.frozen) return
    clearTimeout(saving.current)
    saving.current = window.setTimeout(() => {
      const u = ui.current!
      let m = u.modal
      // 只还原含有输入内容的弹窗
      if (m?.type === 'new' || m?.type === 'edit') m = { ...m, init: (draft.current as Draft) ?? m.init }
      else if (m?.type === 'reject') m = { ...m, text: (draft.current as string) ?? m.text }
      else m = null
      void api.request('ui.save', { ...u, modal: m }).catch(() => {})
    }, 300)
  }
  ui.current = { view, f, drawer, modal }
  useEffect(saveUi, [view, f, drawer, modal, phase])

  useEffect(() => {
    if (!toast || env.frozen) return
    const i = setTimeout(() => setToast(null), toast.bad ? 8000 : toast.undo ? 6000 : 4200)
    return () => clearTimeout(i)
  }, [toast])

  /* ---------- 操作 ---------- */
  /** 同一时间只执行一个操作，避免重复提交。失败时界面保持原样并说明原因 */
  const act = async (fn: () => Promise<void>) => {
    if (working.current) return
    working.current = true
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      fail(e)
    } finally {
      working.current = false
      setBusy(false)
    }
  }
  const openModal = (m: ModalState | null) => {
    draft.current = null
    setModal(m)
  }
  /** 图片全部上传后才发送首条消息，失败保留草稿，成功仅关闭本次弹窗 */
  const startPrompt = (input: Omit<PromptInput, 'images'>, files: File[]) =>
    act(async () => {
      const images: string[] = []
      for (const file of files) images.push(await upload(file, true))
      const result = await api.request('prompt.start', { ...input, images }).catch((error) => {
        if (error?.code === 'timeout') throw new Error('创建会话超时，请先查看项目中的会话，避免重复建单')
        throw error
      })
      if (!result?.thread) throw new Error('未收到启动回执，请先查看项目中的会话，避免重复建单')
      clearSentPrompt()
      setModal((m) => m?.type === 'prompt' ? null : m)
      say(result.opened ? '已打开建单会话' : '建单会话已启动，完成后将自动打开会话')
    })
  /** 独立建单会话的答复仅更新请求区，避免作为任务插入看板 */
  const applyReply = (t: TaskView) => {
    if (!t.id.startsWith('prompt:')) return put(t)
    setPromptRequests((list) => list.flatMap((item) => item.id !== t.id ? [item] : t.run?.request ? [t] : []))
  }
  const change = (name: string, t: TaskView, text: string | ((next: TaskView) => string)) =>
    act(async () => {
      const r: { task: TaskView; undo?: string } = await api.request(name, { id: t.id })
      put(r.task)
      setPop(null)
      openModal(null)
      say(typeof text === 'function' ? text(r.task) : text, r.undo)
    })
  const x: Actions = {
    busy,
    filtered: JSON.stringify(f) !== JSON.stringify(EMPTY),
    open: (id) => {
      setPop(null)
      openModal({ type: 'edit', id })
    },
    close: () => setDrawer(null),
    modal: (m) => {
      setPop(null)
      openModal(m)
    },
    closeModal: () => openModal(null),
    pop: setPop,
    closePop: () => setPop(null),
    menu: (id, anchor, inDrawer) => setPop({ type: 'menu', id, anchor, inDrawer }),
    drag: setDrag,
    canDrop: (t, s) => s !== t.status && !t.run?.request && ((s === 'running' && t.status !== 'done') || (s === 'done' && t.status !== 'running') || (s === 'todo' && t.status !== 'running')),
    drop: (t, s) => {
      setDrag(null)
      if (s === 'running') openModal({ type: 'run', id: t.id })
      else if (s === 'done') x.accept(t)
      else x.reopen(t)
    },
    draft: (v) => {
      draft.current = v
      saveUi()
    },
    warn: (text) => fail({ message: text }),
    patch: (t, p) => {
      put({ ...t, ...p })
      api.request('task.patch', { id: t.id, ...p }).then(put, (e) => {
        put(t)
        fail(e)
      })
    },
    save: (v) =>
      void act(async () => {
        const r: { task: TaskView; error?: string } = await api.request('task.save', v)
        put(r.task)
        db.prefer = { ...db.prefer, workspaceId: v.workspaceId, worktree: v.worktree }
        setPop(null)
        openModal(null)
        if (r.error) return fail({ message: `${code(r.task)} 已创建，但没有启动：${r.error}` })
        say(v.id ? '修改已保存' : v.run ? `${code(r.task)} 已开始执行` : `已创建 ${code(r.task)}`)
      }),
    run: (t, mode) =>
      void act(async () => {
        put(await api.request('task.run', { id: t.id, mode }))
        openModal(null)
        say(`${code(t)} 已开始执行`)
      }),
    accept: (t) => void change('task.accept', t, '任务已完成'),
    reopen: (t) => void change('task.reopen', t, '已移回「未开始」'),
    confirm: (t) => x.reply(t, '确认，按当前方案继续。', '已确认，Codex 继续执行'),
    resume: (t) => x.reply(t, '继续完成上面的任务。', 'Codex 继续执行'),
    reply: (t, text, msg = '意见已发送，Codex 继续处理') =>
      void act(async () => {
        put(await api.request('task.reply', { id: t.id, text }))
        openModal(null)
        say(msg)
      }),
    decide: (t, request, decision) => void act(async () => applyReply(await api.request('task.decide', { id: t.id, request, decision }))),
    answer: (t, request, answers) => void act(async () => applyReply(await api.request('task.answer', { id: t.id, request, answers }))),
    thread: (t) => {
      setPop(null)
      void act(() => api.request('task.open', { id: t.id }))
    },
    file: api.openFile && ((t, path) => void act(async () => api.openFile!(await api.request('file.locate', { id: t.id, path })))),
    sure: (type, t) => {
      if (type === 'move')
        return void change('task.archive', t, (next) => {
          if (next.run?.archiving?.to) return '已移入归档，会话正被占用，关闭重开 Codex 后自动隐藏'
          if (db.settings.archiveChatWithTask !== false && next.run?.thread) return '已移入归档，左侧会话将在刷新或重开 Codex 后隐藏'
          return '已移入归档'
        })
      if (type === 'restore')
        return void change('task.restore', t, (next) =>
          next.run?.archiving?.to === false ? '已恢复到看板，会话正被占用，关闭重开 Codex 后自动取消归档' : '已恢复到看板'
        )
      void act(async () => {
        put(await api.request('task.' + type, { id: t.id }))
        openModal(null)
        say(type === 'stop' ? '任务已停止' : '工作树已删除')
      })
    },
    deleteTasks: (ids) => {
      const targetIds = [...new Set(ids)].filter(Boolean)
      if (!targetIds.length) return
      void act(async () => {
        const res: DeleteResult =
          targetIds.length === 1
            ? await api.request('task.delete', { id: targetIds[0] })
            : await api.request('task.deleteMany', { ids: targetIds })
        const gone = new Set(res.deletedIds)
        if (gone.size) setTasks((l) => l.filter((o) => !gone.has(o.id)))
        setSelected((prev) => prev.filter((id) => !gone.has(id)))
        if (targetIds.length > 1 || selectMode) {
          setSelectMode(false)
          setSelected([])
        }
        openModal(null)
        const parts: string[] = [res.deletedIds.length === 1 && targetIds.length === 1 ? '已删除任务' : `已删除 ${res.deletedIds.length} 个任务`]
        if (res.deletedSessions > 0) parts.push(`清理 ${res.deletedSessions} 个关联会话`)
        if ((res.queuedSessions ?? 0) > 0) parts.push(`${res.queuedSessions} 个关联会话正被 Codex 打开，释放后将自动清理`)
        if (res.retainedSessions > 0) parts.push(`保留 ${res.retainedSessions} 个共享会话`)
        if (res.skipped.length > 0) parts.push(`跳过 ${res.skipped.length} 个进行中任务`)
        if (res.sessionFailures.length > 0) {
          parts.push(`但 ${res.sessionFailures.length} 个会话清理失败：${res.sessionFailures[0]!.message}`)
          fail({ message: parts.join('，') })
        } else {
          say(parts.join('，'))
        }
      })
    },
    policy: (settings, opts) =>
      void act(async () => {
        applyMeta({ settings: await api.request('settings.save', settings) })
        if (opts?.close !== false) openModal(null)
        say(opts?.toast ?? '归档设置已保存')
      }),
    saveDefaults: (taskDefaults) =>
      void act(async () => {
        applyMeta({ settings: await api.request('settings.save', { taskDefaults }) })
        openModal(null)
        say('默认设置已保存')
      })
  }
  const undo = (token: string) => {
    setToast(null)
    void act(async () => put((await api.request('task.undo', { token })).task))
  }

  /* ---------- 布局与快捷键 ---------- */
  useLayoutEffect(() => {
    const el = root.current!
    const fit = () => {
      setSize({ w: el.clientWidth, h: el.clientHeight })
    }
    fit()
    const o = new ResizeObserver(fit)
    o.observe(el)
    return () => o.disconnect()
  }, [])
  const room = clearance(cover, size)
  const width = ([[1000, ' w-m'], [780, ' w-s'], [540, ' w-xs']] as const).map(([w, name]) => (size.w && size.w < w ? name : '')).join('')
  const broken = phase === 'broken'
  const locked = noProject || phase !== 'ready' || readOnly || !db.projects.length
  /** 还在载入时先记下，载入完立刻打开 */
  const wanted = useRef(false)
  const create = () => {
    if (!locked) openModal({ type: 'new' })
    else wanted.current = phase === 'loading' || phase === 'slow'
  }
  useEffect(() => {
    if (phase === 'loading' || phase === 'slow') return
    if (wanted.current && !locked) openModal({ type: 'new' })
    wanted.current = false
  }, [phase])
  /** 退出批量选择模式并清空已勾选任务 */
  const exitSelectMode = () => {
    setSelectMode(false)
    setSelected([])
  }
  /** 切换批量选择模式开关 */
  const toggleSelectMode = () => {
    setPop(null)
    if (selectMode) exitSelectMode()
    else {
      setSelectMode(true)
      setSelected([])
    }
  }
  /** 切换单个任务的勾选状态 */
  const toggleSelect = (id: string) => {
    setSelected((prev) => (prev.includes(id) ? prev.filter((o) => o !== id) : [...prev, id]))
  }
  /** 批量勾选或取消勾选指定任务集合 */
  const toggleSelectMany = (ids: string[], checkAll: boolean) => {
    const idSet = new Set(ids)
    setSelected((prev) => {
      if (checkAll) {
        const next = new Set(prev)
        for (const id of ids) next.add(id)
        return [...next]
      }
      return prev.filter((id) => !idSet.has(id))
    })
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (surfaceOpen() || /INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '') || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return
      if (e.key === 'Escape' && selectMode) {
        e.preventDefault()
        exitSelectMode()
        return
      }
      if (e.key === '/') {
        e.preventDefault()
        openSearch()
      }
      if (e.key.toLowerCase() === 'n' && !locked) {
        e.preventDefault()
        openModal({ type: 'new' })
      }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [locked, selectMode])
  useEffect(() => {
    if (phase === 'ready' && stage) stage({ x, root: root.current!, setView, setF, setDrawer, setModal, setPop })
  }, [phase])

  /* ---------- 渲染 ---------- */
  const byId = (id?: string | null) => (id ? tasks.find((t) => t.id === id) : undefined)
  db.recent = useMemo(() => recentProjects(tasks), [tasks])
  const live = useMemo(() => tasks.filter((t) => !t.archivedAt), [tasks])
  // 自动同步清理已不存在或已归档的选中任务
  useEffect(() => {
    if (!selected.length) return
    const valid = new Set(live.map((t) => t.id))
    const next = selected.filter((id) => valid.has(id))
    if (next.length !== selected.length) setSelected(next)
  }, [live, selected])
  // 切到不支持批选的视图或无活跃任务/只读态时自动退出批量选择
  useEffect(() => {
    if (selectMode && ((view !== 'board' && view !== 'list') || !live.length || readOnly)) {
      setSelectMode(false)
      setSelected([])
    }
  }, [view, live.length, readOnly, selectMode])
  const list = live.filter((t) => matches(t, f))
  const selectedSet = useMemo(() => new Set(selected), [selected])
  const pickedInList = list.filter((t) => selectedSet.has(t.id)).length
  const allState: TriState = !list.length || pickedInList === 0 ? 'none' : pickedInList === list.length ? 'all' : 'some'
  const batch: BatchState = { on: selectMode && (view === 'board' || view === 'list'), picked: selectedSet, toggle: toggleSelect, toggleMany: toggleSelectMany }
  const canBatch = phase === 'ready' && live.length > 0 && (view === 'board' || view === 'list') && !readOnly
  const nRun = live.filter((t) => t.status === 'running').length
  const hasUpdate = update.available && !!update.latest && update.phase !== 'done'
  /** 手动立即检查插件更新 */
  const checkUpdateNow = () => {
    setUpdate((prev) => ({ ...prev, phase: 'checking', errorTitle: undefined, errorMessage: undefined }))
    void api.request('update.check', { force: true, silent: false }).then(
      (s: UpdateState | null) => s && setUpdate(s),
      (e) => setUpdate((prev) => ({ ...prev, phase: 'error', errorTitle: '检查更新失败', errorMessage: messageOf(e) }))
    )
  }
  /** 触发一键下载校验并安装插件更新 */
  const installUpdateNow = (forceStandalone = false) => {
    void api.request('update.install', { forceStandalone }).then(
      (s: UpdateState | null) => s && setUpdate(s),
      (e) => setUpdate((prev) => ({ ...prev, phase: 'error', errorTitle: '更新安装失败', errorMessage: messageOf(e) }))
    )
  }
  /** 记录忽略指定版本的右下角浮卡提醒 */
  const dismissUpdateNow = (version: string) => {
    setUpdate((prev) => ({ ...prev, dismissedVersion: version }))
    void api.request('update.dismiss', { version }).then(
      (s: UpdateState | null) => s && setUpdate(s),
      () => {}
    )
  }
  const t = modal && 'id' in modal ? byId(modal.id) : undefined
  const pt = byId(pop?.id)
  const extra = f.project.length + f.status.length + f.priority.length + (f.updated ? 1 : 0)
  const pName = f.project.length ? (db.projects.find((p) => p.id === f.project[0])?.name ?? '项目已移除') : ''
  const searchExpanded = searchOpen || !!f.q
  const usable = phase === 'ready' && live.length > 0
  const heading = phase === 'slow' ? '正在读取任务' : broken ? '后台未连接' : ''
  /** 展开顶栏搜索框并聚焦输入 */
  const openSearch = () => {
    setPop(null)
    setSearchOpen(true)
    window.setTimeout(() => search.current?.focus(), 0)
  }
  /** 清空搜索关键词并收起搜索框 */
  const closeSearch = () => {
    setF({ q: '' })
    setSearchOpen(false)
    search.current?.blur()
  }
  const tools = () => (
    <>
      <div class="seg" role="tablist" aria-label="视图">
        {VIEWS.map(([k, i, n]) => (
          <button role="tab" aria-selected={view === k} aria-label={n} title={n} onClick={() => setView(k)}>
            <Icon n={i} s />
            <span>{n}</span>
          </button>
        ))}
      </div>
      <span class="grow" />
      {view === 'timeline' ? (
        <>
          <button class="btn ghost" onClick={() => setWeek(monday(dayKey(env.now())))}>
            本周
          </button>
          <button class="ib" aria-label="上一周" onClick={() => setWeek(addDays(week, -7))}>
            <Icon n="chevron-left" />
          </button>
          <span class="num">{range(week, addDays(week, 6))}</span>
          <button class="ib" aria-label="下一周" onClick={() => setWeek(addDays(week, 7))}>
            <Icon n="chevron-right" />
          </button>
        </>
      ) : (
        <>
          <div
            class={'search collapsible' + (searchExpanded ? ' open' : '')}
            data-k="search"
            title={searchExpanded ? undefined : '搜索任务（快捷键 /）'}
            onClick={() => {
              if (!searchExpanded) openSearch()
            }}
          >
            <Icon n="search" s />
            <input
              ref={search}
              placeholder="搜索任务"
              aria-label="搜索任务"
              value={f.q}
              onInput={(e) => setF({ q: e.currentTarget.value })}
              onBlur={() => {
                if (!f.q) setSearchOpen(false)
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || e.isComposing) return
                closeSearch()
              }}
            />
            {searchExpanded && (
              <button
                type="button"
                class="ib sm"
                aria-label={f.q ? '清空搜索' : '收起搜索'}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation()
                  closeSearch()
                }}
              >
                <Icon n="x" s />
              </button>
            )}
          </div>
          <button
            class={'btn ghost' + (extra ? ' on' : '')}
            data-k="filter"
            aria-haspopup="menu"
            title={pName ? `筛选（项目：${pName}）` : '筛选'}
            onClick={(e) => setPop({ type: 'filter', anchor: rectOf(e) })}
          >
            <Icon n="list-filter" s />
            <span class="tx">筛选</span>
            {extra > 0 && <span class="num">{extra}</span>}
          </button>
        </>
      )}
    </>
  )
  /** 渲染批量选择操作条，提供当前筛选结果全选、计数及批量删除入口 */
  const batchBar = () => (
    <div class="batch-bar" role="region" aria-label="批量操作">
      <TriCheck
        state={allState}
        disabled={!list.length}
        label="全选当前结果"
        title={list.length ? '全选当前筛选结果中的所有任务' : '当前结果中没有可选择的任务'}
        onClick={() => toggleSelectMany(list.map((t) => t.id), allState !== 'all')}
      >
        <span>全选当前结果</span>
      </TriCheck>
      <span class="batch-sep" aria-hidden="true">
        |
      </span>
      <span class="batch-count num">已选 {selected.length} 项</span>
      <span class="grow" />
      <button type="button" class="btn ghost sm" onClick={exitSelectMode}>
        退出批量选择
      </button>
      <button
        type="button"
        class="btn danger-fill sm"
        disabled={selected.length === 0 || busy}
        onClick={() => openModal({ type: 'deleteMany', ids: [...selected] })}
      >
        <Icon n="trash-2" s />
        <span>删除所选 ({selected.length})</span>
      </button>
    </div>
  )
  const body = () => {
    if (broken)
      return (
        <div class="welcome">
          <h2>无法读取任务数据</h2>
          <p>任务看板的后台没有响应。已保存的任务不会丢失。</p>
          <button class="btn" onClick={() => void load()}>
            <Icon n="rotate-ccw" s />
            重试
          </button>
        </div>
      )
    if (phase !== 'ready') return null
    if (live.length)
      return (
        <>
          {batch.on && batchBar()}
          {view === 'board' && <Board list={list} f={f} x={x} dragging={dragging} locked={locked} batch={batch} />}
          {view === 'list' && <List list={list} f={f} x={x} batch={batch} />}
          {view === 'timeline' && <Timeline list={list} week={week} x={x} />}
        </>
      )
    if (!db.projects.length)
      return (
        <div class="welcome">
          <Illustration />
          <h2>先在 Codex 中添加一个项目</h2>
          <p>任务会在项目目录里执行。在左侧边栏打开「项目」，选择代码所在的文件夹，添加后这里会自动刷新。</p>
        </div>
      )
    return (
      <div class="welcome">
        <Illustration />
        <h2>把第一件事交给 Codex</h2>
        <p>写下要完成什么、做到什么算完成，再选择项目。进度和需要你决定的事都会回到这里。</p>
        <button class="btn primary" disabled={locked} onClick={() => openModal({ type: 'new' })}>
          <Icon n="plus" s />
          新建任务
        </button>
      </div>
    )
  }
  const confirmType = modal && modal.type in CONFIRM ? (modal.type as ConfirmType) : null
  const deleteTargets =
    modal?.type === 'delete'
      ? (t ? [t] : [])
      : modal?.type === 'deleteMany'
        ? modal.ids.map((id) => byId(id)).filter((o): o is TaskView => !!o)
        : []
  return (
    <div class={'ot' + width} ref={root} style={room}>
      <div class="main">
        <header class="top">
          <div class="board-heading" data-k="more">
            <div class="ttl">
              <h1>任务看板</h1>
              <button class="help-trigger" aria-label={hasUpdate ? '更多选项（有新版本）' : '更多选项'} aria-haspopup="menu" aria-expanded={pop?.type === 'more'}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    e.currentTarget.click()
                  }
                }}
                onClick={(e) => setPop({ type: 'more', anchor: e.currentTarget.closest('.board-heading')!.getBoundingClientRect() })}>
                <Icon n="chevron-down" />
                {hasUpdate && <i class="update-dot" aria-hidden="true" />}
              </button>
            </div>
            {!usable && heading && <span class="dim">{heading}</span>}
          </div>
          {usable ? tools() : <span class="grow" />}
          <div class="acts">
            <button
              type="button"
              class={'btn ghost icon-only' + (pop?.type === 'actions' || selectMode ? ' on' : '')}
              data-k="actions"
              aria-label="更多操作"
              aria-haspopup="menu"
              aria-expanded={pop?.type === 'actions'}
              title="更多操作（批量选择、归档、新建默认设置）"
              onClick={(e) => setPop(pop?.type === 'actions' ? null : { type: 'actions', anchor: rectOf(e) })}
            >
              <Icon n="ellipsis" s />
            </button>
            <div class="btn-split">
              <button class="btn primary split-main" disabled={locked && phase !== 'loading' && phase !== 'slow'} onClick={create}>
                <Icon n="plus" s />
                <span>新建任务</span>
              </button>
              <button
                type="button"
                class="btn primary split-cfg"
                data-k="create-menu"
                aria-label="更多新建方式"
                aria-haspopup="menu"
                aria-expanded={pop?.type === 'create'}
                disabled={phase !== 'ready' || readOnly}
                title="更多新建方式（提示词建单、新建默认设置）"
                onClick={(e) => setPop(pop?.type === 'create' ? null : { type: 'create', anchor: rectOf(e) })}
              >
                <Icon n="chevron-down" s />
              </button>
            </div>
          </div>
        </header>
        {readOnly && (
          <div class="warn strip">
            <Icon n="info" s />
            <span class="grow">数据来自更新版本的插件，当前只能查看</span>
          </div>
        )}
        {promptRequests.length > 0 && (
          <section class="prompt-requests" aria-label="建单会话待确认">
            {promptRequests.map((item) => item.run?.request && (
              <div key={item.id}>
                <strong>{item.projectName} · 建单会话</strong>
                <Answer key={item.run.request.id} t={item} r={item.run.request} x={x} />
              </div>
            ))}
          </section>
        )}
        {phase === 'ready' && db.codex.problem && live.length > 0 && (
          <div class="warn bad strip" role="status">
            <Icon n="circle-alert" s />
            <span class="grow">{db.codex.problem}</span>
            <button class="btn sm" disabled={busy} onClick={() => void act(async () => applyMeta(await api.request('refresh')))}>
              重新检查
            </button>
          </div>
        )}
        {body()}
      </div>
      {drawer === 'archive' && <Archive list={tasks.filter((o) => o.archivedAt)} x={x} />}
      {modal?.type === 'new' && <TaskForm key="new" init={modal.init} schedule={modal.schedule} x={x} />}
      {t && modal?.type === 'edit' && <TaskForm key={t.id} t={t} init={modal.init} x={x} />}
      {t && modal?.type === 'run' && <RunModal t={t} all={live} x={x} />}
      {t && confirmType && <Confirm type={confirmType} t={t} x={x} />}
      {deleteTargets.length > 0 && <DeleteConfirm targets={deleteTargets} all={tasks} x={x} />}
      {t && modal?.type === 'reject' && <Reject t={t} text={modal.text} x={x} />}
      <Help openLink={api.openLink} x={x} modal={modal} pop={pop} say={say} update={update} onCheckUpdate={checkUpdateNow} onInstallUpdate={installUpdateNow} runningCount={nRun} />
      <UpdateToast
        update={update}
        modalOpen={modal?.type === 'about'}
        onInstallUpdate={installUpdateNow}
        onDismissUpdate={dismissUpdateNow}
        onOpenAbout={() => openModal({ type: 'about' })}
        runningCount={nRun}
      />
      {modal?.type === 'prompt' && <PromptModal onClose={x.closeModal} busy={busy} onStart={startPrompt} />}
      {modal?.type === 'defaults' && <DefaultsModal x={x} />}
      {modal?.type === 'policy' && <Policy x={x} />}
      {pop?.type === 'project' && <ProjectPop f={f} setF={setF} p={pop} all={live} x={x} />}
      {pop?.type === 'filter' && <FilterPop f={f} setF={setF} p={pop} all={live} x={x} />}
      {pop?.type === 'actions' && (
        <Pop anchor={pop.anchor} align="end" width={204} label="更多操作" onClose={x.closePop}>
          {canBatch && (
            <MI
              icon="list-checks"
              on={selectMode}
              onClick={() => {
                x.closePop()
                toggleSelectMode()
              }}
            >
              {selectMode ? '退出批量选择' : '批量选择'}
            </MI>
          )}
          <MI
            icon="archive"
            onClick={() => {
              x.closePop()
              setDrawer('archive')
            }}
          >
            任务归档
          </MI>
          <div class="sep" />
          <MI
            icon="sliders-horizontal"
            disabled={phase !== 'ready' || readOnly}
            onClick={() => {
              x.closePop()
              openModal({ type: 'defaults' })
            }}
          >
            新建默认设置
          </MI>
        </Pop>
      )}
      {pop?.type === 'create' && (
        <Pop anchor={pop.anchor} align="end" width={224} label="更多新建方式" onClose={x.closePop}>
          <MI
            icon="sparkles"
            sub="AI 拆单"
            disabled={locked || busy || !db.projects.length}
            onClick={() => {
              x.closePop()
              openModal({ type: 'prompt' })
            }}
          >
            提示词建单
          </MI>
          <div class="sep" />
          <MI
            icon="sliders-horizontal"
            note={defaultsSummary()}
            disabled={phase !== 'ready' || readOnly}
            onClick={() => {
              x.closePop()
              openModal({ type: 'defaults' })
            }}
          >
            新建默认设置
          </MI>
        </Pop>
      )}
      {pt && pop?.type === 'menu' && <TaskMenu t={pt} p={pop} x={x} />}
      {pt && pop?.type === 'priority' && <PrioPop key="prio" t={pt} p={pop} x={x} />}
      {toast && (
        <div class={'toast' + (toast.bad ? ' bad' : '')} role={toast.bad ? 'alert' : 'status'} key={toast.k}>
          <Icon n={toast.bad ? 'circle-alert' : 'circle-check'} />
          <span>{toast.text}</span>
          {toast.undo && <button onClick={() => undo(toast.undo!)}>撤销</button>}
        </div>
      )}
    </div>
  )
}
