// 把 Codex 会话里的内容翻译成看板的动态、对话、请求和错误说明
import type { Decision, FeedItem, FeedKind, Msg, Question, Request, Run } from '../shared/types.ts'
import { plain } from '../shared/util.ts'
import type { Any } from './codex.ts'
import { splitMark } from './text.ts'

export const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s)
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim()
const MAX_FEED = 60

/** 项目内的文件显示相对路径 */
export function relative(file: string, root: string) {
  const f = file.replace(/\\/g, '/')
  const r = root.replace(/\\/g, '/').replace(/\/+$/, '') + '/'
  return f.toLowerCase().startsWith(r.toLowerCase()) ? f.slice(r.length) : f
}
/** 去掉命令外面的解释器：powershell.exe -Command '…'、bash -lc "…" */
export function bare(command: string) {
  const m = /^(?:"[^"]*[\\/]|\S*[\\/])?(?:powershell|pwsh|bash|zsh|sh|cmd)(?:\.exe)?"?\s+(?:-\w+\s+)*(?:-Command|-lc|-c|\/c)\s+([\s\S]+)$/i.exec(command.trim())
  const s = (m?.[1] ?? command).trim()
  if (!/^['"]/.test(s)) return s
  // 参数可能由几段不同引号的文字首尾相接而成
  let out = ''
  for (const [part, single, double] of s.matchAll(/'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|\S+|\s+/g)) {
    // 引号外出现空格，说明不止一个参数，原样显示
    if (/^\s/.test(part)) return s
    out += single ?? double?.replace(/\\(["\\$`])/g, '$1') ?? part
  }
  return out.trim() || s
}

/* ---------- 动态 ---------- */
const VERB: Partial<Record<FeedKind, string>> = { read: '读取', search: '搜索', edit: '修改', run: '运行', web: '查阅' }
const MERGED: Partial<Record<FeedKind, string>> = { read: '个文件', search: '处内容', edit: '个文件' }

export interface Activity { kind: FeedKind; target: string; now: string; names: string[] }
/** 会话里的一步操作。不是操作时返回空 */
export function describe(item: Any, root: string): Activity | undefined {
  let kind: FeedKind = 'other'
  let names: string[] = []
  let target = ''
  if (item.type === 'commandExecution') {
    const acts: Any[] = item.commandActions ?? []
    const all = (...types: string[]) => acts.length > 0 && acts.every((a) => types.includes(a.type))
    if (all('read')) {
      kind = 'read'
      names = acts.map((a) => relative(a.path || a.name || '', root)).filter(Boolean)
    } else if (all('read', 'search', 'listFiles')) {
      kind = 'search'
      names = acts.filter((a) => a.type !== 'read').map((a) => a.query || relative(a.path ?? '', root) || '项目目录')
    } else {
      kind = 'run'
      target = bare(item.command ?? '')
    }
  } else if (item.type === 'fileChange') {
    kind = 'edit'
    names = (item.changes ?? []).map((c: Any) => relative(c.path, root))
  } else if (item.type === 'webSearch') {
    kind = 'web'
    target = item.query || item.action?.query || item.action?.queries?.[0] || item.action?.url || ''
  } else if (item.type === 'imageView') {
    kind = 'read'
    names = [relative(item.path ?? '', root)]
  } else if (item.type === 'mcpToolCall') target = [item.server, item.tool].filter(Boolean).join(' ')
  else if (item.type === 'dynamicToolCall') target = item.tool ?? ''
  else if (item.type === 'imageGeneration') target = '图片生成'
  else if (item.type === 'collabAgentToolCall') target = '子任务'
  else return undefined
  names = [...new Set(names)]
  target = cut(oneLine(target || (names.length > 1 ? `${names[0]} 等 ${names.length} ${kind === 'search' ? '处' : '个文件'}` : (names[0] ?? ''))), 160)
  const verb = VERB[kind]
  return { kind, target, names, now: verb ? `${verb} ${target || (kind === 'web' ? '网页' : '文件')}` : `使用 ${target || '工具'}` }
}
export function pushFeed(run: Run, item: FeedItem) {
  run.feed.unshift(item)
  run.feed.length = Math.min(run.feed.length, MAX_FEED)
}
/** 一分钟内连续的读取、搜索、修改合并成一条 */
export function addActivity(run: Run, a: Activity, at: number) {
  run.now = a.now
  const minute = Math.floor(at / 6e4)
  const last = run.calls.at(-1)
  if (last && last[0] === minute) last[1]++
  else run.calls.push([minute, 1])
  run.calls = run.calls.filter(([m]) => m > minute - 12)
  const top = run.feed[0]
  const unit = MERGED[a.kind]
  if (top && unit && top.kind === a.kind && at - top.at < 6e4) {
    top.names = [...new Set([...(top.names ?? []), ...a.names])].slice(-50)
    top.at = at
    if (top.names.length > 1) {
      top.text = `${VERB[a.kind]} ${top.names.length} ${unit}`
      top.detail = cut(top.names.slice(-3).map((n) => n.split('/').at(-1)).join('、'), 160)
    }
    return
  }
  const many = unit && a.names.length > 1
  const text = many ? `${VERB[a.kind]} ${a.names.length} ${unit}` : a.kind === 'run' ? '运行命令' : a.kind === 'web' ? '查阅网页' : a.kind === 'other' ? a.now : `${VERB[a.kind]}${a.kind === 'search' ? '内容' : '文件'}`
  pushFeed(run, { at, kind: a.kind, text, detail: a.kind === 'other' ? undefined : a.target || undefined, names: a.names.length ? a.names : undefined })
}

/* ---------- 对话 ---------- */
/** 提问和完成标记都在末尾，太长时省略中间 */
const ends = (s: string) => (s.length > 4000 ? s.slice(0, 2500) + '\n\n…\n\n' + s.slice(-1400) : s)
const UNIT: Partial<Record<FeedKind, [verb: string, unit: string]>> = { read: ['读取', '个文件'], search: ['搜索', '次'], edit: ['修改', '次文件'], run: ['运行', '条命令'], web: ['查阅', '个网页'] }
const steps = (kind: FeedKind, n: number) => (UNIT[kind] ? `${UNIT[kind]![0]} ${n} ${UNIT[kind]![1]}` : `执行 ${n} 步操作`)
const said = (content: Any[]) => (content ?? []).map((c) => (c.type === 'text' ? c.text : '')).join('\n').trim()

/** 追加一条内容，连续的同类操作合并成一行。返回是否有变化 */
export function addMsg(list: Msg[], item: Any, root = ''): boolean {
  const push = (m: Msg) => {
    list.push(m)
    let size = 0
    const from = list.findLastIndex((x) => (size += x.text.length) > 3e4) + 1
    list.splice(0, Math.max(from, list.length - 60))
    return true
  }
  if (item.type === 'userMessage') {
    const text = said(item.content)
    return !!text && push({ role: 'user', text: cut(text, 4000) })
  }
  if (item.type === 'agentMessage' || item.type === 'plan') {
    const text = splitMark(item.text ?? '').text.trim()
    return !!text && push({ role: 'agent', text: ends(text) })
  }
  const kind = describe(item, root)?.kind
  if (!kind) return false
  const last = list.at(-1)
  if (last?.role === 'tool' && last.kind === kind) {
    last.n = (last.n ?? 1) + 1
    last.text = steps(kind, last.n)
    return true
  }
  return push({ role: 'tool', kind, n: 1, text: steps(kind, 1) })
}
/** 整个会话的对话。第一条是任务说明本身，不重复显示 */
export function toMessages(turns: Any[], root = ''): Msg[] {
  const out: Msg[] = []
  let first = true
  for (const t of turns) {
    for (const item of t.items ?? []) {
      if (item.type === 'userMessage' && first) first = false
      else addMsg(out, item, root)
    }
    if (t.status === 'failed' && t.error) out.push({ role: 'error', text: explain(t.error) })
  }
  return out
}
/** 一轮里最后说的话 */
export const lastWords = (items: Any[]): string => (items ?? []).findLast((i) => i.type === 'agentMessage' && i.text?.trim())?.text.trim() ?? ''
export const headline = (text: string) => cut(plain(splitMark(text).text).trim().split('\n')[0]!, 120)

/* ---------- 请求 ---------- */
const fits = (schema: Any) => (schema?.type === 'object' ? Object.entries<Any>(schema.properties ?? {}) : [])
const choices = (p: Any): { name: string; value: unknown }[] =>
  p.type === 'boolean'
    ? [{ name: '是', value: true }, { name: '否', value: false }]
    : (p.oneOf ?? p.anyOf)?.map((o: Any) => ({ name: String(o.title ?? o.const), value: o.const })) ?? p.enum?.map((v: unknown, i: number) => ({ name: String(p.enumNames?.[i] ?? v), value: v })) ?? []
const paths = (p: Any) => [...new Set<string>([...(p?.write ?? []), ...(p?.read ?? []), ...(p?.entries ?? []).map((e: Any) => e.path?.path ?? e.path?.value ?? '')].filter((x) => typeof x === 'string' && x))]

/** 需要用户答复的请求，以及各种选择对应的答复内容。不认识的请求返回空 */
export interface Asked {
  request: Request
  decide?: (d: Decision) => unknown
  answer?: (a: Record<string, string>) => unknown
}
export function toRequest(method: string, p: Any, id: string, root: string): Asked | undefined {
  const why = p.reason ? cut(String(p.reason).trim(), 600) : undefined
  if (method === 'item/commandExecution/requestApproval') {
    const has = (d: string) => !p.availableDecisions || p.availableDecisions.includes(d)
    const net = p.networkApprovalContext
    return {
      request: {
        id, kind: net && !p.command ? 'access' : 'command', why, session: has('acceptForSession'), cwd: p.cwd ?? undefined,
        what: cut(net && !p.command ? `访问 ${net.host}` : bare(p.command ?? ''), 2000)
      },
      decide: (d) => ({ decision: d === 'allow' ? 'accept' : d === 'session' ? 'acceptForSession' : has('decline') ? 'decline' : 'cancel' })
    }
  }
  if (method === 'item/fileChange/requestApproval')
    return {
      request: { id, kind: 'file', why, session: true, what: p.grantRoot ? cut(p.grantRoot, 500) : undefined },
      decide: (d) => ({ decision: d === 'allow' ? 'accept' : d === 'session' ? 'acceptForSession' : 'decline' })
    }
  if (method === 'item/permissions/requestApproval') {
    const files = paths(p.permissions?.fileSystem).map((f) => relative(f, root))
    const what = [p.permissions?.network?.enabled ? '访问网络' : '', files.length ? '读写 ' + files.join('、') : ''].filter(Boolean).join('；')
    return {
      request: { id, kind: 'access', why, session: true, cwd: p.cwd ?? undefined, what: cut(what || '更多权限', 1000) },
      decide: (d) => ({
        scope: d === 'session' ? 'session' : 'turn',
        permissions: d === 'deny' ? {} : Object.fromEntries(Object.entries(p.permissions ?? {}).filter(([, v]) => v))
      })
    }
  }
  if (method === 'item/tool/requestUserInput') {
    const questions: Question[] = (p.questions ?? []).map((q: Any) => ({
      id: q.id, title: q.header ?? '', text: q.question ?? '', options: (q.options ?? []).map((o: Any) => ({ name: o.label, note: o.description || undefined }))
    }))
    return {
      request: { id, kind: 'question', questions },
      answer: (a) => ({ answers: Object.fromEntries(questions.map((q) => [q.id, { answers: [a[q.id] ?? ''] }])) })
    }
  }
  if (method === 'mcpServer/elicitation/request') {
    const from = p.serverName ? `来自 ${p.serverName}` : undefined
    const fields = fits(p.requestedSchema)
    if (fields.length && /form/i.test(p.mode))
      return {
        request: {
          id, kind: 'question', why: cut(String(p.message ?? ''), 600) || from,
          questions: fields.map(([key, f]) => ({ id: key, title: f.title ?? key, text: f.description ?? f.title ?? key, options: choices(f).map((o) => ({ name: o.name })) }))
        },
        answer: (a) => ({
          action: 'accept', _meta: null,
          content: Object.fromEntries(
            fields.flatMap(([key, f]) => {
              const v = a[key]?.trim()
              if (!v) return []
              const hit = choices(f).find((o) => o.name === v)
              return [[key, hit ? hit.value : /number|integer/.test(f.type) ? Number(v) : f.type === 'array' ? [v] : v]]
            })
          )
        }),
        decide: () => ({ action: 'decline', content: null, _meta: null })
      }
    return {
      request: { id, kind: 'other', why: from, what: cut([p.message ?? p.title ?? '请求确认', p.url].filter(Boolean).join('\n'), 1000) },
      decide: (d) => ({ action: d === 'deny' ? 'decline' : 'accept', content: d === 'deny' ? null : {}, _meta: null })
    }
  }
  return undefined
}
/** 列表和通知里用的一句话 */
export function askText(r: Request) {
  const what = cut(oneLine(r.what ?? ''), 300)
  if (r.kind === 'command') return `想运行 ${what}`
  if (r.kind === 'file') return what ? `想修改 ${what} 里的文件` : '想修改项目目录之外的文件'
  if (r.kind === 'access') return `想要${what.startsWith('访问') || what.startsWith('读写') ? '' : '获得'}${what}`
  if (r.kind === 'question') return r.questions?.map((q) => q.text).filter(Boolean).join('\n') || r.why || '有问题需要你回答'
  return what || '有一项请求需要你确认'
}

/* ---------- 错误 ---------- */
const WHY: Record<string, string> = {
  usageLimitExceeded: '当前账号的额度已经用完，恢复后可以继续会话。',
  sessionBudgetExceeded: '这次会话的额度已经用完。',
  rateLimitExceeded: '请求过于频繁，请稍后继续会话。',
  serverOverloaded: '服务繁忙，请稍后继续会话。',
  internalServerError: '服务出现异常，请稍后继续会话。',
  modelNotFound: '当前账号用不了这个模型，请编辑任务换一个模型，再重新执行。',
  contextWindowExceeded: '会话内容太长，超出了模型能处理的范围，请重新执行。',
  unauthorized: '登录已经失效，请在 Codex 里重新登录。',
  sandboxError: 'Codex 的沙盒没有启动成功。',
  httpConnectionFailed: '连接不上服务，请检查网络后继续会话。',
  responseStreamConnectionFailed: '连接不上服务，请检查网络后继续会话。',
  responseStreamDisconnected: '连接中断，请检查网络后继续会话。'
}
export function explain(e: Any): string {
  const info = e?.codexErrorInfo
  const key = typeof info === 'string' ? info : info && typeof info === 'object' ? Object.keys(info)[0]! : ''
  let raw = String(e?.message ?? '').trim()
  try {
    // 有时是接口返回的整段 JSON
    raw = JSON.parse(raw).detail ?? JSON.parse(raw).error?.message ?? raw
  } catch {
    // 已经是普通文字
  }
  raw = cut(String(raw), 400)
  const why = WHY[key] ?? (/model\b.*(?:not supported|not found|does not exist|no access|not have access)/i.test(raw) ? WHY.modelNotFound : '')
  return [why, raw].filter(Boolean).join('\n') || 'Codex 没有说明失败原因。'
}
