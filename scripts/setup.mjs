// 安装、升级或卸载插件；Windows 上 Codex 打开着插件目录时自动降级为逐文件热刷新
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const from = path.join(root, 'plugins', 'codex-tasks')
const codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
/** 递归列出指定目录下的全部相对文件路径 */
const files = (dir, base = '') =>
  readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((f) =>
    f.isDirectory() ? files(dir, path.join(base, f.name)) : [path.join(base, f.name)]
  )
/** Windows 上客户端运行时可能锁住缓存目录导致整目录备份失败，改为逐文件覆盖缓存 */
const refreshCache = () => {
  const { version } = JSON.parse(readFileSync(path.join(from, '.codex-plugin', 'plugin.json'), 'utf8'))
  const at = path.join(codexHome, 'plugins', 'cache', 'codex-tasks', 'codex-tasks', String(version))
  if (!existsSync(path.join(at, '.codex-plugin', 'plugin.json'))) return false
  const keep = new Set(files(from))
  for (const f of files(at)) if (!keep.has(f)) rmSync(path.join(at, f), { force: true })
  for (const f of keep) cpSync(path.join(from, f), path.join(at, f), { force: true })
  return true
}
/** 查找本机 Codex 桌面端自带的命令行程序 */
const bundled = () => {
  if (process.platform === 'darwin') return ['/Applications/Codex.app/Contents/Resources/codex'].filter(existsSync)
  const dir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local'), 'OpenAI/Codex/bin')
  if (process.platform !== 'win32' || !existsSync(dir)) return []
  return readdirSync(dir).map((n) => path.join(dir, n, 'codex.exe')).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
}
const exe = bundled()[0] ?? 'codex'
/** 调用 Codex 插件管理子命令 */
const run = (...args) => {
  const r = spawnSync(exe, ['plugin', ...args], { encoding: 'utf8', windowsHide: true })
  if (r.error) {
    console.error('没有找到 Codex，请先安装 Codex 桌面端。')
    process.exit(1)
  }
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() }
}
if (process.argv.includes('--remove')) {
  const r1 = run('remove', 'codex-tasks@codex-tasks')
  const r2 = run('marketplace', 'remove', 'codex-tasks')
  const ok = r1.ok && r2.ok
  if (!ok) console.error([r1.out, r2.out].filter(Boolean).join('\n'))
  console.log(ok ? '\n已卸载。任务数据还保留在 Codex 目录的 codex-tasks 文件夹里。' : '\n卸载没有完成。')
  process.exit(ok ? 0 : 1)
}
const m = run('marketplace', 'add', root)
const a = m.ok ? run('add', 'codex-tasks@codex-tasks') : { ok: false, out: m.out }
let ok = m.ok && a.ok
if (!ok && m.ok) {
  try {
    ok = refreshCache()
  } catch (e) {
    console.error(e.message)
  }
}
if (!ok && a.out) console.error(a.out)
console.log(ok ? '\n安装完成。重启 Codex，在侧栏的「更多」里打开「任务看板」。' : '\n安装没有完成，请查看上面的提示。')
process.exit(ok ? 0 : 1)
