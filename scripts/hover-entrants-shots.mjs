/**
 * hover-entrants-shots.mjs: APSIS and NOCTURNE (and UNDERTOW for scale) on THE TIDEWAY, the way undertow-shots.mjs
 * drives UNDERTOW: a fresh load of `?ship=1&undertow=1` (preview grants only), GO, GRAVITY on, the craft's slot pressed
 * on the start line, ACCEL held (DRIVE slid up on a phone). Then the ride paused and posed for the frames:
 *   grid       on the start line, from behind (the tail lights)
 *   straight   driven down the main straight, from behind
 *   left       at 240 in a left turn, from behind: the side waves out on the outside
 *   airbrake   the right airbrake out in the CORNER 256, from behind (the tail lights brighter)
 *   seat-*     the same from the seat, and the seat's LOOK check
 *   hotbar     the bar with the three hovercraft's pictures (a desk only)
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/hover-entrants-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900);
 * CRAFT=apsis,nocturne (the default) or any of undertow, apsis, nocturne.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hover-entrants-shots'
mkdirSync(OUT, { recursive: true })
const CRAFTS = (process.env.CRAFT ?? 'apsis,nocturne').split(',').map((s) => s.trim()).filter(Boolean)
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
  check(name, 'THE TIDEWAY laid at the start, its walls given to WALK', s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  const s1 = await state()
  check(name, 'GRAVITY on, standing on the deck', s1.gravity && !s1.falling && s1.onDeck, JSON.stringify(s1))
  check(name, `${craft} on the bar`, slotKey >= 0, String(slotKey))
  await pressHornet()
  const s3 = await until((s) => s.riding, 8000)
  check(name, `${craft} sat in on the deck: on the course`, s3.seated === craft && s3.riding && s3.piece === 'HV-GATE', JSON.stringify(s3))
  const tuned = await page.evaluate(async (craft) => {
    const p = await import('/src/lib/ships/hover/profile.ts')
    return p.HOVER === p.hoverTuneOf(craft)
  }, craft)
  check(name, `the ride has ${craft}'s own knobs`, tuned)
  if (!isPhone) {
    const bar = page.locator('.hotbar, [class*="hotbar"]').first()
    if (await bar.count()) await bar.screenshot({ path: `${OUT}/${craft}-hotbar-${screenName}.png` }).catch(() => undefined)
  }
  await dismiss()
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }
  await view(true)
  await page.waitForTimeout(2500)
  await shot('grid')
  // A phone drives on UNDERTOW's pads (hud/HoverPads.tsx): DRIVE slid up, STEER nudged; a desk holds Shift.
  const padBox = async (sel) => { const el = page.locator(sel).first(); return (await el.count()) ? await el.boundingBox() : null }
  const drive = await padBox('.hoverdrive'), steerPad = await padBox('.hoverpad.hoversteer')
  if (isPhone) {
    const lever = await page.evaluate(() => [...document.querySelectorAll('.ship-throttle')].some((e) => e.getBoundingClientRect().width > 0))
    check(name, 'the pads are up: STEER on the left, DRIVE on the right, no throttle lever', !!drive && !!steerPad && drive.x > steerPad.x && !lever, JSON.stringify({ drive, steerPad, lever }))
    const look = await padBox('.hoverpad.hoverlook'), jump = await padBox('.walkside .touchpad__key--jump')
    const middle = await padBox('.racer-middle')
    // No JUMP (air only off the track's shape); over LOOK only AUTO AIRBRAKE (hud/HoverPads.tsx; APSIS's float is on STEER).
    check(name, 'LOOK inboard of DRIVE; no JUMP; AUTO AIRBRAKE over LOOK', !!look && look.x + look.width <= drive.x + 1 && !jump && !!middle && middle.y + middle.height <= look.y + 1, JSON.stringify({ look, jump, middle }))
    const floatPad = await padBox('.hoverpad.hoversteer--float')
    if (craft === 'apsis') check(name, 'STEER is the pad of two ways (the float up and down it), clear of DRIVE and on the screen', !!floatPad && floatPad.x + floatPad.width <= drive.x && floatPad.y + floatPad.height <= 915, JSON.stringify(floatPad))
    else check(name, 'STEER is one way only', !floatPad, JSON.stringify(floatPad))
    // Real touches (the phone's own pointers, two thumbs at once), never the mouse: DRIVE slid up 90 px and held.
    var cdp = await ctx.newCDPSession(page)
    var dx0 = drive.x + drive.width / 2, dy0 = drive.y + drive.height * 0.6
    var sx0 = steerPad.x + steerPad.width / 2, sy0 = steerPad.y + steerPad.height / 2
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: (type === 'touchEnd' ? [] : pts).map(([x, y, id]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) })
    var thumbs = touch
    // Every thumb lifted (a touch left out of a move is never lifted), then DRIVE alone, landed and slid up 75 px: full,
    // short of the top detent (70 px full and 16 on: lib/ships/undertow/pad.ts hoverLock).
    var driveUp = async () => {
      await touch('touchEnd', []).catch(() => undefined)
      await touch('touchStart', [[dx0, dy0, 1]])
      for (let k = 1; k <= 5; k++) { await touch('touchMove', [[dx0, dy0 - 15 * k, 1]]); await page.waitForTimeout(30) }
    }
    await driveUp()
  } else await accel(true)
  const s4 = await until((s) => s.v >= 180 || s.piece !== 'HV-GATE' && s.piece !== 'HV-ST-1024', 40000)
  if (isPhone) {
    // Both thumbs down: DRIVE held up, STEER slid a little right (the layout as it is ridden).
    const tp = await page.evaluate(async () => (await import('/src/lib/ships/undertow/pad.ts')).hoverPad.drive)
    check(name, 'DRIVE slid up asks for full drive', tp > 0.95, String(tp))
    // The second thumb on STEER, slid 24 px right while DRIVE stays held.
    await thumbs('touchStart', [[dx0, dy0 - 75, 1], [sx0, sy0, 2]])
    for (let k = 1; k <= 4; k++) { await thumbs('touchMove', [[dx0, dy0 - 75, 1], [sx0 + 6 * k, sy0, 2]]); await page.waitForTimeout(30) }
    await page.waitForTimeout(300)
    const both = await page.evaluate(async () => { const p = (await import('/src/lib/ships/undertow/pad.ts')).hoverPad; return { drive: p.drive, steer: p.steer } })
    check(name, 'both thumbs at once: DRIVE held up, STEER slid right', both.drive > 0.95 && both.steer > 0.2 && both.steer < 0.6, JSON.stringify(both))
    await shot('pads')
    await thumbs('touchMove', [[dx0, dy0 - 75, 1], [sx0, sy0, 2]])
    await driveUp()
  }
  await shot('straight')
  check(name, (isPhone ? 'DRIVE' : 'ACCEL') + ' held: speed building on the main straight', s4.v > 100 && s4.mode === 'road', JSON.stringify(s4))
  // The technique to master (lib/ships/hover/technique.ts), ridden live.
  const extra = () => page.evaluate(async () => {
    const tq = await import('/src/lib/ships/hover/technique.ts'), x = tq.hoverExtra
    const open = (await import('/src/store/walkInput.ts')).walkInputOpen(true)
    const hk = (await import('/src/lib/ships/undertow/hover.ts')).hoverKeys, u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive
    return { height: x.height, slip: x.slip * 180 / Math.PI, bottom: x.bottom, open, up: tq.heightIn.up, down: tq.heightIn.down, right: hk.right, brakeR: u.brakeR }
  })
  if (craft === 'apsis') {
    const held = []
    const press = async (up, ms) => {
      if (isPhone) {
        // A thumb on STEER slid up (or down) 110 px, past the whole float, and held there while DRIVE stays held.
        await thumbs('touchStart', [[dx0, dy0 - 75, 1], [sx0, sy0, 3]])
        for (let k = 1; k <= 11; k++) { await thumbs('touchMove', [[dx0, dy0 - 75, 1], [sx0, sy0 + (up ? -10 : 10) * k, 3]]); await page.waitForTimeout(30) }
        const t0 = Date.now()
        await page.waitForTimeout(150); held.push(await extra())
        while (Date.now() - t0 < Math.max(ms, 8000)) { const x = await extra(); if (ms < 1000 ? Date.now() - t0 >= ms : (up ? x.height > 0.995 : x.height < 0.005)) break; await page.waitForTimeout(80) }
        const sp = page.locator('.hoverpad.hoversteer').first()
        await sp.screenshot({ path: `${OUT}/${craft}-steerpad-${up ? 'high' : 'low'}-held-${screenName}.png` }).catch(() => undefined)
        await driveUp()
      } else {
        // Held until the float is there (the ride's clock runs slower than the wall's on a slow GPU), at most 8 s.
        const k = up ? 'Space' : 'KeyC'
        await page.keyboard.down(k)
        const t0 = Date.now()
        await page.waitForTimeout(150); held.push(await extra())
        while (Date.now() - t0 < Math.max(ms, 8000)) { const x = await extra(); if (ms < 1000 ? Date.now() - t0 >= ms : (up ? x.height > 0.995 : x.height < 0.005)) break; await page.waitForTimeout(80) }
        await page.keyboard.up(k)
      }
    }
    await press(true, 1300)
    const hi = await extra()
    await shot('float-high')
    await page.locator('.hoverpad.hoversteer').first().screenshot({ path: `${OUT}/${craft}-steerpad-high-${screenName}.png` }).catch(() => undefined)
    await press(false, 1400)
    const lo = await extra()
    await shot('float-low')
    await page.locator('.hoverpad.hoversteer').first().screenshot({ path: `${OUT}/${craft}-steerpad-low-${screenName}.png` }).catch(() => undefined)
    check(name, (isPhone ? 'STEER slid up and down' : 'Space and C') + ' raise the float to the top and sink it to the bottom', hi.height > 0.99 && lo.height < 0.01, JSON.stringify({ hi, lo, held }))
    await press(true, 450)
  } else if (craft === 'nocturne' && !isPhone) {
    // A tap on one airbrake swings the tail: the nose comes round ahead of the path.
    const pre = await extra()
    await page.keyboard.down('KeyE'); await page.waitForTimeout(150)
    const mid = await extra()
    // Held until the nose has swung 6 degrees (the ride's clock is slower than the wall's on a slow GPU), at most 3 s.
    let sw = mid
    for (const t0 = Date.now(); Date.now() - t0 < 3000 && sw.slip < 6; ) { await page.waitForTimeout(60); sw = await extra() }
    await shot('drift')
    await page.keyboard.up('KeyE')
    let back = await extra()
    for (const t0 = Date.now(); Date.now() - t0 < 8000 && Math.abs(back.slip) >= sw.slip / 4; ) { await page.waitForTimeout(100); back = await extra() }
    check(name, 'a tap on the right airbrake swings the nose round ahead of the path, then the path catches up', sw.slip > 5 && Math.abs(back.slip) < sw.slip / 2, JSON.stringify({ pre, mid, sw, back }))
  }
  if (!isPhone && craft !== 'apsis') {
    const before = await extra()
    // No JUMP: Space does nothing in the seat (APSIS's raises its float, above).
    await page.keyboard.press('Space'); await page.waitForTimeout(250)
    const after = await extra()
    check(name, 'Space in the seat: no jump, still on the road, the controls still open', (await state()).mode === 'road' && after.open, JSON.stringify({ before, after }))
  }
  // THE TOP DETENT (UNDERTOW round 4, shared): DRIVE pushed on past full (a phone) or Shift held (a desk) locks it at
  // full with nothing held; a slide down (or S) lets it go to a coast.
  if (isPhone) {
    await thumbs('touchEnd', []).catch(() => undefined)
    await thumbs('touchStart', [[dx0, dy0, 1]])
    for (let k = 1; k <= 10; k++) { await thumbs('touchMove', [[dx0, dy0 - 10 * k, 1]]); await page.waitForTimeout(30) }
    await thumbs('touchEnd', [])
    await page.waitForTimeout(500)
    const lk = await lockNow()
    await page.locator('.hoverdrive').first().screenshot({ path: `${OUT}/${craft}-drive-locked-${screenName}.png` }).catch(() => undefined)
    await thumbs('touchStart', [[dx0, dy0 - 40, 1]])
    for (let k = 1; k <= 4; k++) { await thumbs('touchMove', [[dx0, dy0 - 40 + 6 * k, 1]]); await page.waitForTimeout(30) }
    await thumbs('touchEnd', [])
    await page.waitForTimeout(300)
    const rel = await lockNow()
    check(name, 'DRIVE pushed on past full locks at full with the thumb gone; a slide down lets it go', lk.locked && lk.drive === 1 && !rel.locked && rel.drive === 0, JSON.stringify({ lk, rel }))
    await driveUp()
  } else {
    await page.keyboard.up('ShiftLeft')
    await page.waitForTimeout(400)
    const lk = await lockNow()
    await page.locator('.hoverdrive').first().screenshot({ path: `${OUT}/${craft}-drive-locked-${screenName}.png` }).catch(() => undefined)
    const caps = await page.evaluate(() => document.querySelector('.hoverpad__caps--drive')?.textContent ?? '')
    await letDetent()
    await page.waitForTimeout(300)
    const rel = await lockNow()
    check(name, 'Shift held locks DRIVE at full with the key let go; S lets it go; SHIFT printed on its cap', lk.locked && lk.drive === 1 && !rel.locked && rel.drive === 0 && /SHIFT/.test(caps), JSON.stringify({ lk, rel, caps }))
  }
  if (isPhone) {
    // DRIVE pulled down past its foot: both airbrakes out, the full brake.
    for (let k = 1; k <= 8; k++) { await thumbs('touchMove', [[dx0, dy0 - 75 + 25 * k, 1]]); await page.waitForTimeout(30) }
    await page.waitForTimeout(400)
    const br = await page.evaluate(async () => { const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive; const p = (await import('/src/lib/ships/undertow/pad.ts')).hoverPad; return { drive: p.drive, l: u.brakeL, r: u.brakeR } })
    check(name, 'DRIVE pulled down: both airbrakes out', br.drive < -0.9 && br.l > 0.8 && br.r > 0.8, JSON.stringify(br))
    await shot('padbrake')
    await thumbs('touchEnd', [])
  } else await accel(false)
  const put = (spec) => page.evaluate(async ([spec, craft]) => {
    const tr = await import('/src/scene/trackRide.ts')
    const st = await import('/src/lib/ships/undertow/state.ts')
    const t = tr.track, c = t.course, r = t.rider
    const pl = c.placed.find((q) => q.def.id === spec.id)
    r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = spec.s; r.w = spec.w ?? 0; r.psi = spec.psi ?? 0; r.v = spec.v ?? 256
    const u = st.undertowLive
    u.brakeL = spec.bl ?? 0; u.brakeR = spec.br ?? 0; u.turn = spec.turn ?? 0; u.slide = spec.slide ?? 0
    const tn = (await import('/src/lib/ships/hover/profile.ts')).hoverTuneOf(craft)
    u.float = spec.float ?? tn.float.height - tn.float.squat * Math.min(1, (spec.v ?? 256) / 256); u.speed = spec.v ?? 256; u.top = 256; u.squeeze = spec.squeeze ?? 0.25
    const lk = await import('/src/lib/ships/rideLook.ts')
    lk.rideLook.yaw = spec.look ?? 0; lk.rideLook.pitch = 0; lk.rideLook.held = !!spec.look
    t.paused = true
    // Posed where it was put (a step of no time only poses: lib/track/follow.ts stepRider).
    const f = await import('/src/lib/track/follow.ts')
    f.stepRider(c, t.index, r, 0, { target: r.v, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
    return pl.index
  }, [spec, craft])
  // Posed, from behind, then the same from the seat: the turns (waves out on the outside), on the floor and on a wall
  // turning toward the floor, the float at rest and low in the dip, the airbrake, the nose's speed light.
  const posed = [
    ['left', { id: 'HV-ST-1024', s: 300, w: 0, v: 240, turn: -1, slide: 0.35 }],
    ['wall', { id: 'HV-SW-512-90', s: 400, w: -34, v: 256, turn: 1, slide: -0.35 }],
    ['airbrake', { id: 'HV-CN-256-90', s: 200, w: 10, v: 230, bl: 1, br: 1, turn: 0.7 }],
  ]
  for (const [what, spec] of posed) { await put(spec); await page.waitForTimeout(2500); await shot(what) }
  await view(false)
  for (const [what, spec] of posed) { await put(spec); await page.waitForTimeout(2000); await shot('seat-' + what) }
  await put({ id: 'HV-ST-1024', s: 300, w: 0, v: 256 })
  await page.waitForTimeout(1500)
  await shot('seat-top')
  // LOOK in the seat turns the head, never the craft (owner, 2026-12-31): the ride let go for a second, stopped, with
  // the look turned 0.9 rad and held; the heading must not move.
  await put({ id: 'HV-ST-1024', s: 300, w: 0, v: 0, look: 0.9 })
  const before = await state()
  await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
  for (let i = 0; i < 10; i++) { await page.evaluate(async () => { const lk = await import('/src/lib/ships/rideLook.ts'); lk.rideLook.yaw = 0.9; lk.rideLook.held = true }); await page.waitForTimeout(100) }
  const after = await state()
  await shot('seat-look')
  check(name, 'LOOK held in the seat turns the head only: the heading stays', Math.abs(after.psi - before.psi) < 0.02 && Math.abs(after.w - before.w) < 1, JSON.stringify({ before: before.psi, after: after.psi }))
  await page.evaluate(async () => { const lk = await import('/src/lib/ships/rideLook.ts'); lk.rideLookLet() })
  await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
  if (craft === 'apsis') {
    // The corkscrew at the lowest float, at speed, ridden live from behind (owner, 2027-01-01: "when the APSIS float is
    // too low, I fall through the underside of the corkscrew"): a frame each stretch of it, held on all the way round.
    await view(true)
    await page.evaluate(async () => { const tq = await import('/src/lib/ships/hover/technique.ts'); tq.hoverExtra.height = 0; tq.heightIn.to = 0 })
    const corkAt = await put({ id: 'HV-CORK-1024', s: 4, w: 0, v: 256 })
    // A pilot holding the middle of the deck, every frame in the page (the steering as a thumb gives it: store/useShip.ts
    // pushSide), and the lowest up and any time off the road seen while in the corkscrew.
    await page.evaluate(async (corkAt) => {
      const t = (await import('/src/scene/trackRide.ts')).track, us = await import('/src/store/useShip.ts')
      const w = window
      const tr = await import('/src/scene/trackRide.ts')
      w.__cork = { on: true, low: 1, off: null, arm: 1, entered: false, trace: [], n: 0 }
      const loop = () => {
        if (!w.__cork.on) { us.pushSide(0); return }
        const r = t.rider
        us.pushSide(Math.max(-1, Math.min(1, -0.06 * r.w - 2 * Math.sin(r.psi))))
        if (r.piece === corkAt) { w.__cork.entered = true; w.__cork.arm = Math.min(w.__cork.arm, tr.trackCamArm()); w.__cork.low = Math.min(w.__cork.low, r.up[1]) }
        // Past the corkscrew (on the road onto a later piece) the watch ends: this is the corkscrew's check, and its
        // pilot only holds the middle, no racing line for the turns after it.
        if (w.__cork.entered && r.mode === 'road' && r.piece > corkAt) { w.__cork.on = false; us.pushSide(0); return }
        // Off the road anywhere from the corkscrew's start on (in the air the ride may count another piece).
        if (w.__cork.entered && r.mode !== 'road' && !w.__cork.off) w.__cork.off = { piece: r.piece, s: Math.round(r.s), w: Math.round(r.w), v: Math.round(r.v), mode: r.mode }
        if (w.__cork.entered && w.__cork.n++ % 6 === 0 && w.__cork.trace.length < 80) w.__cork.trace.push([r.piece, Math.round(r.s), Math.round(r.w), Math.round(r.v), r.mode[0], Math.round(r.up[1] * 100) / 100])
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
      t.paused = false
    }, corkAt)
    if (isPhone) await driveUp(); else await accel(true)
    const strip = []
    let lowestUp = 1, offRoad = null
    for (const at of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
      const t0 = Date.now()
      let st = await state()
      while (Date.now() - t0 < 20000) {
        st = await state()
        const info = await page.evaluate(async () => { const t = (await import('/src/scene/trackRide.ts')).track, r = t.rider; return { piece: r.piece, s: r.s, L: t.course.placed[r.piece].L, up: r.up[1], mode: r.mode, w: r.w } })
        if (info.piece !== corkAt || info.s / info.L >= at) break
        await page.waitForTimeout(40)
      }
      strip.push({ at, v: st.v, mode: st.mode, w: st.w })
      await shot(`cork-${Math.round(at * 100)}`)
    }
    const seen = await page.evaluate(() => { const c = window.__cork; c.on = false; return { low: c.low, off: c.off, arm: c.arm, trace: c.trace } })
    console.log(`[${name}] the corkscrew's trace (piece, s, w, v, mode, up): ${JSON.stringify(seen.trace)}`)
    console.log(`[${name}] the corkscrew: the chase arm kept ${seen.arm.toFixed(2)} at its shortest (lib/track/camClear.ts)`)
    lowestUp = seen.low; offRoad = seen.off
    const fl = await page.evaluate(async () => (await import('/src/lib/ships/undertow/state.ts')).undertowLive.float)
    check(name, 'the corkscrew at the lowest float at speed: held on all the way round, upside down at its middle', offRoad === null && lowestUp < -0.9, JSON.stringify({ strip, lowestUp, offRoad, float: fl }))
    if (isPhone) await thumbs('touchEnd', []).catch(() => undefined); else await accel(false)
    await page.evaluate(async () => { (await import('/src/lib/ships/hover/technique.ts')).heightIn.to = null })
  }
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
