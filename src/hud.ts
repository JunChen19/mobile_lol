import { SKILLS, ITEMS, skillsFor } from './sim'
import type { Key, Match, Effect, Unit, Kind } from './contract'
import { nameOf, indexOf, hero } from './world'

export const $ = (id: string) => document.getElementById(id)!
export const keys: Key[] = ['q', 'w', 'e', 'r']
export const touch = matchMedia('(pointer:coarse)').matches
const hotkey = (k: string) => (k === 'w' ? 'Shift' : k.toUpperCase())
const items = [12, 13, 14, 15, 24, 25]
const kit = (kind: Kind) =>
  kind === 'bow' ? [16, 17, 18, 19, 26] : kind === 'mage' ? [20, 21, 22, 23, 27] : [4, 5, 6, 7, 8]
const art = (index: number) => {
  const extra = index >= 16,
    k = extra ? index - 16 : index
  return (
    '<i class="art ' +
    (extra ? 'extra' : '') +
    '" style="background-position:' +
    ((k % 4) * 100) / 3 +
    '% ' +
    (Math.floor(k / 4) * 100) / (extra ? 2 : 3) +
    '%"></i>'
  )
}
export function clock(n: number) {
  return [Math.floor(n / 60), Math.floor(n % 60)].map((v) => String(v).padStart(2, '0')).join(':')
}
const text = (id: string, value: string | number) => {
  const el = $(id)
  if (el.textContent !== String(value)) el.textContent = String(value)
}
export type Modal = 'pause' | 'shop' | 'board' | 'result' | 'restart' | 'pick'
const guide = (p: Unit) => {
  const how = touch
    ? '拖动左侧摇杆移动，按住普攻追击。点按技能自动瞄准，拖动技能选择方向。'
    : '用 WASD 或方向键移动，按住空格追击。点击地面移动，点击敌人锁定攻击。按 Q / Shift / E / R 或数字 1–4 自动瞄准，拖动技能图标可定向施放。'
  return (
    '<h1>星瀑峡谷</h1><p>单人 3v3　·　跟随蓝方小兵依次击破两座防御塔，摧毁敌方星核获胜。</p>' +
    '<div class="grid">' +
    keys
      .map((k, i) => {
        const s = skillsFor(p.kind)[k]
        return (
          '<div class="entry">' +
          art(kit(p.kind)[i]) +
          '<span><strong>' +
          (touch ? '' : hotkey(k) + '　') +
          s.name +
          '</strong><small>' +
          s.desc +
          '</small><small>' +
          s.mana +
          ' 法力　·　冷却 ' +
          s.cd +
          ' 秒</small></span></div>'
        )
      })
      .join('') +
    '</div><p class="guide">' +
    how +
    '<br>点击金币购买装备，按住小地图查看远处。' +
    (touch ? '点击蓝色光环' : '按 B') +
    '回城补给，移动或受击会打断回城。</p>'
  )
}
function rows(game: Match) {
  return (
    '<div class="row head"><span>英雄</span><span>等级</span><span>击杀 / 死亡 / 助攻</span><span>补兵</span><span>经济</span></div>' +
    game.units
      .filter((u) => hero(u.kind))
      .map(
        (u) =>
          '<div class="row ' +
          (u === game.player ? 'me' : u.team ? 'enemy' : '') +
          '"><span>' +
          art(indexOf(u)) +
          nameOf(u) +
          (u === game.player ? ' · 你' : '') +
          '</span><span>' +
          u.level +
          '</span><span>' +
          stats(u) +
          '</span><span>' +
          u.cs +
          '</span><span>' +
          income(u) +
          '</span></div>'
      )
      .join('')
  )
}
const stats = (p: Unit) => [p.kills, p.deaths, p.assists].join(' / ')
const income = (u: Unit) => u.gold + u.items.reduce((v, i) => v + ITEMS[i].cost, 0)
const btn = (a: string, label: string, primary = false) =>
  '<button data-action="' + a + '" class="' + (primary ? 'primary' : '') + '">' + label + '</button>'
export class HUD {
  modal: Modal | null = null
  newsUntil = 0
  until = 0
  constructor() {
    const icons = [...keys, 'attack', 'b'].map((k, i) => {
      const label = i === 4 ? '普攻' : i === 5 ? '回城' : SKILLS[k as Key].name
      return (
        '<button class="skill" id="' +
        k +
        '" title="' +
        label +
        '" aria-label="' +
        label +
        '">' +
        art(4 + i) +
        '<span class="timer"></span><small>' +
        (k === 'attack' ? (touch ? '普攻' : 'SPACE') : hotkey(k)) +
        '</small></button>'
      )
    })
    $('skills').innerHTML = icons.join('')
    $('hint').innerHTML = touch
      ? '<b>左手摇杆</b> 移动　·　<b>按住普攻</b> 追击　·　<b>拖动技能</b> 瞄准'
      : '<b>WASD</b> 移动　·　<b>空格</b> 普攻　·　<b>Q / Shift / E / R</b> 技能'
  }
  select(p: Unit) {
    $('head').querySelector('.art')!.outerHTML = art(indexOf(p))
    const ability = kit(p.kind)
    for (const [i, k] of [...keys, 'attack'].entries()) {
      $(k).querySelector('.art')!.outerHTML = art(ability[i])
      const label = k === 'attack' ? '普攻' : skillsFor(p.kind)[k as Key].name
      $(k).setAttribute('aria-label', label)
      $(k).title = label
    }
  }
  show(kind: Modal | null, m: Match) {
    this.modal = kind
    $('shade').hidden = !kind
    if (!kind) return
    let body = '',
      footer = ''
    if (kind === 'pick') {
      const roles = { blade: '剑士', bow: '射手', mage: '法师' }
      const trait = { blade: '近战突进 · 护盾扛伤', bow: '远程速射 · 翻滚回血', mage: '范围爆发 · 闪现控场' }
      body =
        '<h1>选择英雄</h1><p>选择你要操控的英雄，另外两位将作为队友出战。</p><div class="roster">' +
        m.units
          .filter((u) => u.team === 0 && hero(u.kind))
          .sort((a, b) => indexOf(a) - indexOf(b))
          .map((u) => {
            if (!hero(u.kind)) return ''
            return (
              '<button class="choose ' +
              (u === m.player ? 'chosen' : '') +
              '" data-hero="' +
              u.kind +
              '">' +
              art(indexOf(u)) +
              '<span><strong>' +
              nameOf(u) +
              '</strong>　' +
              roles[u.kind] +
              '</span><small>' +
              trait[u.kind] +
              '</small><div>' +
              kit(u.kind).slice(0, 4).map(art).join('') +
              '</div></button>'
            )
          })
          .join('') +
        '</div>'
      footer = btn('pause', '查看当前技能') + btn('close', '返回战场', true)
    } else if (kind === 'pause') {
      body = guide(m.player)
      footer =
        (m.time ? btn('restart', '重新开局') : btn('pick', '切换英雄')) +
        btn('board', '对局战绩') +
        btn('close', m.time ? '继续战斗' : '返回战场', true)
    } else if (kind === 'board' || kind === 'result') {
      body =
        kind === 'result'
          ? m.winner === 0
            ? '<h1 class="victory">胜 利</h1>'
            : '<h1 class="loss">战 败</h1>'
          : '<h1>对局战绩</h1>'
      body +=
        '<p>蓝方　<strong>' +
        m.score[0] +
        '　∶　' +
        m.score[1] +
        '</strong>　红方　 · 　' +
        clock(m.time) +
        '</p>' +
        rows(m)
      footer = kind === 'result' ? btn('new', '再来一局', true) : btn('close', '返回战场', true)
    } else if (kind === 'shop') {
      const p = m.player
      body =
        '<h1>装备商店</h1><p>持有 <strong>' +
        p.gold +
        ' 金币</strong>　·　购买后立即装备　·　每件限购一次</p><div class="grid">' +
        ITEMS.map((a, i) => {
          const owned = p.items.includes(i),
            can = !owned && p.gold >= a.cost
          return (
            '<button data-buy="' +
            i +
            '" class="entry ' +
            (owned ? 'owned' : can ? 'can' : '') +
            '" ' +
            (can ? '' : 'disabled') +
            '>' +
            art(items[i]) +
            '<span><strong>' +
            a.name +
            '</strong><small>' +
            a.desc +
            '</small><em>' +
            (owned ? '✓ 已装备' : a.cost + ' 金币' + (can ? '　购买' : '')) +
            '</em></span></button>'
          )
        }).join('') +
        '</div>'
      footer = btn('close', '返回战场', true)
    } else {
      body = '<h1>重新开局</h1><p>本局进度将清除，确定重新开局吗？</p>'
      footer = btn('pause', '取消') + btn('new', '确认重新开局', true)
    }
    $('panel').innerHTML =
      (kind === 'result' ? '' : '<button class="close" aria-label="关闭" data-action="close">×</button>') +
      body +
      '<footer>' +
      footer +
      '</footer>'
    $('panel').scrollTop = 0
  }
  notice(msg: string) {
    this.until = performance.now() + 1260
    text('notice', msg)
  }
  event(e: Effect, game: Match) {
    if ((e.kind !== 'kill' && e.kind !== 'destroy') || !e.dst) return
    const ours = e.src.team === 0
    this.newsUntil = game.time + 2.35
    $('feed').style.color = ours ? '#aaf4ff' : '#ffbcbc'
    $('feed').innerHTML =
      e.kind === 'kill'
        ? art(indexOf(e.src)) + nameOf(e.src) + '　击败　' + nameOf(e.dst) + art(indexOf(e.dst))
        : (ours ? '我方' : '敌方') + '摧毁了' + (ours ? '敌方' : '我方') + nameOf(e.dst)
  }
  update(m: Match) {
    const p = m.player,
      dead = p.hp <= 0
    $('hint').style.opacity = m.time ? '0' : '1'
    if ($('pickTag').hidden !== Boolean(m.time)) {
      $('pickTag').hidden = Boolean(m.time)
      $('head').title = m.time ? '英雄与技能 (H)' : '选择英雄'
      $('head').setAttribute('aria-label', $('head').title)
    }
    if (performance.now() > this.until) text('notice', '')
    if (m.time > this.newsUntil) text('feed', '')
    text('clock', clock(m.time))
    text('team0', m.score[0])
    text('team1', m.score[1])
    text('stat', stats(p))
    text('bt', m.units.filter((v) => v.kind === 'tower' && !v.team && v.hp > 0).length)
    text('rt', m.units.filter((v) => v.kind === 'tower' && v.team && v.hp > 0).length)
    text('lvl', p.level)
    text('gold', p.gold)
    $('shopMark').hidden = !ITEMS.some((a, i) => p.gold >= a.cost && !p.items.includes(i))
    text('hpText', Math.ceil(p.hp) + ' / ' + p.maxHp)
    text('manaText', Math.floor(p.mana) + ' / ' + p.maxMana)
    $('hp').style.transform = 'scaleX(' + p.hp / p.maxHp + ')'
    $('mana').style.transform = 'scaleX(' + p.mana / p.maxMana + ')'
    $('xp').style.transform = 'scaleX(' + p.xp / p.nextXp + ')'
    $('dead').hidden = !dead
    if (dead && $('dead').firstElementChild?.textContent !== String(Math.ceil(p.respawn)))
      $('dead').innerHTML = '<b>' + Math.ceil(p.respawn) + '</b> 秒后复活'
    $('returning').hidden = !p.recall
    if (p.recall)
      ($('returning').firstElementChild as HTMLElement).style.transform = 'scaleX(' + p.recall / 3 + ')'
    for (const k of keys) {
      const s = skillsFor(p.kind)[k],
        cd = p.cd[k],
        timer = $(k).querySelector<HTMLElement>('.timer')!
      const blocked = dead || p.mana < s.mana || cd > 0
      $(k).classList.toggle('blocked', blocked)
      timer.style.background = cd
        ? 'conic-gradient(#020e20bf ' +
          (360 * cd) / (s.cd * (p.items.includes(4) ? 0.85 : 1)) +
          'deg,transparent 0)'
        : ''
      const value = cd ? (cd > 1 ? String(Math.ceil(cd)) : cd.toFixed(1)) : ''
      if (timer.textContent !== value) timer.textContent = value
    }
  }
}
