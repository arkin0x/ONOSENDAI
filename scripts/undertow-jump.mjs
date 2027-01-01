/**
 * undertow-jump.mjs: UNDERTOW's JUMP on a phone over a long ride (owner, 2027-01-01: "jump button simply does not
 * work ... oh the jump button works now... weird. maybe it stop working after a while?"). Real touches only (CDP
 * Input.dispatchTouchEvent, up to three thumbs at once): DRIVE held, STEER ridden by a small autopilot, JUMP tapped
 * every couple of seconds for a long ride, then the release orders (DRIVE first, JUMP first, STEER last), a
 * pointercancel of every finger, and the page hidden and shown again (the app backgrounded), each followed by a tap of
 * JUMP alone. Every tap must lift the craft off the deck. Frames: mid-air from behind and from the seat.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/undertow-jump.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/undertow-jump'
const PART = process.env.SHOT_PART ?? ''
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => x.name === (process.env.SHOT_SCREEN ?? '412x915'))) {
  const { name, ...opts } = screen
  const touch = opts.hasTouch
  const ctx = await browser.newContext(opts)
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&undertow=1`)
  await page.waitForTimeout(3000)
  // Past the newcomer's first screens and into GO, as a returning player is (setup, not play).
  await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
  await page.waitForTimeout(10000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(800)
  const entered = await page.evaluate(async () => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    await (await import('/src/lib/ships/undertow/data.ts')).loadUndertow()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const isPhone = name.startsWith('412')
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  /** What the page says now: read only. */
  const state = () => page.evaluate(async () => {
    const { track, walkerOnDeck } = await import('/src/scene/trackRide.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const r = track.rider, c = track.course
    return {
      laid: !!track.laid, walls: track.walls.length, gravity: w.gravity, falling: !!w.falling, onDeck: !!walkerOnDeck(),
      anchor: cs.anchor ? [String(cs.anchor.x % 100000n), String(cs.anchor.y % 100000n), String(cs.anchor.z % 100000n)] : null,
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c ? c.placed[r.piece].def.id : null, frac: c ? Math.round((r.s / c.placed[r.piece].L) * 100) / 100 : 0,
      mode: r.mode, psi: Math.round(r.psi * 100) / 100, w: Math.round(r.w), v: Math.round(r.v), speed: Math.round(f.speed), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best, started: track.laps.startedAt,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(60); s = await state() } return s }

  // The HUD's controls, found by what they say (a phone's) or the keys (a desk's).
  const tapText = async (re) => { await page.locator('button').filter({ hasText: re }).first().tap() }
  const hold = async (re, on) => {
    const b = page.locator('button').filter({ hasText: re }).first()
    const box = await b.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    if (on) await page.mouse.down(); else await page.mouse.up()
  }
  const slotKey = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { UNDERTOW } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(UNDERTOW.itemId)
  })
  const pressHornet = async () => {
    await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { await page.keyboard.press('KeyZ') }
  const accel = async (on) => { if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft') }

  const s0 = await state()
  check(name, 'THE TIDEWAY laid at the start', s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  await pressHornet()
  const s3 = await until((s) => s.riding, 8000)
  check(name, 'UNDERTOW sat in on the deck: on the course', s3.seated === 'undertow' && s3.riding, JSON.stringify(s3))
  await dismiss()
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }
  await view(true)
  await page.waitForTimeout(1500)
  // Every pointer event the page hears, in the capture phase, by its target: which control a finger landed on.
  await page.evaluate(() => {
    const log = []; window.__uwPtr = log
    const tag = (el) => el && el.closest ? ((el.closest('button,[class]')?.className?.baseVal ?? el.closest('button,[class]')?.className) ?? '').toString().slice(0, 60) : ''
    for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(type, (e) => { log.push([Math.round(performance.now()), type, e.pointerId, tag(e.target)]); if (log.length > 400) log.shift() }, true)
  })
  const padBox = async (sel) => { const el = page.locator(sel).first(); return (await el.count()) ? await el.boundingBox() : null }
  const drive = await padBox('.hoverdrive'), steerPad = await padBox('.hoverpad.hoversteer'), jumpBox = await padBox('.walkside .touchpad__key--jump')
  check(name, 'DRIVE, STEER and JUMP are on the screen', !!drive && !!steerPad && !!jumpBox, JSON.stringify({ drive, steerPad, jumpBox }))
  if (!drive || !steerPad || !jumpBox) { await ctx.close(); continue }
  const cdp = await ctx.newCDPSession(page)
  const D = { x: drive.x + drive.width / 2, y: drive.y + drive.height * 0.6 }
  const S = { x: steerPad.x + steerPad.width / 2, y: steerPad.y + steerPad.height / 2 }
  const J = { x: jumpBox.x + jumpBox.width / 2, y: jumpBox.y + jumpBox.height / 2 }
  // The fingers down now, by id (1 DRIVE, 2 STEER, 3 JUMP): every dispatch lists them all; one left out is lifted.
  const down = new Map()
  const send = async (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' || type === 'touchCancel' ? [] : [...down].map(([id, p]) => ({ x: p.x, y: p.y, id, radiusX: 8, radiusY: 8, force: 1 })) })
  const put = async (id, p) => { const fresh = !down.has(id); down.set(id, p); await send(fresh ? 'touchStart' : 'touchMove') }
  const lift = async (id) => { if (!down.delete(id)) return; await send(down.size ? 'touchMove' : 'touchEnd') }
  const diag = () => page.evaluate(async () => {
    const tr = await import('/src/scene/trackRide.ts')
    const uw = await import('/src/store/useWalk.ts')
    const wh = await import('/src/store/walkHold.ts')
    const we = await import('/src/lib/walkEye.ts')
    const wi = await import('/src/store/walkInput.ts')
    const p = (await import('/src/lib/ships/undertow/pad.ts')).hoverPad
    const f = uw.fallState()
    const r = tr.track.rider
    return {
      mode: r.mode, piece: tr.track.course?.placed[r.piece].def.id, v: Math.round(r.v), w: Math.round(r.w), up1: Math.round(r.up[1] * 100) / 100,
      fall: we.walkFall.active, rose: !!f?.rose, falling: !!uw.useWalk.getState().falling, open: !!uw.useWalk.getState().open,
      held: wh.holding(), vert: wh.heldNow().vert, input: wi.walkInputOpen(), onDeck: !!tr.walkerOnDeck(), set: { ...tr.walkerSet },
      drive: Math.round(p.drive * 100) / 100, steer: Math.round(p.steer * 100) / 100,
    }
  })
  // One tap of JUMP (finger 3) with whatever else is held; true when the craft left the deck within 1.2 s.
  let taps = 0, lifted = 0, firstFail = null, midAir = false
  const jumpTap = async (why) => {
    const before = await diag()
    const wasAir = before.mode !== 'road'
    await put(3, J)
    await page.waitForTimeout(110)
    await lift(3)
    const t0 = Date.now()
    let ok = false, after = before
    while (Date.now() - t0 < 1200) { after = await diag(); if (!wasAir && after.mode !== 'road') { ok = true; break } await page.waitForTimeout(40) }
    taps++
    if (ok) lifted++
    if (ok && !midAir) {
      midAir = true
      await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = true })
      await shot('jump-air'); await view(false); await shot('seat-jump-air'); await view(true)
      await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
    }
    const ptr = await page.evaluate(() => window.__uwPtr.splice(0).filter((e) => e[2] !== undefined).slice(-6))
    console.log(`[${name}] ${ok ? 'jump' : wasAir ? 'skip' : 'DEAD'} ${why} before=${JSON.stringify(before)} after=${JSON.stringify({ mode: after.mode, fall: after.fall, rose: after.rose })} ptr=${JSON.stringify(ptr)}`)
    if (!ok && !wasAir && !firstFail) firstFail = { why, before, after, ptr }
    return ok || wasAir
  }
  // The autopilot: STEER slid against the heading and the offset, DRIVE at about two thirds.
  let steerPx = 0
  const pilot = async () => {
    const s = await page.evaluate(async () => { const r = (await import('/src/scene/trackRide.ts')).track.rider; return { psi: r.psi, w: r.w, mode: r.mode } })
    if (s.mode !== 'road') return
    const share = Math.max(-0.88, Math.min(0.88, -(1.6 * s.psi + 0.035 * s.w)))
    const px = Math.round(share * 56 + Math.sign(share) * 3)
    if (px !== steerPx) { steerPx = px; await put(2, { x: S.x + px, y: S.y }) }
  }
  await put(1, D)
  for (let k = 1; k <= 4; k++) { await put(1, { x: D.x, y: D.y - 12 * k }); await page.waitForTimeout(30) }
  await put(2, S)
  // The long ride: a minute and a half, JUMP every 2.5 s while DRIVE and STEER are held.
  const ride0 = Date.now()
  let nextJump = Date.now() + 2500
  while (Date.now() - ride0 < 90_000) {
    await pilot()
    if (Date.now() >= nextJump) { await jumpTap(`ride ${Math.round((Date.now() - ride0) / 1000)}s`); nextJump = Date.now() + 2500 }
    await page.waitForTimeout(60)
  }
  check(name, 'JUMP lifts the craft on every tap through a long ride (DRIVE and STEER held)', firstFail === null && lifted > 10, JSON.stringify({ taps, lifted, firstFail }))
  // The release orders, each followed by JUMP alone and JUMP with DRIVE held again.
  const settle = async () => { await page.waitForTimeout(1600) }
  const orders = [
    ['DRIVE let go first, then STEER', async () => { await lift(1); await page.waitForTimeout(80); await lift(2) }],
    ['STEER let go first, then DRIVE', async () => { await lift(2); await page.waitForTimeout(80); await lift(1) }],
    ['both let go at once', async () => { down.clear(); await send('touchEnd') }],
    ['every finger cancelled (pointercancel)', async () => { down.clear(); await send('touchCancel') }],
    ['the page hidden and shown (backgrounded)', async () => {
      down.clear(); await send('touchCancel')
      await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('pagehide')) })
      await page.waitForTimeout(1500)
      await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('pageshow')) })
    }],
    ['JUMP held while DRIVE is let go', async () => { await put(3, J); await page.waitForTimeout(150); await lift(1); await page.waitForTimeout(80); await lift(3); await lift(2) }],
  ]
  for (const [what, go] of orders) {
    firstFail = null
    await put(1, D); for (let k = 1; k <= 4; k++) { await put(1, { x: D.x, y: D.y - 10 * k }); await page.waitForTimeout(30) }
    await put(2, S)
    await page.waitForTimeout(1200)
    await go()
    await settle()
    const alone = await jumpTap(`${what}: JUMP alone`)
    await settle()
    await put(1, D); for (let k = 1; k <= 4; k++) { await put(1, { x: D.x, y: D.y - 10 * k }); await page.waitForTimeout(30) }
    await page.waitForTimeout(900)
    const withDrive = await jumpTap(`${what}: JUMP with DRIVE held`)
    check(name, `after ${what}: JUMP still lifts the craft`, alone && withDrive, JSON.stringify(firstFail))
    down.clear(); await send('touchEnd')
    await settle()
  }
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
