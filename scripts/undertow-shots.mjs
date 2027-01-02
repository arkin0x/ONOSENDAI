/**
 * undertow-shots.mjs: UNDERTOW on THE TIDEWAY (?undertow=1: lib/ships/undertow/, lib/track/hoverKit.ts) played through
 * the real input path as far as it goes: a fresh load of `?ship=1&undertow=1` (preview grants only), GO, GRAVITY on,
 * UNDERTOW's slot pressed on the start line, ACCEL held. Then, for the frames only, the ride paused and put at a place
 * of the course (scene/trackRide.ts track.rider, track.paused), the way track-course-shots' put does:
 *   grid       on the start line, from behind
 *   straight   ACCEL held down the main straight, from behind
 *   sweeper    at 256 through SWEEPER 512, high on the outer wall
 *   airbrake   the right airbrake out in the CORNER 256
 *   cork       upside down in the CORKSCREW
 *   bank       on the BANK 512
 *   seat       the seat view on the straight at 224 (the HUD, THE KEEL)
 *   seatbrake  the seat view with the left airbrake out
 *   (seat, SHOT_PART=seat) the cab from within: forward, up, left, right, back and down from the seat, parked, 128, 256,
 *   an airbrake out, and the Cyber Hornet's seat beside it
 *   (round 4, SHOT_PART=r4) DRIVE's top detent (a thumb, or W and SHIFT, then a slide down or S); a curled wall ridden
 *   free against the hull at its rim scraping; the camera through the corkscrew from behind, never in the geometry
 *   (round 3) the cluster checked from behind and from the seat; a desk's keys (W set, A, S, Space); a hard landing, a
 *   wall scrape, parked and 128 and 256 from the seat, the black sun; a touch screen laptop switching to the finger
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/undertow-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/undertow-shots'
const PART = process.env.SHOT_PART ?? ''
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  // A narrower phone, only when asked for by name (SHOT_SCREEN=390x844).
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, asked: true },
  // A touch screen laptop: a fine main pointer (a trackpad) and a touch screen as well (owner, 2027-01-01).
  { name: '1280x800-hybrid', viewport: { width: 1280, height: 800 }, hasTouch: true, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => (process.env.SHOT_SCREEN ? x.name === process.env.SHOT_SCREEN : !x.asked))) {
  const { name, asked: _asked, ...opts } = screen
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
  const hybrid = name.endsWith('hybrid')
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
  check(name, 'THE TIDEWAY laid at the start, its walls given to WALK', s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  const s1 = await state()
  check(name, 'GRAVITY on, standing on the deck', s1.gravity && !s1.falling && s1.onDeck, JSON.stringify(s1))
  check(name, 'UNDERTOW on the bar', slotKey >= 0, String(slotKey))
  await pressHornet()
  const s3 = await until((s) => s.riding, 8000)
  check(name, 'UNDERTOW sat in on the deck: on the course', s3.seated === 'undertow' && s3.riding && s3.piece === 'HV-GATE', JSON.stringify(s3))
  await dismiss()
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }
  const padBox = async (sel) => { const el = page.locator(sel).first(); return (await el.count()) ? await el.boundingBox() : null }
  const visible = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].some((e) => e.getBoundingClientRect().width > 0), sel)
  const overlap = (a, b) => !!a && !!b && a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5
  /** The right-hand cluster: STEER left, LOOK inboard of DRIVE, their feet on one line, nothing overlapping, no JUMP. */
  const cluster = async (where) => {
    const steerPad = await padBox('.hoverpad.hoversteer'), drive = await padBox('.hoverdrive'), look = await padBox('.hoverpad.hoverlook')
    const speed = await padBox('.ship-speed'), ball = await visible('.orbsquare.walklook'), jump = await visible('.walkside .touchpad__key--jump'), accelKey = await visible('.walkside .touchpad__key--down')
    const ok = !!steerPad && !!drive && !!look && look.x + look.width <= drive.x + 0.5 && Math.abs(look.y + look.height - (drive.y + drive.height)) < 1.5 && !overlap(look, drive) && !overlap(look, steerPad) && !overlap(look, speed) && !overlap(drive, speed) && !ball && !jump && !accelKey
    check(name, `${where}: STEER, then LOOK and DRIVE as one cluster (feet aligned, no overlaps, no JUMP, no ACCEL, no old ball)`, ok, JSON.stringify({ steerPad, look, drive, speed, ball, jump, accelKey }))
  }
  await view(true)
  await page.waitForTimeout(2500)
  // Frames drawn, not time: a runner's page draws nothing for a while after a picture.
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), n)
  if (PART === 'seat') {
    // (seat, owner 2027-01-01: "the Cyber Hornet first person view is really well done, so use that as a model") The
    // cab from within: looking forward, up, left, right and back from the seat on the main straight, parked, at 128 and
    // at 256, an airbrake out; then the Cyber Hornet's own seat beside it, for the comparison.
    const pose = (spec) => page.evaluate(async (spec) => {
      const tr = await import('/src/scene/trackRide.ts')
      const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive
      const t = tr.track, c = t.course, r = t.rider
      const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')
      r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = 300; r.w = 0; r.psi = 0; r.v = spec.v
      u.brakeL = spec.bl ?? 0; u.brakeR = spec.br ?? 0; u.turn = 0; u.slide = 0
      u.float = 0.9 - 0.3 * Math.min(1, spec.v / 256); u.speed = spec.v; u.top = 256; u.squeeze = 0.25; u.accel = spec.v === 0 ? 0 : 1; u.scrape = 0
      const lk = (await import('/src/lib/ships/rideLook.ts')).rideLook
      lk.yaw = spec.yaw ?? 0; lk.pitch = spec.pitch ?? 0; lk.held = !!(spec.yaw || spec.pitch)
      t.paused = true
      const f = await import('/src/lib/track/follow.ts')
      f.stepRider(c, t.index, r, 0, { target: r.v, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
    }, spec)
    await view(false)
    const cost = await page.evaluate(async () => { const c = (await import('/src/lib/ships/undertow/undertowCockpit.ts')).buildUndertowCockpit(); const s = c.stats(); c.dispose(); return s })
    console.log(`[${name}] the seat as built: ${JSON.stringify(cost)}`)
    check(name, 'the seat is built: its parts counted', cost.draws > 0 && cost.triangles > 0, JSON.stringify(cost))
    const looks = [
      ['seat-fwd', { v: 128 }], ['seat-up', { v: 128, pitch: 0.8 }], ['seat-left', { v: 128, yaw: -1.4 }], ['seat-right', { v: 128, yaw: 1.4 }],
      ['seat-back', { v: 128, yaw: 2.9 }], ['seat-down', { v: 128, pitch: -0.6 }], ['seat-park', { v: 0 }], ['seat-brake', { v: 200, bl: 1, br: 1 }], ['seat-brake-left', { v: 200, bl: 1 }], ['seat-v256', { v: 256 }],
    ]
    for (const [what, spec] of looks) {
      // set twice with frames between: the look is held where it is put, and a slow runner has drawn it before the picture
      await pose(spec); await frames(30); await pose(spec); await frames(8)
      await shot(what)
      await frames(4)
    }
    // The Cyber Hornet's seat, the model: out of UNDERTOW where it stands and into the Hornet on the same deck.
    const hornet = await page.evaluate(async () => {
      try {
        const lk = await import('/src/lib/ships/rideLook.ts'); lk.rideLookReset()
        const tr = await import('/src/scene/trackRide.ts'); tr.track.paused = false
        const t = (await import('/src/store/useTerrain.ts')).useTerrain
        const { HORNET } = await import('/src/lib/ships/shipDef.ts')
        await (await import('/src/lib/ships/hornet/data.ts')).loadHornet()
        const sh = await import('/src/store/useShip.ts')
        sh.exitShip()
        await new Promise((r) => setTimeout(r, 2000))
        const i = t.getState().inventory.hotbar.indexOf(HORNET.itemId)
        if (i < 0) return 'not on the bar'
        t.getState().selectSlot(i)
        await new Promise((r) => setTimeout(r, 800))
        ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
        await new Promise((r) => setTimeout(r, 1500))
        if (!sh.useShip.getState().seated) sh.enterShip(HORNET)
        await new Promise((r) => setTimeout(r, 3500))
        return sh.useShip.getState().seated?.id ?? 'not seated'
      } catch (e) { return `failed: ${e?.message ?? e}` }
    })
    console.log(`[${name}] the Cyber Hornet for the comparison: ${hornet}`)
    if (hornet === 'hornet') { await view(false); await frames(60); await shot('hornet-seat-fwd') }
    console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
    await ctx.close()
    continue
  }
  if (PART === 'r4') {
    // (round 4, owner 2027-01-01) THE TOP DETENT on DRIVE; the edge scrapes and the walls ride free; the camera through
    // the corkscrew never eaten.
    const lockNow = () => page.evaluate(async () => { const p = await import('/src/lib/ships/undertow/pad.ts'); const f = (await import('/src/lib/ships/flight.ts')).shipFlight; const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive; return { locked: p.hoverPad.locked, drive: p.hoverDrive(), asked: Math.round(f.asked), speed: Math.round(f.speed), brakes: Math.round(Math.max(u.brakeL, u.brakeR) * 100) / 100 } })
    const drive = await padBox('.hoverdrive')
    if (isPhone || hybrid) {
      const cdp = await ctx.newCDPSession(page)
      const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }] })
      const x0 = drive.x + drive.width / 2, y0 = drive.y + drive.height * 0.62
      await tp('touchStart', x0, y0)
      for (let k = 1; k <= 10; k++) { await tp('touchMove', x0, y0 - 10 * k); await page.waitForTimeout(30) }
      await tp('touchEnd', x0, y0)
      await frames(60)
      const lk = await lockNow()
      check(name, 'DRIVE pushed on past full drops into the top detent: full with the thumb gone', lk.locked && lk.drive === 1, JSON.stringify(lk))
      await shot('drive-locked')
      await tp('touchStart', x0, y0 - 40)
      let during = null
      for (let k = 1; k <= 4; k++) { await tp('touchMove', x0, y0 - 40 + 6 * k); await frames(3); during = await lockNow() }
      await tp('touchEnd', x0, y0)
      await frames(30)
      const rel = await lockNow()
      check(name, 'a slide down on DRIVE lets the detent go: a coast, no brake while that slide lasts, nothing asked after', !rel.locked && rel.drive === 0 && during.drive === 0 && during.brakes < 0.3, JSON.stringify({ during, rel }))
      await shot('drive-released')
    } else {
      await page.keyboard.down('KeyW')
      await frames(90)
      await page.keyboard.up('KeyW')
      await frames(30)
      const lk = await lockNow()
      check(name, 'W held at full a moment drops DRIVE into the top detent: full with W let go', lk.locked && lk.drive === 1, JSON.stringify(lk))
      await shot('drive-locked')
      await page.keyboard.down('KeyS'); await frames(8)
      const during = await lockNow()
      await page.keyboard.up('KeyS')
      await frames(30)
      const rel = await lockNow()
      check(name, 'S lets the detent go: a coast, no brake while that press lasts, nothing asked after', !rel.locked && rel.drive === 0 && during.drive === 0 && during.brakes < 0.3, JSON.stringify({ during, rel }))
      await shot('drive-released')
      await page.keyboard.down('ShiftLeft'); await frames(90); await page.keyboard.up('ShiftLeft'); await frames(20)
      const sh = await lockNow()
      check(name, 'SHIFT held at full a moment locks it the same way', sh.locked && sh.drive === 1, JSON.stringify(sh))
      await page.keyboard.down('KeyS'); await frames(8); await page.keyboard.up('KeyS')
    }
    // The edge scrapes, the walls ride free: the ride running, set on a curled wall well short of its rim, then with the
    // hull at the rim; the strongest scrape over 40 frames and the speed's change.
    const ride = (spec) => page.evaluate(async (spec) => {
      const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts'), u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive
      const p = await import('/src/lib/ships/undertow/pad.ts')
      const t = tr.track, c = t.course, r = t.rider
      const pl = c.placed.find((q) => q.def.id === spec.id)
      const rim = f.edgeGap(pl, spec.s, 0).gap
      p.hoverPad.locked = true
      r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = spec.s; r.w = spec.rim ? rim - spec.rim : spec.w; r.psi = spec.psi ?? 0; r.v = 240
      t.paused = false
      // Only the frames the hull is clear of the rim by more than its half width count for the wall (it drifts up the curl).
      const clear = rim - 2.7 - 1
      let most = 0, mostWall = 0, wallFrames = 0, wMost = r.w
      const v0 = r.v
      for (let i = 0; i < 40; i++) {
        await new Promise((q) => requestAnimationFrame(q))
        most = Math.max(most, u.scrape); wMost = Math.max(wMost, r.w)
        if (r.w < clear && r.w > 24) { wallFrames++; mostWall = Math.max(mostWall, u.scrape) }
      }
      return { rim: Math.round(rim), w: Math.round(r.w), wMost: Math.round(wMost), most: Math.round(most * 100) / 100, mostWall: Math.round(mostWall * 100) / 100, wallFrames, v0, v: Math.round(r.v), mode: r.mode }
    }, spec)
    // The pictures held (the ride paused) where each check rode: high on the curl, then the hull on the rim, scraping.
    const hold = (w, scrape) => page.evaluate(async ([w, scrape]) => {
      const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts'), u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive
      const t = tr.track, c = t.course, r = t.rider
      const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')
      r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = 200; r.w = w < 0 ? f.edgeGap(pl, 200, 0).gap + w : w; r.psi = 0; r.v = 240
      t.paused = true
      f.stepRider(c, t.index, r, 0, { target: r.v, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
      u.scrape = scrape; u.scrapeSide = scrape ? 1 : 0
    }, [w, scrape])
    const wall = await ride({ id: 'HV-ST-1024', s: 200, w: 34, psi: 0 })
    await hold(46, 0); await frames(30); await shot('wall-ride')
    check(name, 'up a curled wall, short of its rim: no scrape (and the drive kept on, the speed with it)', wall.wallFrames >= 5 && wall.mostWall === 0 && wall.mode === 'road', JSON.stringify(wall))
    const edge = await ride({ id: 'HV-ST-1024', s: 200, rim: 1.2, psi: 0.04 })
    for (let i = 0; i < 8; i++) { await hold(-1.35, edge.most); await frames(4) }
    await shot('edge-scrape')
    check(name, 'the hull at the rim: the scrape struck and the speed lost', edge.most > 0.3, JSON.stringify(edge))
    // The corkscrew from behind at 256, the ride running: every frame's camera out of the course's geometry.
    await page.evaluate(async () => {
      const tr = await import('/src/scene/trackRide.ts'), t = tr.track, c = t.course, r = t.rider
      const pl = c.placed.find((q) => q.def.id === 'HV-CORK-1024')
      r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = 0; r.w = 0; r.psi = 0; r.v = 256
      t.paused = false
    })
    // Every frame of the pass, the ride running from the corkscrew's start until it leaves it: the camera in course space.
    const inside = `async (stop) => {
      const tr = await import('/src/scene/trackRide.ts'), cc = await import('/src/lib/track/camClear.ts')
      const t = tr.track, inv = t.M.clone().invert()
      let eaten = 0, seen = 0, least = 1
      for (let i = 0; i < stop; i++) {
        await new Promise((q) => requestAnimationFrame(() => setTimeout(q, 0)))
        const cam = window.__camera
        if (!cam || !t.riding || t.course.placed[t.rider.piece].def.id !== 'HV-CORK-1024') { if (seen) break; continue }
        const p = cam.position.clone().applyMatrix4(inv)
        seen++
        if (cc.camInside(t.index, [p.x, p.y, p.z])) eaten++
        least = Math.min(least, tr.trackCamArm())
      }
      return { eaten, seen, least }
    }`
    const run = await page.evaluate(`(${inside})(900)`)
    check(name, 'through the corkscrew from behind at 256, every frame: the camera never in the course\'s geometry', run.seen >= 10 && run.eaten === 0, JSON.stringify(run))
    // And a strip: the craft put at stations round the twist (paused), the camera settled, its place checked and drawn.
    let eaten = 0, seen = 0, least = 1
    for (const [k, f] of [[1, 0.15], [2, 0.35], [3, 0.5], [4, 0.65], [5, 0.85]]) {
      await page.evaluate(async (f) => {
        const tr = await import('/src/scene/trackRide.ts'), t = tr.track, c = t.course, r = t.rider
        const pl = c.placed.find((q) => q.def.id === 'HV-CORK-1024')
        r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = f * pl.L; r.w = 0; r.psi = 0; r.v = 256
        t.paused = true
      }, f)
      await frames(40)
      const got = await page.evaluate(`(${inside})(6)`)
      eaten += got.eaten; seen += got.seen; least = Math.min(least, got.least)
      await shot(`cork-${k}`)
    }
    await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
    check(name, 'the corkscrew strip (5 stations round the twist): the camera never in the course\'s geometry', seen >= 15 && eaten === 0, JSON.stringify({ seen, eaten, least }))
    // The antigrav field never through the hull (hover-entrants cb42aadfe): the chase view, then LOOK tipped right over
    // the craft (the camera above it, looking down), at rest and at speed.
    for (const [what, v, pitch] of [['field-chase', 200, 0], ['field-above', 200, -1.2], ['field-above-rest', 0, -1.2]]) {
      await page.evaluate(async ([v, pitch]) => {
        const tr = await import('/src/scene/trackRide.ts'), t = tr.track, c = t.course, r = t.rider
        const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')
        const p = await import('/src/lib/ships/undertow/pad.ts'); p.hoverPad.locked = false
        r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = 300; r.w = 0; r.psi = 0; r.v = v
        const lk = await import('/src/lib/ships/rideLook.ts'); lk.rideLook.yaw = 0; lk.rideLook.pitch = pitch; lk.rideLook.held = pitch !== 0
        t.paused = true
      }, [v, pitch])
      for (let i = 0; i < 6; i++) { await page.evaluate(async (pitch) => { const lk = await import('/src/lib/ships/rideLook.ts'); lk.rideLook.pitch = pitch; lk.rideLook.held = pitch !== 0 }, pitch); await frames(10) }
      await shot(what)
    }
    await page.evaluate(async () => { (await import('/src/lib/ships/rideLook.ts')).rideLookLet(); (await import('/src/scene/trackRide.ts')).track.paused = false })
    // The airbrakes' chevrons by the seat's speed (hud.ts airbrakeChevrons): the left out, the right half out, then both in.
    await view(false)
    const chev = []
    for (const [what, l, r] of [['seat-chevrons', 1, 0.5], ['seat-chevrons-in', 0, 0]]) {
      for (let i = 0; i < 6; i++) {
        await page.evaluate(async ([l, r]) => {
          const tr = await import('/src/scene/trackRide.ts'), t = tr.track, c = t.course, rd = t.rider
          const pl = c.placed.find((q) => q.def.id === 'HV-ST-1024')
          rd.mode = 'road'; rd.face = 'top'; rd.piece = pl.index; rd.s = 300; rd.w = 0; rd.psi = 0; rd.v = 200
          t.paused = true
          const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive; u.brakeL = l; u.brakeR = r
        }, [l, r])
        await frames(4)
      }
      await page.waitForTimeout(200)
      chev.push(await page.evaluate(() => { const p = [...document.querySelectorAll('.ship-screen-hud polygon')]; return p.map((e) => e.getAttribute('fill')) }))
      await shot(what)
    }
    check(name, 'the seat\'s airbrake chevrons: the left lit amber, the right half, then both faint when in', chev[0].length === 2 && /255,176,0,1/.test(chev[0][0]) && /255,176,0/.test(chev[0][1]) && chev[1].every((f) => f === 'none'), JSON.stringify(chev))
    await view(true)
    await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
    console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
    await ctx.close()
    continue
  }
  await shot('grid')
  await cluster('behind')
  const caps = await visible('.hoverpad__caps')
  if (hybrid) {
    // Whatever the pads show before any press, W drives a touch laptop: the keys ask whenever no pointer holds DRIVE.
    await page.keyboard.down('KeyW')
    const kwNow = () => page.evaluate(async () => ({ drive: (await import('/src/lib/ships/undertow/pad.ts')).hoverDrive(), accel: (await import('/src/lib/ships/flight.ts')).shipFlight.accel ?? 0 }))
    let kw = await kwNow()
    for (const t0 = Date.now(); Date.now() - t0 < 6000 && !(kw.drive === 1 && kw.accel > 0.5);) { await page.waitForTimeout(80); kw = await kwNow() }
    await page.keyboard.up('KeyW')
    check(name, 'a touch laptop: W drives before any press, the pads up or not', kw.drive === 1 && kw.accel > 0.5, JSON.stringify({ ...kw, caps }))
  } else check(name, isPhone ? 'a phone prints no keys on the pads' : 'a mouse and keys: the keys printed on the pads, no key strip, no desk lever', isPhone ? !caps : caps && !(await visible('.terrain-shipkeys')) && !(await visible('.ship-throttle-desk')), JSON.stringify({ caps }))
  const drive = await padBox('.hoverdrive'), steerPad = await padBox('.hoverpad.hoversteer')
  let cdp, dx0, dy0, sx0, sy0, thumbs
  if (isPhone || hybrid) {
    cdp = await ctx.newCDPSession(page)
    dx0 = drive.x + drive.width / 2; dy0 = drive.y + drive.height * 0.6
    sx0 = steerPad.x + steerPad.width / 2; sy0 = steerPad.y + steerPad.height / 2
    thumbs = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: (type === 'touchEnd' ? [] : pts).map(([x, y, id]) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })) })
  }
  if (hybrid) {
    // The first real touch on DRIVE: the finger's controls at once (no key caps), and the slide drives.
    await thumbs('touchStart', [[dx0, dy0, 1]])
    for (let k = 1; k <= 6; k++) { await thumbs('touchMove', [[dx0, dy0 - 15 * k, 1]]); await page.waitForTimeout(30) }
    await page.waitForTimeout(400)
    const hy = await page.evaluate(async () => ({ drive: (await import('/src/lib/ships/undertow/pad.ts')).hoverPad.drive, finger: (await import('/src/hooks/useFingerInput.ts')).fingerInput() }))
    const capsOff = !(await visible('.hoverpad__caps'))
    check(name, 'a touch laptop: the first touch on DRIVE drives, and the pads switch to the finger (no key caps)', hy.drive > 0.9 && hy.finger && capsOff, JSON.stringify({ ...hy, capsOff }))
    await shot('hybrid-touch')
    await thumbs('touchEnd', [])
    await page.waitForTimeout(300)
    // A real mouse press back on the scene: the keys' pads again.
    await page.mouse.click(640, 300)
    await page.waitForTimeout(500)
    check(name, 'a touch laptop: a mouse press brings the key caps back', await visible('.hoverpad__caps'))
    await shot('hybrid-mouse')
    console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
    await ctx.close()
    continue
  }
  if (isPhone) {
    await thumbs('touchStart', [[dx0, dy0, 1]])
    for (let k = 1; k <= 6; k++) { await thumbs('touchMove', [[dx0, dy0 - 15 * k, 1]]); await page.waitForTimeout(30) }
  } else await page.keyboard.down('KeyW')
  const s4 = await until((s) => s.v >= 180 || s.piece !== 'HV-GATE' && s.piece !== 'HV-ST-1024', 40000)
  if (isPhone) {
    const tp = await page.evaluate(async () => (await import('/src/lib/ships/undertow/pad.ts')).hoverPad.drive)
    check(name, 'DRIVE slid up asks for full drive', tp > 0.95, String(tp))
    await thumbs('touchStart', [[dx0, dy0 - 90, 1], [sx0, sy0, 2]])
    for (let k = 1; k <= 4; k++) { await thumbs('touchMove', [[dx0, dy0 - 90, 1], [sx0 + 6 * k, sy0, 2]]); await page.waitForTimeout(30) }
    await page.waitForTimeout(300)
    const both = await page.evaluate(async () => { const p = (await import('/src/lib/ships/undertow/pad.ts')).hoverPad; return { drive: p.drive, steer: p.steer } })
    check(name, 'both thumbs at once: DRIVE held up, STEER slid right', both.drive > 0.95 && both.steer > 0.2 && both.steer < 0.6, JSON.stringify(both))
    await shot('pads')
    await thumbs('touchMove', [[dx0, dy0 - 90, 1], [sx0, sy0, 2]])
    await thumbs('touchMove', [[dx0, dy0 - 90, 1]])
  }
  await shot('straight')
  check(name, (isPhone ? 'DRIVE' : 'W') + ' held: speed building on the main straight', s4.v > 100 && s4.mode === 'road', JSON.stringify(s4))
  if (isPhone) {
    for (let k = 1; k <= 8; k++) { await thumbs('touchMove', [[dx0, dy0 - 90 + 25 * k, 1]]); await page.waitForTimeout(30) }
    await page.waitForTimeout(400)
    const br = await page.evaluate(async () => { const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive; const p = (await import('/src/lib/ships/undertow/pad.ts')).hoverPad; return { drive: p.drive, l: u.brakeL, r: u.brakeR } })
    check(name, 'DRIVE pulled down: both airbrakes out', br.drive < -0.9 && br.l > 0.8 && br.r > 0.8, JSON.stringify(br))
    await shot('padbrake')
    await thumbs('touchEnd', [])
  } else {
    // W held is DRIVE all the way up, no stages: the thrusters burn full tilt; let go, it coasts and they dim (owner, 2027-01-01).
    const fl = async () => page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight; const u = (await import('/src/lib/ships/undertow/state.ts')).undertowLive; const p = await import('/src/lib/ships/undertow/pad.ts'); return { accel: Math.round((f.accel ?? 0) * 100) / 100, asked: Math.round(f.asked), speed: Math.round(f.speed), drive: p.hoverDrive(), strafe: Math.round(f.strafe * 100) / 100, l: Math.round(u.brakeL * 100) / 100, r: Math.round(u.brakeR * 100) / 100 } })
    // A slow runner draws few frames after a picture: wait for the frames, not the clock.
    const flUntil = async (test, ms) => { const t0 = Date.now(); let v = await fl(); while (Date.now() - t0 < ms && !test(v)) { await page.waitForTimeout(80); v = await fl() } return v }
    const full = await fl()
    check(name, 'W held: DRIVE all the way up, the thrusters full tilt, the speed asked climbing smoothly', full.accel > 0.9 && full.drive === 1, JSON.stringify(full))
    await shot('desk-throttle')
    await view(false); await shot('seat-desk-throttle'); await view(true)
    await page.keyboard.up('KeyW')
    await page.waitForTimeout(1200)
    const coast = await fl()
    check(name, 'W let go: it coasts, and the thrusters dim', coast.accel < 0.2 && coast.drive === 0, JSON.stringify(coast))
    // A held: a full stick within about a quarter second, and the left airbrake eased out past 90%.
    await page.keyboard.down('KeyA')
    const a = await flUntil((v) => v.strafe < -0.97 && v.l > 0.6, 6000)
    check(name, 'A held is a full stick, and the left airbrake comes out', a.strafe < -0.97 && a.l > 0.6 && a.r < 0.05, JSON.stringify(a))
    await shot('desk-steer')
    await page.keyboard.up('KeyA')
    const let0 = await flUntil((v) => Math.abs(v.strafe) < 0.05 && v.l < 0.2, 6000)
    check(name, 'A let go: the stick back to the middle, the airbrake in', Math.abs(let0.strafe) < 0.05 && let0.l < 0.2, JSON.stringify(let0))
    await page.keyboard.down('KeyS')
    const b = await flUntil((v) => v.l > 0.8 && v.r > 0.8, 6000)
    check(name, 'S held: both airbrakes out, the full brake, and the thrusters dim', b.l > 0.8 && b.r > 0.8 && b.accel < 0.2, JSON.stringify(b))
    await shot('desk-brake')
    await page.keyboard.up('KeyS')
    // Q held in TERRAIN reaches the ride: the left airbrake alone (the tools' key handler leaves Q, E and F to a hovercraft).
    await flUntil((v) => v.l < 0.2 && v.r < 0.2, 6000)
    await page.keyboard.down('KeyQ')
    const q = await flUntil((v) => v.l > 0.8, 6000)
    await page.keyboard.up('KeyQ')
    check(name, 'Q held: the left airbrake out, the right in', q.l > 0.8 && q.r < 0.2, JSON.stringify(q))
    // Space does nothing in a hovercraft: no JUMP.
    await page.waitForTimeout(600)
    const before = await state()
    await page.keyboard.press('Space')
    await page.waitForTimeout(500)
    const after = await state()
    check(name, 'Space in the hovercraft jumps nothing', before.mode === 'road' && after.mode === 'road', JSON.stringify({ before: before.mode, after: after.mode }))
  }
  const put = (spec) => page.evaluate(async (spec) => {
    const tr = await import('/src/scene/trackRide.ts')
    const st = await import('/src/lib/ships/undertow/state.ts')
    const t = tr.track, c = t.course, r = t.rider
    const pl = c.placed.find((q) => q.def.id === spec.id)
    r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = spec.s; r.w = spec.w ?? 0; r.psi = spec.psi ?? 0; r.v = spec.v ?? 256
    const u = st.undertowLive
    u.brakeL = spec.bl ?? 0; u.brakeR = spec.br ?? 0; u.turn = spec.turn ?? 0; u.slide = spec.slide ?? 0
    u.float = spec.float ?? 0.9 - 0.3 * Math.min(1, (spec.v ?? 256) / 256); u.speed = spec.v ?? 256; u.top = 256; u.squeeze = spec.squeeze ?? 0.25
    u.accel = spec.accel ?? (spec.v === 0 ? 0 : 1)
    u.scrape = spec.scrape ?? 0; u.scrapeSide = spec.scrapeSide ?? 0
    if (spec.impact) { u.impact = spec.impact; u.landedAt = u.clock - 0.01 - Math.random() * 0.001 }
    const lk = await import('/src/lib/ships/rideLook.ts')
    lk.rideLook.yaw = spec.look ?? 0; lk.rideLook.pitch = 0; lk.rideLook.held = !!spec.look
    t.paused = true
    const f = await import('/src/lib/track/follow.ts')
    f.stepRider(c, t.index, r, 0, { target: r.v, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
    return pl.index
  }, spec)
  const posed = [
    ['left', { id: 'HV-ST-1024', s: 300, w: 0, v: 240, turn: -1, slide: 0.35 }],
    ['right', { id: 'HV-ST-1024', s: 300, w: 0, v: 240, turn: 1, slide: -0.35 }],
    ['wall', { id: 'HV-SW-512-90', s: 400, w: -34, v: 256, turn: 1, slide: -0.35 }],
    ['airbrake', { id: 'HV-CN-256-90', s: 200, w: 10, v: 230, br: 1, turn: 0.7 }],
    // A hard landing (sparks sprayed back, the flash under the pads, the field squashed) and a wall scrape.
    ['impact', { id: 'HV-ST-1024', s: 300, w: 0, v: 240, impact: 1, float: 0.45, squeeze: 0.9 }],
    ['scrape', { id: 'HV-SW-512-90', s: 400, w: -34, v: 230, scrape: 1, scrapeSide: -1 }],
    // Parked (the lights off) and the speeds, for the nose from the seat.
    ['park', { id: 'HV-ST-1024', s: 300, w: 0, v: 0, accel: 0 }],
    ['v128', { id: 'HV-ST-1024', s: 300, w: 0, v: 128 }],
    ['v256', { id: 'HV-ST-1024', s: 300, w: 0, v: 256 }],
    // The black sun straight ahead down the start straight, the deck between it and the eye.
    ['sun', { id: 'HV-GATE', s: 10, w: 0, v: 0, accel: 0 }],
  ]
  for (const [what, spec] of [...posed, ['cork', { id: 'HV-CORK-1024', s: 512, w: 0, v: 256 }]]) { await put(spec); await page.waitForTimeout(what === 'impact' ? 90 : 2500); await shot(what) }
  await view(false)
  await cluster('seat')
  // The seat's number sits with the dash: over the hotbar, lifted only over a control right under it (a narrow phone's LOOK).
  await page.waitForFunction(() => !!document.querySelector('.ship-screen-hud text'), null, { timeout: 8000 }).catch(() => {})
  const num = await page.evaluate(() => { const t = document.querySelector('.ship-screen-hud text'); const r = t?.getBoundingClientRect(); const look = document.querySelector('.hoverpad.hoverlook')?.getBoundingClientRect(); const bar = document.querySelector('.terrain-hotbar')?.getBoundingClientRect(); return { bottom: r ? Math.round(r.bottom) : null, lookTop: look ? Math.round(look.top) : null, barTop: bar ? Math.round(bar.top) : null, h: innerHeight } })
  const lowEnough = num.bottom !== null && num.bottom > num.h * 0.62 && num.bottom <= (isPhone ? num.lookTop : num.barTop) + 1
  check(name, 'seat: the number down with the dash, over the controls under it, never on them', lowEnough, JSON.stringify(num))
  for (const [what, spec] of posed) { await put(spec); await page.waitForTimeout(what === 'impact' ? 90 : 2000); await shot('seat-' + what) }
  // The black sun behind the deck: the sun's ring is drawn before the seat's depth clear, so the deck hides it.
  const sunOrder = await page.evaluate(() => {
    const sc = window.__scene
    let sun = null, clear = null
    sc?.traverse((o) => { if (o.geometry?.parameters?.innerRadius === 372) sun = o; if (o.material && o.material.colorWrite === false && o.material.depthTest === false && o.renderOrder >= 1e7 - 1.5 && o.renderOrder < 1e7) clear = o })
    return { sun: !!sun, sunTransparent: sun?.material.transparent, clear: !!clear, clearTransparent: clear?.material.transparent }
  })
  check(name, 'in the seat the depth is cleared after the world\'s see-through things (the black sun stays behind the deck)', sunOrder.sun && sunOrder.clear && sunOrder.sunTransparent === true && sunOrder.clearTransparent === true, JSON.stringify(sunOrder))
  await put({ id: 'HV-ST-1024', s: 300, w: 0, v: 256 })
  await page.waitForTimeout(1500)
  await shot('seat-top')
  await put({ id: 'HV-ST-1024', s: 300, w: 0, v: 0, look: 0.9 })
  const before = await state()
  await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
  for (let i = 0; i < 10; i++) { await page.evaluate(async () => { const lk = await import('/src/lib/ships/rideLook.ts'); lk.rideLook.yaw = 0.9; lk.rideLook.held = true }); await page.waitForTimeout(100) }
  const after = await state()
  await shot('seat-look')
  check(name, 'LOOK held in the seat turns the head only: the heading stays', Math.abs(after.psi - before.psi) < 0.02 && Math.abs(after.w - before.w) < 1, JSON.stringify({ before: before.psi, after: after.psi }))
  await page.evaluate(async () => { const lk = await import('/src/lib/ships/rideLook.ts'); lk.rideLookLet() })
  await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
