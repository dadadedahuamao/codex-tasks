declare const APP_LOGO: string
// 原型用的 Codex 窗口外壳：左侧边栏、标题栏和悬浮输入框。插件产物不包含它
import type { ComponentChildren } from 'preact'
import { useEffect, useRef } from 'preact/hooks'
import type { Rect } from '../ui/app.tsx'
import { Icon } from '../ui/base.tsx'

const NAV: [string, string][] = [['square-pen', '新聊天'], ['folder', '项目'], ['calendar-clock', '已安排'], ['at-sign', '插件'], ['columns-3', '任务看板'], ['blocks', '更多']]
export type Chat = 'ball' | 'bar' | 'open' | 'none'

export function Shell({ chat, setChat, onCover, children }: { chat: Chat; setChat(c: Chat): void; onCover(r: Rect[]): void; children: ComponentChildren }) {
  const app = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const ball = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const measure = () => {
      const a = app.current!.getBoundingClientRect()
      const b = (ball.current ?? box.current)?.getBoundingClientRect()
      onCover(b ? [{ x: b.x - a.x, y: b.y - a.y, width: b.width, height: b.height }] : [])
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(app.current!)
    return () => ro.disconnect()
  }, [chat])
  return (
    <div class="cw">
      <aside class="cw-side" aria-hidden="true">
        <div class="cw-brand">
          Codex <Icon n="chevron-down" s />
          <span />
          <Icon n="search" />
        </div>
        {NAV.map(([icon, name]) => (
          <div class={'cw-nav' + (name === '任务看板' ? ' on' : '')}>
            {name === '任务看板' ? <img width="16" height="16" src={APP_LOGO} alt="" /> : <Icon n={icon} />}
            {name}
          </div>
        ))}
        <p>项目</p>
        {['商城前端', '订单服务', '数据报表', '移动端'].map((n) => (
          <div class="cw-nav">
            <Icon n="folder" />
            {n}
          </div>
        ))}
      </aside>
      <section class="cw-main">
        <div class="cw-title">任务看板</div>
        <div class="cw-app" ref={app}>
          {children}
          {chat === 'ball' && (
            <button class="cw-ball" ref={ball} title="展开输入框" aria-label="展开输入框" onClick={() => setChat('bar')}>
              <Icon n="message-square" />
            </button>
          )}
          {(chat === 'bar' || chat === 'open') && (
            <div class={'cw-chat ' + chat} ref={box}>
              {chat === 'open' && (
                <>
                  <div class="h">
                    新聊天
                    <button title="收起" aria-label="收起" onClick={() => setChat('ball')}>
                      <Icon n="chevron-down" />
                    </button>
                  </div>
                  <div class="e">要做点什么？</div>
                </>
              )}
              {chat === 'bar' && (
                <button class="cw-fold" title="收起输入框" aria-label="收起输入框" onClick={() => setChat('ball')}>
                  <Icon n="chevron-down" />
                </button>
              )}
              <div class="r" onClick={() => setChat('open')}>
                <Icon n="plus" />
                <span>随心输入</span>
                <Icon n="mic" />
                <i>
                  <Icon n="arrow-up" s />
                </i>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

/** 场景切换条 */
export function Bar({ scenes, scene, dark, small }: { scenes: [string, string][]; scene: string; dark: boolean; small: boolean }) {
  const go = (p: Record<string, string | null>) => {
    const q = new URLSearchParams(location.search)
    for (const [k, v] of Object.entries(p)) v ? q.set(k, v) : q.delete(k)
    location.search = q.toString()
  }
  const i = Math.max(0, scenes.findIndex(([id]) => id === scene))
  const step = (n: number) => go({ s: scenes[(i + scenes.length + n) % scenes.length]![0] })
  return (
    <div class="pt-bar">
      <b>任务看板 for Codex</b>
      <span>原型，界面上的操作都可以点</span>
      <i />
      <button aria-label="上一个场景" onClick={() => step(-1)}>
        <Icon n="chevron-left" />
      </button>
      <select aria-label="场景" value={scenes[i]![0]} onChange={(e) => go({ s: e.currentTarget.value })}>
        {scenes.map(([id, name]) => (
          <option value={id}>{`${id} ${name}`}</option>
        ))}
      </select>
      <button aria-label="下一个场景" onClick={() => step(1)}>
        <Icon n="chevron-right" />
      </button>
      <button onClick={() => go({ theme: dark ? null : 'dark' })}>{dark ? '浅色' : '深色'}</button>
      <button onClick={() => go({ size: small ? null : 'small' })}>{small ? '宽窗口' : '窄窗口'}</button>
    </div>
  )
}
