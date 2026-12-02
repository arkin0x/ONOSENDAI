/**
 * audio-panel-probe.mjs: the hidden-audio deploy bar on a phone, with the
 * controls pad open and closed (owner, 2026-11-29: "when the controls panel
 * is open, pressing a button shifts the layout and then it resets").
 *
 * Real touches (Playwright's touchscreen, so the phone's own tap and click
 * follow), at 412 x 915. LOCAL, a throwaway key, and no network at all: every
 * request to another origin is aborted and every relay socket is answered by
 * an in-memory stand-in, so nothing is published anywhere.
 *
 *   PORT=5347 OUT=/tmp/shots node scripts/audio-panel-probe.mjs
 *
 * Prints what each tap landed on (pointerdown, pointerup and click targets)
 * and the deploy's state after it; writes screenshots into OUT.
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import fs from 'node:fs'
import path from 'node:path'

const PORT = process.env.PORT ?? '5347'
const OUT = process.env.OUT ?? '/tmp/audio-panel-probe'
const TAG = process.env.TAG ?? 'run'
const base = `http://127.0.0.1:${PORT}/`
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: Number(process.env.DPR ?? 1), isMobile: true, hasTouch: true })
let aborted = 0
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => { aborted++; return r.abort() })
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
    else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe']))
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
  })
})
const page = await ctx.newPage()
const sk = generateSecretKey()
const pk = getPublicKey(sk)
await page.addInitScript(([pk, ns]) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    localStorage.setItem('onosendai:nsec', ns)
    localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
  } catch { /* none */ }
}, [pk, nip19.nsecEncode(sk)])
const errors = []
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`))

const cdp = await ctx.newCDPSession(page)
// TEXT=1.35: the phone's text size turned up (Android's font scale), as on the
// owner's phone, where the bar's labels wrap beside the pad.
if (process.env.TEXT) {
  await page.addInitScript((k) => {
    const css = `.deploybar__title, .deploybar__deploy, .deploybar__cancel, .deploybar__local, .dstrip, .dcard__head, .dcard__value, .dcard__foot, .dcard__btn { zoom: ${k}; }`
    const add = () => { const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st) }
    if (document.head) add(); else document.addEventListener('DOMContentLoaded', add)
  }, process.env.TEXT)
}
await page.goto(base, { waitUntil: 'domcontentloaded' })
for (let i = 0; i < 120 && !(await page.evaluate(() => !!window.__store && !!window.__shards).catch(() => false)); i++) await sleep(1000)
await sleep(6000)

// Every tap's targets, in the capture phase, before anything can stop them.
await page.evaluate(() => {
  const name = (t) => {
    if (!(t instanceof Element)) return String(t)
    const b = t.closest('button')
    const el = b ?? t
    return `${el.tagName.toLowerCase()}${el.getAttribute('aria-label') ? `[${el.getAttribute('aria-label')}]` : ''}.${String(el.className).split(' ')[0]}${b ? ` "${b.textContent.trim().slice(0, 24)}"` : ''}`
  }
  window.__taps = []
  for (const type of ['pointerdown', 'pointerup', 'click']) window.addEventListener(type, (e) => window.__taps.push(`${type} -> ${name(e.target)}`), { capture: true })
})

const state = () => page.evaluate(() => {
  const s = window.__shards.getState()
  const a = s.pending?.type === 'audio' ? s.pending.audio : null
  return { pending: s.pending?.type ?? null, fade: a?.fade, fadeEnd: a?.fadeEnd, height: s.deployHeight, leaveOut: s.deployLeaveOut.length, sealMove: s.deploySealMove, roomSnap: s.deployRoomSnap, status: s.deployStatus }
})
const mod = (file, expr) => page.evaluate(async ([file, expr]) => { const m = await import(file); return eval(expr) }, [file, expr])

const audio = {
  title: 'A Long Song Title For The Bar', about: '', url: 'https://blossom.invalid/' + 'ab'.repeat(32), mime: 'audio/mpeg', hash: 'ab'.repeat(32),
  originalHash: 'cd'.repeat(32), size: 2048, keyHex: 'ef'.repeat(32), nonceHex: '01'.repeat(12), autoplay: true, loop: true, retrigger: 'once', walkOnly: false,
}

async function lineUp(padOpen) {
  await mod('/src/store/useShards.ts', 'm.useShards.getState().cancelDeploy(true)')
  await sleep(500)
  await mod('/src/store/usePad.ts', `m.usePad.getState().setOpen(${padOpen})`)
  await page.evaluate((a) => { window.__shards.getState().startDeployAudio(a) }, audio)
  await sleep(800)
  await page.evaluate(() => { window.__shards.setState({ deployHeightAuto: false }); window.__shards.getState().setDeployHeight(9) })
  await sleep(1500)
}

/** One real tap at the centre of the button labelled `label`, and what followed. */
async function tap(label) {
  const sel = label.startsWith('css:') ? label.slice(4) : `.deploybar button[aria-label="${label}"]`
  // The control's card into view first: one card is in view at a time (the deploy cards), so its pager tile is tapped.
  await page.evaluate((q) => {
    const card = document.querySelector(q)?.closest('[data-card-i]')
    if (card) document.querySelectorAll('.dcards__tile')[Number(card.dataset.cardI)]?.click()
  }, sel)
  await sleep(500)
  const box = await page.locator(sel).first().boundingBox().catch(() => null)
  if (!box) return { label, missing: true }
  await page.evaluate(() => { window.__taps = [] })
  const before = await page.evaluate(() => document.querySelector('.deploybar')?.getBoundingClientRect().top)
  // A finger, not a click: down, held a moment as a thumb is, then up, so the
  // phone's own tap gesture (and its click, hit-tested after the lift) follows.
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  await sleep(90)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await sleep(700)
  const after = await page.evaluate(() => document.querySelector('.deploybar')?.getBoundingClientRect().top)
  const box2 = await page.locator(sel).first().boundingBox({ timeout: 500 }).catch(() => null)
  return { label, at: [Math.round(box.x), Math.round(box.y)], moved: box2 ? [Math.round(box2.x - box.x), Math.round(box2.y - box.y)] : 'gone', barTop: [before, after], taps: await page.evaluate(() => window.__taps), pad: await mod('/src/store/usePad.ts', 'm.usePad.getState().open'), state: await state() }
}

/**
 * SCENARIO=room-move: a door of yours here, an audio hidden in its room, then
 * MOVE on that audio, the owner's case: the ROOM card on OUTSIDE, or IN ROOM.
 */
async function roomMove(padOpen) {
  if (!roomMove.id) {
    const id = await page.evaluate(async (a) => {
      const S = () => window.__shards.getState()
      const { forgeKey } = await import('/src/lib/chests.ts')
      const lock = forgeKey('Probe Key')
      S().cancelDeploy(true)
      S().startPlaceDoor()
      window.__shards.setState({ deployHeightAuto: false })
      S().setDeployHeight(12)
      S().placeChest()
      await S().sealPlacedChest({ name: 'North Door', lock: { pubkey: lock.itemPubkey, label: 'Probe Key' }, requires: 'the Probe Key', contents: [] })
      for (let i = 0; i < 100 && S().deployStatus === 'working'; i++) await new Promise((r) => setTimeout(r, 200))
      S().cancelDeploy(true)
      window.__shards.setState({ deployInto: null })
      S().startDeployAudio(a)
      await new Promise((r) => setTimeout(r, 500))
      await S().deploy()
      for (let i = 0; i < 100 && S().deployStatus === 'working'; i++) await new Promise((r) => setTimeout(r, 200))
      const err = S().deployError
      S().cancelDeploy(true)
      const row = S().mine.find((m) => m.type === 'audio')
      return row ? row.eventId : `none: ${err}`
    }, audio)
    roomMove.id = id
    console.log('hidden audio', id)
  }
  await mod('/src/store/useShards.ts', 'm.useShards.getState().cancelDeploy(true)')
  await sleep(500)
  await mod('/src/store/usePad.ts', `m.usePad.getState().setOpen(${padOpen})`)
  await page.evaluate((id) => window.__shards.getState().startMoveItem(id), roomMove.id)
  await sleep(1500)
}

for (const padOpen of [true, false]) {
  if (process.env.SCENARIO === 'room-move') await roomMove(padOpen)
  else await lineUp(padOpen)
  console.log(`\n=== pad ${padOpen ? 'OPEN' : 'closed'} ===`, JSON.stringify(await state()))
  await page.screenshot({ path: path.join(OUT, `${TAG}-pad-${padOpen ? 'open' : 'closed'}-0.png`) })
  const seq = (process.env.SEQ ?? 'Larger sphere,Larger sphere,Smaller fade end,Larger fade end,Smaller sphere').split(',')
  let i = 0
  for (const label of seq) {
    const r = await tap(label)
    console.log(JSON.stringify(r))
    await page.screenshot({ path: path.join(OUT, `${TAG}-pad-${padOpen ? 'open' : 'closed'}-${++i}.png`) })
    await mod('/src/store/usePad.ts', `m.usePad.getState().setOpen(${padOpen})`)
    await sleep(300)
  }
  // STATUS=1: the bar and the toast while a hide works, drawn from the store's
  // own state (nothing is hidden or sent), then back to idle.
  if (process.env.STATUS) {
    await page.evaluate(() => window.__shards.setState({ deployStatus: 'working', deployNote: 'Sealing and publishing' }))
    await sleep(800)
    await page.screenshot({ path: path.join(OUT, `${TAG}-pad-${padOpen ? 'open' : 'closed'}-working.png`) })
    console.log('working: button', await page.evaluate(() => document.querySelector('.deploybar__deploy')?.textContent), '| toast', await page.evaluate(() => document.querySelector('.hyperbar--toast')?.textContent))
    await page.evaluate(() => window.__shards.setState({ deployStatus: 'idle', deployNote: null }))
    await sleep(300)
  }
}
console.log('\naborted requests', aborted, 'errors', errors.slice(0, 5))
await browser.close()
