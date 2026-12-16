// 安装、升级或卸载插件。只装了 Codex 桌面端时终端里没有 codex 命令，这里直接找到它自带的程序
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundled = () => {
  if (process.platform === 'darwin') return ['/Applications/Codex.app/Contents/Resources/codex'].filter(existsSync)
  const dir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData/Local'), 'OpenAI/Codex/bin')
  if (process.platform !== 'win32' || !existsSync(dir)) return []
  return readdirSync(dir).map((n) => path.join(dir, n, 'codex.exe')).filter(existsSync).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
}
const exe = bundled()[0] ?? 'codex'
const run = (...args) => {
  const r = spawnSync(exe, ['plugin', ...args], { stdio: ['ignore', 'inherit', 'inherit'] })
  if (r.error) {
    console.error('没有找到 Codex，请先安装 Codex 桌面端。')
    process.exit(1)
  }
  return r.status === 0
}
if (process.argv.includes('--remove')) {
  const ok = run('remove', 'codex-tasks@codex-tasks') && run('marketplace', 'remove', 'codex-tasks')
  console.log(ok ? '\n已卸载。任务数据还保留在 Codex 目录的 codex-tasks 文件夹里。' : '\n卸载没有完成。')
  process.exit(ok ? 0 : 1)
}
const ok = run('marketplace', 'add', root) && run('add', 'codex-tasks@codex-tasks')
console.log(ok ? '\n安装完成。重启 Codex，在侧栏的「更多」里打开「任务看板」。' : '\n安装没有完成，请查看上面的提示。')
process.exit(ok ? 0 : 1)
