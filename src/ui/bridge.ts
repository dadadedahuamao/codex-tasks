// 插件页面与 Codex 的连接：握手、主题、悬浮输入框位置，以及经由插件工具访问后台
import { READS } from '../shared/methods.ts'
import type { Change, Changes } from '../shared/types.ts'
import type { Rect } from './app.tsx'
import type { Api } from './env.ts'

type Json = Record<string, any>
/** 有任务在执行时刷新得勤一些 */
const FAST = 1000
const SLOW = 2500

function rpc(onNotice: (method: string, params: Json) => void) {
  const waits = new Map<number, { ok: (v: any) => void; no: (e: Error) => void }>()
  let id = 0
  const post = (o: Json) => parent.postMessage({ jsonrpc: '2.0', ...o }, '*')
  addEventListener('message', (e) => {
    const m = e.data as Json
    if (e.source !== parent || m?.jsonrpc !== '2.0') return
    if (m.method) {
      // 客户端发来的请求只需要确认收到
      if (m.id !== undefined) post({ id: m.id, result: {} })
      return onNotice(m.method, m.params ?? {})
    }
    const w = waits.get(m.id)
    waits.delete(m.id)
    if (m.error) w?.no(Object.assign(new Error(m.error.message ?? '操作没有成功')))
    else w?.ok(m.result)
  })
  return {
    tell: (method: string, params: Json = {}) => post({ method, params }),
    ask: (method: string, params: Json = {}, timeout = 12e4) =>
      new Promise<any>((ok, no) => {
        const n = ++id
        waits.set(n, { ok, no })
        setTimeout(() => waits.delete(n) && no(Object.assign(new Error('操作超时'), { code: 'timeout' })), timeout)
        post({ id: n, method, params })
      })
  }
}

/** 使用客户端的主题、配色和字体 */
function dress(c: Json) {
  const el = document.documentElement
  if (c.theme) el.classList.toggle('dark', c.theme === 'dark')
  for (const [k, v] of Object.entries(c.styles?.variables ?? {})) if (k.startsWith('--') && typeof v === 'string') el.style.setProperty(k, v)
  const fonts = c.styles?.css?.fonts
  if (fonts && !document.getElementById('fonts')) document.head.append(Object.assign(document.createElement('style'), { id: 'fonts', textContent: fonts }))
}

export async function open(version: string): Promise<Api> {
  const heard = new Map<string, Set<(v: any) => void>>()
  const emit = (event: string, v: unknown) => heard.get(event)?.forEach((fn) => fn(v))
  let cover: Rect[] = []
  const context = (c: Json) => {
    dress(c)
    if (!('openai/occludingRects' in c)) return
    cover = c['openai/occludingRects'] ?? []
    emit('cover', cover)
  }
  const host = rpc((method, params) => method === 'ui/notifications/host-context-changed' && context(params))
  const hello = await host.ask('ui/initialize', { protocolVersion: '2026-01-26', appInfo: { name: 'codex-tasks', title: '任务看板', version }, appCapabilities: { availableDisplayModes: ['fullscreen'] } }, 15e3)
  host.tell('ui/notifications/initialized')
  context(hello.hostContext ?? {})
  const desktop = hello.hostInfo?.client_type === 'codex_desktop' || /chatgpt|codex/i.test(String(hello.hostInfo?.name ?? ''))

  const call = async (method: string, params: unknown = {}) => {
    const r = await host.ask('tools/call', { name: READS.has(method) ? 'board_read' : 'board_call', arguments: { method, params } })
    const s = r.structuredContent as { value?: any; error?: { message: string; code?: string } } | undefined
    if (s?.error) throw Object.assign(new Error(s.error.message), { code: s.error.code })
    if (r.isError || !s) throw Object.assign(new Error(r.content?.[0]?.text ?? '任务看板的后台没有响应'), { code: 'unavailable' })
    return s.value
  }

  /* 定时取回变化。页面隐藏时停下，重新显示时立刻补上 */
  let seq = 0
  let timer = 0
  let running = new Set<string>()
  let polling = false
  const note = ([event, v]: Change) => {
    if (event === 'task') running[v.status === 'running' ? 'add' : 'delete'](v.id)
    else if (event === 'removed') running.delete(v.id)
  }
  const later = (ms = running.size ? FAST : SLOW) => {
    clearTimeout(timer)
    timer = window.setTimeout(poll, ms)
  }
  const poll = async () => {
    if (!seq || polling || document.visibilityState === 'hidden') return
    polling = true
    try {
      const r: Changes = await call('events', { since: seq, ...(desktop ? { desktop: true } : {}) })
      seq = r.seq
      if (r.reset) emit('reset', null)
      for (const c of r.list) {
        note(c)
        emit(c[0], c[1])
      }
      later()
    } catch {
      later(4000)
    } finally {
      polling = false
    }
  }
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && later(0))

  return {
    openLink: (url) => host.ask('ui/open-link', { url }, 4000).then(r => !r?.isError, () => false),
    async request(name, input) {
      if (name === 'task.open') {
        const { url } = await call(name, input)
        // 先请客户端直接跳转，不支持时交给系统打开
        const done = await host.ask('ui/open-link', { url }, 4000).then((r) => !r?.isError, () => false)
        if (!done) await call(name, { ...(input as object), direct: true })
        return
      }
      const reqInput =
        name === 'snapshot' && desktop
          ? { ...(input as object), desktop: true }
          : name === 'prompt.start'
            ? { ...(input as object), inApp: true }
            : input
      const r = await call(name, reqInput)
      if (name === 'prompt.start' && r?.opened && r?.url) {
        // 建单会话已由客户端无锁接管，先请宿主直接跳转，不支持时回退系统打开
        const done = await host.ask('ui/open-link', { url: r.url }, 4000).then((res) => !res?.isError, () => false)
        if (!done) await call('prompt.open', { url: r.url }).catch(() => {})
      }
      if (name === 'snapshot') {
        seq = r.seq
        running = new Set(r.tasks.filter((t: { status: string }) => t.status === 'running').map((t: { id: string }) => t.id))
        later()
      } else if (!READS.has(name) && name !== 'ui.save') later(FAST)
      return r
    },
    on(event, fn) {
      const set = heard.get(event) ?? new Set()
      heard.set(event, set.add(fn))
      if (event === 'cover' && cover.length) fn(cover)
      return () => void set.delete(fn)
    },
    openFile: hello.hostCapabilities?.experimental?.['openai/files'] && ((path) => void host.ask('openai/files/open', { path }).catch(() => emit('notice', '这个文件没有打开，请在项目目录里查看')))
  }
}
