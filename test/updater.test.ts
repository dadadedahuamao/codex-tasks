// Codex Tasks 自动检测更新、完整性校验与源码用户兼容升级测试
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileKV } from '../src/service/files.ts'
import { createProxyAwareFetch, parseProxyUrl, readEnvProxy, shouldBypassProxy } from '../src/service/http.ts'
import { Updater } from '../src/service/updater.ts'
import { createZip } from '../src/service/zip.ts'
import { compareVersions, isNewerVersion, isPageVersionOutdated, UPDATE_INTERVAL_MS } from '../src/shared/update.ts'

/** 构造有效的 Codex Tasks 发行包 ZIP 与 SHA-256 */
function buildCodexReleaseZip(version: string) {
  const zip = createZip([
    { name: '.agents/plugins/marketplace.json', data: Buffer.from(JSON.stringify({ name: 'codex-tasks' }), 'utf8') },
    { name: 'plugins/codex-tasks/.codex-plugin/plugin.json', data: Buffer.from(JSON.stringify({ name: 'codex-tasks', version }), 'utf8') },
    { name: 'plugins/codex-tasks/.mcp.json', data: Buffer.from('{}', 'utf8') },
    { name: 'plugins/codex-tasks/dist/board.html', data: Buffer.from('<!doctype html>', 'utf8') },
    { name: 'plugins/codex-tasks/dist/server.mjs', data: Buffer.from('// server', 'utf8') },
    { name: 'plugins/codex-tasks/dist/daemon.mjs', data: Buffer.from('// daemon', 'utf8') }
  ])
  const sha256 = createHash('sha256').update(zip).digest('hex')
  return { zip, sha256 }
}

test('版本号数值比较支持修订号超过 9 进位到 10', () => {
  assert.equal(compareVersions('v1.1.10', 'v1.1.9'), 1)
  assert.equal(isNewerVersion('1.1.10', '1.1.9'), true)
  assert.equal(isNewerVersion('1.1.0', '1.1.0'), false)
})

test('前端旧页面缓存落后于后台服务版本时能准确识别版本错位', () => {
  assert.equal(isPageVersionOutdated('1.6.2', '1.6.4'), true)
  assert.equal(isPageVersionOutdated('v1.6.2', 'v1.6.10'), true)
  assert.equal(isPageVersionOutdated('1.6.4', '1.6.4'), false)
  assert.equal(isPageVersionOutdated('1.6.5', '1.6.4'), false)
  assert.equal(isPageVersionOutdated('1.6.2', undefined), false)
  assert.equal(isPageVersionOutdated('1.6.2', 'invalid'), false)
})

test('代理地址解析支持 Windows 多协议格式、环境变量与 NO_PROXY 绕过规则', () => {
  assert.equal(parseProxyUrl('127.0.0.1:7890')?.port, 7890)
  assert.equal(parseProxyUrl('http=127.0.0.1:7890;https=127.0.0.1:7891')?.port, 7891)
  const envCfg = readEnvProxy({ HTTPS_PROXY: 'http://127.0.0.1:8080', NO_PROXY: 'localhost,*.corp.local' })
  assert.equal(shouldBypassProxy('a.corp.local', envCfg?.bypass ?? []), true)
  assert.equal(shouldBypassProxy('github.com', envCfg?.bypass ?? []), false)
})

test('HTTPS 代理请求必须复用隧道套接字且不绕过代理直连目标域名', async () => {
  let receivedHost = ''
  let receivedPath = ''
  const upstream = http.createServer((req, res) => {
    receivedHost = req.headers.host ?? ''
    receivedPath = req.url ?? ''
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ ok: true }))
  })
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const port = (upstream.address() as net.AddressInfo).port
  let tunnelCalled = 0
  try {
    const fetchProxy = createProxyAwareFetch({
      detectProxy: async () => ({
        url: 'http://127.0.0.1:7890',
        host: '127.0.0.1',
        port: 7890,
        bypass: [],
        source: 'test-proxy'
      }),
      openTunnel: async () => {
        tunnelCalled++
        return await new Promise<net.Socket>((resolve, reject) => {
          const sock = net.connect(port, '127.0.0.1', () => resolve(sock))
          sock.once('error', reject)
        })
      }
    })
    const res = await fetchProxy('https://proxy-only.invalid/releases/latest/download/update.json', {
      headers: { Accept: 'application/json' }
    })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { ok: true })
    assert.equal(tunnelCalled, 1)
    assert.equal(receivedHost, 'proxy-only.invalid')
    assert.equal(receivedPath, '/releases/latest/download/update.json')
  } finally {
    await new Promise<void>((resolve) => upstream.close(() => resolve()))
  }
})

test('从旧版源码安装过渡到发行包更新：保留任务数据、不动源码仓并完成插件注册', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'codex-updater-test-'))
  try {
    const codexHome = path.join(root, '.codex')
    const dataDir = path.join(codexHome, 'codex-tasks')
    const sourceRepo = path.join(root, 'source-repo')
    await mkdir(path.join(dataDir, 'data'), { recursive: true })
    await mkdir(sourceRepo, { recursive: true })

    // 模拟存量用户任务数据与源码安装配置
    const legacyTaskFile = path.join(dataDir, 'data', 'task~t1.json')
    await writeFile(legacyTaskFile, JSON.stringify({ id: 't1', title: '存量任务' }), 'utf8')
    await writeFile(path.join(sourceRepo, 'local-note.txt'), 'keep-untouched', 'utf8')
    await writeFile(
      path.join(codexHome, 'config.toml'),
      `[marketplaces.codex-tasks]\nsource_type = "local"\nsource = '${sourceRepo}'\n`,
      'utf8'
    )

    const { zip, sha256 } = buildCodexReleaseZip('1.1.0')
    const cliCalls: string[][] = []
    let failFirstMarketAdd = true
    let dirty = true
    let clock = 1_700_000_000_000

    const fetchImpl: typeof fetch = async (url) => {
      if (String(url).endsWith('update.json')) {
        return new Response(
          JSON.stringify({
            version: '1.1.0',
            assetName: 'codex-tasks-v1.1.0.zip',
            downloadUrl: 'https://github.com/dadadedahuamao/codex-tasks/releases/download/v1.1.0/codex-tasks-v1.1.0.zip',
            sha256,
            size: zip.length,
            releaseUrl: 'https://github.com/dadadedahuamao/codex-tasks/releases/tag/v1.1.0',
            notes: '自动更新上线'
          }),
          { status: 200, headers: { 'content-type': 'application/json', etag: '"c110"' } }
        )
      }
      return new Response(new Uint8Array(zip), { status: 200 })
    }

    const kv = fileKV(path.join(dataDir, 'data'))
    const updater = new Updater({
      currentVersion: '1.0.7',
      repo: 'dadadedahuamao/codex-tasks',
      dataDir,
      codexHomeDir: codexHome,
      kv,
      runningCount: () => 0,
      post: () => {},
      log: () => {},
      now: () => clock,
      fetchImpl,
      checkDirtyRepo: async () => dirty,
      runPluginCli: async (args) => {
        cliCalls.push(args)
        if (args[0] === 'marketplace' && args[1] === 'add' && failFirstMarketAdd) {
          failFirstMarketAdd = false
          return { ok: false, output: 'marketplace already exists' }
        }
        return { ok: true, output: 'ok' }
      }
    })

    const checked = await updater.maybeAutoCheck()
    assert.equal(checked.phase, 'available')
    assert.equal(checked.latest?.version, '1.1.0')

    // 本地源码有未提交改动时返回 dirty
    const dirtyRes = await updater.install({ forceStandalone: false })
    assert.equal(dirtyRes.phase, 'dirty')
    assert.equal(cliCalls.length, 0)

    // 独立安装到 managedDir 并注册插件，且不动原源码目录与存量任务数据
    dirty = false
    const done = await updater.install({ forceStandalone: true })
    assert.equal(done.phase, 'done')
    assert.equal(done.installedVersion, '1.1.0')
    assert.equal(done.available, false)
    assert.equal(cliCalls.some((c) => c[0] === 'marketplace' && c[1] === 'remove' && c[2] === 'codex-tasks'), true)
    assert.equal(cliCalls.some((c) => c[0] === 'add' && c[1] === 'codex-tasks@codex-tasks'), true)

    // 校验存量任务数据与原源码文件完好无损
    assert.equal(JSON.parse(await readFile(legacyTaskFile, 'utf8')).title, '存量任务')
    assert.equal(await readFile(path.join(sourceRepo, 'local-note.txt'), 'utf8'), 'keep-untouched')
    const installedManifest = JSON.parse(
      await readFile(path.join(dataDir, 'updates', 'current', 'plugins', 'codex-tasks', '.codex-plugin', 'plugin.json'), 'utf8')
    )
    assert.equal(installedManifest.version, '1.1.0')

    // 重启后新实例未到 2 小时周期直接复用持久化状态
    clock += UPDATE_INTERVAL_MS / 2
    const nextInstance = new Updater({
      currentVersion: '1.0.7',
      repo: 'dadadedahuamao/codex-tasks',
      dataDir,
      codexHomeDir: codexHome,
      kv,
      runningCount: () => 0,
      post: () => {},
      log: () => {},
      now: () => clock,
      fetchImpl: async () => {
        throw new Error('冷却期内不应发起请求')
      }
    })
    const resumed = await nextInstance.maybeAutoCheck()
    assert.equal(resumed.phase, 'available')
    assert.equal(resumed.latest?.version, '1.1.0')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('忽略指定版本会持久化 dismissedVersion 并在重启后恢复', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'codex-tasks-dismiss-'))
  try {
    const kv = fileKV(root)
    const manifest = {
      version: '1.6.0',
      assetName: 'codex-tasks-v1.6.0.zip',
      downloadUrl: 'https://github.com/dadadedahuamao/codex-tasks/releases/download/v1.6.0/codex-tasks-v1.6.0.zip',
      sha256: 'a'.repeat(64),
      size: 1234,
      releaseUrl: 'https://github.com/dadadedahuamao/codex-tasks/releases/tag/v1.6.0',
      notes: '- 新增右下角浮卡'
    }
    const updater = new Updater({
      currentVersion: '1.5.0',
      repo: 'dadadedahuamao/codex-tasks',
      dataDir: root,
      codexHomeDir: root,
      kv,
      runningCount: () => 0,
      post: () => {},
      log: () => {},
      fetchImpl: async () => new Response(JSON.stringify(manifest), { status: 200 })
    })

    await updater.check({ force: true, silent: false })
    const dismissed = await updater.dismiss('v1.6.0')
    assert.equal(dismissed.dismissedVersion, '1.6.0')
    assert.equal(dismissed.available, true)

    const reloaded = new Updater({
      currentVersion: '1.5.0',
      repo: 'dadadedahuamao/codex-tasks',
      dataDir: root,
      codexHomeDir: root,
      kv,
      runningCount: () => 0,
      post: () => {},
      log: () => {}
    })
    const restored = await reloaded.init()
    assert.equal(restored.phase, 'available')
    assert.equal(restored.dismissedVersion, '1.6.0')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
