import './portal.css'
import QRCode from 'qrcode'
import { invite, makeCode, startHost, validCode, type HostState } from './peer'

const emblem =
  '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 1 4 11l8 12 8-12-8-10Zm0 5 4 5-4 7-4-7 4-5Z" fill-rule="evenodd"/><path d="M0 5l3 9 6 6-5-10zm24 0-3 9-6 6 5-10z"/></svg>'
const path = (d: string) =>
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="' +
  d +
  '"/></svg>'
const server = path('M3 4h18v6H3zM3 14h18v6H3zM6 7h1m-1 10h1m9-10h2m-2 10h2')
const sword = path(
  'M3 21l5-5m-4-4 8 8M7 15l11-12 4-1-1 4-12 11M5 18l1 1M9 8 5 3 2 2l1 4 4 4m7 5 6 6m-2-9-6 6'
)
const copy = path('M9 9h12v12H9zM5 15H3V3h12v2')
const arrow = path('M2 12h15m-5-5 5 5-5 5M15 3h7v18h-7')

export function portal(play: (code?: string) => void, invalid: boolean) {
  const root = document.createElement('main')
  root.id = 'gate'
  root.className = 'portal'
  root.innerHTML = `
    <div class="gate-body"><div class="welcome">
      <header class="wordmark"><span>${emblem} 好 友 对 战</span>
        <h1>星瀑峡谷</h1><div class="flourish"><i></i>◆<i></i></div>
      </header>
      <section id="choose" class="console glass">
        <h2>组队开黑</h2>
        <p>单路峡谷　·　最多 3v3　·　支持机器人</p>
        <button id="start-server" class="gold">${server} Server · 创建主机</button>
        <p>停车后在车机上开启，好友用手机扫码加入</p>
        <div class="flourish"><i></i>已有主机<i></i></div>
        <form id="enter-host">
          <input id="host-key" aria-label="主机码" placeholder="输入 10 位主机码" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="14" required>
          <button class="night">加入 ${arrow}</button>
        </form>
        <p role="alert" id="code-error" hidden>请检查 10 位主机码，或重新扫码</p>
        <button id="practice">${sword} 单人练习</button>
      </section>
      <section id="broadcast" class="console glass" hidden>
        <div class="server-bar"><span id="host-status" aria-live="polite"></span>
          <button class="minor" id="stop-host">关闭主机</button>
        </div>
        <div id="pairing" hidden>
          <div class="scan">
            <img id="invite-qr" alt="手机扫描此二维码进入游戏大厅">
            <div class="code-area">
              <h2>扫码加入大厅</h2>
              <p>请连接同一 Wi-Fi</p>
              <div id="printed-code">主机码 <strong id="host-code"></strong></div>
              <button id="copy-invite" class="minor">${copy} <span>复制网址</span></button>
            </div>
          </div>
          <div id="invite-url"></div>
          <div id="host-stats">
            <span><b id="host-online">0</b>在线玩家</span>
            <span><b id="host-rooms">0</b>房间</span>
            <span><b id="host-playing">0</b>对局进行中</span>
          </div>
        </div>
        <p id="host-help">请保持页面在前台，关闭或刷新会结束所有对局</p>
        <button id="retry-host" class="gold" hidden>重试</button>
        <div id="confirm-stop" role="dialog" aria-modal="true" hidden>
          <div class="glass">
            <h2>关闭主机？</h2>
            <p>所有玩家将断开连接，正在进行的对局会结束。</p>
            <div class="launch">
              <button id="cancel-stop" class="gold">继续运行</button>
              <button id="end-host" class="night">确认关闭</button>
            </div>
          </div>
        </div>
      </section>
    </div></div>`
  document.body.append(root)
  const el = (id: string) => root.querySelector<HTMLElement>('#' + id)!
  const key = el('host-key') as HTMLInputElement
  el('code-error').hidden = !invalid
  key.oninput = () => {
    el('code-error').hidden = true
  }
  el('enter-host').onsubmit = (e) => {
    e.preventDefault()
    const code = key.value.replace(/[\s-]/g, '').toUpperCase()
    if (!validCode(code)) {
      el('code-error').hidden = false
      key.focus()
      return
    }
    history.pushState(null, '', invite(code))
    launch(code)
  }
  el('practice').onclick = () => launch()
  function launch(code?: string) {
    removeEventListener('pagehide', shutdown)
    document.removeEventListener('visibilitychange', keepAwake)
    root.remove()
    play(code)
  }
  let host: ReturnType<typeof startHost> | undefined
  let lock: WakeLockSentinel | undefined
  let ticker = 0
  let copyTimer = 0
  let state: HostState = 'starting'
  async function keepAwake() {
    if (!host || document.hidden || !navigator.wakeLock || (lock && !lock.released)) return
    try {
      const current = host
      const requested = await navigator.wakeLock.request('screen')
      if (host === current) lock = requested
      else await requested.release()
    } catch {
      /* Optional, unavailable in some in-car browsers. */
    }
  }
  function warn(e: BeforeUnloadEvent) {
    if (!host?.stats().online) return
    e.preventDefault()
    e.returnValue = true
  }
  function shutdown() {
    clearInterval(ticker)
    clearTimeout(copyTimer)
    removeEventListener('beforeunload', warn)
    void lock?.release().catch(() => {})
    lock = undefined
    host?.stop()
    host = undefined
  }
  function report(next: HostState, message: string) {
    state = next
    el('host-status').dataset.state = state
    el('host-status').textContent = message
    el('pairing').hidden = state !== 'open' && state !== 'reconnecting'
    el('host-help').hidden = el('pairing').hidden
    el('retry-host').hidden = state !== 'failed'
    el('stop-host').textContent = state === 'failed' ? '返回' : state === 'starting' ? '取消' : '关闭主机'
    if (state === 'failed') {
      el('confirm-stop').hidden = true
      shutdown()
    }
  }
  function start() {
    el('choose').hidden = true
    el('broadcast').hidden = false
    report('starting', '正在连接配对服务…')
    const code = makeCode()
    const url = invite(code)
    el('invite-url').textContent = url
    el('host-code').textContent = code
    el('copy-invite').querySelector('span')!.textContent = '复制网址'
    const qr = el('invite-qr') as HTMLImageElement
    qr.hidden = false
    qr.removeAttribute('src')
    QRCode.toDataURL(url, { width: 640, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#071a2a' } })
      .then((src) => {
        if (url === el('invite-url').textContent) qr.src = src
      })
      .catch(() => {
        qr.hidden = true
      })
    try {
      host = startHost(code, report)
      void keepAwake()
      addEventListener('beforeunload', warn)
      const update = () => {
        if (!host) return
        const { online, rooms, playing } = host.stats()
        for (const [k, value] of Object.entries({ online, rooms, playing })) {
          const field = el('host-' + k)
          if (field.textContent !== String(value)) field.textContent = String(value)
        }
      }
      update()
      ticker = window.setInterval(update, 500)
    } catch (e) {
      report('failed', e instanceof Error ? e.message : '无法创建主机，请更换浏览器重试')
    }
  }
  el('start-server').onclick = el('retry-host').onclick = start
  el('copy-invite').onclick = async () => {
    const label = el('copy-invite').querySelector('span')!
    try {
      await navigator.clipboard.writeText(el('invite-url').textContent!)
      label.textContent = '已复制'
    } catch {
      const range = document.createRange()
      range.selectNodeContents(el('invite-url'))
      const selection = getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
      label.textContent = '长按网址复制'
    }
    clearTimeout(copyTimer)
    copyTimer = window.setTimeout(() => {
      label.textContent = '复制网址'
    }, 2500)
  }
  function end() {
    shutdown()
    el('confirm-stop').hidden = true
    el('broadcast').hidden = true
    el('choose').hidden = false
  }
  el('stop-host').onclick = () => {
    if (host && (state === 'open' || state === 'reconnecting')) el('confirm-stop').hidden = false
    else end()
  }
  el('cancel-stop').onclick = () => {
    el('confirm-stop').hidden = true
  }
  el('end-host').onclick = end
  document.addEventListener('visibilitychange', keepAwake)
  addEventListener('pagehide', shutdown)
}
