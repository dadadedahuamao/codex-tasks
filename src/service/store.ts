// 任务持久化，每个任务一个键，归档任务分块存放
import type { Access, Priority, Settings, Task, TaskDefaults } from '../shared/types.ts'

const PRIORITIES = new Set<Priority>(['urgent', 'high', 'normal', 'low'])
const ACCESS_SET = new Set<Access>(['ask', 'auto', 'full'])

/** 归一化持久化存储中的新建任务默认配置，兼容旧版本缺失或异常字段 */
export function normalizeTaskDefaults(raw: unknown): TaskDefaults | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const src = raw as Record<string, unknown>
  const model = typeof src.model === 'string' && src.model.trim() ? src.model.trim() : undefined
  const effort = typeof src.effort === 'string' && src.effort.trim() ? src.effort.trim() : undefined
  const rawAccess = typeof src.access === 'string' ? (src.access as Access) : undefined
  const access: Access | undefined = rawAccess && ACCESS_SET.has(rawAccess) ? rawAccess : undefined
  const rawPriority = typeof src.priority === 'string' ? (src.priority as Priority) : undefined
  const priority: Priority | undefined = rawPriority && PRIORITIES.has(rawPriority) ? rawPriority : undefined
  if (!model && !effort && !access && !priority) return undefined
  return {
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(access ? { access } : {}),
    ...(priority ? { priority } : {})
  }
}

export interface KV {
  get(key: string): Promise<unknown>
  set(key: string, value: unknown): Promise<unknown>
  delete(key: string): Promise<unknown>
  keys(): Promise<string[]>
}
/** 等待写锁释放后后台自动补删的 Codex 会话记录 */
export interface PendingThreadDelete {
  threadId: string
  taskCode: string
  queuedAt: number
  attempts: number
}
const VERSION = 1
const CHUNK = 150 * 1024
/** 动态等高频变化的最长落盘间隔 */
const LAZY = 2000
const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v))

export class Store {
  tasks = new Map<string, Task>()
  settings: Settings = { autoArchiveDays: 7, archiveChatWithTask: true }
  pendingDeleteThreads: PendingThreadDelete[] = []
  readOnly = false
  /** 最近一次写入失败的原因 */
  lastError = ''
  private nextNo = 1
  private chunks = new Map<string, string[]>()
  private queue: Promise<unknown> = Promise.resolve()
  private timers = new Map<string, NodeJS.Timeout>()
  /** 写入失败、等待重试的任务 */
  private dirty = new Set<string>()
  private kv: KV
  private log: (m: string) => void
  constructor(kv: KV, log: (m: string) => void = () => {}) {
    this.kv = kv
    this.log = log
  }

  async load() {
    const meta = ((await this.kv.get('meta')) ?? {}) as {
      version?: number
      nextNo?: number
      settings?: Settings
      pendingDeleteThreads?: PendingThreadDelete[]
    }
    if ((meta.version ?? VERSION) > VERSION) this.readOnly = true
    if (meta.settings) {
      const taskDefaults = normalizeTaskDefaults(meta.settings.taskDefaults)
      this.settings = {
        autoArchiveDays: typeof meta.settings.autoArchiveDays === 'number' ? meta.settings.autoArchiveDays : this.settings.autoArchiveDays,
        archiveChatWithTask: typeof meta.settings.archiveChatWithTask === 'boolean' ? meta.settings.archiveChatWithTask : true,
        ...(taskDefaults ? { taskDefaults } : {})
      }
    }
    if (Array.isArray(meta.pendingDeleteThreads)) {
      this.pendingDeleteThreads = meta.pendingDeleteThreads
        .filter((x): x is PendingThreadDelete => !!x && typeof x.threadId === 'string' && x.threadId.length > 0)
        .map((x) => ({
          threadId: x.threadId,
          taskCode: typeof x.taskCode === 'string' ? x.taskCode : '',
          queuedAt: typeof x.queuedAt === 'number' ? x.queuedAt : Date.now(),
          attempts: typeof x.attempts === 'number' ? x.attempts : 0
        }))
    } else {
      this.pendingDeleteThreads = []
    }
    const keys = await this.kv.keys()
    const stale: (() => Promise<void>)[] = []
    for (const key of keys.filter((k) => k.startsWith('arc:'))) {
      const list = ((await this.kv.get(key)) ?? []) as Task[]
      this.chunks.set(key, list.map((t) => t.id))
      for (const t of list) this.tasks.set(t.id, t)
    }
    for (const key of keys.filter((k) => k.startsWith('task:'))) {
      const t = (await this.kv.get(key)) as Task | null
      if (!t?.id) continue
      const old = this.tasks.get(t.id)
      // 归档或恢复写到一半时会有两份，保留较新的一份
      if (old && old.updatedAt > t.updatedAt) {
        stale.push(async () => void (await this.kv.delete(key)))
        continue
      }
      if (old) stale.push(() => this.dropFromChunk(t.id))
      this.tasks.set(t.id, t)
    }
    this.nextNo = Math.max(meta.nextNo ?? 1, 1 + Math.max(0, ...[...this.tasks.values()].map((t) => t.no)))
    if (!this.readOnly) for (const fn of stale) this.enqueue(fn)
  }

  takeNo() {
    const n = this.nextNo++
    this.saveMeta()
    return n
  }
  /** 持久化看板元数据、设置与待补删会话队列 */
  saveMeta() {
    this.enqueue(() =>
      this.kv.set('meta', {
        version: VERSION,
        nextNo: this.nextNo,
        settings: this.settings,
        ...(this.pendingDeleteThreads.length ? { pendingDeleteThreads: this.pendingDeleteThreads } : {})
      })
    )
  }

  /** lazy 用于动态等高频变化，合并后写入 */
  put(t: Task, lazy = false) {
    this.tasks.set(t.id, t)
    if (lazy) {
      if (!this.timers.has(t.id)) {
        const timer = setTimeout(() => {
          this.timers.delete(t.id)
          this.write(t.id)
        }, LAZY)
        timer.unref?.()
        this.timers.set(t.id, timer)
      }
      return
    }
    this.cancel(t.id)
    this.write(t.id)
  }
  remove(id: string) {
    this.cancel(id)
    this.tasks.delete(id)
    this.enqueue(async () => {
      await this.dropFromChunk(id)
      await this.kv.delete('task:' + id)
    })
  }
  /** 等全部写入完成。仍在合并等待中的先写出 */
  async flush() {
    for (const id of [...this.timers.keys()]) {
      this.cancel(id)
      this.write(id)
    }
    await this.queue
  }

  private cancel(id: string) {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
  }
  /** 重试之前失败的写入 */
  retry() {
    if (this.lastError) for (const id of [...this.dirty]) this.write(id)
  }
  private write(id: string) {
    this.dirty.add(id)
    this.enqueue(async () => {
      const t = this.tasks.get(id)
      if (!t) return void this.dirty.delete(id)
      if (t.archivedAt) {
        await this.putInChunk(t)
        await this.kv.delete('task:' + id)
      } else {
        await this.kv.set('task:' + id, t)
        await this.dropFromChunk(id)
      }
      this.dirty.delete(id)
    })
  }
  private async putInChunk(t: Task) {
    const own = [...this.chunks].find(([, ids]) => ids.includes(t.id))?.[0]
    if (own) {
      const list = this.listOf(own)
      return void (await this.kv.set(own, list))
    }
    const extra = size(t)
    for (const [key, ids] of this.chunks) {
      const list = this.listOf(key)
      if (size(list) + extra > CHUNK) continue
      await this.kv.set(key, [...list, t])
      ids.push(t.id)
      return
    }
    let n = 1
    while (this.chunks.has('arc:' + n)) n++
    await this.kv.set('arc:' + n, [t])
    this.chunks.set('arc:' + n, [t.id])
  }
  private listOf(key: string) {
    return (this.chunks.get(key) ?? []).map((id) => this.tasks.get(id)).filter((t): t is Task => !!t)
  }
  private async dropFromChunk(id: string) {
    for (const [key, ids] of this.chunks) {
      if (!ids.includes(id)) continue
      const left = ids.filter((x) => x !== id)
      if (left.length) {
        await this.kv.set(key, left.map((x) => this.tasks.get(x)).filter(Boolean))
        this.chunks.set(key, left)
      } else {
        await this.kv.delete(key)
        this.chunks.delete(key)
      }
      return
    }
  }
  private enqueue(fn: () => Promise<unknown>) {
    if (this.readOnly) return
    this.queue = this.queue.then(fn).then(
      () => void (this.lastError = ''),
      (e) => {
        this.lastError = String((e as Error)?.message ?? e)
        this.log('保存失败：' + this.lastError)
      }
    )
  }
}
