// 后台进程：保存任务、执行 Codex。独立于 Codex 运行，空闲且没有人使用时自动退出
import { execFile } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { appendFile, mkdir, rm, stat } from 'node:fs/promises'
import { createServer, type Socket } from 'node:net'
import path from 'node:path'
import { Feed, makeApi } from './api.ts'
import { connect } from './codex.ts'
import { dataDir, fileKV, homeOf, secret, socketPath } from './files.ts'
import { UPDATE_INITIAL_DELAY_MS } from '../shared/update.ts'
import { Service } from './service.ts'
import { Store } from './store.ts'
import { Updater } from './updater.ts'
import { lines } from './wire.ts'

const IDLE = 3e4
const buildId = (() => {
  try {
    return createHash('sha256').update(readFileSync(process.argv[1] ?? '')).digest('hex').slice(0, 8)
  } catch {
    return undefined
  }
})()
const home = homeOf(process.argv[1] ?? '')
if (home) process.env.CODEX_HOME ||= home
const args = process.argv.slice(2)
/** 用户自己在终端里启动，一直运行，关闭 Codex 后任务也会继续 */
const stay = args.includes('--stay')
const dir = args.find((a) => !a.startsWith('--')) || dataDir()
const logFile = path.join(dir, 'daemon.log')
const log = (m: string) => void appendFile(logFile, `${new Date().toISOString()} ${m.replace(/\s+/g, ' ').slice(0, 500)}\n`).catch(() => {})
process.on('uncaughtException', (e) => log('异常：' + (e.stack ?? e.message)))
process.on('unhandledRejection', (e) => log('异常：' + ((e as Error)?.stack ?? String(e))))

const launch = (url: string, background = false) =>
  new Promise<void>((ok, no) => {
    const [cmd, ...args] =
      process.platform === 'win32'
        ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url]
        : process.platform === 'darwin'
          ? background
            ? ['open', '-g', url]
            : ['open', url]
          : ['xdg-open', url]
    execFile(cmd!, args, { windowsHide: true }, (e) => (e ? no(new Error('无法打开 Codex 会话')) : ok()))
  })

/** 最近收到桌面端看板心跳的时间与进程探测缓存 */
let desktopSeenAt = 0
let desktopProbeCache: { at: number; online: boolean } | undefined
/** 检测本机 Codex 桌面客户端是否处于运行状态，优先复用前端心跳并缓存进程探测结果 */
const isDesktopRunning = async (): Promise<boolean> => {
  // 指定外部/测试 Codex 程序时与真实桌面端隔离，避免测试误唤醒本机客户端
  if (process.env.CODEX_TASKS_CODEX && process.env.CODEX_TASKS_ALLOW_WAKE !== '1') return false
  const now = Date.now()
  if (now - desktopSeenAt < 3e4) return true
  if (desktopProbeCache && now - desktopProbeCache.at < 3000) return desktopProbeCache.online
  const online = await new Promise<boolean>((resolve) => {
    if (process.platform === 'win32') {
      execFile('tasklist.exe', ['/FI', 'IMAGENAME eq ChatGPT.exe', '/NH'], { windowsHide: true, timeout: 3000 }, (err, out) => {
        resolve(!err && /chatgpt\.exe/i.test(String(out ?? '')))
      })
      return
    }
    const [cmd, args] = process.platform === 'darwin' ? ['pgrep', ['-f', 'Codex\\.app/Contents/MacOS']] : ['pgrep', ['-fi', 'codex']]
    execFile(cmd, args, { timeout: 3000 }, (err) => resolve(!err))
  })
  desktopProbeCache = { at: Date.now(), online }
  return online
}
/** 通过官方静默深链唤醒运行中的 Codex 桌面客户端接管已入队会话 */
const wake = (threadId: string) => launch(`codex://threads/wake/${threadId}`, true)

await mkdir(dir, { recursive: true })
if ((await stat(logFile).catch(() => null))?.size! > 1 << 20) await rm(logFile, { force: true })
const token = Buffer.from(await secret(dir))
const kv = fileKV(path.join(dir, 'data'))
const feed = new Feed()
const store = new Store(kv, log)
const s = new Service({ store, connect, dir, log, launch: (url) => launch(url, false), desktopOnline: isDesktopRunning, wake, post: (event, payload) => feed.push(event, payload as never) })
const updater = new Updater({
  currentVersion: APP_VERSION,
  repo: 'dadadedahuamao/codex-tasks',
  dataDir: dir,
  kv,
  runningCount: () => s.running,
  post: (event, payload) => feed.push(event, payload),
  log
})

let saving: NodeJS.Timeout | undefined
const api = makeApi(s, feed, (ui) => {
  clearTimeout(saving)
  saving = setTimeout(() => void kv.set('ui', ui).catch((e) => log('保存界面状态失败：' + e.message)), 500)
}, updater)
const sockets = new Set<Socket>()
const burstTimers = new Set<NodeJS.Timeout>()
let polled = 0
let idleAt = Date.now()
let leaving = false
const quit = async () => {
  if (leaving) return
  leaving = true
  for (const t of burstTimers) clearTimeout(t)
  burstTimers.clear()
  server.close()
  await s.dispose().catch(() => {})
  process.exit(0)
}
/** 客户端断开（如关闭 Codex 桌面端释放写锁）时分三段脉冲抢占完成会话归档与补删 */
const scheduleReleaseBurst = () => {
  for (const t of burstTimers) clearTimeout(t)
  burstTimers.clear()
  for (const delay of [250, 1200, 3000]) {
    const timer = setTimeout(() => {
      burstTimers.delete(timer)
      if (leaving || !s.hasPendingSync) return
      void ready
        .then(async () => {
          s.retryThreadArchives(true)
          if (store.pendingDeleteThreads.length) await s.flushPendingThreadDeletes()
        })
        .catch((e) => log('释放锁抢占同步会话异常：' + (e as Error).message))
    }, delay)
    timer.unref?.()
    burstTimers.add(timer)
  }
}

// 数据读完之前先占住地址，避免同时启动两个后台
let ready: Promise<unknown> = Promise.resolve()
const server = createServer((socket) => {
  let known = false
  const send = (o: unknown) => void (!socket.destroyed && socket.write(JSON.stringify(o) + '\n'))
  socket.on('error', () => {})
  socket.on('close', () => {
    sockets.delete(socket)
    if (!leaving && sockets.size === 0 && s.hasPendingSync) scheduleReleaseBurst()
  })
  lines(socket, async (m) => {
    if (!known) {
      const given = Buffer.from(String(m.hello?.token ?? ''))
      if (given.length !== token.length || !timingSafeEqual(given, token)) return void socket.destroy()
      known = true
      sockets.add(socket)
      return send({ hello: { version: APP_VERSION, build: buildId, busy: s.running > 0 } })
    }
    if (m.method === 'quit') {
      if (s.running) return send({ id: m.id, error: { message: '正在执行任务', code: 'conflict' } })
      send({ id: m.id, result: null })
      return void quit()
    }
    if (m.method === 'events') polled = Date.now()
    if (m.params?.desktop === true) {
      desktopSeenAt = Date.now()
      s.noteDesktopOnline()
    }
    try {
      await ready
      send({ id: m.id, result: (await api(m.method, m.params)) ?? null })
    } catch (e) {
      const { code, message } = e as { code?: string; message: string }
      if (!code) log(`${m.method} 失败：${message}`)
      send({ id: m.id, error: { message, code: code ?? 'action_failed' } })
    }
  })
})
server.on('error', (e: NodeJS.ErrnoException) => {
  // 已经有一个后台在运行
  if (e.code === 'EADDRINUSE') {
    if (stay) console.log('看板的后台已经在运行。请先关闭 Codex，约半分钟后再启动。')
    process.exit(0)
  }
  log('无法启动：' + e.message)
  process.exit(1)
})
const address = socketPath(dir)
if (process.platform !== 'win32') {
  // 上次异常退出留下的地址文件，确认没人使用后删除
  const { connect: dial } = await import('node:net')
  const live = await new Promise((ok) => dial(address).on('connect', () => ok(true)).on('error', () => ok(false)))
  if (live) process.exit(0)
  await rm(address, { force: true })
}
server.listen(address, () => {
  log(`启动 ${APP_VERSION}，进程 ${process.pid}`)
  if (stay) console.log('看板的后台已启动。关闭 Codex 后任务会继续执行，按 Ctrl + C 停止。')
  ready = (async () => {
    s.ui = await kv.get('ui').catch(() => null)
    await s.init(args.includes('--resume'))
    s.retryThreadArchives(true)
    await updater.init()
  })()
  const initCheck = setTimeout(() => void ready.then(() => updater.maybeAutoCheck()).catch((e) => log('首次检测更新异常：' + (e as Error).message)), UPDATE_INITIAL_DELAY_MS)
  initCheck.unref?.()
})
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => void quit())

// 存在待归档、待删会话或客户端托管运行中的任务时高频巡检，第一时间同步状态与写锁释放
setInterval(() => {
  if (leaving) return
  if (s.hasOutsideRunning) void ready.then(() => s.look()).catch((e) => log('同步客户端运行中会话异常：' + (e as Error).message))
  if (!s.hasPendingSync) return
  void ready
    .then(async () => {
      s.retryThreadArchives()
      if (store.pendingDeleteThreads.length) await s.flushPendingThreadDeletes()
    })
    .catch((e) => log('快速同步会话归档或补删异常：' + (e as Error).message))
}, 1800)

let tick = 0
setInterval(() => {
  tick++
  // 有人看着看板时勤一些，否则只偶尔核对
  if (Date.now() - polled < 15e3 || (sockets.size && tick % 8 === 0)) void s.look()
  if (tick % 75 === 0) {
    void ready.then(() => updater.maybeAutoCheck()).catch((e) => log('定时检测更新异常：' + (e as Error).message))
  }
  if (tick % 900 === 0) {
    s.sweep()
    void s.cleanImages()
  }
  if (store.lastError) {
    store.retry()
    if (tick % 15 === 0) feed.push('notice', `任务没有保存成功：${store.lastError}`)
  }
  if (stay || sockets.size || s.running || s.hasOutsideRunning || s.hasActiveSync()) idleAt = Date.now()
  else if (Date.now() - idleAt > IDLE) void quit()
}, 4000)
