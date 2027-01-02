/**
 * racer-lock-probe.mjs (diagnostic): DRIVE locked at full, then a zig-zag onto both curls for 40 s; any unlock of the
 * detent or any drop of the speed asked is logged with its stack. Set up the way
 * hover-entrants-shots.mjs drives them (a fresh `?ship=1&undertow=1`, GO, GRAVITY on, the craft's hotbar key pressed on
 * the start line). Checked and drawn:
 *   seated     the key that seats it (APSIS 7, NOCTURNE 8 on today's bar), the cluster: STEER's keys (Q A, D E; APSIS's
 *              SPACE and C), AUTO AIRBRAKE over LOOK: off on a desk, on on a phone
 *   grid       from behind on the start line, the whole HUD
 *   autobrake  AUTO AIRBRAKE switched (a click, a tap): kept on the device; switched back
 *   held       driven, the turn held at full lock: with AUTO AIRBRAKE off (a desk) no airbrake; E (a desk) opens it; with
 *              it on, nothing at first, then it eases in
 *   seat       the seat view parked (NOCTURNE's dash bars beside the speed)
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/racer-r5-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900);
 * CRAFT=undertow,apsis,nocturne (the default).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/lock-probe'
mkdirSync(OUT, { recursive: true })
const CRAFTS = (process.env.CRAFT ?? 'undertow,apsis,nocturne').split(',').map((s) => s.trim()).filter(Boolean)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) for (const craft of CRAFTS) {
  const { name: screenName, ...opts } = screen
  const name = `${craft}-${screenName}`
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
  const entered = await page.evaluate(async (craft) => {
    ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    await t.syncTerrain()
    await (await import('/src/lib/ships/looks.ts')).SHIP_PARTS[craft].model.load()
    return t.useTerrain.getState().active && !!t.terrainSession
  }, craft)
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const isPhone = screenName.startsWith('412')
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${craft}-${what}-${screenName}.png`, timeout: 120000 }) }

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
  const slotKey = await page.evaluate(async (craft) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { SHIP_KINDS } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(SHIP_KINDS.find((k) => k.id === craft).itemId)
  }, craft)
  const pressHornet = async () => {
    await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { await page.keyboard.press('KeyZ') }
  // Shift held past a moment drops DRIVE into its top detent (lib/ships/undertow/pad.ts hoverLock): let go, a tap of S
  // lets the detent go too (a coast only), so the craft is not left driving.
  const lockNow = () => page.evaluate(async () => { const p = await import('/src/lib/ships/undertow/pad.ts'); const d = (await import('/src/lib/ships/drive.ts')).shipDrive; const fl = (await import('/src/lib/ships/flight.ts')).shipFlight; return { cruise: Math.round(d.cruise), dcap: Math.round(d.cap), psi: +tr.rider.psi.toFixed(2), strafe: +fl.strafe.toFixed(2), locked: p.hoverPad.locked, drive: p.hoverDrive() } })
  // S held until the detent lets go (the ride's frames are slow on the runner's GPU), at most 3 s.
  const letDetent = async () => {
    await page.keyboard.down('KeyS')
    for (const t0 = Date.now(); Date.now() - t0 < 3000; ) { await page.waitForTimeout(60); if (!(await lockNow()).locked) break }
    await page.keyboard.up('KeyS')
  }
  const accel = async (on) => { if (on) await page.keyboard.down('ShiftLeft'); else { await page.keyboard.up('ShiftLeft'); await letDetent() } }


  const s0 = await state()
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  await pressHornet()
  await until((s) => s.riding, 8000)
  await dismiss()
  await page.evaluate(async () => {
    const p = await import('/src/lib/ships/undertow/pad.ts')
    let v = p.hoverPad.locked
    window.__unlock = []
    Object.defineProperty(p.hoverPad, 'locked', { configurable: true, get() { return v }, set(x) { if (v && !x) window.__unlock.push(new Error('unlock').stack); v = x } })
  })
  const lk = () => page.evaluate(async () => { const p = await import('/src/lib/ships/undertow/pad.ts'); const tr = (await import('/src/scene/trackRide.ts')).track; const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive; const d = (await import('/src/lib/ships/drive.ts')).shipDrive; const fl = (await import('/src/lib/ships/flight.ts')).shipFlight; return { cruise: Math.round(d.cruise), dcap: Math.round(d.cap), psi: +tr.rider.psi.toFixed(2), strafe: +fl.strafe.toFixed(2), locked: p.hoverPad.locked, drive: p.hoverDrive(), w: Math.round(tr.rider.w), face: tr.rider.face, mode: tr.rider.mode, v: Math.round(tr.rider.v), piece: tr.course.placed[tr.rider.piece].def.id, wall: +u.wall.toFixed(2), scrape: +u.scrape.toFixed(2) } })
  if (isPhone) {
    const drive = await page.locator('.hoverdrive').first().boundingBox()
    var cdp = await ctx.newCDPSession(page)
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) })
    const x0 = drive.x + drive.width / 2, y0 = drive.y + drive.height * 0.6
    await touch('touchStart', [[x0, y0, 1]])
    for (let k = 1; k <= 10; k++) { await touch('touchMove', [[x0, y0 - 12 * k, 1]]); await page.waitForTimeout(40) }
    await page.waitForTimeout(500)
    await touch('touchEnd', [])
  } else {
    await page.keyboard.down('ShiftLeft')
    for (const t0 = Date.now(); Date.now() - t0 < 6000; ) { await page.waitForTimeout(100); if ((await lk()).locked) break }
    await page.keyboard.up('ShiftLeft')
  }
  console.log(`[${name}] locked?`, JSON.stringify(await lk()))
  await until((s) => s.v >= 150, 30000)
  console.log(`[${name}] at speed`, JSON.stringify(await lk()))
  // Steer onto the curl (off the deck, still on the track) and back, each side.
  const steerKey = async (code, ms) => {
    if (isPhone) {
      const sp = await page.locator('.hoverpad.hoversteer').first().boundingBox()
      const cdp2 = await ctx.newCDPSession(page)
      const t = (type, pts) => cdp2.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, id]) => ({ x, y, id: 7, radiusX: 8, radiusY: 8, force: 1 })) })
      const sx = sp.x + sp.width / 2, sy = sp.y + sp.height / 2, dir = code === 'KeyD' ? 1 : -1
      await t('touchStart', [[sx, sy]])
      for (let k = 1; k <= 6; k++) { await t('touchMove', [[sx + dir * 8 * k, sy]]); await page.waitForTimeout(30) }
      const t0 = Date.now(); while (Date.now() - t0 < ms) { await page.waitForTimeout(150); console.log(`[${name}] ${code}`, JSON.stringify(await lk())) }
      await t('touchEnd', [])
    } else {
      await page.keyboard.down(code)
      const t0 = Date.now(); while (Date.now() - t0 < ms) { await page.waitForTimeout(150); console.log(`[${name}] ${code}`, JSON.stringify(await lk())) }
      await page.keyboard.up(code)
    }
  }
  // Zig-zag across the channel onto both curls (off the deck, still on the track) for 40 s, watching the throttle.
  await page.evaluate(async () => {
    const d = (await import('/src/lib/ships/drive.ts')).shipDrive
    const p = await import('/src/lib/ships/undertow/pad.ts')
    window.__drops = []
    const tick = () => { if (p.hoverPad.locked && d.cruise < 180 && window.__drops.length < 20) window.__drops.push(new Error('cruise ' + Math.round(d.cruise)).stack); requestAnimationFrame(tick) }
    tick()
  })
  for (let n = 0; n < 14; n++) await steerKey(n % 2 ? 'KeyA' : 'KeyD', 1400)
  console.log(`[${name}] DROPS`, JSON.stringify((await page.evaluate(() => window.__drops)).slice(0, 3)))
  const stacks = await page.evaluate(() => window.__unlock)
  console.log(`[${name}] UNLOCKS ${stacks.length}`)
  for (const st of stacks.slice(0, 3)) console.log(st.split('\n').slice(0, 12).join('\n'))
  await ctx.close()
}
await browser.close()
process.exit(0)
