// 插件页面入口
import { render } from 'preact'
import { App } from './app.tsx'
import { open } from './bridge.ts'
import { VERSION } from './forms.tsx'

const root = document.getElementById('app')!
open(VERSION).then(
  (api) => render(<App api={api} />, root),
  () => render(<p class="alone">请在 Codex 的侧边栏里打开任务看板。</p>, root)
)
