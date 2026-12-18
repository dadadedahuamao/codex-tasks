// 筛选与任务操作菜单
import { useState } from 'preact/hooks'
import type { TaskView } from '../shared/types.ts'
import type { Actions, PopState } from './app.tsx'
import { Icon, MI, Pop, Prio, PRIORITIES, STATUS_IDS, STATUS } from './base.tsx'
import { db } from './env.ts'
import { blank, type ConfirmType, inputOf } from './forms.tsx'
import type { Filter } from './views.tsx'

interface FilterProps {
  f: Filter
  setF: (p: Partial<Filter>) => void
  p: PopState
  x: Actions
}
export function ProjectPop({ f, setF, p, all, x }: FilterProps & { all: TaskView[] }) {
  const [q, setQ] = useState('')
  const set = (project: string[]) => {
    setF({ project })
    x.closePop()
  }
  const items = db.projects.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <Pop anchor={p.anchor} width={248} label="项目筛选" onClose={x.closePop}>
      <div class="msearch">
        <Icon n="search" s />
        <input placeholder="搜索项目" aria-label="搜索项目" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      </div>
      {!q && (
        <MI icon="layers" on={!f.project.length} onClick={() => set([])}>
          全部项目
        </MI>
      )}
      {items.map((o) => (
        <MI key={o.id} icon="folder" sub={f.project.includes(o.id) ? 0 : all.filter((t) => t.projectId === o.id).length} on={f.project.includes(o.id)} onClick={() => set([o.id])}>
          {o.name}
        </MI>
      ))}
      {!items.length && <div class="mh">没有匹配的项目</div>}
    </Pop>
  )
}
function Group<T extends string>({ name, value, opts, onChange }: { name: string; value: T[]; opts: [T, string][]; onChange: (v: T[]) => void }) {
  return (
    <div class="fgroup">
      <p>{name}</p>
      <div class="opts">
        {opts.map(([id, n]) => (
          <button class="opt" aria-pressed={value.includes(id)} onClick={() => onChange(value.includes(id) ? value.filter((o) => o !== id) : [...value, id])}>
            {n}
          </button>
        ))}
      </div>
    </div>
  )
}
const UPDATED: [number, string][] = [[0, '不限'], [1, '今天'], [7, '最近 7 天'], [30, '最近 30 天']]
/** 渲染统一筛选弹窗，整合项目、状态、优先级与更新时间筛选 */
export function FilterPop({ f, setF, p, all, x }: FilterProps & { all: TaskView[] }) {
  const [q, setQ] = useState('')
  const k = q.trim().toLowerCase()
  const items = db.projects.filter((o) => o.name.toLowerCase().includes(k))
  const toggleProject = (id: string) => setF({ project: f.project.includes(id) ? [] : [id] })
  return (
    <Pop anchor={p.anchor} align="end" width={332} label="筛选" onClose={x.closePop}>
      <div class="fgroup">
        <p>项目</p>
        {db.projects.length > 4 && (
          <div class="msearch fproj-search">
            <Icon n="search" s />
            <input placeholder="搜索项目" aria-label="搜索项目" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
          </div>
        )}
        <div class="fproj-list">
          {!k && (
            <MI icon="layers" on={!f.project.length} onClick={() => setF({ project: [] })}>
              全部项目
            </MI>
          )}
          {items.map((o) => (
            <MI key={o.id} icon="folder" sub={f.project.includes(o.id) ? 0 : all.filter((t) => t.projectId === o.id).length} on={f.project.includes(o.id)} onClick={() => toggleProject(o.id)}>
              {o.name}
            </MI>
          ))}
          {!items.length && <div class="mh">没有匹配的项目</div>}
        </div>
      </div>
      <div class="sep" />
      <Group name="状态" value={f.status} opts={STATUS_IDS.map((s) => [s, STATUS[s]])} onChange={(status) => setF({ status })} />
      <Group name="优先级" value={f.priority} opts={PRIORITIES} onChange={(priority) => setF({ priority })} />
      <div class="fgroup">
        <p>更新时间</p>
        <div class="opts">
          {UPDATED.map(([n, l]) => (
            <button class="opt" aria-pressed={f.updated === n} onClick={() => setF({ updated: n })}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <div class="sep" />
      <div style={{ display: 'flex', padding: '3px 4px' }}>
        <button class="btn ghost sm" onClick={() => setF({ project: [], status: [], priority: [], updated: 0 })}>
          清除筛选
        </button>
        <span class="grow" />
        <button class="btn sm" onClick={x.closePop}>
          完成
        </button>
      </div>
    </Pop>
  )
}
export const PrioPop = ({ t, p, x }: { t: TaskView; p: PopState; x: Actions }) => (
  <Pop anchor={p.anchor} width={168} align="end" label="设置优先级" onClose={x.closePop}>
    <div class="mh">设置优先级</div>
    {PRIORITIES.map(([id, n]) => (
      <MI
        key={id}
        mark={<Prio p={id} />}
        on={t.priority === id}
        onClick={() => {
          x.patch(t, { priority: id })
          x.closePop()
        }}
      >
        {n}
      </MI>
    ))}
  </Pop>
)
/** 任务右键及更多操作菜单，支持所有状态任务直接删除 */
export function TaskMenu({ t, p, x }: { t: TaskView; p: PopState; x: Actions }) {
  const s = t.status
  const ask = (type: 'edit' | 'run' | 'reject' | 'delete' | ConfirmType) => () => x.modal({ type, id: t.id })
  const copy = () => {
    const { id: _, start: _s, due: _d, ...rest } = inputOf(t)
    // 原工作区已经移除时改用默认位置
    const place = db.workspaces.some((w) => w.id === t.workspaceId) ? {} : { projectId: blank().projectId, workspaceId: blank().workspaceId }
    x.modal({ type: 'new', init: { ...rest, ...place, accept: t.accept.map((c) => ({ ...c, done: false })) } })
  }
  return (
    <Pop anchor={p.anchor} width={196} align="end" label="任务操作" onClose={x.closePop}>
      <MI icon="pencil" onClick={ask('edit')}>
        编辑任务
      </MI>
      <MI icon="copy" onClick={copy}>
        复制任务
      </MI>
      <MI icon="sliders-horizontal" onClick={() => x.pop({ type: 'priority', id: t.id, anchor: p.anchor })}>
        设置优先级
      </MI>
      <div class="sep" />
      {s === 'todo' && (
        <MI icon="play" onClick={ask('run')}>
          执行任务
        </MI>
      )}
      {(s === 'running' || t.run?.request) && !t.run?.outside && (
        <MI icon="square" onClick={ask('stop')}>
          停止执行
        </MI>
      )}
      {s === 'pending' && !t.run?.request && t.run?.thread && (t.reason === 'question' || t.reason === 'review') && (
        <MI icon="message-square" onClick={ask('reject')}>
          退回修改
        </MI>
      )}
      {s === 'pending' && !t.run?.request && (
        <>
          <MI icon="rotate-ccw" onClick={ask('run')}>
            重新执行
          </MI>
          <MI icon="check" onClick={() => x.accept(t)}>
            标记完成
          </MI>
        </>
      )}
      {s === 'done' && !t.archivedAt && (
        <>
          <MI icon="rotate-ccw" onClick={() => x.reopen(t)}>
            重新打开
          </MI>
          <MI icon="archive" onClick={ask('move')}>
            移入归档
          </MI>
        </>
      )}
      {t.archivedAt && (
        <MI icon="archive-restore" onClick={ask('restore')}>
          恢复到看板
        </MI>
      )}
      {t.run?.thread && (
        <MI icon="arrow-up-right" onClick={() => x.thread(t)}>
          在 Codex 中打开
        </MI>
      )}
      {t.run?.worktree && s !== 'running' && !t.run.request && (
        <MI icon="git-fork" onClick={ask('tidy')}>
          删除工作树
        </MI>
      )}
      <div class="sep" />
      <MI icon="trash-2" danger onClick={ask('delete')}>
        删除任务
      </MI>
    </Pop>
  )
}
