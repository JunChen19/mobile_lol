import './portal.css'
import QRCode from 'qrcode'
import { invite, makeCode, startHost, type HostState } from './peer'
import { advertise, localSupport, search } from './discovery'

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
const wifi = path('M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0M8.5 16a5.5 5.5 0 0 1 7 0M12 20h.1')

const apk =
  '<a class="apk" href="./starvale-server.apk?v=1.1.0" download="starvale-server.apk">' +
  path('M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5') +
  '下载安卓主机 APK</a>'

export function portal(play: (code?: string) => void, paused: boolean) {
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
        <p>停车后在车机上开启，手机连接同一 Wi-Fi</p>
        ${apk}
        <div class="flourish"><i></i>自动加入大厅<i></i></div>
        <div id="discovery" role="status">${wifi}<span></span></div>
        <button id="find-again" class="minor">重新查找</button>
        <button id="practice">${sword} 单人练习</button>
      </section>
      <section id="broadcast" class="console glass" hidden>
        <div class="server-bar"><span id="host-status" aria-live="polite"></span>
          <button class="minor" id="stop-host">关闭主机</button>
        </div>
        <div id="pairing" hidden>
          <div class="scan">
            <img id="invite-qr" alt="手机扫描此二维码进入游戏大厅">
            <div class="scan-info">
              <h2>手机加入大厅</h2>
              <p id="auto-help">同一 Wi-Fi 下打开网址<br>也可以直接扫码加入</p>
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
        ${apk}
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
  let pending: AbortController | undefined
  let nextSearch = 0
  let attempts = 0
  let stopAd: (() => void) | undefined
  let available: boolean | undefined
  function cancelSearch() {
    clearTimeout(nextSearch)
    pending?.abort()
    pending = undefined
  }
  function status(mode: string, text: string) {
    el('discovery').dataset.state = mode
    el('discovery').querySelector('span')!.textContent = text
    el('find-again').hidden = mode === 'searching'
  }
  async function find() {
    cancelSearch()
    if (!localSupport()) {
      status('waiting', '无法自动查找，请用系统浏览器扫码')
      return
    }
    const request = (pending = new AbortController())
    status('searching', '正在查找同一 Wi-Fi 下的主机…')
    const result = await search(request.signal)
    if (request.signal.aborted) return
    if (result) {
      if (location.hash) history.replaceState(null, '', location.pathname + location.search)
      return launch(result)
    }
    status('waiting', '暂未找到主机，将自动重试。也可直接扫码')
    nextSearch = window.setTimeout(
      () => {
        if (!document.hidden) void find()
      },
      Math.min(30000, 3800 * ++attempts)
    )
  }
  function resume() {
    if (pending && !document.hidden && el('discovery').dataset.state === 'waiting') void find()
  }
  document.addEventListener('visibilitychange', resume)
  el('find-again').onclick = () => {
    attempts = 0
    void find()
  }
  if (paused) status('paused', '已退出大厅，点击下方按钮重新加入')
  else void find()
  el('practice').onclick = () => launch()
  function launch(code?: string) {
    cancelSearch()
    document.removeEventListener('visibilitychange', resume)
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
    cancelSearch()
    stopAd?.()
    stopAd = undefined
    available = undefined
    clearInterval(ticker)
    clearTimeout(copyTimer)
    removeEventListener('beforeunload', warn)
    void lock?.release().catch(() => {})
    lock = undefined
    host?.stop()
    host = undefined
  }
  function updateDiscovery() {
    if (state !== 'open') return
    el('host-status').textContent =
      available === true
        ? '主机在线 · 自动加入已开启'
        : available === false
          ? '主机在线 · 请扫码加入'
          : '主机在线 · 正在开启自动加入'
    el('auto-help').innerHTML =
      available === false
        ? '自动发现暂不可用<br>请直接扫码加入'
        : '同一 Wi-Fi 下打开网址<br>也可以直接扫码加入'
  }
  function report(next: HostState, message: string) {
    state = next
    el('host-status').dataset.state = state
    el('host-status').textContent = message
    el('pairing').hidden = state !== 'open' && state !== 'reconnecting'
    el('host-help').hidden = el('pairing').hidden
    el('retry-host').hidden = state !== 'failed'
    el('stop-host').textContent = state === 'failed' ? '返回' : state === 'starting' ? '取消' : '关闭主机'
    if (state === 'open') updateDiscovery()
    if (state === 'failed') {
      el('confirm-stop').hidden = true
      shutdown()
    }
  }
  function start() {
    cancelSearch()
    el('choose').hidden = true
    el('broadcast').hidden = false
    report('starting', '正在连接配对服务…')
    const code = makeCode()
    const url = invite(code)
    el('invite-url').textContent = location.origin + location.pathname
    el('copy-invite').querySelector('span')!.textContent = '复制网址'
    const qr = el('invite-qr') as HTMLImageElement
    qr.dataset.invite = url
    qr.hidden = false
    qr.removeAttribute('src')
    QRCode.toDataURL(url, { width: 640, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#071a2a' } })
      .then((src) => {
        if (qr.dataset.invite === url) qr.src = src
      })
      .catch(() => {
        qr.hidden = true
      })
    try {
      host = startHost(code, (next, message) => {
        if (next === 'open' && !stopAd) {
          stopAd = advertise(code, (ready) => {
            available = ready
            updateDiscovery()
          })
        }
        report(next, message)
      })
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
    attempts = 0
    void find()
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
