import assert from 'node:assert/strict'
import { readdirSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import type { Task, TaskView } from '../src/shared/types.ts'
import { Feed } from '../src/service/api.ts'
import { fileKV, homeOf, secret, socketPath } from '../src/service/files.ts'
import * as git from '../src/service/git.ts'
import { Images } from '../src/service/images.ts'
import { Store } from '../src/service/store.ts'
import { newer } from '../src/service/wire.ts'
import { git as run, memory, repo, temp } from './helpers.ts'

const make = (no: number, o: Partial<Task> = {}) => ({ id: 't' + no, no, title: 'x', status: 'todo', updatedAt: no, ...o }) as Task

test('任务写入文件后能完整读回，归档任务合并存放', async () => {
  const dir = temp()
  const a = new Store(fileKV(dir))
  await a.load()
  assert.deepEqual([a.takeNo(), a.takeNo()], [1, 2])
  a.put(make(1))
  a.put(make(2, { archivedAt: 5 }))
  a.put(make(3, { archivedAt: 5 }), true)
  a.settings = { autoArchiveDays: 3, archiveChatWithTask: true }
  a.saveMeta()
  await a.flush()
  assert.deepEqual(readdirSync(dir).sort(), ['arc~1.json', 'meta.json', 'task~t1.json'])
  const b = new Store(fileKV(dir))
  await b.load()
  assert.deepEqual([...b.tasks.keys()].sort(), ['t1', 't2', 't3'])
  assert.equal(b.settings.autoArchiveDays, 3)
  assert.equal(b.takeNo(), 4)
  b.remove('t2')
  await b.flush()
  assert.deepEqual(((await fileKV(dir).get('arc:1')) as Task[]).map((t) => t.id), ['t3'])
})

test('写入失败后重试，数据版本更新时只读', async () => {
  const kv = memory()
  const s = new Store(kv)
  await s.load()
  kv.fail = true
  s.put(make(1))
  await s.flush()
  assert.match(s.lastError, /disk full/)
  kv.fail = false
  s.retry()
  await s.flush()
  assert.equal(s.lastError, '')
  assert.ok(kv.data.has('task:t1'))
  kv.data.set('meta', { version: 99 })
  const r = new Store(kv)
  await r.load()
  assert.ok(r.readOnly)
})

test('口令只生成一次，不同数据目录使用不同地址', async () => {
  const dir = temp()
  const [a, b] = await Promise.all([secret(dir), secret(dir)])
  assert.equal(a, b)
  assert.equal(a.length, 48)
  assert.notEqual(socketPath(dir), socketPath(dir + 'x'))
})

test('变化按序号取回，同一任务只取最新', () => {
  const f = new Feed()
  const at = f.last
  const view = (id: string, title: string) => ({ id, title }) as TaskView
  f.push('task', view('a', '1'))
  f.push('task', view('b', '1'))
  f.push('task', view('a', '2'))
  const r = f.since(at)
  assert.deepEqual(r.list.map((c) => (c[1] as TaskView).title), ['1', '2'])
  assert.deepEqual(f.since(r.seq), { seq: r.seq, list: [] })
  f.push('removed', { id: 'a' })
  assert.deepEqual(f.since(r.seq).list, [['removed', { id: 'a' }]])
  assert.ok(f.since(1).reset && f.since(f.last + 5).reset && f.since(undefined).reset)
})

test('图片分段上传、读取和清理', async () => {
  const root = temp()
  const s = new Images(path.join(root, 'images'))
  const raw = Buffer.from('p'.repeat(300e3))
  const all = 'data:image/webp;base64,AA==\n' + raw.toString('base64')
  const n = Math.ceil(all.length / 256e3)
  let id: string | null = null
  for (let i = 0; i < n; i++) id = await s.put({ key: 'k', i, n, type: 'image/png', data: all.slice(i * 256e3, (i + 1) * 256e3) })
  assert.match(id!, /\.png$/)
  assert.equal(await s.thumb(id!), 'data:image/webp;base64,AA==')
  const parts = []
  for (let i = 0, m = 1; i < m; i++) {
    const p = (await s.read(id!, i))!
    m = p.n
    parts.push(p.data)
  }
  assert.ok(Buffer.from(parts.join(''), 'base64').equals(raw))
  await assert.rejects(s.put({ key: 'z', i: 1, n: 2, type: 'image/png', data: '' }), /重新添加/)
  assert.throws(() => s.file('../x.png'), /编号/)
  await s.clean(new Set())
  assert.ok(await s.thumb(id!), '新图片保留一天')
  utimesSync(s.file(id!), 1, 1)
  await s.clean(new Set([id!]))
  assert.ok(await s.thumb(id!))
  await s.clean(new Set())
  assert.equal(await s.thumb(id!), null)
})

test('Git：变更排除启动前的改动，列出工作树', async () => {
  const dir = repo()
  writeFileSync(path.join(dir, '说明.md'), 'a\nb\n')
  run(dir, 'add', '.')
  run(dir, 'commit', '-qm', 'y')
  writeFileSync(path.join(dir, 'src/a.ts'), 'a\n2\n')
  const base = await git.head(dir)
  const before = git.baselineOf((await git.changes(dir, base))!)
  writeFileSync(path.join(dir, '说明.md'), 'a\nc\nd\n')
  writeFileSync(path.join(dir, 'new.ts'), 'x\ny')
  assert.deepEqual(git.sinceBaseline((await git.changes(dir, base))!, before), [{ path: '说明.md', add: 2, del: 1 }, { path: 'new.ts', add: 2, del: 0 }])
  const root = temp()
  const one = await git.addTree(dir, path.join(root, 'w'), 'codex/t-1')
  const two = await git.addTree(dir, path.join(root, 'w'), 'codex/t-1')
  assert.deepEqual([one.branch, two.branch], ['codex/t-1', 'codex/t-1-2'])
  assert.deepEqual((await git.trees(dir))!.map((t) => t.branch), ['main', 'codex/t-1', 'codex/t-1-2'])
  assert.equal(await git.trees(temp()), null)
})

test('版本比较', () => {
  assert.ok(newer('0.2.0', '0.1.9') && newer('1.0.0', '0.9.9') && !newer('0.1.0', '0.1.0') && !newer('0.1.0', '0.2.0'))
})

test('从插件位置推算 Codex 目录', () => {
  assert.equal(homeOf('D:\\cx\\plugins\\cache\\codex-tasks\\codex-tasks\\0.1.0\\dist'), 'D:\\cx')
  assert.equal(homeOf('/home/a/.codex/plugins/cache/codex-tasks/codex-tasks/0.1.0/dist'), '/home/a/.codex')
  assert.equal(homeOf('/src/codex-tasks/plugins/codex-tasks/dist'), undefined)
})
