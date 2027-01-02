/**
 * racer-r6-shots.mjs: the three racers (UNDERTOW, APSIS, NOCTURNE) after round 6 on THE TIDEWAY, the way
 * hover-entrants-shots.mjs drives them (a fresh `?ship=1&undertow=1`, GO, GRAVITY on, the craft's hotbar key pressed on
 * the start line). Checked and drawn:
 *   grid       from behind on the start line, the whole HUD
 *   h-flipped  a desk: H flips AUTO AIRBRAKE (the switch prints H, shows the new state, kept on the device); H again
 *              flips it back; typed into a text field, H is a letter and flips nothing
 *   controls   a desk: the menu's Controls panel, the seat's keys under the craft's name, H among them
 *   on-curl    DRIVE locked at full (Shift held on a desk, the lever pushed past full on a phone), then off the deck onto
 *              the curl at 250 and back, APSIS at its lowest float: throttle 1.0 and locked every sample, no bottoming out
 *   speed      the speedometer's digits against the ride's own speed, flat out on the straight; APSIS at its highest
 *              float still reaches 256 (high-float-256), slower
 *   seat       the seat view parked
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/racer-r6-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900);
 * CRAFT=undertow,apsis,nocturne (the default).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/racer-r6-shots'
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
  const lockNow = () => page.evaluate(async () => { const p = await import('/src/lib/ships/undertow/pad.ts'); return { locked: p.hoverPad.locked, drive: p.hoverDrive() } })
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
  check(name, `${craft} on the bar at key ${slotKey + 1}`, slotKey >= 0, String(slotKey + 1))
  await pressHornet()
  const s3 = await until((s) => s.riding, 8000)
  check(name, `key ${slotKey + 1} seats ${craft} on the course`, s3.seated === craft && s3.riding, JSON.stringify(s3))
  await dismiss()
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }
  await view(true)
  await page.waitForTimeout(2000)
  await shot('grid')
  const sw = page.locator('.autobrake').first()
  const swOn = async () => (await sw.getAttribute('aria-checked')) === 'true'
  const defOn = await swOn()
  check(name, `AUTO AIRBRAKE starts ${isPhone ? 'on (a touch screen)' : 'off (a desk)'}`, defOn === isPhone, String(defOn))
  const cap = await page.evaluate(() => [...document.querySelectorAll('.autobrake .terrain-key')].map((k) => { const b = k.getBoundingClientRect(); return { t: k.textContent, vis: b.width > 0 && b.height > 0 && b.right <= innerWidth && b.bottom <= innerHeight } }))
  if (!isPhone) {
    check(name, 'the switch prints its key, H', cap.length === 1 && cap[0].t === 'H' && cap[0].vis, JSON.stringify(cap))
    await page.keyboard.press('KeyH')
    await page.waitForTimeout(300)
    const kept = await page.evaluate(() => localStorage.getItem('onosendai:autoAirbrake'))
    check(name, 'H flips AUTO AIRBRAKE, the switch shows it, kept on this device', (await swOn()) === !defOn && kept === (!defOn ? '1' : '0'), JSON.stringify({ on: await swOn(), kept }))
    await shot('h-flipped')
    await page.keyboard.press('KeyH')
    await page.waitForTimeout(300)
    check(name, 'H again flips it back', (await swOn()) === defOn)
    // Typing: a text field with the focus (the chat line's case), H is a letter.
    await page.evaluate(() => { const i = document.createElement('input'); i.id = '__typing'; i.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999'; document.body.appendChild(i); i.focus() })
    await page.keyboard.type('hhh')
    await page.waitForTimeout(300)
    const typed = await page.evaluate(() => document.getElementById('__typing').value)
    check(name, 'typing in a text field: H is a letter, the switch stays', typed === 'hhh' && (await swOn()) === defOn, JSON.stringify({ typed, on: await swOn() }))
    await page.evaluate(() => document.getElementById('__typing').remove())
    // The Controls panel lists the seat's keys (the menu's CONTROLS).
    await page.keyboard.press('KeyM')
    await page.waitForTimeout(1200)
    const rows = await page.evaluate(() => { const p = document.querySelector('.panel--controls'); if (!p) return null; return { head: p.querySelector('h2')?.textContent, rows: [...p.querySelectorAll('.keys > div')].map((d) => d.querySelector('dt')?.textContent + ' = ' + d.querySelector('dd')?.textContent) } })
    console.log(`[${name}] controls panel`, JSON.stringify(rows))
    if (rows) {
      check(name, 'the Controls panel lists H: AUTO AIRBRAKE on / off under the craft\'s name', rows.head === craft.toUpperCase() && rows.rows.includes('H = AUTO AIRBRAKE on / off'), JSON.stringify(rows))
      const panel = page.locator('.panel--controls').first()
      await panel.scrollIntoViewIfNeeded().catch(() => {})
      await shot('controls')
    }
    await page.keyboard.press('KeyM')
    await page.waitForTimeout(800)
  } else check(name, 'no key cap on a phone', cap.length === 0, JSON.stringify(cap))
  // FULL THROTTLE off the deck: DRIVE locked in its detent (Shift held on a desk, the lever pushed past full on a phone),
  // then across onto the curl and back at 250, APSIS at its lowest float (the worst case before).
  const lk = () => page.evaluate(async () => { const p = await import('/src/lib/ships/undertow/pad.ts'); const tr = (await import('/src/scene/trackRide.ts')).track; const te = await import('/src/lib/ships/hover/technique.ts'); return { locked: p.hoverPad.locked, drive: p.hoverDrive(), w: +tr.rider.w.toFixed(1), v: +tr.rider.v.toFixed(1), mode: tr.rider.mode, bottom: +te.hoverExtra.bottom.toFixed(2) } })
  if (isPhone) {
    const drive = await page.locator('.hoverdrive').first().boundingBox()
    const cdp = await ctx.newCDPSession(page)
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 })) })
    const x0 = drive.x + drive.width / 2, y0 = drive.y + drive.height * 0.6
    await touch('touchStart', [[x0, y0]])
    for (let k = 1; k <= 10; k++) { await touch('touchMove', [[x0, y0 - 12 * k]]); await page.waitForTimeout(40) }
    await page.waitForTimeout(300)
    await touch('touchEnd', [])
  } else {
    await page.keyboard.down('ShiftLeft')
    for (const t0 = Date.now(); Date.now() - t0 < 6000; ) { await page.waitForTimeout(100); if ((await lk()).locked) break }
    await page.keyboard.up('ShiftLeft')
  }
  check(name, 'DRIVE locked at full', (await lk()).locked, JSON.stringify(await lk()))
  // Up to speed first (the speed asked climbs at CLIMB's rate once locked), so the run starts flat out.
  await until((s) => s.v >= 240, 45000)
  await page.evaluate(async () => {
    const te = await import('/src/lib/ships/hover/technique.ts')
    te.heightIn.to = null; te.hoverExtra.height = 0
    const tr = await import('/src/scene/trackRide.ts')
    const t = tr.track, c = t.course, r = t.rider
    const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')
    r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = 40; r.w = 0; r.psi = 0.14; r.v = 250
    t.paused = false
  })
  const trace = []
  let turned = false, shotCurl = false
  for (const t0 = Date.now(); Date.now() - t0 < 60000; ) {
    const x = await lk()
    trace.push(x)
    // The pilot's line held: out at 8 degrees until past 40 across, then back at 8 degrees until the deck's middle.
    if (!turned && x.w > 40) turned = true
    await page.evaluate(async (back) => { (await import('/src/scene/trackRide.ts')).track.rider.psi = back ? -0.14 : 0.14 }, turned)
    // The ride held still for the picture (a slow runner's screenshot takes seconds), then on again.
    if (turned && !shotCurl) { shotCurl = true; const hold = (p) => page.evaluate(async (p) => { (await import('/src/scene/trackRide.ts')).track.paused = p }, p); await hold(true); await shot('on-curl'); await hold(false) }
    if (turned && x.w < 12) { await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.rider.psi = 0 }); trace.push(await lk()); break }
    await page.waitForTimeout(40)
  }
  const most = Math.max(...trace.map((x) => x.w)), low = Math.min(...trace.map((x) => x.v))
  console.log(`[${name}] off the deck`, JSON.stringify(trace))
  check(name, 'went onto the curl (past 24) and back to the deck', most > 36 && Math.abs(trace.at(-1).w) < 24, `most ${most}, end ${trace.at(-1).w}`)
  check(name, 'throttle 1.0 and locked every sample there and back', trace.every((x) => x.locked && x.drive === 1), JSON.stringify(trace.filter((x) => !x.locked || x.drive !== 1)))
  check(name, 'never bottomed out on the curl, the speed kept', trace.every((x) => x.bottom === 0) && low > 235, `lowest ${low}`)
  // The speedometer reads the speed the craft moves at (the owner's cue): its digits against the ride's own speed.
  const readout = () => page.evaluate(async () => { const n = document.querySelector('.ship-speed__n'); const tr = (await import('/src/scene/trackRide.ts')).track; return { shown: n ? parseInt(n.textContent.replace(/[^0-9]/g, ''), 10) : NaN, v: tr.rider.v } })
  const straight = (v) => page.evaluate(async (v) => { const tr = await import('/src/scene/trackRide.ts'); const t = tr.track, c = t.course, r = t.rider; const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024'); r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = 40; r.w = 0; r.psi = 0; if (v !== null) r.v = v; t.paused = false }, v)
  await straight(null)
  await page.waitForTimeout(600)
  const reads = []
  for (let k = 0; k < 10; k++) { reads.push(await readout()); await page.waitForTimeout(150) }
  check(name, 'the speedometer reads the speed it moves at (within 3 g/s)', reads.filter((x) => Math.abs(x.shown - x.v) <= 3).length >= 8, JSON.stringify(reads.map((x) => [x.shown, +x.v.toFixed(1)])))
  if (craft === 'apsis') {
    // FLOAT HEIGHT at its highest: slower to climb, never capped: 256 on the readout and in fact.
    await page.evaluate(async () => { const te = await import('/src/lib/ships/hover/technique.ts'); te.heightIn.to = null; te.hoverExtra.height = 1 })
    await straight(190)
    let top = { shown: 0, v: 0 }
    for (const t0 = Date.now(); Date.now() - t0 < 30000; ) { top = await readout(); if (top.v >= 255 && top.shown >= 255) break; await page.waitForTimeout(100) }
    check(name, 'at the highest float it still reaches 256, and reads it', top.v >= 255 && top.shown >= 254, JSON.stringify(top))
    await shot('high-float-256')
    await page.evaluate(async () => { (await import('/src/lib/ships/hover/technique.ts')).hoverExtra.height = 0.4 })
  }
  await view(false)
  await page.waitForTimeout(2000)
  await shot('seat')
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
