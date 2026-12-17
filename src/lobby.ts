import './lobby.css'
import qrcode from 'qrcode'
import type { Hero } from './contract'
import type { FromClient, FromServer, Room, Summary } from './wire'
import { RemoteMatch } from './remote'
import { openGuest } from './peer'

const paths = {
  star: '<path d="M12 1 4 11l8 12 8-12-8-10Zm0 5 4 5-4 7-4-7 4-5Z" fill-rule="evenodd"/><path d="M0 5l3 9 6 6-5-10zm24 0-3 9-6 6 5-10z"/>',
  refresh: '<path d="M20 5v6h-6m6 0a8 8 0 1 0-2 7" fill="none" stroke="currentColor" stroke-width="2"/>',
  people:
    '<circle cx="9" cy="8" r="4"/><path d="M1 21v-2a8 6 0 0116 0v2m-1-9a4 4 0 1 0-1-8 7 7 0 0 1 1 8m2 2c4 0 5 2 5 7h-4a9 9 0 0 0-1-7"/>',
  add: '<path d="M11 3h2v18h-2zM3 11h18v2H3z"/>',
  edit: '<path d="M3 21l5-1 13-13-4-4L4 16ZM14 6l4 4" stroke="currentColor" stroke-width="1.8" fill="none"/>',
  back: '<path d="M11 5l-7 7 7 7M4 12h17" fill="none" stroke="currentColor" stroke-width="2"/>',
  qr: '<path d="M2 2h8v8H2zm12 0h8v8h-8zM2 14h8v8H2zm12 0h3v3h-3zm4 4h4v4h-4zm1-4h3v2h-3zm-5 5h2v3h-2z" stroke="currentColor" fill="none" stroke-width="1.6"/>',
  sword:
    '<path d="m3 21 5-5m-4-4 8 8M7 15l11-12 4-1-1 4-12 11M5 18l1 1M9 8 5 3 2 2l1 4 4 4m7 5 6 6m-2-9-6 6" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  crown: '<path d="M3 18 1 6l6 5 5-9 5 9 6-5-2 12H3zm0 2h18v2H3z"/>',
  close: '<path d="M5 5l14 14m0-14L5 19" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  door: '<path d="M13 4h7v16h-7M3 12h13M8 7l-5 5 5 5" stroke="currentColor" stroke-width="2" fill="none"/>',
  empty:
    '<path d="m34 5 19 10v12c0 12-10 21-19 26-9-5-19-14-19-26V15ZM34 10l14 8v9c0 9-7 17-14 21-7-4-14-12-14-21v-9ZM12 21H2l8 8h3m-1 5H7l9 8h3M56 21h10l-8 8h-3m1 5h5l-9 8h-3" stroke="currentColor" fill="none" stroke-width="1.6"/><path d="m34 16 6 11-6 12-6-12z"/>',
}
const icon = (name: keyof typeof paths) =>
  '<svg aria-hidden="true" viewBox="' +
  (name === 'empty' ? '0 0 68 58' : '0 0 24 24') +
  '">' +
  paths[name] +
  '</svg>'
const safe = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
const heroes: Hero[] = ['blade', 'bow', 'mage']
const heroName = (k: Hero, red: boolean) =>
  (red ? ['烬刃', '赤羽', '绯月'] : ['凌霄', '风铃', '星语'])[heroes.indexOf(k)]
function face(k: Hero, red: boolean) {
  const idx = (red ? [3, 10, 11] : [0, 1, 2])[heroes.indexOf(k)]
  return (
    '<i class="art" style="background-position:' +
    ((idx % 4) * 100) / 3 +
    '% ' +
    (Math.floor(idx / 4) * 100) / 3 +
    '%"></i>'
  )
}
type Hooks = { start: (match: RemoteMatch | null) => void; home: () => void; reset: () => void }
const read = (key: string, local = false) => {
  try {
    return (local ? localStorage : sessionStorage).getItem(key) || ''
  } catch {
    return ''
  }
}
const save = (key: string, value: string, local = false) => {
  try {
    ;(local ? localStorage : sessionStorage).setItem(key, value)
  } catch {}
}

export class Lobby {
  private root = document.createElement('main')
  private notice = document.createElement('aside')
  private alertId = 0
  private socket?: WebSocket | ReturnType<typeof openGuest>
  private handshakeTimer = 0
  private reconnectTimer = 0
  private serverCode?: string
  private sessionKey: string
  private id = ''
  private name = read('guestName', true)
  private room: Room | null = null
  private editSlot = -1
  private rooms: Summary[] = []
  private connected = false
  private online = 0
  private joinOnOpen = new URL(location.href).searchParams.get('room')
  private current?: RemoteMatch
  private modal = document.createElement('div')
  private content = document.createElement('section')
  private reconnect = document.createElement('div')
  private countdown = document.createElement('div')
  private solo = false
  private hooks: Hooks
  private base: string
  get visible() {
    // Keep game input (including keyboard shortcuts) suspended behind the connection dialog.
    return !this.root.hidden || (!!this.serverCode && !this.reconnect.hidden)
  }
  constructor(base: string, hooks: Hooks, serverCode?: string) {
    this.hooks = hooks
    this.base = base
    this.serverCode = serverCode
    this.sessionKey = serverCode ? 'starSession:' + serverCode : 'starSession'
    this.root.id = 'gate'
    this.content.className = 'gate-body'
    this.modal.id = 'gate-dialog'
    this.modal.hidden = true
    this.notice.id = 'netNotice'
    this.notice.hidden = true
    this.reconnect.id = 'reconnect'
    this.reconnect.hidden = true
    if (serverCode) {
      this.reconnect.className = 'online-wait'
      this.reconnect.addEventListener('click', (e) => {
        const action = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-do]')?.dataset.do
        if (action === 'homepage') this.homepage()
        if (action === 'retry' && !this.socket) this.connect()
      })
    }
    this.countdown.id = 'begin-count'
    this.countdown.hidden = true
    this.root.append(this.content, this.modal)
    document.body.append(this.root, this.notice, this.reconnect, this.countdown)
    document.getElementById('game')!.inert = true
    this.root.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-do]')
      if (btn && !btn.disabled) this.act(btn.dataset.do!, btn.dataset.val || '')
      else if (e.target === this.modal) this.modal.hidden = true
    })
    this.modal.addEventListener('submit', (e) => {
      e.preventDefault()
      const form = e.target as HTMLFormElement
      const value = String(new FormData(form).get('name') || '').trim()
      if (form.dataset.task === 'create') this.send({ type: 'create', name: value })
      else if (value) this.send({ type: 'name', name: value })
      this.modal.hidden = true
    })
    window.addEventListener('keydown', (e) => {
      if (this.visible && e.code === 'Escape') this.modal.hidden = true
    })
    this.render()
    this.connect()
  }
  private homepage() {
    clearTimeout(this.handshakeTimer)
    clearTimeout(this.reconnectTimer)
    const ws = this.socket
    this.socket = undefined
    ws?.close()
    // Removing only the hash would leave the current JS session alive.
    history.replaceState(null, '', location.pathname)
    location.reload()
  }
  private connectionDialog(phase: 'opening' | 'retrying' | 'failed', reason = '') {
    if (!this.serverCode || this.solo) return
    const failed = phase === 'failed'
    const title = failed ? '未能连接大厅' : phase === 'opening' ? '正在连接大厅' : '正在重新连接'
    this.modal.hidden = true
    this.notice.hidden = true
    this.countdown.hidden = true
    this.root.inert = true
    document.getElementById('game')!.inert = true
    this.reconnect.innerHTML =
      '<section class="connect-card" role="dialog" aria-modal="true" aria-labelledby="connect-title">' +
      '<span class="connect-code">' +
      icon('star') +
      ' 联机大厅 · ' +
      safe(this.serverCode) +
      '</span>' +
      '<h2 id="connect-title">' +
      (failed ? '' : '<i></i>') +
      title +
      '</h2>' +
      '<p role="status">' +
      safe(reason || '请稍候，正在与主机建立连接。') +
      '</p>' +
      '<div><button data-do="homepage">' +
      icon('back') +
      '返回首页</button>' +
      (failed ? '<button data-do="retry">' + icon('refresh') + '重新连接</button>' : '') +
      '</div></section>'
    this.reconnect.hidden = false
  }
  private connect(retry = false) {
    clearTimeout(this.reconnectTimer)
    clearTimeout(this.handshakeTimer)
    if (this.serverCode && !retry) this.connectionDialog('opening')
    this.reconnectTimer = 0
    try {
      this.socket = this.serverCode
        ? openGuest(this.serverCode)
        : new WebSocket((location.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + location.host + '/ws')
    } catch {
      this.disconnected('无法启动连接，请检查网络或更换浏览器。')
      return
    }
    const ws = this.socket
    if (this.serverCode) {
      // Include time for signaling, peer negotiation and the application handshake.
      this.handshakeTimer = window.setTimeout(() => {
        if (this.socket !== ws || this.connected) return
        this.disconnected('连接超时，请确认主机仍在线并检查网络。')
        ws.close()
      }, 25000)
    }
    ws.onopen = () => {
      if (this.socket === ws) this.send({ type: 'hello', token: read(this.sessionKey), name: this.name })
    }
    ws.onmessage = (e: { data: string }) => {
      if (this.socket !== ws) return
      let msg: FromServer
      try {
        msg = JSON.parse(e.data)
      } catch {
        return
      }
      if (msg && (this.connected || msg.type === 'hello')) this.message(msg)
    }
    ws.onclose = (e: { reason: string }) => {
      if (this.socket === ws) this.disconnected(e.reason)
    }
  }
  private disconnected(reason: string) {
    const wasOnline = this.connected
    this.socket = undefined
    this.connected = false
    clearTimeout(this.handshakeTimer)
    if (!this.solo) {
      this.hooks.reset()
      if (this.serverCode) {
        this.connectionDialog(wasOnline ? 'retrying' : 'failed', reason || '连接已断开，请确认主机仍在线。')
      } else {
        this.reconnect.textContent = '与房间服务器断开，正在重连…'
        this.reconnect.hidden = false
      }
      this.render()
    }
    // LAN keeps retrying as before. After a lost peer link, try to recover the
    // seat once, then let the player choose whether to retry or go home.
    if (!this.serverCode || wasOnline) this.reconnectTimer = window.setTimeout(() => this.connect(true), 1100)
  }
  send = (m: FromClient) => {
    if (this.socket?.readyState === 1 && (this.connected || m.type === 'hello'))
      this.socket.send(JSON.stringify(m))
    else if (m.type !== 'input' && !this.serverCode) this.toast('正在重新连接服务器')
  }
  private message(msg: FromServer) {
    switch (msg.type) {
      case 'hello': {
        clearTimeout(this.handshakeTimer)
        this.connected = true
        this.reconnect.hidden = true
        this.reconnect.replaceChildren()
        this.root.inert = false
        document.getElementById('game')!.inert = this.visible
        if (this.id && this.id !== msg.id && !this.solo) {
          this.room = null
          this.home()
          this.toast('已重新进入大厅')
        }
        this.id = msg.id
        this.name = msg.name
        save(this.sessionKey, msg.token)
        this.render()
        if (this.joinOnOpen) {
          const id = this.joinOnOpen
          this.joinOnOpen = null
          history.replaceState(null, '', location.pathname + location.hash)
          if (/^\d{6}$/.test(id)) this.send({ type: 'join', id })
        }
        break
      }
      case 'list':
        this.rooms = msg.rooms
        this.online = Number(msg.online)
        if (!this.room && this.visible) this.render()
        break
      case 'room': {
        this.room = msg.room
        if (!this.room) {
          this.home()
          return
        }
        if (this.room.phase === 'waiting' && this.current && this.current.winner === null) {
          this.home()
          this.toast('对局已结束')
        }
        if (this.visible) this.render()
        else if (this.current && this.room.phase === 'playing') {
          for (const s of this.room.seats) {
            const u = this.current.units.find((u) => u.id === s.slot + 1)
            if (u && s.bot && u.nickname) this.toast(u.nickname + ' 已离开，人机接管')
          }
        }
        break
      }
      case 'frame': {
        const me = this.room?.seats.find((s) => s.id === this.id)
        if (!me || !this.room || msg.matchId !== this.room.matchId) return
        const fresh = this.current?.matchId !== msg.matchId
        if (fresh) this.current = new RemoteMatch(this.send, me.slot)
        this.current!.apply(msg, this.room)
        if (fresh) {
          this.hide()
          this.hooks.start(this.current!)
        }
        this.countdown.hidden = !msg.countdown
        if (msg.countdown) {
          const label = String(Number(msg.countdown))
          if (this.countdown.querySelector('b')?.textContent !== label)
            this.countdown.innerHTML =
              '<small>' +
              (me.slot < 3 ? '蓝方 · 向右上推进' : '红方 · 向左下推进') +
              '</small><b>' +
              label +
              '</b>'
        }
        break
      }
      case 'error':
        this.toast(msg.message)
        break
    }
  }
  private toast(label: string) {
    this.notice.textContent = label
    this.notice.hidden = false
    clearTimeout(this.alertId)
    this.alertId = window.setTimeout(() => {
      this.notice.hidden = true
    }, 2100)
  }
  private hide() {
    this.root.hidden = true
    this.modal.hidden = true
    document.getElementById('game')!.inert = false
  }
  home() {
    this.hooks.home()
    this.solo = false
    this.root.hidden = false
    document.getElementById('game')!.inert = true
    this.editSlot = -1
    this.current = undefined
    this.countdown.hidden = true
    this.notice.hidden = true
    this.modal.hidden = true
    this.render()
    if (this.serverCode && !this.connected) {
      if (!this.socket && !this.reconnectTimer) this.connect()
      else this.connectionDialog('retrying')
    }
    if (!this.room && this.connected) this.send({ type: 'list' })
  }
  leave() {
    if (this.connected) this.send({ type: 'leave' })
    else {
      save(this.sessionKey, '')
      this.id = ''
      this.room = null
      this.home()
    }
  }
  private act(action: string, v: string) {
    const slot = Number(v)
    switch (action) {
      case 'homepage':
        this.homepage()
        break
      case 'solo':
        this.hide()
        this.solo = true
        this.reconnect.hidden = true
        this.hooks.start(null)
        break
      case 'create':
      case 'name':
      case 'share':
        this.popup(action)
        break
      case 'close':
        this.modal.hidden = true
        break
      case 'refresh':
        this.send({ type: 'list' })
        this.toast('列表已刷新')
        break
      case 'join':
        this.send({ type: 'join', id: v })
        break
      case 'leave':
        this.leave()
        break
      case 'select':
        this.editSlot = this.editSlot === slot ? -1 : slot
        this.render()
        break
      case 'hero':
        this.send({ type: 'hero', kind: v as Hero, slot: this.selection()?.slot })
        break
      case 'seat':
      case 'addBot':
      case 'removeBot':
        this.editSlot = -1
        this.send({ type: action, slot })
        break
      case 'fill':
      case 'start':
        this.editSlot = -1
        this.send({ type: action })
        break
      case 'copy': {
        const input = this.modal.querySelector('input')!
        input.select()
        input.setSelectionRange(0, input.value.length)
        if (navigator.clipboard)
          navigator.clipboard
            .writeText(input.value)
            .then(() => this.toast('邀请链接已复制'))
            .catch(() => this.toast('长按链接即可复制'))
        else this.toast(document.execCommand('copy') ? '邀请链接已复制' : '长按链接即可复制')
      }
    }
  }
  private popup(type: 'name' | 'create' | 'share') {
    const create = type === 'create',
      share = type === 'share',
      id = this.room?.id
    const invite = new URL(this.base, location.href)
    if (id) invite.searchParams.set('room', id)
    else invite.searchParams.delete('room')
    const url = invite.href
    this.modal.hidden = false
    this.modal.innerHTML =
      '<div class="pop glass" role="dialog" aria-modal="true">' +
      '<button class="close-g" data-do="close" aria-label="关闭">' +
      icon('close') +
      '</button>' +
      '<h2>' +
      (share ? (id ? '邀请好友' : '手机扫码加入') : create ? '创建房间' : '修改昵称') +
      '</h2>' +
      (share
        ? '<img alt="扫码加入' +
          (id ? '房间' : '大厅') +
          '"><p>' +
          (this.serverCode
            ? '扫码或打开链接，主机在线时即可加入<br>主机码 <strong>' + safe(this.serverCode) + '</strong>'
            : '连接同一 Wi-Fi，用手机浏览器扫码') +
          '</p>' +
          '<div class="copy-url"><input aria-label="邀请链接" readonly value="' +
          safe(url) +
          '"><button class="minor" data-do="copy">复制</button></div>'
        : '<form data-task="' +
          type +
          '"><label>' +
          (create ? '房间名称' : '玩家昵称') +
          '<input name="name" autocomplete="off" maxlength="' +
          (create ? 18 : 10) +
          '" value="' +
          (create ? '' : safe(this.name)) +
          '" placeholder="' +
          (create ? safe(this.name) + '的房间' : '请输入昵称') +
          '" ' +
          (create ? '' : 'required') +
          '></label>' +
          '<p>' +
          (create ? '房间将显示在大厅，最多 6 人。开房后可以添加机器人。' : '其他玩家将看到这个名字。') +
          '</p>' +
          '<button class="gold" type="submit">' +
          (create ? '确认创建' : '保存昵称') +
          '</button></form>') +
      '</div>'
    if (share) {
      const img = this.modal.querySelector('img')!
      if (this.serverCode) {
        qrcode
          .toDataURL(url, { margin: 4, scale: 8, color: { dark: '#081B2A', light: '#FFFFFF' } })
          .then((source) => {
            img.src = source
          })
          .catch(() => {
            img.hidden = true
            if (img.isConnected)
              this.modal.querySelector('p')!.textContent = '二维码生成失败，请复制下方邀请链接。'
          })
      } else {
        img.src = '/invite.png' + (id ? '?room=' + encodeURIComponent(id) : '')
      }
    } else {
      const el = this.modal.querySelector('input')!
      el.focus()
      el.select()
    }
  }
  private selection() {
    const r = this.room
    const slot = r?.seats.find((s) => s.slot === this.editSlot)
    if (r?.host === this.id && slot?.bot) return slot
    return r?.seats.find((s) => s.id === this.id)
  }
  private render() {
    if (!this.visible) return
    const old = this.content.querySelector('.rooms-scroll')?.scrollTop || 0
    this.content.innerHTML = this.room ? this.waiting(this.room) : this.list()
    const scroll = this.content.querySelector('.rooms-scroll')
    if (scroll) scroll.scrollTop = old
  }
  private list() {
    const rooms = this.rooms
      .map((r) => {
        const playing = r.phase === 'playing',
          n = Number(r.bots) + Number(r.players),
          full = n >= 6
        return (
          '<div class="roomline"><div class="roommark">' +
          icon('sword') +
          '</div><div class="roomdesc"><b>' +
          safe(r.name) +
          '</b><small>#' +
          safe(r.id) +
          '　' +
          safe(r.hostName) +
          '</small></div>' +
          '<div class="population"><span>' +
          icon('people') +
          n +
          ' / 6</span><small>' +
          (r.bots ? Number(r.bots) + ' 个机器人' : '全真人') +
          '</small></div>' +
          '<button data-do="join" data-val="' +
          safe(r.id) +
          '" class="minor" ' +
          (playing || full ? 'disabled' : '') +
          '>' +
          (playing ? '对战中' : full ? '已满' : '加入') +
          '</button></div>'
        )
      })
      .join('')
    return (
      '<div class="hall">' +
      '<div class="hero-side"><header class="wordmark"><span>' +
      icon('star') +
      (this.serverCode ? ' 联机大厅 · ' + safe(this.serverCode) : ' 局 域 网 对 战') +
      '</span><h1>星瀑峡谷</h1><div class="flourish"><i></i>◆<i></i></div></header>' +
      '<div class="launch"><button class="gold" data-do="create" ' +
      (this.connected ? '' : 'disabled') +
      '>' +
      icon('add') +
      '创建房间</button>' +
      '<button class="night" data-do="solo">' +
      icon('sword') +
      '单人练习</button></div></div>' +
      '<div class="room-side glass"><div class="g-top"><span class="presence ' +
      (this.connected ? 'live' : '') +
      '"><i></i>' +
      (this.connected ? this.online + ' 人在线' : '连接中…') +
      '</span>' +
      '<button class="nickname" data-do="name" title="修改昵称">' +
      safe(this.name || '旅人') +
      icon('edit') +
      '</button></div>' +
      '<div class="g-title"><h2>房间列表 <small>' +
      this.rooms.length +
      '</small></h2><button data-do="refresh" aria-label="刷新房间列表">' +
      icon('refresh') +
      '刷新</button></div>' +
      '<div class="rooms-scroll">' +
      (rooms ||
        '<div class="blank">' +
          icon('empty') +
          '<b>' +
          (this.connected ? '暂无房间' : '正在连接大厅') +
          '</b><p>' +
          (this.connected ? '创建房间，邀请好友或添加机器人' : '请稍候') +
          '</p></div>') +
      '</div>' +
      '<div class="g-foot">' +
      (this.serverCode && this.connected
        ? '<button data-do="homepage">' + icon('back') + '返回首页</button>'
        : '<span>单路峡谷　·　最多 3v3</span>') +
      '<button data-do="share">' +
      icon('qr') +
      (this.serverCode ? '分享大厅' : '扫码加入') +
      '</button></div></div></div>'
    )
  }
  private waiting(r: Room) {
    const host = r.host === this.id,
      selected = this.selection()!,
      me = r.seats.find((s) => s.id === this.id)!
    if (!me || !selected) return this.list()
    const colors = (team: number) => (team ? 'crimson-squad' : 'azure-squad')
    const team = (side: number) => {
      let slots = ''
      for (let i = side * 3; i < side * 3 + 3; i++) {
        const s = r.seats.find((a) => a.slot === i)
        if (!s) {
          slots +=
            '<div class="seat vacant"><button data-do="seat" data-val="' +
            i +
            '">' +
            icon('add') +
            '坐这里</button>' +
            (host ? '<button data-do="addBot" data-val="' + i + '">添加机器人</button>' : '') +
            '</div>'
          continue
        }
        const selectable = s === me || (host && s.bot)
        slots +=
          '<div class="seat filled ' +
          (selected === s ? 'editing' : '') +
          '">' +
          '<button class="seat-user" data-do="select" data-val="' +
          i +
          '" ' +
          (selectable ? '' : 'disabled') +
          '>' +
          face(s.kind, !!side) +
          '<div><b>' +
          safe(s.name) +
          (s === me ? ' <em>我</em>' : '') +
          '</b><small>' +
          heroName(s.kind, !!side) +
          (s.bot ? ' · 机器人' : '') +
          '</small></div></button>' +
          (!s.online
            ? '<small>重连中</small>'
            : s.id === r.host
              ? '<span class="crown">' + icon('crown') + '房主</span>'
              : s.bot && host
                ? '<button class="unbot" data-do="removeBot" data-val="' +
                  i +
                  '" aria-label="移除机器人">' +
                  icon('close') +
                  '</button>'
                : '') +
          '</div>'
      }
      return (
        '<div class="squad ' +
        colors(side) +
        '"><h3>' +
        (side ? '红方' : '蓝方') +
        '<span>' +
        Number(side ? r.red : r.blue) +
        ' / 3</span></h3>' +
        slots +
        '</div>'
      )
    }
    const picker = heroes
      .map(
        (k, i) =>
          '<button data-do="hero" data-val="' +
          k +
          '" class="' +
          (selected.kind === k ? 'locked' : '') +
          '" aria-pressed="' +
          (selected.kind === k) +
          '">' +
          face(k, selected.slot >= 3) +
          '<span><b>' +
          heroName(k, selected.slot >= 3) +
          '</b><small>' +
          ['剑士', '射手', '法师'][i] +
          '</small></span></button>'
      )
      .join('')
    return (
      '<div class="ready glass"><div class="ready-top"><button class="go-back" data-do="leave">' +
      icon('back') +
      '离开房间</button><h2>' +
      safe(r.name) +
      ' <small>#' +
      safe(r.id) +
      '</small></h2><button class="invite" data-do="share">' +
      icon('qr') +
      '邀请好友</button></div>' +
      '<div class="lineup">' +
      team(0) +
      '<i>VS</i>' +
      team(1) +
      '</div>' +
      '<div class="picker"><span>' +
      (selected.bot ? safe(selected.name) + ' 选将' : '选择英雄') +
      '</span>' +
      picker +
      '</div>' +
      '<div class="ready-footer">' +
      (host
        ? '<button class="night" data-do="fill" ' +
          (r.seats.length === 6 ? 'disabled' : '') +
          '>补满机器人</button><button class="gold" data-do="start">' +
          icon('sword') +
          '开始对战</button>'
        : '<p>等待房主开始对战</p>') +
      '</div></div>'
    )
  }
}
