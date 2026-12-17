// Opt-in integration test. Requires Chrome and internet access to the PeerJS signaling service.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { chromium } from 'playwright-core'
import jsQR from 'jsqr'

const html = await readFile(new URL('../dist/index.html', import.meta.url))
const server = createServer((req, res) => {
  if (req.url !== '/') return res.writeHead(404).end()
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html)
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = `http://127.0.0.1:${server.address().port}/`
const errors = []
let browser

async function open(address, { host = false } = {}) {
  // browser.newPage creates an isolated context for each player, including separate session storage.
  const page = await browser.newPage({ viewport: { width: 900, height: 506 }, hasTouch: true })
  page.setDefaultTimeout(30_000)
  page.on('pageerror', (err) => errors.push(err.message))
  if (host) {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        return type.includes('webgl') ? null : original.call(this, type, ...args)
      }
    })
  }
  await page.goto(address)
  await page.waitForSelector(host ? '#start-server' : '.presence.live')
  if (address === base) assert.equal(page.url(), base)
  await noCodeUI(page)
  return page
}

async function noCodeUI(page) {
  assert.equal(await page.locator('#host-key, #host-code, #printed-code').count(), 0)
  assert.doesNotMatch(await page.innerText('body'), /主机码|#s=/)
}

async function decodeInvite(host) {
  const pixels = await host.locator('#invite-qr[src]').evaluate(async (img) => {
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 320
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, 320, 320)
    return Array.from(ctx.getImageData(0, 0, 320, 320).data)
  })
  const qr = jsQR(Uint8ClampedArray.from(pixels), 320, 320)
  assert.ok(qr, 'Expected a readable host QR code')
  const link = new URL(qr.data)
  assert.match(link.hash, /^#s=[A-Za-z0-9_-]+$/)
  link.hash = ''
  assert.equal(link.href, base)
  assert.equal(await host.locator('#invite-url').textContent(), base)
  await noCodeUI(host)
  return qr.data
}

try {
  browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-background-timer-throttling',
    ],
  })
  const host = await open(base, { host: true })
  const counters = (playing, online = 2) =>
    host.waitForFunction(
      ([games, guests]) =>
        document.querySelector('#host-online').textContent === String(guests) &&
        document.querySelector('#host-rooms').textContent === '1' &&
        document.querySelector('#host-playing').textContent === String(games),
      [playing, online]
    )
  await host.waitForSelector('#discovery[data-state="waiting"]')
  assert.equal(await host.locator('.presence.live').count(), 0)
  await host.click('#start-server')
  await host.waitForSelector('#host-status:is([data-state="open"],[data-state="failed"])')
  assert.equal(
    await host.getAttribute('#host-status', 'data-state'),
    'open',
    await host.innerText('#host-status')
  )
  const invitation = await decodeInvite(host)
  const blue = await open(base)
  const red = await open(base)
  await blue.click('[data-do="create"]')
  await blue.fill('form input', '双端联机测试')
  await blue.press('form input', 'Enter')
  await blue.waitForSelector('.ready')
  const listing = red.locator('.roomline').filter({ hasText: '双端联机测试' })
  await listing.locator('[data-do="join"]').click()
  await red.click('[data-do="hero"][data-val="mage"]')
  await blue.waitForSelector('.crimson-squad .seat-user:has-text("绯月")')

  // The QR contains a private direct invitation. Going home must pause discovery.
  const scanner = await open(invitation)
  await scanner.locator('.roomline').filter({ hasText: '双端联机测试' }).waitFor()
  await counters(0, 3)
  await scanner.click('[data-do="homepage"]')
  await scanner.waitForSelector('#start-server')
  assert.equal(scanner.url(), base + '#home')
  await counters(0)

  await blue.click('[data-do="fill"]')
  await blue.waitForSelector('.unbot')
  assert.equal(await blue.locator('.unbot').count(), 4)
  await counters(0)
  await blue.click('[data-do="start"]')
  await counters(1)
  for (const page of [blue, red]) {
    await page.waitForSelector('#faction')
    await page.waitForFunction(() => document.querySelector('#clock').textContent !== '00:00')
  }
  assert.match(await blue.innerText('#faction'), /蓝方/)
  const before = await red.innerText('#clock')
  await red.reload()
  await red.waitForSelector('#faction')
  assert.equal(red.url(), base)
  assert.match(await red.innerText('#faction'), /红方.*绯月/)
  await red.waitForFunction((last) => document.querySelector('#clock').textContent > last, before)
  await counters(1)
  assert.deepEqual(errors, [])
  assert.ok(await scanner.isVisible('#start-server'), 'Returning home must not rejoin the host')
  console.log('PASS: WebGL-free host, auto-discovery, direct QR, 3v3, host stats and clean URL reconnect')
} finally {
  await browser?.close()
  await new Promise((resolve) => server.close(resolve))
}
