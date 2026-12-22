/**
 * voidsiren-shots.mjs: the Voidsiren in your hand in GO (terrain/voidsiren/), at 390x844, 320x568, 844x390, 667x375, 820x1180 and 1440x900: held, raised to
 * be played, a tine lit, the hotbar; and what must hold beside the pictures, each printed as ok or FAIL.
 *
 * On a fixed throwaway key in LOCAL mode. Every other host is refused and every socket answered here: nothing is sent.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/voidsiren-shots.mjs [http://localhost:5391/] [out dir]
 * SEAT=1 for a ship and the Voidsiren on one bar instead, at 390x844 and 1366x600: held, raised, the ship's slot pressed
 * while it is raised, the seat, out again, and the page read again.
 * ONLY=390x844|320x568|844x390|667x375|820x1180|1440x900 for one screen; MEASURE=1 takes frame times instead, at 390x844 and four times slowed: a
 * block and the Voidsiren held, raised and played, with its own voice and with the first (?voice=1), the view turning all
 * the while so everything held is drawn every frame.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const BASE = (process.argv[2] ?? 'http://localhost:5391/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/voidsiren-shots'
mkdirSync(OUT, { recursive: true })
const SK = Uint8Array.from(Buffer.from('7f3c1d0b9a8e6f5d4c3b2a1908f7e6d5c4b3a29180f7e6d5c4b3a29180f7e6d5', 'hex'))
const PK = getPublicKey(SK), NS = nip19.nsecEncode(SK)
// `brief`: only how it lies and how it is played and walked with there. `side`: a phone on its side, and a tablet: the stick stays at the foot.
const SIZES = [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '320x568', w: 320, h: 568, touch: true, brief: true }, { name: '844x390', w: 844, h: 390, touch: true, brief: true, side: true }, { name: '667x375', w: 667, h: 375, touch: true, brief: true, side: true }, { name: '820x1180', w: 820, h: 1180, touch: true, brief: true, side: true }, { name: '1440x900', w: 1440, h: 900, touch: false }].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
let failed = 0
const check = (size, what, ok, more = '') => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${size} ${what}${more ? ` (${more})` : ''}`) }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })

/** GO on a page of its own; `query` is the address's. */
async function open(size, query, sharp = 2) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: sharp } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  const sent = []
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent.push(m[1]); ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) } }) })
  const page = await ctx.newPage(), fetched = [], errors = []
  page.on('request', (r) => { if (/voidsiren/i.test(r.url()) && !/voidsiren\.png|voidsiren\/item\.ts|useVoidsiren\.ts|VoidsirenHand\.tsx|voidVoiceKeeper\.ts|voidsiren=1/.test(r.url())) fetched.push(r.url().replace(/^https?:\/\/[^/]+/, '')) })
  page.on('pageerror', (e) => { errors.push(e.message); console.log(`${size.name} page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /held|WebGL|shader|R3F|three|voidsiren/i.test(m.text())) { errors.push(m.text()); console.log(`${size.name} console: ${m.text().slice(0, 1500)}`) } })
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [PK, NS])
  // First of all listeners: while `__catch` is on, a press is only noted (what it landed on), and goes no further.
  await page.addInitScript(() => {
    window.__catch = false; window.__hit = null
    for (const kind of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend']) window.addEventListener(kind, (e) => { if (!window.__catch) return; if (kind === 'pointerdown') window.__hit = e.target; e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault() }, { capture: true, passive: false })
  })
  // What the Voidsiren sends out is listened to as well (its own node alone, never the game's other sounds).
  await page.addInitScript(() => {
    const was = AudioNode.prototype.connect
    AudioNode.prototype.connect = function (to, ...a) {
      if (to instanceof AudioDestinationNode && /voidsiren/i.test(new Error().stack ?? '')) { const an = this.context.createAnalyser(); an.fftSize = 1024; was.call(this, an); window.__ear = an }
      return was.call(this, to, ...a)
    }
    const peak = () => { const an = window.__ear; if (!an) return 0; const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); let m = 0; for (const v of d) m = Math.max(m, Math.abs(v)); return m }
    window.__peak = peak
    /** For `ms`: the loudest it was, and when it was last heard, ms from now. */
    window.__listen = (ms) => new Promise((done) => { const t0 = performance.now(); let top = 0, last = 0; const look = setInterval(() => { const p = peak(), t = performance.now() - t0; top = Math.max(top, p); if (p > 0.0005) last = t; if (t >= ms) { clearInterval(look); done({ top: +top.toFixed(3), last: Math.round(last), at: t0 }) } }, 8) })
  })
  await page.goto(BASE + query, { timeout: 120_000 })
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    if (!t.getState().active) await t.getState().enter()
  })
  await page.waitForTimeout(6000)
  if (!size.touch && await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await page.getByRole('button', { name: 'Hide panels' }).click({ timeout: 1500, force: true }).catch(() => {})
  return { ctx, page, fetched, errors, sent }
}
const bar = (page) => page.evaluate(async () => { const i = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory; return { hotbar: i.hotbar, slot: i.slot } })
/** `f` asked in the page again and again until it says yes; false when it has not within `ms`. (waitForFunction takes a promise itself for a yes.) */
async function until(page, f, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await page.waitForTimeout(200)) if (await page.evaluate(f)) return true
  return false
}
const allMade = async () => (await import('/src/lib/voidsiren/voidVoice.ts')).voidVoiceState().tines === 19
const raised = async () => { const v = await import('/src/store/useVoidsiren.ts'); v.raiseVoidsiren(true); return v.voidsirenPlaying() }
const choose = (page, n) => page.evaluate(async (k) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(k) }, n)
const playing = (page) => page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).voidsirenPlaying())
const pose = (page) => page.evaluate(async () => (await import('/src/lib/cameraPose.ts')).cameraPose.toArray())
const still = (page) => page.evaluate(() => { for (const a of document.getAnimations()) if (a.effect?.getTiming().iterations === Infinity) { a.pause(); a.currentTime = 0 } })
/** The bottom row's buttons, MENU to GO, tapped for real with `tap` at the middle, by the corners (which are cut) and at the edges' middles: what took a tap that was not its own. */
async function rowTaps(page, tap) {
  const row = await page.evaluate(() => {
    const band = document.querySelector('.terraindock').getBoundingClientRect(), m = 9
    window.__row = [...document.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(), y = r.top + r.height / 2; return r.width > 0 && y > band.top && y < band.bottom && getComputedStyle(b).visibility !== 'hidden' })
    return window.__row.map((b) => { const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return { name: b.getAttribute('aria-label') || b.textContent, at: [[x, y], [r.left + m, r.top + m], [r.right - m, r.top + m], [r.left + m, r.bottom - m], [r.right - m, r.bottom - m], [x, r.top + 2], [x, r.bottom - 2]] } })
  })
  const bad = []
  await page.evaluate(() => { window.__catch = true })
  for (const [i, b] of row.entries()) for (const [x, y] of b.at) {
    await page.evaluate(() => { window.__hit = null })
    await tap(x, y)
    const hit = await page.evaluate((k) => { const b = window.__row[k], e = window.__hit; return !!e && (b === e || b.contains(e)) ? '' : `${e?.tagName ?? 'nothing'} ${e?.getAttribute?.('class') ?? ''}` }, i)
    if (hit) bad.push(`${b.name} at ${Math.round(x)},${Math.round(y)}: ${hit}`)
  }
  await page.evaluate(() => { window.__catch = false })
  return { names: row.map((b) => b.name), bad }
}
/** Everything this device keeps, as text. */
const kept = (page) => page.evaluate(async () => {
  let all = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage })
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null) })
    if (!db) continue
    for (const s of db.objectStoreNames) all += `${name}/${s}` + await new Promise((ok) => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(JSON.stringify(r.result.slice(0, 400), (k, v) => (ArrayBuffer.isView(v) ? v.length : v))); r.onerror = () => ok('') })
    db.close()
  }
  return all
})

for (const size of process.env.SEAT ? [{ name: '390x844', w: 390, h: 844, touch: true }, { name: '1366x600', w: 1366, h: 600 }].filter((s) => !process.env.ONLY || s.name === process.env.ONLY) : []) {
  const { ctx, page, errors, sent } = await open(size, '?voidsiren=1&ship=1')
  const shot = async (name) => { await still(page); await page.waitForTimeout(400); await page.screenshot({ path: `${OUT}/seat-${size.name}-${name}.png`, timeout: 180_000 }) }
  // The Sailfin's slot and the Voidsiren's, as the bar has them, and the seat.
  const SHIP = 1101, b = await bar(page), at = b.hotbar.indexOf(1010), berth = b.hotbar.indexOf(SHIP)
  check(size.name, 'a ship and the Voidsiren each have a slot', at >= 0 && berth >= 0 && b.hotbar.filter((x) => x === 1010).length === 1 && b.hotbar.filter((x) => x === SHIP).length === 1, JSON.stringify(b.hotbar))
  if (at < 0 || berth < 0) { await ctx.close(); continue }
  const state = () => page.evaluate(async () => {
    const seen = (s) => [...document.querySelectorAll(s)].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' })
    return { seat: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null, up: (await import('/src/store/useVoidsiren.ts')).voidsirenPlaying(), tines: seen('.voidsiren__fan'), instrument: seen('.terrain-held--voidsiren'), play: seen('.terrain-act--play'), cockpit: seen('.ship-cockpit') }
  })
  // A real press on slot `i`; a caught mouse is let go first, as Esc does.
  const slot = async (i) => {
    await page.evaluate(() => document.exitPointerLock?.()); await page.waitForTimeout(300)
    const r = await page.locator('.terrain-hotbar .terrain-slot').nth(i).boundingBox(), x = r.x + r.width / 2, y = r.y + r.height / 2
    if (size.touch) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y)
    await page.waitForTimeout(2500)
  }
  const press = async () => { if (size.touch) await page.locator('.terrain-act--play').tap({ timeout: 10_000 }); else await page.keyboard.press('e'); await page.waitForTimeout(1500) }
  await until(page, allMade, 120_000)
  await slot(at)
  await page.waitForFunction(() => document.querySelector('.terrain-held--voidsiren canvas'), null, { timeout: 90_000 })
  await page.waitForTimeout(5000)
  const held = await state()
  check(size.name, 'in hand it is drawn, PLAY is there and nobody is seated', held.instrument && held.play && !held.seat && !held.cockpit, JSON.stringify(held))
  await shot('1-in-hand')
  await press()
  check(size.name, 'raised', (await state()).up)
  await shot('2-raised')
  await slot(berth)
  await page.waitForTimeout(3000)
  const seat = await state()
  check(size.name, 'the ship\'s slot pressed while it is raised: seated, the Voidsiren down and out of sight', seat.seat === 'sailfin' && seat.cockpit && !seat.up && !seat.tines && !seat.instrument && !seat.play, JSON.stringify(seat))
  if (!size.touch) { await page.keyboard.press('e'); await page.waitForTimeout(600); const s = await state(); check(size.name, 'E in the seat raises nothing', s.seat === 'sailfin' && !s.up && !s.instrument, JSON.stringify(s)) }
  await shot('3-seated')
  await slot(berth)
  const out = await state()
  check(size.name, 'pressed again: out of the ship, the Voidsiren still down', !out.seat && !out.up && !out.instrument, JSON.stringify(out))
  await slot(berth)
  check(size.name, 'seated once more', (await state()).seat === 'sailfin')
  await slot(at)
  const back = await state()
  check(size.name, 'its own slot pressed from the seat: out, and it is in hand, down', !back.seat && back.instrument && back.play && !back.up, JSON.stringify(back))
  await press()
  check(size.name, 'and it can be raised', (await state()).up)
  await shot('4-raised-again')
  const all = await kept(page)
  check(size.name, 'nothing kept names it', !/\b1010\b/.test(all.replace(/"[0-9a-f]{64,}"/g, '')) && !/voidsiren/i.test(all))
  const now = (await bar(page)).hotbar
  await page.reload({ timeout: 120_000 }); await page.waitForTimeout(9000)
  await page.evaluate(async () => { await (await import('/src/store/padMode.ts')).enterTerrainMode(); const t = (await import('/src/store/useTerrain.ts')).useTerrain; if (!t.getState().active) await t.getState().enter() })
  await until(page, async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hotbar.includes(1010), 30_000)
  const again = (await bar(page)).hotbar
  check(size.name, 'the page read again: the same bar', JSON.stringify(again) === JSON.stringify(now), JSON.stringify(again))
  check(size.name, 'nothing sent names it', !/voidsiren|\b1010\b/i.test(JSON.stringify(sent.map((e) => [e.kind, e.tags, e.content]))), `${sent.length} tried`)
  check(size.name, 'no errors', errors.length === 0)
  await ctx.close()
}

for (const size of process.env.MEASURE || process.env.SEAT ? [] : SIZES) {
  const { ctx, page, fetched, errors, sent } = await open(size, '?voidsiren=1')
  const shot = async (name, clip) => { await still(page); await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}/${size.name}-${name}.png`, timeout: 180_000, ...(clip ? { clip } : {}) }) }
  const b = await bar(page), at = b.hotbar.indexOf(1010)
  check(size.name, 'the link puts one on the bar', at >= 0 && b.hotbar.filter((x) => x === 1010).length === 1, JSON.stringify(b.hotbar))
  const early = fetched.filter((u) => !/voidVoice\.ts/.test(u))
  if (b.slot !== at) check(size.name, 'nothing of it but its voice is fetched before it is held', early.length === 0, early.join(' '))
  const voice = () => page.evaluate(async () => (await import('/src/lib/voidsiren/voidVoice.ts')).voidVoiceState())
  const whole = async () => { await until(page, allMade, 120_000); return voice() }
  const made = await whole()
  check(size.name, 'on the bar, all its notes are made ready before it is held', made.tines === 19, `${made.tines} notes, ${(made.bytes / 1e6).toFixed(1)} MB`)
  await choose(page, at)
  await page.waitForFunction(() => document.querySelector('.terrain-held--voidsiren canvas'), null, { timeout: 90_000 })
  await page.waitForTimeout(5000)
  await shot('held')
  if (size.touch) {
    // It is placed by marks of its own (voidsiren.css): they are where the thumbs' controls really stand.
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect(), stick = r('.voidsiren__mark--stick'), ring = r('.walkstick-home .walkstick__plate'), col = r('.voidsiren__mark--column'), smash = r('.terrain-tools__slot--smash'), play = r('.terrain-act--play'), jump = r('.touchpad__key--jump')
      return { ring: Math.max(...['left', 'top', 'right', 'bottom'].map((k) => Math.abs(stick[k] - ring[k]))), left: Math.min(smash.left, play.left, jump.left) - col.left, top: Math.min(smash.top, jump.top) - col.top }
    })
    check(size.name, 'it keeps clear of the controls where they are', m.ring < 2.5 && Math.abs(m.left) < 1.5 && m.top > -1.5 && m.top < 8, JSON.stringify(m))
  }
  const bx = await page.locator('.terrain-hotbar').boundingBox()
  await shot('hotbar', { x: Math.max(0, bx.x - 10), y: bx.y - 60, width: Math.min(size.w, bx.width + 20), height: bx.height + 70 })
  // Raised, as a hand would.
  if (size.touch) await page.locator('.terrain-act--play').tap({ timeout: 10_000 }); else await page.keyboard.press('e')
  await page.waitForTimeout(1500)
  check(size.name, size.touch ? 'PLAY raises it' : 'E raises it', await playing(page))
  await shot('playing')
  // One tine touched where it is drawn, and the picture taken while it rings.
  const spot = await page.evaluate(() => { const r = document.querySelector('.voidsiren__fan').getBoundingClientRect(), k = [...document.querySelectorAll('.voidsiren__key')].map((e) => [r.left + parseFloat(e.style.left), r.top + parseFloat(e.style.top)]); return k })
  const press = (x, y) => (size.touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  await page.evaluate(() => { window.__heard = 0; const p = OscillatorNode.prototype, was = p.start; p.start = function (...a) { window.__heard++; return was.apply(this, a) } })
  // The clock the drawing reads stops 90 ms after the touch: a slow picture still shows the tine ringing.
  await page.evaluate(() => { const real = performance.now.bind(performance); let at = 0; window.__run = () => { performance.now = real }; addEventListener('pointerdown', () => { const t = real(); performance.now = () => { const n = real(); at = Math.min(n, t + 90); return at } }, { capture: true, once: true }) })
  await press(spot[14][0], spot[14][1] - 22)
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/${size.name}-lit.png`, timeout: 180_000 })
  await page.evaluate(() => window.__run())
  check(size.name, 'a touch on a tine sounds', (await page.evaluate(() => window.__heard)) >= 1)
  if (size.touch) {
    // One thumb on the stick, the other on a tine.
    const cdp = await ctx.newCDPSession(page), send = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([id, x, y]) => ({ id, x, y })) })
    const r = await page.locator('.walkstick-home').boundingBox(), sx = r.x + r.width / 2, sy = r.y + r.height / 2, first = spot[0]
    // Raised, the stick stands over the instrument: clear of its yoke (the box's top edge is where that may begin), the ✕ and the chips.
    const clear = await page.evaluate(() => {
      const q = (s) => [...document.querySelectorAll(s)].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0), ring = q('.walkstick-home .walkstick__plate')[0]
      const foot = parseFloat(getComputedStyle(document.querySelector('.voidsiren__mark--raised')).bottom), yoke = innerHeight - foot - Math.min((340 * innerWidth) / 390, innerHeight / 2 - 12 - foot)
      const hits = [...document.querySelectorAll('button, .chainstatus')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && getComputedStyle(e).visibility !== 'hidden' && r.left < ring.right && r.right > ring.left && r.top < ring.bottom && r.bottom > ring.top }).map((e) => e.className)
      return { over: Math.round(yoke - ring.bottom), wide: Math.round(ring.width), hits }
    })
    if (size.side) check(size.name, 'the stick stays where it was, left of every tine and clear of everything', Math.min(...spot.map((p) => p[0])) > sx + 60 && clear.wide >= 90 && clear.hits.length === 0, JSON.stringify(clear))
    else check(size.name, 'the stick stands over the yoke, clear of everything, its size kept', clear.over >= 4 && clear.over < 24 && clear.wide >= 90 && clear.hits.length === 0, JSON.stringify(clear))
    const top = await page.evaluate(() => { const e = document.querySelector('.voidsiren__close'), r = e.getBoundingClientRect(), at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), map = document.querySelector('.compassdock'), m = map?.getBoundingClientRect(); return { close: at === e, tines: [...document.querySelectorAll('.voidsiren__key')].filter((k) => { const b = k.parentElement.getBoundingClientRect(), x = b.left + parseFloat(k.style.left), y = b.top + parseFloat(k.style.top) - 6; return document.elementFromPoint(x, y)?.tagName !== 'polygon' || (m && getComputedStyle(map).visibility !== 'hidden' && x > m.left && y < m.bottom) }).length } })
    const order = await page.evaluate(() => { const z = (s) => { let top = 0; for (let e = document.querySelector(s); e && !e.matches('.app'); e = e.parentElement) { const v = parseInt(getComputedStyle(e).zIndex); if (!Number.isNaN(v)) top = v } return top }; return [z('.walkstick-home .walkstick__plate'), z('.terrain-held--voidsiren')] })
    if (size.side) check(size.name, 'the resting stick is over the instrument, seen whole', order[0] > order[1], order.join(' over '))
    check(size.name, 'nothing stands over the ✕ or a tine', top.close && top.tines === 0, JSON.stringify(top))
    await send('touchStart', [[1, sx, sy]]); await send('touchMove', [[1, sx, sy - 44]]); await page.waitForTimeout(400)
    const live = await page.evaluate(() => { const r = document.querySelector('.walkstick__base').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })
    check(size.name, 'the live ring is where the thumb landed', Math.hypot(live[0] - sx, live[1] - sy) < 6, `${live.map(Math.round)} for ${Math.round(sx)},${Math.round(sy)}`)
    const n = await page.evaluate(() => window.__heard)
    await send('touchStart', [[1, sx, sy - 44], [2, first[0], first[1] - 12]]); await page.waitForTimeout(400)
    const both = await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk.getState(); return { stick: document.querySelector('.walkstick__base').classList.contains('is-on'), walks: w.open !== null || w.behind > 0 } })
    check(size.name, 'the stick walks while the other thumb plays', both.stick && both.walks && (await page.evaluate(() => window.__heard)) > n && await playing(page), JSON.stringify(both))
    // Walking, STOP is there: a second finger on each button of the row, and on the longest tines' very points.
    const tap = async (x, y) => { await send('touchStart', [[1, sx, sy - 44], [5, x, y]]); await send('touchEnd', [[5, x, y]]); await page.waitForTimeout(40) }
    await send('touchEnd', [[2, first[0], first[1] - 12]])
    check(size.name, 'STOP is there as you walk', await until(page, () => !!document.querySelector('.terraindock__btn--stop'), 20_000))
    const taps = await rowTaps(page, tap)
    check(size.name, 'every button of the bottom row takes its own taps, whole', taps.names.length >= 6 && taps.names.some((s) => /stop/i.test(s)) && taps.bad.length === 0, `${taps.names.join(', ')}${taps.bad.length ? `; not: ${taps.bad.join('; ')}` : ''}`)
    const low = [...spot].sort((a, b) => b[1] - a[1]).slice(0, 2), quietBefore = await page.evaluate(() => window.__heard)
    for (const [x, y] of low) { await tap(x, y - 1); await page.waitForTimeout(150) }
    check(size.name, 'a tine sounds at its lowest point', (await page.evaluate(() => window.__heard)) >= quietBefore + 2)
    await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk, was = w.getState().stopPressed; window.__stopped = 0; w.setState({ stopPressed: () => { window.__stopped++; was() } }) })
    const stop = await page.locator('.terraindock__btn--stop').boundingBox({ timeout: 10_000 }).catch(() => null)
    if (stop) await tap(stop.x + stop.width / 2, stop.y + 3)
    check(size.name, 'STOP stops the walk while it is raised', !!stop && (await page.evaluate(() => window.__stopped)) === 1 && await playing(page))
    await send('touchStart', [[1, sx, sy - 44], [2, first[0], first[1] - 12]])
    await shot('walking')
    await send('touchEnd', []); await page.waitForTimeout(400)
    check(size.name, 'and let go, it stops', !(await page.evaluate(() => document.querySelector('.walkstick__base').classList.contains('is-on'))))
  }
  // Looking round over it, and walking.
  const from = await pose(page), wx = size.w / 2, wy = size.h * 0.3
  if (size.touch) {
    const cdp = await ctx.newCDPSession(page), send = (type, x) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === null ? [] : [{ id: 3, x, y: wy }] })
    await send('touchStart', wx)
    for (let i = 1; i <= 6; i++) { await send('touchMove', wx + i * 15); await page.waitForTimeout(40) }
    await send('touchEnd', null)
  } else { await page.mouse.move(wx, wy); await page.mouse.down(); await page.mouse.move(wx + 90, wy, { steps: 6 }); await page.mouse.up() }
  await page.waitForTimeout(700)
  const to = await pose(page)
  check(size.name, 'a drag on the scene looks round while raised', from.some((v, i) => Math.abs(v - to[i]) > 0.01))
  check(size.name, 'and it stays raised', await playing(page))
  const eye = () => page.evaluate(async () => { const e = await import('/src/lib/walkEye.ts'); return [e.walkEye.x + e.walkFrac.x, e.walkEye.y + e.walkFrac.y, e.walkEye.z + e.walkFrac.z] })
  if (!size.touch) {
    // Read as it goes: a finished step can bring the eye's numbers back to where they began.
    const a = await eye(); let far = 0
    await page.keyboard.down('w')
    for (let i = 0; i < 12; i++) { await page.waitForTimeout(150); const b = await eye(); far = Math.max(far, Math.hypot(...a.map((v, k) => v - b[k]))) }
    await page.keyboard.up('w')
    await page.keyboard.down('w')
    check(size.name, 'STOP is there as you walk', await until(page, () => !!document.querySelector('.terraindock__btn--stop'), 20_000))
    const taps = await rowTaps(page, (x, y) => page.mouse.click(x, y))
    await page.keyboard.up('w')
    check(size.name, 'every button of the bottom row takes its own clicks, whole', taps.names.length >= 6 && taps.names.some((s) => /stop/i.test(s)) && taps.bad.length === 0, `${taps.names.join(', ')}${taps.bad.length ? `; not: ${taps.bad.join('; ')}` : ''}`)
    const low = [...spot].sort((a, b) => b[1] - a[1]).slice(0, 2), quietBefore = await page.evaluate(() => window.__heard)
    for (const [x, y] of low) { await press(x, y - 1); await page.waitForTimeout(150) }
    check(size.name, 'a tine sounds at its lowest point', (await page.evaluate(() => window.__heard)) >= quietBefore + 2)
    check(size.name, 'W walks while raised', far > 0.05 && await playing(page), `the eye moved ${far.toFixed(2)}`)
    const n = await page.evaluate(() => window.__heard)
    await page.keyboard.press('Digit3'); await page.waitForTimeout(400)
    check(size.name, 'a note key sounds and leaves the slot', (await page.evaluate(() => window.__heard)) > n && (await bar(page)).slot === at)
  }
  await shot('turned')
  if (size.touch) await page.locator('.voidsiren__close').tap(); else await page.keyboard.press('Escape')
  await page.waitForTimeout(700)
  check(size.name, size.touch ? 'the ✕ lowers it' : 'Esc lowers it', !(await playing(page)))
  await shot('lowered')
  if (size.brief) {
    // GO opens VIEW from its corner nearest the tines, with the instrument raised.
    check(size.name, 'raised again', await until(page, raised, 20_000)); await page.waitForTimeout(800)
    const go = await page.locator('.terraindock__btn--go').boundingBox()
    await page.touchscreen.tap(go.x + go.width - 9, go.y + 9)
    check(size.name, 'GO opens VIEW while it is raised', await until(page, async () => (await import('/src/store/followView.ts')).useFollowView.getState().on, 20_000) && !(await playing(page)))
  }
  if (size.brief) { check(size.name, 'nothing sent names it', !/voidsiren|\b1010\b/i.test(JSON.stringify(sent.map((e) => [e.kind, e.tags, e.content]))), `${sent.length} tried`); check(size.name, 'no errors', errors.length === 0); await ctx.close(); continue }
  await page.evaluate(async () => (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(true))
  await page.waitForTimeout(500)
  await choose(page, (at + 1) % b.hotbar.length)
  await page.waitForTimeout(1500)
  check(size.name, 'another slot lowers and quiets it', !(await playing(page)) && !(await page.evaluate(async () => (await import('/src/lib/voidsiren/voice.ts')).voiceOpen())))
  // How soon it is quiet, listened to at its own way out. First with nothing done: a note rings on for over a second.
  const press14 = async () => { await press(spot[14][0], spot[14][1] - 22); return page.evaluate(() => window.__listen(120)) }
  // Asked again until it is up: as every tool, it rests till the camera is home from VIEW (store/followView.ts toolsRest).
  const up = async () => { await choose(page, at); await page.waitForTimeout(1200); await until(page, raised, 60_000); await page.waitForSelector('.voidsiren__fan polygon', { state: 'attached', timeout: 20_000 }); await page.waitForTimeout(600); await page.waitForFunction(() => !document.pointerLockElement, null, { timeout: 20_000 }) }
  await up()
  const sounds = await page.evaluate(() => window.__heard), spotIs = await page.evaluate(([x, y]) => `${document.elementFromPoint(x, y)?.tagName}, sound ${window.__ear?.context.state}`, [spot[14][0], spot[14][1] - 22])
  const on = await press14(), ringing = await page.evaluate(() => window.__listen(1000))
  check(size.name, 'left alone, a note rings on', on.top > 0.02 && ringing.last > 700, `loudest ${on.top}, heard to ${ringing.last} ms; ${await page.evaluate(() => window.__heard) - sounds} sounds begun, on ${spotIs}`)
  await page.waitForTimeout(13000)
  // All in the page, so nothing waits on this script: a tine touched, and `after` ms on, still sounding, `how` is done.
  // 300: the note itself. 4500: the note is over and only its long echo is left.
  const quiet = async (what, how, after = 300) => {
    await page.evaluate(async () => {
      const [pad, t, v, voice] = await Promise.all([import('/src/store/padMode.ts'), import('/src/store/useTerrain.ts'), import('/src/store/useVoidsiren.ts'), import('/src/lib/voidsiren/voice.ts')])
      // What is so the moment GO is left: a player past the tour is brought straight back to it (store/mainOrView.ts).
      window.__leave = () => { pad.leaveTerrain(); window.__left = { inGo: t.useTerrain.getState().active, sounding: voice.voiceOpen() } }
      window.__state = () => ({ raised: v.voidsirenPlaying(), sounding: voice.voiceOpen(), tines: !!document.querySelector('.voidsiren__play') })
    })
    await page.evaluate(([x, y, kind, after]) => {
      const el = document.querySelector('.voidsiren__fan polygon')
      for (const t of ['pointerdown', 'pointerup']) el.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 78, clientX: x, clientY: y }))
      const heard = []
      const look = setInterval(() => heard.push([performance.now(), window.__peak()]), 8)
      window.__quiet = null
      setTimeout(() => {
        const at = performance.now()
        if (kind === 'hide') window.__hide(true)
        else if (kind === 'view') document.querySelector('.terraindock__btn--go').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 79 }))
        else if (kind === 'key') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', code: 'KeyV', bubbles: true, cancelable: true }))
        else window.__leave()
        setTimeout(() => { clearInterval(look); const loud = heard.filter(([, p]) => p > 0.0005); window.__quiet = { before: Math.max(0, ...heard.filter(([t]) => t <= at && t > at - 120).map(([, p]) => p)), last: Math.round((loud.at(-1)?.[0] ?? 0) - at) } }, 2500)
      }, after)
    }, [spot[14][0], spot[14][1] - 22, how, after])
    await page.waitForFunction(() => window.__quiet, null, { timeout: 60_000 })
    const r = await page.evaluate(() => window.__quiet)
    check(size.name, what, r.before > (after > 1000 ? 0.002 : 0.01) && r.last > -100 && r.last < 250, `at ${r.before.toFixed(3)} as it was done, last heard ${r.last} ms after`)
  }
  await page.evaluate(() => { window.__hide = (v) => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'hidden' : 'visible') }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')) } })
  await quiet('the tab hidden: every note stops', 'hide')
  await page.evaluate(() => window.__hide(false))
  await page.waitForTimeout(500)
  await quiet('the tab hidden with only the long echo left: it stops', 'hide', 4500)
  const under = await page.evaluate(async () => { const v = await import('/src/lib/voidsiren/voice.ts'); v.pluckTine(3); return { ...(await window.__listen(500)), open: v.voiceOpen() } })
  check(size.name, 'and none starts while it is hidden', under.top < 0.0005 && !under.open, `${under.top}`)
  await page.evaluate(() => window.__hide(false))
  await page.waitForTimeout(300)
  await page.waitForTimeout(500)
  check(size.name, 'nor when the tab is back', (await page.evaluate(() => window.__listen(600))).top < 0.0005)
  await up()
  const down = async () => !(await playing(page)) && await page.locator('.voidsiren__play').count() === 0
  // Out of GO by its own button, into VIEW, and back; then out of it altogether, as Esc and EXIT go.
  await quiet('GO left for VIEW by its button: every note stops', size.touch ? 'view' : 'key')
  await page.waitForTimeout(1200)
  check(size.name, 'in VIEW it is down', await page.evaluate(async () => { const f = (await import('/src/store/followView.ts')).useFollowView.getState(); return f.on || f.away }) && await down())
  if (size.touch) await page.locator('.terraindock__btn--viewing').tap(); else await page.keyboard.press('v')
  await page.waitForTimeout(1500)
  check(size.name, 'back in GO it is still down, and silent', await down() && (await page.evaluate(() => window.__listen(400))).top < 0.0005)
  await up()
  await quiet('GO left for VIEW with only the long echo left: it stops', size.touch ? 'view' : 'key', 4500)
  await page.waitForTimeout(1200)
  if (size.touch) await page.locator('.terraindock__btn--viewing').tap(); else await page.keyboard.press('v')
  await page.waitForTimeout(1500)
  await up()
  await quiet('GO left altogether with only the long echo left: it stops', 'leave', 4500)
  await page.waitForTimeout(1500)
  await up()
  await quiet('GO left altogether: every note stops', 'leave')
  const left = await page.evaluate(() => window.__left)
  check(size.name, 'the moment GO is left it is out of GO and its voice is closed', !Object.values(left).some(Boolean), JSON.stringify(left))
  await page.waitForTimeout(1500)
  const later = await page.evaluate(() => window.__state())
  check(size.name, 'back in GO by itself, it is lowered and silent', !Object.values(later).some(Boolean) && (await page.evaluate(() => window.__listen(400))).top < 0.0005, JSON.stringify(later))
  // A way out that stays out: GO left with the workshop open, which nothing brings you back from until it is closed.
  await up()
  await press14()
  await page.evaluate(async () => { (await import('/src/store/useWorkshop.ts')).useWorkshop.getState().openWorkshop(); window.__leave() })
  await page.waitForTimeout(1500)
  const out = await page.evaluate(async () => ({ inGo: (await import('/src/store/useTerrain.ts')).useTerrain.getState().active, ...window.__state(), drawn: !!document.querySelector('.terrain-held--voidsiren') }))
  check(size.name, 'out of GO it is put away', !Object.values(out).some(Boolean) && (await page.evaluate(() => window.__listen(400))).top < 0.0005, JSON.stringify(out))
  const all = await kept(page)
  check(size.name, 'nothing of it is kept on the device', !/\b1010\b/.test(all.replace(/"[0-9a-f]{64,}"/g, '')) && !/voidsiren/i.test(all), /voidsiren/i.test(all) ? 'its name is there' : (all.match(/.{60}\b1010\b.{40}/) ?? [''])[0])
  check(size.name, 'nothing sent names it', !/voidsiren|\b1010\b/i.test(JSON.stringify(sent.map((e) => [e.kind, e.tags, e.content]))), `${sent.length} tried`)
  // Taken off the bar: its voice gives its room back.
  await page.evaluate(async () => { (await import('/src/store/useWorkshop.ts')).useWorkshop.getState().closeWorkshop(); (await import('/src/store/padMode.ts')).enterTerrainMode() })
  await page.waitForTimeout(2500)
  const full = await voice()
  await page.evaluate(async (i) => (await import('/src/store/useTerrain.ts')).useTerrain.getState().emptySlot(i), (await bar(page)).hotbar.indexOf(1010))
  await page.waitForTimeout(600)
  const empty = await voice()
  check(size.name, 'taken off the bar, its voice gives its room back', full.tines === 19 && !(await bar(page)).hotbar.includes(1010) && empty.tines === 0 && empty.bytes === 0 && !empty.held, `${full.tines} notes before, ${empty.tines} after`)
  check(size.name, 'no errors', errors.length === 0)

  await ctx.close()
}
if (process.env.MEASURE) {
  // Its own voice and the first (?voice=1), turn about, each on a page of its own.
  const all = new Map()
  for (let round = 0; round < Number(process.env.ROUNDS ?? 2); round++) for (const own of round % 2 ? [false, true] : [true, false]) {
    const { ctx, page } = await open(SIZES[0], own ? '?voidsiren=1' : '?voidsiren=1&voice=1', 1)
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Performance.enable')
    const block = await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain, inv = t.getState().inventory; t.setState({ inventory: { ...inv, counts: { ...inv.counts, 196: 32 } } }); return inv.hotbar.findIndex((id) => id > 0 && id < 256) })
    const at = (await bar(page)).hotbar.indexOf(1010)
    await page.evaluate(async () => {
      const { walkLookBy } = await import('/src/lib/walkLook.ts'); let i = 0
      const turn = () => { walkLookBy(i++ % 40 < 20 ? 6 : -6, 0); requestAnimationFrame(turn) }
      requestAnimationFrame(turn)
      window.__frames = () => new Promise((done) => { const d = []; let last = performance.now(); const end = last + 6000; const tick = (now) => { d.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else done(d) }; requestAnimationFrame(tick) })
      // The longest the page was held at one go.
      window.__long = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long = Math.max(window.__long, e.duration) }).observe({ entryTypes: ['longtask'] })
    })
    const raise = (up) => page.evaluate(async (u) => (await import('/src/store/useVoidsiren.ts')).raiseVoidsiren(u), up)
    const ready = async () => { if (!await until(page, allMade, 120_000)) throw new Error('its voice was never ready') }
    if (own) await ready()
    const cases = [['a block in hand', block], ...(own ? [['a block in hand, the voice being made ready', block, 'making']] : []), ['held', at], ['raised', at, 'up'], ['played, 6 notes a second', at, 160], ['a fast run, 12 notes a second', at, 80]]
    // Each once first, unslowed, so nothing is made or compiled while it is timed.
    for (const slot of [block, at]) { await choose(page, slot); await page.waitForTimeout(2500) }
    await raise(true); await page.waitForTimeout(2500)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    const read = async () => { const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value])); return [m.TaskDuration, m.ScriptDuration] }
    for (const [name, slot, how] of cases) {
      const what = `${own ? 'its own voice' : 'the first voice'}: ${name}`, up = how === 'up' || typeof how === 'number'
      await raise(false)
      await choose(page, slot)
      await page.waitForTimeout(1200)
      if (up) { await raise(true); await page.waitForSelector('.voidsiren__fan polygon', { timeout: 20_000, state: 'attached' }).catch(() => check('390x844', `${what}: the tines are up`, false)) }
      await page.waitForTimeout(1200)
      if (typeof how === 'number') await page.evaluate((ms) => { let i = 0; const k = [...document.querySelectorAll('.voidsiren__key')], r = document.querySelector('.voidsiren__fan').getBoundingClientRect(); window.__play = setInterval(() => { const e = k[(i++ * 4) % 19], el = document.querySelector('.voidsiren__fan polygon'); for (const t of ['pointerdown', 'pointerup']) el?.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 77, clientX: r.left + parseFloat(e.style.left), clientY: r.top + parseFloat(e.style.top) - 20 })) }, ms) }, how)
      const r = all.get(what) ?? { d: [], busy: 0, script: 0, long: 0 }
      all.set(what, r)
      await page.evaluate(() => { window.__long = 0 })
      const [t0, s0] = await read()
      if (how === 'making') await page.evaluate(async () => { const v = await import('/src/lib/voidsiren/voidVoice.ts'); v.releaseVoidVoice(); v.holdVoidVoice(); const t = performance.now(); window.__made = 0; const look = setInterval(() => { if (v.voidVoiceState().tines === 19) { window.__made = Math.round(performance.now() - t); clearInterval(look) } }, 50) })
      r.d.push(...await page.evaluate(() => window.__frames()))
      const [t1, s1] = await read()
      r.busy += t1 - t0; r.script += s1 - s0; r.long = Math.max(r.long, await page.evaluate(() => window.__long))
      if (how === 'making') { await ready(); await page.waitForFunction(() => window.__made > 0); console.log(`made ready, slowed 4x, in ${await page.evaluate(() => window.__made)} ms`) }
      if (up) check('390x844', `${what}: still raised after it was timed`, await playing(page))
      if (typeof how === 'number') await page.evaluate(() => clearInterval(window.__play))
    }
    await ctx.close()
  }
  for (const [what, r] of [...all].sort(([a], [b]) => (a.split(': ')[1] < b.split(': ')[1] ? -1 : 1))) { const d = r.d.sort((a, b) => a - b); console.log(`time ${what}: p50 ${d[d.length >> 1].toFixed(1)} p95 ${d[Math.floor(d.length * 0.95)].toFixed(1)} ms over ${d.length} frames; the page busy ${(r.busy * 1000 / d.length).toFixed(1)} ms a frame, ${(r.script * 1000 / d.length).toFixed(1)} of it script; longest at one go ${r.long.toFixed(0)}`) }
}
// Without the address, or with it on a page that has none: nothing.
if (!process.env.ONLY && !process.env.MEASURE) {
  const { ctx, page, fetched } = await open(SIZES[0], '')
  for (let i = 0; i < 9; i++) await choose(page, i)
  check('no flag', 'nothing on the bar, nothing fetched', !(await bar(page)).hotbar.includes(1010) && fetched.length === 0, fetched.join(' '))
  await ctx.close()
}
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all ok')
process.exit(failed ? 1 : 0)
