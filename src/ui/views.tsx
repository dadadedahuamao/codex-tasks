// 看板、列表、时间线
import { useState } from 'preact/hooks'
import type { Priority, Status as S, TaskView } from '../shared/types.ts'
import { addDays, ago, code, DAY, dayKey, keyDay, plain, range, spark } from '../shared/util.ts'
import type { Actions } from './app.tsx'
import { Elapsed, Hit, Icon, Prio, PRIORITY, REASON, rectOf, Spark, Status, STATUS, STATUS_IDS, TriCheck, type TriState } from './base.tsx'
import { Answer } from './drawer.tsx'
import { env, placeOf, projectName } from './env.ts'

export interface Filter {
  q: string
  project: string[]
  status: S[]
  priority: Priority[]
  updated: number
}
export const EMPTY: Filter = { q: '', project: [], status: [], priority: [], updated: 0 }
export const has = (t: TaskView, q: string) => (code(t) + t.title + projectName(t)).toLowerCase().includes(q.trim().toLowerCase())
export const matches = (t: TaskView, f: Filter) =>
  has(t, f.q) &&
  (!f.project.length || f.project.includes(t.projectId)) &&
  (!f.status.length || f.status.includes(t.status)) &&
  (!f.priority.length || f.priority.includes(t.priority)) &&
  (!f.updated || t.updatedAt >= keyDay(dayKey(env.now())) - (f.updated - 1) * DAY)

const RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2, low: 3 }
const byRank = (a: TaskView, b: TaskView) => RANK[a.priority] - RANK[b.priority] || a.no - b.no
const ORDER: Record<S, (a: TaskView, b: TaskView) => number> = {
  todo: byRank,
  running: byRank,
  pending: (a, b) => b.updatedAt - a.updatedAt,
  done: (a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)
}
const stop =
  <E extends Event>(fn: (e: E) => void) =>
  (e: E) => {
    e.stopPropagation()
    fn(e)
  }
const since = (ms = 0) => ago(ms, env.now())

/** 任务所在的分支或目录，单独的工作树换一个图标 */
const Place = ({ t }: { t: TaskView }) => {
  const own = t.run ? !!t.run.worktree : t.worktree
  return (
    <span class="place trunc" title={own ? `独立工作树：${placeOf(t)}` : placeOf(t)}>
      <Icon n={own ? 'git-fork' : 'git-branch'} />
      <span class="trunc">{own && !t.run ? '新建工作树' : placeOf(t)}</span>
    </span>
  )
}

/** 渲染任务卡片底部的核心操作按钮（每张卡片最多 2 个，进行中「打开会话」使用白色次按钮） */
function CardActions({ t, x, compact = false }: { t: TaskView; x: Actions; compact?: boolean }) {
  const busy = x.busy
  const r = t.run
  const req = r?.request
  const clsOf = (kind = '') => (compact ? `btn sm ${kind}`.trim() : `cbtn ${kind}`.trim())
  /** 生成直接打开 Codex 会话的按钮 */
  const openBtn = (kind: string, text = '打开会话') => (
    <button type="button" class={clsOf(kind)} disabled={busy || !r?.thread} title="直接打开此会话" onClick={stop(() => x.thread(t))}>
      <Icon n="message-square" s />
      <span>{text}</span>
      <Icon n="arrow-up-right" s />
    </button>
  )
  /** 生成常规动作按钮 */
  const actBtn = (kind: string, icon: string, text: string, fn: () => void) => (
    <button type="button" class={clsOf(kind)} disabled={busy} onClick={stop(fn)}>
      <Icon n={icon} s />
      <span>{text}</span>
    </button>
  )

  if (t.status === 'todo') return actBtn('primary solo', 'play', '执行任务', () => x.modal({ type: 'run', id: t.id }))
  if (t.status === 'running') {
    return (
      <>
        {!r?.outside && actBtn('danger', 'square', '停止', () => x.modal({ type: 'stop', id: t.id }))}
        {openBtn('')}
      </>
    )
  }
  if (t.status === 'done') {
    return (
      <>
        {r?.thread && openBtn('')}
        {actBtn('primary', 'archive', '移入归档', () => x.modal({ type: 'move', id: t.id }))}
      </>
    )
  }
  // 待处理：带结构化授权请求时直接就地允许/拒绝，无需再跳转
  if (req && req.kind !== 'question') {
    return (
      <>
        {actBtn('danger', 'x', '拒绝', () => x.decide(t, req.id, 'deny'))}
        {actBtn('primary', 'check', '允许一次', () => x.decide(t, req.id, 'allow'))}
      </>
    )
  }
  if (req && req.kind === 'question') {
    return r?.thread ? openBtn('solo', '在 Codex 中打开') : null
  }
  if (t.reason === 'question' && r?.thread) {
    return (
      <>
        {openBtn('')}
        {actBtn('primary', 'check', '确认方案', () => x.confirm(t))}
      </>
    )
  }
  if (t.reason === 'review' && r?.thread) {
    return (
      <>
        {openBtn('')}
        {actBtn('primary', 'check', '验收通过', () => x.accept(t))}
      </>
    )
  }
  if (t.reason === 'paused' && r?.thread) {
    return (
      <>
        {openBtn('')}
        {actBtn('primary', 'play', '继续执行', () => x.resume(t))}
      </>
    )
  }
  if (t.reason === 'permission') {
    return (
      <>
        {!r?.outside && actBtn('danger', 'square', '停止', () => x.modal({ type: 'stop', id: t.id }))}
        {openBtn('primary', '去处理授权')}
      </>
    )
  }
  if (r?.thread) {
    return (
      <>
        {openBtn('')}
        {actBtn('primary', 'play', '继续会话', () => x.resume(t))}
      </>
    )
  }
  return (
    <>
      {actBtn('', 'check', '标记完成', () => x.accept(t))}
      {actBtn('primary', 'rotate-ccw', '重新执行', () => x.modal({ type: 'run', id: t.id }))}
    </>
  )
}

/** 批量选择上下文，供看板视图和列表视图共用 */
export interface BatchState {
  on: boolean
  picked: Set<string>
  toggle: (id: string) => void
  toggleMany: (ids: string[], checkAll: boolean) => void
}
/** 计算一组可删任务对应的三态勾选状态 */
const triOf = (items: TaskView[], picked: Set<string>): TriState => {
  if (!items.length) return 'none'
  let n = 0
  for (const t of items) if (picked.has(t.id)) n++
  return n === 0 ? 'none' : n === items.length ? 'all' : 'some'
}

/* ---------- 看板 ---------- */
/** 渲染单个任务卡片，核心按钮前置到卡片底部，批量选择模式下支持勾选且禁用拖拽与底栏防误触 */
function Card({ t, q, x, batch }: { t: TaskView; q: string; x: Actions; batch?: BatchState }) {
  const r = t.run
  const selectMode = !!batch?.on
  const isRunning = t.status === 'running'
  const isPicked = selectMode && !isRunning && batch!.picked.has(t.id)
  const what = t.reason === 'permission' && r?.request?.what
  const ctx = (e: MouseEvent) => {
    e.preventDefault()
    x.menu(t.id, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY })
  }
  const dragStart = (e: DragEvent) => {
    if (selectMode) return e.preventDefault()
    const el = e.currentTarget as HTMLElement
    e.dataTransfer!.setData('text/plain', code(t))
    e.dataTransfer!.effectAllowed = 'move'
    requestAnimationFrame(() => {
      el.classList.add('drag')
      x.drag(t)
    })
  }
  const dragEnd = (e: DragEvent) => {
    ;(e.currentTarget as HTMLElement).classList.remove('drag')
    x.drag(null)
  }
  /** 批量选择模式下点击卡片或复选框切换勾选，进行中任务给出明确提示 */
  const onPick = () => {
    if (isRunning) return x.warn('进行中的任务无法删除，请先停止')
    batch!.toggle(t.id)
  }
  return (
    <article
      class={'card' + (selectMode ? ' picking' : '') + (isPicked ? ' picked' : '') + (selectMode && isRunning ? ' locked' : '')}
      aria-label={`${code(t)} ${t.title}，${STATUS[t.status]}`}
      draggable={!selectMode}
      data-id={t.id}
      onClick={selectMode ? onPick : undefined}
      onContextMenu={ctx}
      onDragStart={dragStart}
      onDragEnd={dragEnd}
    >
      <div class="card-t">
        <Prio p={t.priority} />
        <span class="num">
          <Hit text={code(t)} q={q} />
        </span>
        <span class="grow" />
        {selectMode ? (
          <span class="pick-wrap" onClick={stop(onPick)}>
            <TriCheck
              state={isPicked ? 'all' : 'none'}
              disabled={isRunning}
              label={isRunning ? '进行中的任务无法删除' : `选择任务 ${code(t)}`}
              title={isRunning ? '进行中的任务无法删除，请先停止' : isPicked ? '取消选择' : '选择此任务'}
              onClick={stop(onPick)}
            />
          </span>
        ) : (
          <button class="ib sm" aria-label="更多操作" aria-haspopup="menu" onClick={stop((e) => x.menu(t.id, rectOf(e)))}>
            <Icon n="ellipsis" />
          </button>
        )}
      </div>
      <h3>
        <Hit text={t.title} q={q} />
      </h3>
      <div class="where trunc">
        <Hit text={projectName(t)} q={q} />
      </div>
      {t.status === 'running' && (
        <div class="live">
          <span class="pulse" />
          <span class="trunc">{r?.now}</span>
        </div>
      )}
      {t.status === 'pending' && r?.request?.kind === 'question' ? (
        <Answer key={r.request.id} t={t} r={r.request} x={x} />
      ) : (
        t.status === 'pending' && (
          <div class={'ask' + (t.reason === 'failed' ? ' bad' : '')}>
            <b>{REASON[t.reason ?? 'review']}</b>
            <span class={what ? 'mono' : ''}>{what || plain(r?.ask ?? '')}</span>
          </div>
        )
      )}
      <div class="card-f">
        <Place t={t} />
        <span class="grow" />
        {t.status === 'todo' && <span class="time num">{since(t.updatedAt)}</span>}
        {t.status === 'running' && r && (
          <>
            <Spark v={spark(r.calls, env.now())} />
            <span class="time">
              <Elapsed from={r.startedAt} />
            </span>
          </>
        )}
        {t.status === 'pending' && <span class="time num">{since(t.updatedAt)}</span>}
        {t.status === 'done' && (
          <span class="time ok num">
            <Icon n="check" s />
            {since(t.doneAt)}
          </span>
        )}
      </div>
      <div class="card-acts">
        <CardActions t={t} x={x} />
      </div>
    </article>
  )
}
const EMPTY_TEXT: Record<S, string> = { todo: '还没有待启动的任务', running: '没有正在执行的任务', pending: '没有需要你处理的事', done: '完成的任务会出现在这里' }

/** 看板四列视图，批量选择模式下为非进行中列提供列头全选复选框 */
export function Board({ list, f, x, dragging, locked, batch }: { list: TaskView[]; f: Filter; x: Actions; dragging: TaskView | null; locked?: boolean; batch?: BatchState }) {
  const [over, setOver] = useState<S | null>(null)
  const selectMode = !!batch?.on
  return (
    <div class="board">
      {STATUS_IDS.map((s) => {
        const items = list.filter((t) => t.status === s).sort(ORDER[s])
        const can = !selectMode && !!dragging && x.canDrop(dragging, s)
        const cls = 'col' + (can && over === s ? ' over' : '') + (dragging && !can && dragging.status !== s ? ' no' : '')
        const colState = selectMode && s !== 'running' ? triOf(items, batch!.picked) : 'none'
        return (
          <section
            class={cls}
            aria-label={STATUS[s]}
            key={s}
            onDragOver={(e) => {
              if (!can) return
              e.preventDefault()
              if (over !== s) setOver(s)
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(null)}
            onDrop={(e) => {
              e.preventDefault()
              setOver(null)
              if (can && dragging) x.drop(dragging, s)
            }}
          >
            <header class="col-h">
              <Status s={s} idle={!items.length} />
              <h2>{STATUS[s]}</h2>
              <span class="num">{items.length}</span>
              <span class="grow" />
              {selectMode && s !== 'running' && items.length > 0 && (
                <TriCheck
                  cls="col-all"
                  state={colState}
                  label={`全选${STATUS[s]}列`}
                  title={`全选${STATUS[s]}列`}
                  onClick={stop(() => batch!.toggleMany(items.map((t) => t.id), colState !== 'all'))}
                >
                  <span>全选本列</span>
                </TriCheck>
              )}
              {s === 'todo' && (
                <button class="ib sm" aria-label="新建任务" title="新建任务" disabled={locked} onClick={() => !locked && x.modal({ type: 'new' })}>
                  <Icon n="plus" />
                </button>
              )}
            </header>
            <div class="col-b">
              {items.map((t) => (
                <Card key={t.id} t={t} q={f.q.trim()} x={x} batch={batch} />
              ))}
              {!items.length && <div class="empty">{x.filtered ? '没有符合条件的任务' : EMPTY_TEXT[s]}</div>}
            </div>
          </section>
        )
      })}
    </div>
  )
}

/* ---------- 列表 ---------- */
/** 列表分组视图，批量选择模式下支持分组头全选、行前复选框及行级勾选 */
export function List({ list, f, x, batch }: { list: TaskView[]; f: Filter; x: Actions; batch?: BatchState }) {
  const q = f.q.trim()
  const selectMode = !!batch?.on
  const row = (t: TaskView) => {
    const isRunning = t.status === 'running'
    const isPicked = selectMode && !isRunning && batch!.picked.has(t.id)
    /** 批量选择模式下点击列表行或复选框切换勾选 */
    const onPick = () => {
      if (isRunning) return x.warn('进行中的任务无法删除，请先停止')
      batch!.toggle(t.id)
    }
    return (
      <div
        class={'tr' + (selectMode ? ' picking' : '') + (isPicked ? ' picked' : '') + (selectMode && isRunning ? ' locked' : '')}
        role="row"
        key={t.id}
        onClick={selectMode ? onPick : undefined}
        onContextMenu={(e) => {
          e.preventDefault()
          x.menu(t.id, { left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY })
        }}
      >
        <div>
          {selectMode && (
            <span class="pick-wrap" onClick={stop(onPick)}>
              <TriCheck
                state={isPicked ? 'all' : 'none'}
                disabled={isRunning}
                label={isRunning ? '进行中的任务无法删除' : `选择任务 ${code(t)}`}
                title={isRunning ? '进行中的任务无法删除，请先停止' : isPicked ? '取消选择' : '选择此任务'}
                onClick={stop(onPick)}
              />
            </span>
          )}
          <span class="id num">
            <Hit text={code(t)} q={q} />
          </span>
          <span class="ttl trunc">
            <Hit text={t.title} q={q} />
          </span>
        </div>
        <div class="dim">
          <span class="trunc">
            <Hit text={projectName(t)} q={q} />
          </span>
        </div>
        <div>
          <Place t={t} />
        </div>
        <div>
          <Prio p={t.priority} />
          {PRIORITY[t.priority]}
        </div>
        <div class="dim num">{since(t.updatedAt)}</div>
        <div class="end">
          {t.status === 'running' && t.run && (
            <span class="num" style={{ color: 'var(--run)' }}>
              <Elapsed from={t.run.startedAt} />
            </span>
          )}
          <CardActions t={t} x={x} compact />
          <button class="ib sm" aria-label="更多操作" onClick={stop((e) => x.menu(t.id, rectOf(e)))}>
            <Icon n="ellipsis" />
          </button>
        </div>
      </div>
    )
  }
  return (
    <div class="scroll">
      <div class="tbl" role="table">
        <div class="tr th" role="row">
          <div>任务</div>
          <div>项目</div>
          <div>分支</div>
          <div>优先级</div>
          <div>更新时间</div>
          <div />
        </div>
        {(['pending', 'running', 'todo', 'done'] as const).map((s) => {
          const items = list.filter((t) => t.status === s).sort(ORDER[s])
          const groupState = selectMode && s !== 'running' ? triOf(items, batch!.picked) : 'none'
          return items.length ? (
            <>
              <div class="gh">
                <Status s={s} />
                {STATUS[s]}
                <span class="num">{items.length}</span>
                {selectMode && (
                  <>
                    <span class="grow" />
                    {s === 'running' ? (
                      <span class="gh-tip">进行中不可删除</span>
                    ) : (
                      <TriCheck
                        cls="col-all"
                        state={groupState}
                        label={`全选${STATUS[s]}分组`}
                        title={`全选${STATUS[s]}分组`}
                        onClick={stop(() => batch!.toggleMany(items.map((t) => t.id), groupState !== 'all'))}
                      >
                        <span>全选本组</span>
                      </TriCheck>
                    )}
                  </>
                )}
              </div>
              {items.map(row)}
            </>
          ) : null
        })}
        {!list.length && (
          <div class="empty" style={{ marginTop: '20px' }}>
            没有符合条件的任务
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- 时间线 ---------- */
const rangeOf = (t: TaskView): [string, string] => {
  const a = t.start ?? dayKey(t.run ? t.run.startedAt : t.createdAt)
  const b = t.due ?? dayKey(t.doneAt ?? env.now())
  return a <= b ? [a, b] : [b, a]
}
export function Timeline({ list, week, x }: { list: TaskView[]; week: string; x: Actions }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i))
  const [from, to] = [days[0]!, days[6]!]
  const today = dayKey(env.now())
  const ti = days.indexOf(today)
  const pos = (env.now() - keyDay(today)) / DAY
  const rows = list
    .map((t) => ({ t, r: rangeOf(t) }))
    .filter(({ r }) => r[1] >= from && r[0] <= to)
    .sort((p, q) => p.r[0].localeCompare(q.r[0]) || p.t.no - q.t.no)
  return (
    <div class="scroll">
      <div class="tl">
        <div class="hd l">
          任务<span class="num">{rows.length} 项</span>
        </div>
        {days.map((d, i) => (
          <div class={'hd' + (d === today ? ' today' : '')}>
            <span>周{'一二三四五六日'[i]}</span>
            <b class="num">{+d.slice(8)}</b>
          </div>
        ))}
        {rows.map(({ t, r: [a, b] }) => {
          const i = a < from ? 0 : days.indexOf(a)
          const j = b > to ? 6 : days.indexOf(b)
          const text = t.status === 'pending' ? REASON[t.reason ?? 'review'] : t.status === 'running' ? t.run?.now : STATUS[t.status]
          const openDirect = () => (t.run?.thread ? x.thread(t) : x.modal({ type: 'edit', id: t.id }))
          return (
            <div class="row" key={t.id} onClick={openDirect}>
              <div class="nm">
                <Status s={t.status} />
                <span class="trunc" style={{ fontWeight: 500 }}>
                  {t.title}
                </span>
              </div>
              <div class="track">
                {ti >= 0 && <span class="nowline" style={{ left: `${((ti + pos) / 7) * 100}%` }} />}
                <button
                  class={`brick ${t.status}${a < from ? ' cutl' : ''}${b > to ? ' cutr' : ''}`}
                  title={`${t.title}：${range(a, b)}`}
                  style={{ left: `calc(${(i / 7) * 100}% + 4px)`, width: `calc(${((j - i + 1) / 7) * 100}% - 8px)` }}
                >
                  <span class="trunc">{text}</span>
                </button>
              </div>
            </div>
          )
        })}
      </div>
      {!rows.length && (
        <div class="empty" style={{ marginTop: '20px' }}>
          这一周没有任务
        </div>
      )}
    </div>
  )
}
