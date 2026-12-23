/**
 * voidsiren-shots.mjs: the Voidsiren in GO (terrain/voidsiren/), at 390x844, 320x568, 667x375, 844x390, 820x1180,
 * 1366x600 and 1440x900: in the hand, open over its pads, a note played; and what must hold beside the pictures, each
 * printed as ok or FAIL: every pad pressed for real, plain and sharp, with the tine it plucked; the first click after it
 * opens; that all else is out of sight, takes no press and is back as it was; that nobody walks.
 *
 * On a fixed throwaway key in LOCAL mode. Every other host is refused and every socket answered here: nothing is sent.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/voidsiren-shots.mjs [http://localhost:5391/] [out dir]
 * SEAT=1 for a ship and the Voidsiren on one bar instead, at 390x844 and 1366x600: in the hand, played, the seat, out
 * again, and the page read again.
 * ONLY=<width>x<height> for one screen (SHARP=1 for a big one drawn slowly); THUMBS=1 the view for the thumbs alone; QUIET=1 when it falls quiet instead, at one phone and one desktop; MEASURE=1 takes frame times instead, at 390x844 and four times slowed: a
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
// `long`: a red notice's picture; and with QUIET=1, when it falls quiet instead of the rest.
const SIZES = [{ name: '390x844', w: 390, h: 844, touch: true, long: true }, { name: '320x568', w: 320, h: 568, touch: true }, { name: '667x375', w: 667, h: 375, touch: true }, { name: '844x390', w: 844, h: 390, touch: true }, { name: '820x1180', w: 820, h: 1180, touch: true }, { name: '1366x600', w: 1366, h: 600 }, { name: '1440x900', w: 1440, h: 900, long: true }].filter((s) => (!process.env.ONLY || s.name === process.env.ONLY) && (!process.env.QUIET || s.long))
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
/** Every tine plucked from now on, in order (window.__tines), through the voice itself: what is heard is what it was. */
const listen = (page) => page.evaluate(async () => {
  const [{ setTineVoice }, { VOID_VOICE }, locks] = await Promise.all([import('/src/lib/voidsiren/voice.ts'), import('/src/lib/voidsiren/voidVoice.ts'), import('/src/store/useMelody.ts')])
  window.__tines = []; window.__locks = 0
  locks.useMelody.subscribe(() => { window.__locks++ })
  setTineVoice({ tail: VOID_VOICE.tail, open: (ac, out) => { const v = VOID_VOICE.open(ac, out); return { pluck: (i, when, vel) => { window.__tines.push(i); v.pluck(i, when, vel) }, close: v.close } } })
})
const tines = (page) => page.evaluate(() => window.__tines.splice(0))
/** All of the screen but the scene, as it stands: each thing's box, whether it is seen, and what it says. */
const hud = (page) => page.evaluate(() => [...document.querySelectorAll('.app > :not(.scene-view, .terrain-held--voidsiren, .voidsiren__play) , .app > :not(.scene-view, .terrain-held--voidsiren, .voidsiren__play) :is(button, input, canvas, .walkstick, .terrain-slot, .chip, .compassdock)')].map((e) => { const b = e.getBoundingClientRect(); return `${e.tagName}.${e.getAttribute('class') ?? ''} ${[b.x, b.y, b.width, b.height].map(Math.round)} ${b.width * b.height > 0 && getComputedStyle(e).visibility === 'visible' ? 'seen' : 'unseen'}${e.matches('.hudline') ? ` ${e.textContent}` : ''}` }))
/** The middles of its pads as they are numbered, and the sharp's last. */
const padAt = (page) => page.evaluate(() => [...[...document.querySelectorAll('.voidsiren__pads .mpad[data-pad]')].sort((a, b) => a.dataset.pad - b.dataset.pad), document.querySelector('.voidsiren__pads .mpad--sharp')].map((e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height } }))
const PLAIN = [0, 1, 3, 5, 6, 8, 10, 12, 13, 15, 17, 18]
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
    return { seat: (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? null, up: (await import('/src/store/useVoidsiren.ts')).voidsirenPlaying(), tines: seen('.voidsiren__play'), instrument: seen('.terrain-held--voidsiren'), play: seen('.terrain-act--play'), cockpit: seen('.ship-cockpit') }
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
  check(size.name, 'played', (await state()).up)
  await shot('2-played')
  if (size.touch) await page.locator('.voidsiren__close').tap(); else await page.keyboard.press('Escape')
  await page.waitForTimeout(800)
  await slot(berth)
  await page.waitForTimeout(3000)
  const seat = await state()
  check(size.name, 'closed, and the ship\'s slot pressed: seated, the Voidsiren out of sight', seat.seat === 'sailfin' && seat.cockpit && !seat.up && !seat.tines && !seat.instrument && !seat.play, JSON.stringify(seat))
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
  check(size.name, 'and it can be played', (await state()).up)
  await shot('4-played-again')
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
  const { ctx, page, fetched, errors, sent } = await open(size, '?voidsiren=1', Number(process.env.SHARP ?? 2))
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
  await listen(page)
  await shot('closed')
  if (size.touch) {
    // It is placed by marks of its own (voidsiren.css): they are where the thumbs' controls really stand.
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect(), stick = r('.voidsiren__mark--stick'), ring = r('.walkstick-home .walkstick__plate'), col = r('.voidsiren__mark--column'), smash = r('.terrain-tools__slot--smash'), play = r('.terrain-act--play'), jump = r('.walkside')
      return { ring: Math.max(...['left', 'top', 'right', 'bottom'].map((k) => Math.abs(stick[k] - ring[k]))), left: Math.min(smash.left, play.left, jump.left) - col.left, top: Math.min(smash.top, jump.top) - col.top }
    })
    check(size.name, 'in the hand it keeps clear of the controls where they are', m.ring < 2.5 && Math.abs(m.left) < 1.5 && m.top > -1.5 && m.top < 8, JSON.stringify(m))
  }
  const press = (x, y) => (size.touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  const cdp = await ctx.newCDPSession(page), fingers = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([id, x, y]) => ({ id, x, y })) })
  // Where you are in cyberspace, from where you were first: the drawing's own middle moves along as a walk is written down.
  const eye = () => page.evaluate(async () => { const [{ walkFrac: f }, { useCyberspace }] = await Promise.all([import('/src/lib/walkEye.ts'), import('/src/store/useCyberspace.ts')]), c = useCyberspace.getState().cursor, o = (window.__from ??= c); return ['x', 'y', 'z'].map((k) => Number(c[k] - o[k]) + f[k]) })
  const far = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]))
  const locked = () => page.evaluate(() => !!document.pointerLockElement)
  const slotAt = async () => { const r = await page.locator('.terrain-hotbar .terrain-slot').nth(at).boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2] }
  const isOpen = async () => (await playing(page)) && await page.locator('.voidsiren__play').count() === 1
  await until(page, async () => (await import('/src/store/useWalk.ts')).useWalk.getState().behind === 0, 20_000)
  if (!process.env.QUIET) {
  let before = await hud(page)

  // Opened as a hand would, and the very first press after it is on a pad.
  if (size.touch) await page.locator('.terrain-act--play').tap({ timeout: 10_000 })
  else {
    await page.mouse.click(size.w / 2, size.h * 0.4)
    const caught = await until(page, () => !!document.pointerLockElement, 8000)
    check(size.name, 'the mouse is caught in GO before it opens, as ever', caught)
    await page.waitForTimeout(6000)
    before = await hud(page)
    await page.keyboard.press('e')
  }
  await page.waitForSelector('.voidsiren__pads .mpad', { timeout: 20_000 })
  const spots = await padAt(page)
  await press(spots[5].x, spots[5].y)
  await page.waitForTimeout(300)
  const first = await tines(page)
  check(size.name, size.touch ? 'PLAY opens it, and the first touch plays' : 'E opens it, and the first click plays', await isOpen() && first.length === 1 && first[0] === PLAIN[5], JSON.stringify(first))
  if (!size.touch) check(size.name, 'the mouse is free', !(await locked()))
  await page.waitForTimeout(2600)
  await shot('open')

  // Everything else is out of sight and takes no press.
  const seenStill = (await hud(page)).filter((s) => s.endsWith(' seen'))
  check(size.name, 'everything else is out of sight', seenStill.length === 0, seenStill.slice(0, 4).join('; '))
  const lay = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect(), box = r('.voidsiren__mark--room'), pads = r('.voidsiren__pads'), x = r('.voidsiren__close'), least = [...document.querySelectorAll('.voidsiren__pads .mpad')].map((e) => e.getBoundingClientRect()).reduce((m, b) => [Math.min(m[0], b.width), Math.min(m[1], b.height)], [1e9, 1e9])
    const under = document.elementFromPoint(x.left + 13, x.top + 13)
    return { gap: Math.round(pads.top - box.bottom), top: Math.round(box.top), tall: Math.round(box.height), wide: Math.round(box.width), pads: [pads.left, innerWidth - pads.right, innerHeight - pads.bottom].map(Math.round), close: [x.left, x.top].map(Math.round), closeOver: Math.round(Math.max(pads.top - x.bottom, x.top - pads.bottom)), closeFree: under?.classList.contains('voidsiren__close'), least: least.map(Math.round) }
  })
  check(size.name, 'it stands whole over the pads, the pads and the ✕ whole on the screen', lay.gap >= 6 && lay.top >= 4 && Math.min(...lay.pads) >= 0 && lay.closeFree && lay.closeOver >= 9, JSON.stringify(lay))
  if (size.touch) check(size.name, 'every pad is a thumb wide', lay.least[0] >= 44 && lay.least[1] >= 44, lay.least.join('x'))
  const cursors = size.touch ? null : await page.evaluate(([x, y]) => { const c = (e) => getComputedStyle(e).cursor; return [c(document.elementFromPoint(x, y)), c(document.elementFromPoint(20, 20))] }, [spots[5].x, spots[5].y])
  if (cursors) check(size.name, 'the pointer is there, over a pad and beside', cursors.every((c) => c !== 'none'), cursors.map((c) => c.slice(0, 40)).join(' | '))

  if (!process.env.THUMBS) {
  // Every pad, plain, then each with the sharp tapped before it.
  const wrong = []
  const want = async (what, ...n) => { await page.waitForTimeout(130); const got = await tines(page); if (JSON.stringify(got) !== JSON.stringify(n)) wrong.push(`${what}: ${JSON.stringify(got)} for ${JSON.stringify(n)}`) }
  for (let i = 0; i < 12; i++) { await press(spots[i].x, spots[i].y); await want(`pad ${i}`, PLAIN[i]) }
  for (let i = 0; i < 11; i++) { await press(spots[12].x, spots[12].y); await press(spots[i].x, spots[i].y); await want(`sharp, pad ${i}`, PLAIN[i] + 1) }
  check(size.name, `every pad ${size.touch ? 'touched' : 'clicked'} plays its own tine, plain and sharp`, wrong.length === 0, wrong.join('; '))
  if (size.touch) {
    const [a, b, s] = [spots[1], spots[8], spots[12]]
    await fingers('touchStart', [[1, a.x, a.y], [2, b.x, b.y]]); await page.waitForTimeout(200); await fingers('touchEnd', [])
    const two = (await tines(page)).sort((x, y) => x - y)
    check(size.name, 'two fingers at once play two notes', JSON.stringify(two) === JSON.stringify([PLAIN[1], PLAIN[8]]), JSON.stringify(two))
    await fingers('touchStart', [[1, s.x, s.y]]); await page.waitForTimeout(80)
    for (const p of [a, b]) { await fingers('touchStart', [[1, s.x, s.y], [3, p.x, p.y]]); await page.waitForTimeout(80); await fingers('touchEnd', [[3, p.x, p.y]]); await page.waitForTimeout(80) }
    await fingers('touchEnd', []); await page.waitForTimeout(150)
    const held = await tines(page)
    check(size.name, 'the sharp held under one thumb raises every note of the other', JSON.stringify(held) === JSON.stringify([PLAIN[1] + 1, PLAIN[8] + 1]), JSON.stringify(held))
  } else {
    const keys = ['Backquote', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0', 'Minus']
    for (const k of keys) { await page.keyboard.press(k); await page.waitForTimeout(60) }
    await page.keyboard.down('Shift')
    for (const k of keys) { await page.keyboard.press(k); await page.waitForTimeout(60) }
    await page.keyboard.up('Shift')
    await page.waitForTimeout(150)
    const got = await tines(page)
    check(size.name, 'the keys ` 1 to 9 0 - play the same, Shift the sharps, and no slot is chosen', JSON.stringify(got) === JSON.stringify([...PLAIN, ...PLAIN.slice(0, 11).map((n) => n + 1)]) && (await bar(page)).slot === at, JSON.stringify(got))
  }
  check(size.name, 'no melody lock hears any of it', (await page.evaluate(() => window.__locks)) === 0)

  }
  // Its own tines: a quick sweep each way, a rest, and pads and strum together; each tine's pad lights with it.
  const strung = await page.evaluate(() => { const b = document.querySelector('.voidsiren__mark--room').getBoundingClientRect(); return { x0: b.left - 4, x1: b.right + 4, y: b.top + b.height * 0.55 } }), across = strung.x1 - strung.x0
  const sweep = async (from, to, n, hold = false) => {
    if (size.touch) { await fingers('touchStart', [[5, from, strung.y]]); for (let i = 1; i <= n; i++) await fingers('touchMove', [[5, from + ((to - from) * i) / n, strung.y]]); if (!hold) await fingers('touchEnd', []) }
    else { await page.mouse.move(from, strung.y); await page.mouse.down(); await page.mouse.move(to, strung.y, { steps: n }); if (!hold) await page.mouse.up() }
    await page.waitForTimeout(250)
    return tines(page)
  }
  const every = await page.evaluate(async () => [...(await import('/src/lib/voidsiren/model.ts')).HANG]), back = [...every].reverse(), same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  if (!process.env.THUMBS) {
  const over1 = await sweep(strung.x0, strung.x1, 6), lights = await page.locator('.voidsiren__pads .mpad__light').count(), over2 = await sweep(strung.x1, strung.x0, 6), slow = await sweep(strung.x0, strung.x1, 60)
  check(size.name, 'a sweep over the tines plays all nineteen in order, each way, quick or slow', same(over1, every) && same(over2, back) && same(slow, every), `${over1.length} ${over2.length} ${slow.length}`)
  check(size.name, 'every pad has lit with them', lights === 12, `${lights}`)
  const rest = await sweep(strung.x0 + across * 0.42, strung.x0 + across * 0.42 + 0.6, 12)
  check(size.name, 'resting on a tine plays it once', rest.length === 1, JSON.stringify(rest))
  if (size.touch) {
    const p = spots[2], a = [1, p.x, p.y], at5 = (k) => [5, strung.x0 + across * k, strung.y]
    await fingers('touchStart', [a]); await fingers('touchStart', [a, at5(0)]); for (let i = 1; i <= 8; i++) await fingers('touchMove', [a, at5(i / 8)]); await fingers('touchEnd', []); await page.waitForTimeout(250)
    const both = await tines(page)
    check(size.name, 'a pad held under one thumb while the other strums: both', both[0] === PLAIN[2] && same(both.slice(1), every), JSON.stringify(both))
  } else {
    await page.mouse.move(strung.x0, strung.y); await page.mouse.move(strung.x1, strung.y, { steps: 20 }); await page.waitForTimeout(200)
    check(size.name, 'the mouse only passing over plays nothing, and is still free', (await tines(page)).length === 0 && !(await locked()))
  }
  if (size.long) {
    // A picture in the middle of one, its light held as it was 60 ms after the last.
    await page.evaluate(() => { const real = performance.now.bind(performance); let last = 0, hold = 0; window.__run2 = () => { performance.now = real }; addEventListener('pointermove', () => { last = real() }, { capture: true }); performance.now = () => (last && real() > last + 90 ? (hold ||= last + 90) : real()) })
    await sweep(strung.x0, strung.x0 + across * 0.6, 9, true)
    await page.evaluate(() => { for (const a of document.getAnimations()) if (a.animationName === 'mpad-light') { a.pause(); a.currentTime = 120 } })
    await page.waitForTimeout(900)
    await page.screenshot({ path: `${OUT}/${size.name}-strum.png`, timeout: 180_000 })
    await page.evaluate(() => { window.__run2(); for (const a of document.getAnimations()) if (a.animationName === 'mpad-light') a.play() })
    if (size.touch) await fingers('touchEnd', []); else await page.mouse.up()
    // How it sounds: the voice itself, sweeps there and back in a third of a second each, worked out off the page.
    const loud = await page.evaluate(async () => {
      const { VOID_VOICE } = await import('/src/lib/voidsiren/voidVoice.ts'), run = async (notes, secs) => {
        const ac = new OfflineAudioContext(2, 48000 * secs, 48000), v = VOID_VOICE.open(ac, ac.destination)
        for (const [i, t] of notes) v.pluck(i, t, 0.95)
        const t0 = performance.now(), b = await ac.startRendering(), took = performance.now() - t0
        let top = 0, jump = 0, full = 0
        for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 1; i < d.length; i++) { const a = Math.abs(d[i]); if (a > top) top = a; if (a > 0.999) full++; jump = Math.max(jump, Math.abs(d[i] - d[i - 1])) } }
        return { top: +top.toFixed(3), full, jump: +jump.toFixed(3), work: +(took / 1000 / secs).toFixed(3) }
      }
      const one = [[9, 0.05]], sweeps = (n) => Array.from({ length: 19 * n }, (_, k) => [Math.floor(k / 19) % 2 ? 18 - (k % 19) : k % 19, 0.05 + k * 0.0175])
      return { one: await run(one, 3), sweep: await run(sweeps(1), 3), six: await run(sweeps(6), 3) }
    })
    check(size.name, 'a whole sweep, and six on end, never go over the top', loud.sweep.full === 0 && loud.six.full === 0 && loud.six.top < 1, JSON.stringify(loud))
  }
  }
  await tines(page)

  // Close up, for two thumbs: the pads away, the tines' points low on the screen; its button brings the pads back as they were.
  const push = (sel) => (size.touch ? page.locator(sel).tap() : page.locator(sel).click()), padsWere = JSON.stringify(await padAt(page))
  await push('.voidsiren__nearer'); await page.waitForTimeout(1500)
  const row = await page.evaluate(async () => {
    const [{ tineLines }, { isSharp }] = await Promise.all([import('/src/lib/voidsiren/pose.ts'), import('/src/lib/voidsiren/model.ts')]), r = (s) => document.querySelector(s).getBoundingClientRect(), n = r('.voidsiren__mark--near'), x = r('.voidsiren__close'), m = r('.voidsiren__nearer')
    const lines = tineLines({ width: innerWidth, height: innerHeight, heldFoot: 0, sizeFoot: 0, near: { w: n.width, foot: innerHeight - n.bottom } }, true).map((l) => ({ ...l, sharp: isSharp(l.note) }))
    return { lines, apart: Math.round(Math.max(m.top - x.bottom, x.left - m.right)), pads: getComputedStyle(document.querySelector('.voidsiren__pads')).visibility, clear: [x, m].every((b) => lines.every((l) => l.x1 < b.left - 9 || l.x1 > b.right + 9 || b.bottom < l.y1 - 60)) }
  })
  const L = row.lines, xOn = (l, y) => l.x0 + ((l.x1 - l.x0) * (y - l.y0)) / (l.y1 - l.y0), high = Math.min(...L.filter((l) => l.sharp).map((l) => l.y1)) - 12, plain = L.filter((l) => !l.sharp)
  check(size.name, 'close up: the pads are away, its button is clear of the ✕ and both of the tines', row.pads === 'hidden' && row.apart >= 18 && row.clear, JSON.stringify({ apart: row.apart, pads: row.pads, clear: row.clear }))
  const draw = async (ways) => {
    const n = ways[0].length, at = (i) => ways.map((w, k) => [k + 5, w[i][0], w[i][1]])
    if (size.touch) { await fingers('touchStart', at(0)); for (let i = 1; i < n; i++) await fingers('touchMove', at(i)); await fingers('touchEnd', []) }
    else { await page.mouse.move(...ways[0][0]); await page.mouse.down(); for (let i = 1; i < n; i++) await page.mouse.move(...ways[0][i]); await page.mouse.up() }
    await page.waitForTimeout(250)
    return tines(page)
  }
  const missed = []
  for (const l of L) { const y = l.y1 - 14; await press(xOn(l, y), y); await page.waitForTimeout(130); const got = await tines(page); if (!same(got, [l.note])) missed.push(`${l.note}: ${got}`) }
  check(size.name, 'close up: every tine pressed near its point plays its own note', missed.length === 0, missed.join('; '))
  const w0 = L[0].x1 - 12, w1 = L[18].x1 + 12, whole = await draw([[[w0, high], [size.w / 2, high], [w1, high]]]), ends = await draw([[[L[0].x1 - 8, L[0].y1 - 3], ...plain.map((l) => [l.x1, l.y1 - 3])]])
  check(size.name, 'close up: across them all nineteen; right at the ends the naturals only', same(whole, every) && same(ends, plain.map((l) => l.note)), `${whole} | ${ends}`)
  if (size.touch) {
    const mid = xOn(L[9], high), two = await draw([[[w0, high], [(w0 + mid) / 2, high], [mid, high]], [[w1, high], [(w1 + mid) / 2, high], [mid, high]]])
    const own = (some) => two.filter((n) => some.includes(n)), lefts = every.slice(0, 9), rights = back.slice(0, 9)
    check(size.name, 'close up: two thumbs at once, each its own', same(own(lefts), lefts) && same(own(rights), rights) && two.includes(every[9]), JSON.stringify(two))
  } else {
    await page.keyboard.press('Digit3'); await page.waitForTimeout(150)
    check(size.name, 'close up: the keys still play', same(await tines(page), [PLAIN[3]]))
  }
  await page.evaluate(() => { const real = performance.now.bind(performance); let at = 0; window.__run3 = () => { performance.now = real }; addEventListener('pointerdown', () => { const t = real(); performance.now = () => { const n = real(); at = Math.min(n, t + 90); return at } }, { capture: true, once: true }) })
  await press(xOn(L[7], L[7].y1 - 20), L[7].y1 - 20); await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/${size.name}-thumbs.png`, timeout: 180_000 })
  await page.evaluate(() => window.__run3())
  await push('.voidsiren__nearer'); await page.waitForTimeout(1500)
  check(size.name, 'its button brings the pads back where they were', JSON.stringify(await padAt(page)) === padsWere && await page.evaluate(() => getComputedStyle(document.querySelector('.voidsiren__pads')).visibility) === 'visible' && await isOpen())
  await tines(page)
  if (process.env.THUMBS) {
    await page.evaluate(() => { const real = performance.now.bind(performance); let at = 0; addEventListener('pointerdown', () => { const t = real(); performance.now = () => { const n = real(); at = Math.min(n, t + 90); return at } }, { capture: true, once: true }) })
    await press(spots[4].x, spots[4].y); await page.evaluate(() => { for (const a of document.getAnimations()) if (a.animationName === 'mpad-light') { a.pause(); a.currentTime = 120 } }); await page.waitForTimeout(1200)
    await page.screenshot({ path: `${OUT}/${size.name}-note.png`, timeout: 180_000 })
    check(size.name, 'no errors', errors.length === 0); await ctx.close(); continue }

  // Nobody walks or turns, whatever is pressed beside the pads; no press takes the mouse.
  const stood = await eye(), looked = await pose(page)
  if (size.touch) {
    const sx = 75, sy = size.h * 0.5
    await fingers('touchStart', [[1, sx, sy]]); for (let i = 1; i <= 6; i++) { await fingers('touchMove', [[1, sx + i * 14, sy - i * 8]]); await page.waitForTimeout(60) }
    await page.waitForTimeout(800); await fingers('touchEnd', [])
  } else {
    for (const [x, y] of [[size.w * 0.2, size.h * 0.4], [size.w / 2, size.h * 0.3], [size.w * 0.85, size.h * 0.6]]) { await page.mouse.click(x, y); await page.waitForTimeout(250) }
    await page.mouse.move(300, 200); await page.mouse.down(); await page.mouse.move(520, 260, { steps: 6 }); await page.mouse.up()
    for (const k of ['w', 'a', 'd', ' ', 'c']) { await page.keyboard.down(k); await page.waitForTimeout(350); await page.keyboard.up(k) }
    await page.waitForTimeout(500)
    check(size.name, 'no click takes the mouse', !(await locked()))
  }
  const now = await pose(page)
  check(size.name, 'nobody walks and the view keeps still', far(stood, await eye()) < 1e-6 && now.every((v, i) => Math.abs(v - looked[i]) < 1e-6) && await isOpen(), `${far(stood, await eye())}`)

  // A note as it rings, caught 90 ms after the press: the clock the drawing reads stops there, and the pad's light.
  await page.evaluate(() => { const real = performance.now.bind(performance); let at = 0; window.__run = () => { performance.now = real }; addEventListener('pointerdown', () => { const t = real(); performance.now = () => { const n = real(); at = Math.min(n, t + 90); return at } }, { capture: true, once: true }) })
  await press(spots[4].x, spots[4].y)
  await page.evaluate(() => { for (const a of document.getAnimations()) if (a.animationName === 'mpad-light') { a.pause(); a.currentTime = 120 } })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/${size.name}-note.png`, timeout: 180_000 })
  await page.evaluate(() => { window.__run(); for (const a of document.getAnimations()) if (a.animationName === 'mpad-light') a.play() })
  const ear = await (async () => { await press(spots[7].x, spots[7].y); return page.evaluate(() => window.__listen(400)) })()
  check(size.name, 'and it is heard', ear.top > 0.01, `${ear.top}`)

  // A red notice still shows, clear of the ✕ and the pads, and takes its own press.
  const note = await page.evaluate(async () => {
    const { setNotice } = await import('/src/hud/NoticeLine.tsx')
    window.__pressed = 0
    setNotice('probe', { words: 'THIS DEVICE CANNOT SAVE', label: 'Storage is full', tone: 'bad', Icon: () => null, press: () => { window.__pressed++ }, rank: 0, kind: 'probe' })
    await new Promise((r) => setTimeout(r, 900))
    const e = document.querySelector('.hudnotice--bad'); if (!e) return { there: false }
    const r = e.getBoundingClientRect(), x = document.querySelector('.voidsiren__close').getBoundingClientRect(), p = document.querySelector('.voidsiren__pads').getBoundingClientRect()
    return { there: getComputedStyle(e).visibility === 'visible' && r.width > 0, x: r.left + r.width / 2, y: r.top + r.height / 2, clear: (r.right <= x.left || r.bottom <= x.top || r.left >= x.right || r.top >= x.bottom) && r.bottom < p.top }
  })
  if (note.there) await press(note.x, note.y)
  check(size.name, 'a red notice still shows, clear of it all, and takes its press', note.there && note.clear && (await page.evaluate(() => window.__pressed)) === 1 && await isOpen(), JSON.stringify(note))
  if (size.long) await shot('notice')
  await page.evaluate(async () => (await import('/src/hud/NoticeLine.tsx')).setNotice('probe', null))

  // Closed: all of it back as it was. Opened by its slot, closed each of the other ways.
  await tines(page)
  if (size.touch) await page.locator('.voidsiren__close').tap(); else await page.keyboard.press('Escape')
  await page.waitForTimeout(1500)
  const after = await hud(page), odd = after.filter((s) => !before.includes(s)).concat(before.filter((s) => !after.includes(s)))
  check(size.name, `${size.touch ? 'the ✕' : 'Esc'} closes it, and everything is back exactly as it was`, !(await playing(page)) && await page.locator('.voidsiren__play').count() === 0 && odd.length === 0, odd.slice(0, 6).join('; '))
  await page.evaluate(() => document.exitPointerLock?.()); await page.waitForTimeout(500)
  await press(...await slotAt()); await page.waitForTimeout(1200)
  check(size.name, 'its slot pressed again opens it', await isOpen())
  if (!size.touch) {
    await page.keyboard.press('e'); await page.waitForTimeout(900)
    check(size.name, 'E closes it', !(await playing(page)))
    await page.evaluate(() => document.exitPointerLock?.()); await page.waitForTimeout(500)
    await page.locator('.terrain-act--play').click(); await page.waitForTimeout(900)
    check(size.name, 'PLAY clicked opens it', await isOpen())
    await page.locator('.voidsiren__close').click(); await page.waitForTimeout(900)
    check(size.name, 'the ✕ closes it', !(await playing(page)))
    // Opened in the middle of a walk: it ends there.
    await page.keyboard.down('w'); await page.waitForTimeout(900); await page.keyboard.press('e')
  } else {
    await page.locator('.voidsiren__close').tap(); await page.waitForTimeout(900)
    const r = await page.locator('.walkstick-home').boundingBox(), sx = r.x + r.width / 2, sy = r.y + r.height / 2, b = await page.locator('.terrain-act--play').boundingBox()
    await fingers('touchStart', [[1, sx, sy]]); await fingers('touchMove', [[1, sx, sy - 44]]); await page.waitForTimeout(900)
    await fingers('touchStart', [[1, sx, sy - 44], [2, b.x + b.width / 2, b.y + b.height / 2]]); await fingers('touchEnd', [[2, b.x + b.width / 2, b.y + b.height / 2]])
  }
  await page.waitForTimeout(1500)
  const a1 = await eye(); await page.waitForTimeout(1500); const a2 = await eye()
  const over = await page.evaluate(async () => { const w = (await import('/src/store/useWalk.ts')).useWalk.getState(), h = await import('/src/store/walkHold.ts'); return { holding: h.holding(), behind: w.behind } })
  check(size.name, 'opened in the middle of a walk, the walk ends there', await isOpen() && far(a1, a2) < 1e-6 && !over.holding, `${far(a1, a2)} ${JSON.stringify(over)}`)
  if (size.touch) await fingers('touchEnd', []); else await page.keyboard.up('w')
  if (size.touch) await page.locator('.voidsiren__close').tap(); else await page.keyboard.press('e')
  await page.waitForTimeout(900)
  const b1 = await eye()
  if (size.touch) { const r = await page.locator('.walkstick-home').boundingBox(), sx = r.x + r.width / 2, sy = r.y + r.height / 2; await fingers('touchStart', [[1, sx, sy]]); await fingers('touchMove', [[1, sx, sy - 44]]); await page.waitForTimeout(1200) } else { await page.keyboard.down('w'); await page.waitForTimeout(1200) }
  const walked = await page.evaluate(async () => (await import('/src/store/walkHold.ts')).holding())
  if (size.touch) await fingers('touchEnd', []); else await page.keyboard.up('w')
  check(size.name, 'closed, you walk again', walked || far(b1, await eye()) > 0.05)
  check(size.name, 'nothing sent names it', !/voidsiren|\b1010\b/i.test(JSON.stringify(sent.map((e) => [e.kind, e.tags, e.content]))), `${sent.length} tried`); check(size.name, 'no errors', errors.length === 0); await ctx.close(); continue
  }
  // How soon it is quiet, listened to at its own way out. First with nothing done: a note rings on for over a second.
  const press14 = async () => { const p = (await padAt(page))[9]; await press(p.x, p.y); return page.evaluate(() => window.__listen(120)) }
  // Asked again until it is up: as every tool, it rests till the camera is home from VIEW (store/followView.ts toolsRest).
  const up = async () => { await choose(page, at); await page.waitForTimeout(1200); await until(page, raised, 60_000); await page.waitForSelector('.voidsiren__play', { state: 'attached', timeout: 20_000 }); await page.waitForTimeout(600); await page.waitForFunction(() => !document.pointerLockElement, null, { timeout: 20_000 }) }
  await up()
  const on = await press14(), ringing = await page.evaluate(() => window.__listen(1000))
  check(size.name, 'left alone, a note rings on', on.top > 0.02 && ringing.last > 700, `loudest ${on.top}, heard to ${ringing.last} ms`)
  await page.waitForTimeout(13000)
  // All in the page, so nothing waits on this script: a tine touched, and `after` ms on, still sounding, `how` is done.
  // 300: the note itself. 4500: the note is over and only its long echo is left.
  const quiet = async (what, how, after = 300) => {
    await page.evaluate(async () => {
      const [pad, t, v, voice, view] = await Promise.all([import('/src/store/padMode.ts'), import('/src/store/useTerrain.ts'), import('/src/store/useVoidsiren.ts'), import('/src/lib/voidsiren/voice.ts'), import('/src/store/viewToggle.ts')])
      // What is so the moment GO is left: a player past the tour is brought straight back to it (store/mainOrView.ts).
      window.__leave = () => { pad.leaveTerrain(); window.__left = { inGo: t.useTerrain.getState().active, sounding: voice.voiceOpen() } }
      window.__view = view.pressView
      window.__state = () => ({ raised: v.voidsirenPlaying(), sounding: voice.voiceOpen(), tines: !!document.querySelector('.voidsiren__play') })
    })
    await page.evaluate(([kind, after]) => {
      // A finger the browser does not know of: there is nothing of it to let go.
      const pad = document.querySelector('.voidsiren__pads .mpad[data-pad="9"]')
      pad.releasePointerCapture = () => {}
      pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 78 }))
      const heard = []
      const look = setInterval(() => heard.push([performance.now(), window.__peak()]), 8)
      window.__quiet = null
      setTimeout(() => {
        const at = performance.now()
        if (kind === 'hide') window.__hide(true)
        else if (kind === 'view') window.__view()
        else if (kind === 'key') window.__view()
        else window.__leave()
        setTimeout(() => { clearInterval(look); const loud = heard.filter(([, p]) => p > 0.0005); window.__quiet = { before: Math.max(0, ...heard.filter(([t]) => t <= at && t > at - 120).map(([, p]) => p)), last: Math.round((loud.at(-1)?.[0] ?? 0) - at) } }, 2500)
      }, after)
    }, [how, after])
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
      if (up) { await raise(true); await page.waitForSelector('.voidsiren__play', { timeout: 20_000, state: 'attached' }).catch(() => check('390x844', `${what}: the tines are up`, false)) }
      await page.waitForTimeout(1200)
      if (typeof how === 'number') await page.evaluate((ms) => { let i = 0; const k = [...document.querySelectorAll('.voidsiren__pads .mpad[data-pad]')]; window.__play = setInterval(() => { const e = k[(i++ * 5) % 12]; e.releasePointerCapture = () => {}; e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 77 })) }, ms) }, how)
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
