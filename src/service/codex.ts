// 与 Codex 通信：查找程序，通过 codex app-server 收发消息
import { spawn } from 'node:child_process'
import { access, readdir, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

// 返回值由 Codex 生成，按字段名直接读取
export type Any = any
export interface Note { method: string; params: Any; id?: number | string }
export class CodexError extends Error {
  info: unknown
  constructor(message: string, info?: unknown) {
    super(message)
    this.info = info
  }
}

/** 一个 app-server 进程。执行任务时每个任务独占一个，结束后关闭，会话才能在别处继续 */
export interface Link {
  call(method: string, params?: unknown, timeout?: number): Promise<Any>
  /** 通知和需要答复的请求 */
  listen(fn: (n: Note) => void): void
  answer(id: number | string, result: unknown): void
  refuse(id: number | string): void
  /** 进程结束后调用，自己关闭时不调用 */
  lost(fn: (why: string) => void): void
  close(): Promise<void>
}
/** 连接 app-server 时的附加选项 */
export interface ConnectOptions {
  /** 是否保留 codex-tasks 插件（提示词建单会话需要调用 create_task，普通任务执行保持禁用） */
  allowPlugin?: boolean
}
export type Connect = (cwd?: string, options?: ConnectOptions) => Promise<Link>

const exists = (f: string) => access(f).then(() => true, () => false)
/** 桌面端把程序放在随版本变化的目录里，取最新的一个 */
async function newest(root: string, name: string) {
  const list = await Promise.all(
    (await readdir(root).catch(() => [] as string[])).map(async (d) => {
      const file = path.join(root, d, name)
      return { file, at: (await stat(file).catch(() => null))?.mtimeMs ?? 0 }
    })
  )
  return list.filter((x) => x.at).sort((a, b) => b.at - a.at)[0]?.file
}
/** 返回启动 Codex 的命令。没有安装时为空 */
export async function locate(env = process.env): Promise<string[] | undefined> {
  // 指定其他位置的 Codex，开发和测试时使用
  const given = env.CODEX_TASKS_CODEX
  if (given) return /\.m?js$/.test(given) ? [process.execPath, given] : [given]
  const win = process.platform === 'win32'
  if (win && env.LOCALAPPDATA) {
    const file = await newest(path.join(env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin'), 'codex.exe')
    if (file) return [file]
  }
  if (process.platform === 'darwin')
    for (const dir of ['/Applications', path.join(os.homedir(), 'Applications')]) {
      const file = path.join(dir, 'Codex.app', 'Contents', 'Resources', 'codex')
      if (await exists(file)) return [file]
    }
  const dirs = [...(env.PATH ?? env.Path ?? '').split(path.delimiter), ...(win ? [] : ['/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin')])].filter(Boolean)
  for (const dir of dirs) {
    if (await exists(path.join(dir, win ? 'codex.exe' : 'codex'))) return [path.join(dir, win ? 'codex.exe' : 'codex')]
    // npm 安装的命令是脚本，直接用 Node 运行它的入口
    const js = path.join(dir, 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
    if (win && (await exists(js))) return [process.execPath, js]
  }
  return undefined
}

/** 构造 app-server 启动参数，普通任务会话禁用看板插件，提示词建单会话保留插件以原生调用 create_task */
export function buildAppServerArgs(options?: ConnectOptions): string[] {
  return options?.allowPlugin ? ['app-server'] : ['app-server', '-c', 'plugins.codex-tasks@codex-tasks.enabled=false']
}
const TIMEOUT = 6e4

export const connect: Connect = async (cwd, options) => {
  const cmd = await locate()
  if (!cmd) throw new CodexError('没有找到 Codex，请先安装 Codex 桌面端或命令行')
  const p = spawn(cmd[0]!, [...cmd.slice(1), ...buildAppServerArgs(options)], { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  const waits = new Map<number, { ok: (v: Any) => void; no: (e: Error) => void; timer: NodeJS.Timeout }>()
  const heard: ((n: Note) => void)[] = []
  const gone: ((why: string) => void)[] = []
  let id = 0
  let closing = false
  let ended = false
  let tail = ''
  const end = (why: string) => {
    if (ended) return
    ended = true
    for (const w of waits.values()) {
      clearTimeout(w.timer)
      w.no(new CodexError(why))
    }
    waits.clear()
    if (!closing) for (const fn of gone) fn(why)
  }
  p.on('error', (e) => end('Codex 启动失败：' + e.message))
  p.on('exit', (code) => end(`Codex 意外退出${code ? `（代码 ${code}）` : ''}${tail ? '：' + tail.trim().split('\n').at(-1)!.slice(0, 300) : ''}`))
  p.stdin.on('error', () => {})
  p.stderr.setEncoding('utf8').on('data', (d: string) => (tail = (tail + d).slice(-2000)))
  let buf = ''
  p.stdout.setEncoding('utf8').on('data', (d: string) => {
    buf += d
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!line) continue
      let m: Any
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      if (m.method) {
        for (const fn of heard) fn(m)
        continue
      }
      const w = waits.get(m.id)
      if (!w) continue
      waits.delete(m.id)
      clearTimeout(w.timer)
      if (m.error) w.no(new CodexError(m.error.message ?? '请求失败', m.error.data))
      else w.ok(m.result)
    }
  })
  const send = (o: unknown) => void (!ended && p.stdin.write(JSON.stringify(o) + '\n'))
  const link: Link = {
    call: (method, params = {}, timeout = TIMEOUT) =>
      new Promise((ok, no) => {
        if (ended) return no(new CodexError('Codex 已经退出'))
        const n = ++id
        const timer = setTimeout(() => {
          waits.delete(n)
          no(new CodexError('Codex 没有响应'))
        }, timeout)
        waits.set(n, { ok, no, timer })
        send({ id: n, method, params })
      }),
    listen: (fn) => void heard.push(fn),
    answer: (n, result) => send({ id: n, result }),
    refuse: (n) => send({ id: n, error: { code: -32601, message: 'not supported' } }),
    lost: (fn) => void gone.push(fn),
    close: () =>
      new Promise((ok) => {
        closing = true
        if (ended || p.exitCode !== null) return ok()
        const timer = setTimeout(() => p.kill(), 4000)
        p.once('exit', () => {
          clearTimeout(timer)
          ok()
        })
        p.stdin.end()
      })
  }
  try {
    await link.call('initialize', { clientInfo: { name: 'codex-tasks', title: 'Codex Tasks', version: APP_VERSION }, capabilities: { experimentalApi: true } }, 3e4)
    send({ method: 'initialized' })
  } catch (e) {
    void link.close()
    throw e
  }
  return link
}
