// 本地预览插件：用一个小网页代替 Codex 客户端，加载构建产物并转发工具调用
// 用法：npm run dev。数据存放在 .demo，不影响正在使用的看板
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.PORT) || 4317
const p = spawn(process.execPath, ['./dist/server.mjs'], { cwd: path.join(root, 'plugins/codex-tasks'), env: { CODEX_TASKS_HOME: path.join(root, '.demo'), ...process.env }, stdio: ['pipe', 'pipe', 'inherit'] })
const waits = new Map()
let buf = ''
let id = 0
p.stdout.setEncoding('utf8').on('data', (d) => {
  const l = (buf += d).split('\n')
  buf = l.pop()
  for (const x of l) {
    const m = JSON.parse(x)
    waits.get(m.id)?.(m)
    waits.delete(m.id)
  }
})
const rpc = (method, params) => new Promise((ok) => {
  waits.set(++id, ok)
  p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
})
const { contents } = await rpc('resources/list').then((r) => rpc('resources/read', { uri: r.result.resources[0].uri })).then((r) => r.result)

const host = `<!doctype html><meta charset="utf-8"><title>任务看板预览</title>
<style>html,body{margin:0;height:100%;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}#ball{position:fixed;right:14px;bottom:14px;width:36px;height:36px;border-radius:50%;border:0;background:#fff;box-shadow:0 0 0 1px #0002,0 6px 18px -4px #0004}.dark #ball{background:#333}</style>
<iframe sandbox="allow-scripts allow-forms allow-downloads" src="/board"></iframe><button id="ball" aria-label="输入框"></button>
<script>
const f=document.querySelector('iframe'),dark=new URLSearchParams(location.search).has('dark'),links=window.links=[]
document.documentElement.classList.toggle('dark',dark)
const post=(o)=>f.contentWindow.postMessage({jsonrpc:'2.0',...o},'*')
const rects=()=>{const r=ball.getBoundingClientRect();return [{x:r.x,y:r.y,width:r.width,height:r.height}]}
addEventListener('message',async(e)=>{
  const m=e.data
  if(e.source!==f.contentWindow||m.id===undefined||!m.method)return
  if(m.method==='ui/initialize')return post({id:m.id,result:{protocolVersion:'2026-01-26',hostInfo:{name:'preview',version:'1'},hostCapabilities:{experimental:{'openai/files':{}}},hostContext:{theme:dark?'dark':'light','openai/occludingRects':rects()}}})
  if(m.method==='tools/call'){const r=await(await fetch('/call',{method:'POST',body:JSON.stringify(m.params)})).json();return post({id:m.id,result:r.result,error:r.error})}
  links.push(m.params)
  post({id:m.id,result:{}})
})
addEventListener('resize',()=>post({method:'ui/notifications/host-context-changed',params:{'openai/occludingRects':rects()}}))
</script>`
createServer(async (q, s) => {
  // 只接受本页面发来的请求，避免其他网站操作看板
  if (q.headers.host !== `127.0.0.1:${port}`) return s.writeHead(403).end()
  if (q.method === 'POST' && q.url === '/call') {
    if (q.headers.origin !== `http://127.0.0.1:${port}`) return s.writeHead(403).end()
    let body = ''
    for await (const d of q) body += d
    const r = await rpc('tools/call', JSON.parse(body))
    return s.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(r))
  }
  const html = { '/': host, '/board': contents[0].text }[q.url.split('?')[0]]
  s.writeHead(html ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }).end(html ?? '')
}).listen(port, '127.0.0.1', () => console.log(`打开 http://127.0.0.1:${port}，加 ?dark 查看深色`))
p.on('exit', () => process.exit(0))
