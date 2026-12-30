/**
 * track-course-shots.mjs: the test course (?track=1, lib/track/, scene/trackRide.ts), at 390x844 with a finger and
 * 1440x900 with a mouse, on a device with nothing set up but `?ship=1&track=1` (preview grants only):
 *   plan       the whole course from above (its far lines and mid decks)
 *   three      the whole course in three-quarter view
 *   straight   from behind on the main straight at 128 g/s, ACCEL held
 *   loop       the bike in the LOOP 96, from the side
 *   hairpin    the bike in the banked BOWL 64 hairpin, from above it
 *   lap        from behind just past the gate, a lap running, the last and the best under it
 * It checks what it sees (seated, on the course, the speed, a lap timed). In LOCAL with a throwaway key; every socket is
 * answered here, so nothing reaches a relay, and it counts what the walk tried to publish while riding.
 *
 * Usage: start the dev server, then node scripts/track-course-shots.mjs [http://localhost:5311/] [out dir]
 *   SHOT_SCREEN=390x844 (or 1440x900): one screen only.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/track-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, ...opts } = screen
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
  await page.goto(`${URL}?ship=1&track=1`)
  await page.waitForTimeout(3000)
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
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 90000 }) }
  await page.evaluate(async () => { await (await import('/src/lib/ships/hornet/data.ts')).loadHornet() })
  // A floor under you to sit down on, as the bike's own pictures have (scripts/hornet-build-shots.mjs).
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts'), wl = await import('/src/lib/walkLook.ts')
    const s = t.terrainSession, w = s.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); s.surveyedKeys.add(slot.key) }
    const at = t.offsetOf(s, t.headNow()).map(Number)
    const lay = () => {
      let n = 0
      for (let x = -12; x <= 11; x++) for (let z = -12; z <= 11; z++) for (let y = -24; y <= -1; y++) {
        const X = at[0] + x, Y = at[1] + y, Z = at[2] + z
        if (w.blockCs(X, Y, Z) !== 1 && w.setCs(X, Y, Z, 1)) n++
      }
      if (n) { s.version++; t.useTerrain.setState({}) }
    }
    lay()
    window.__floorTimer = setInterval(lay, 250)
    wl.faceWalkToward({ x: 0, y: 0, z: -1 })
  })
  await page.waitForTimeout(2500)
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true) })
  await page.waitForTimeout(2500)

  const sat = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    const i = t.getState().inventory.hotbar.indexOf(HORNET.itemId)
    if (i < 0) return 'not on the bar'
    const sh = await import('/src/store/useShip.ts')
    t.getState().selectSlot(i)
    await new Promise((r) => setTimeout(r, 800))
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 1500))
    if (!sh.useShip.getState().seated) sh.enterShip(HORNET)
    await new Promise((r) => setTimeout(r, 2500))
    const tr = (await import('/src/scene/trackRide.ts')).track
    return `${sh.useShip.getState().seated?.id ?? 'not seated'} riding:${tr.riding} piece:${tr.rider.piece} s:${tr.rider.s.toFixed(1)} laid:${JSON.stringify(tr.laid, (k, v) => typeof v === 'bigint' ? String(v) : v)}`
  })
  check(name, 'seated in the Hornet, on the start line', sat.startsWith('hornet') && sat.includes('riding:true'), sat)
  await dismiss()
  const sentAtSeat = sent

  const view = async (out) => {
    const now = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
    if (now === out) return
    await page.keyboard.press('KeyV')
    await page.evaluate(async (out) => {
      const fv = (await import('/src/store/followView.ts')).useFollowView, t0 = performance.now()
      while (performance.now() - t0 < 6000) { if (fv.getState().outside === out) return; await new Promise((r) => setTimeout(r, 100)) }
    }, out)
    await page.waitForTimeout(1200)
  }
  /** Put the rider on a piece (by id, the nth), `s` along, at a speed, and say whether to pause there. */
  const put = (id, frac, v, paused, nth = 0) => page.evaluate(async ([id, frac, v, paused, nth]) => {
    const { track } = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts')
    const c = track.course, pl = c.placed.filter((q) => q.def.id === id)[nth]
    f.placeRider(c, track.rider, pl.index, pl.L * frac)
    track.rider.v = v
    track.paused = paused
    return pl.index
  }, [id, frac, v, paused, nth])
  const shotCam = (cam) => page.evaluate(async (cam) => { (await import('/src/scene/trackRide.ts')).track.shot = cam }, cam)
  const accel = (on) => page.evaluate(async (on) => { (await import('/src/store/useShip.ts')).holdAccel(on) }, on)

  await view(true)
  // The whole course: from above, then three-quarter.
  await put('GATE', 0.3, 0, true)
  const box = await page.evaluate(async () => {
    const c = (await import('/src/scene/trackRide.ts')).track.course
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity
    for (const q of c.placed) for (let i = 0; i < q.n; i++) { x0 = Math.min(x0, q.p[i * 3]); x1 = Math.max(x1, q.p[i * 3]); z0 = Math.min(z0, q.p[i * 3 + 2]); z1 = Math.max(z1, q.p[i * 3 + 2]) }
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 }
  })
  const wide = name === '1440x900'
  // Wide, north to the right so the long side lies along the screen; upright, north up.
  const fit = Math.max(box.d, box.w) * (wide ? 1.0 : 1.15)
  const half = Math.tan((55 * Math.PI) / 360)
  const high = (wide ? Math.max(box.d / 1.6, box.w) : Math.max(box.d, box.w * 2.16)) / 2 / half * 1.12
  await shotCam({ at: [box.cx, high, box.cz], look: [box.cx, 0, box.cz], up: wide ? [1, 0, 0] : [0, 0, -1], level: 'mid' })
  await page.waitForTimeout(2500)
  await shot('plan')
  await shotCam({ at: [box.cx + fit * 0.62, fit * 0.42, box.cz + fit * 0.62], look: [box.cx, 30, box.cz], level: 'mid' })
  await page.waitForTimeout(2500)
  await shot('three')
  await shotCam(null)

  // From behind on the main straight at 128.
  await put('ST-512', 0.2, 128, false, 1)
  await accel(true)
  await page.waitForTimeout(2500)
  const fast = await page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight, { track } = await import('/src/scene/trackRide.ts'); return { speed: Math.round(f.speed), v: Math.round(track.rider.v), piece: track.course.placed[track.rider.piece].def.id, mode: track.rider.mode, fans: Math.round((f.fans ?? 0) * 100) / 100 } })
  await shot('straight')
  check(name, 'riding the straight at 128 g/s, the speed the HUD reads', fast.speed >= 126 && fast.v >= 126 && fast.mode === 'road', JSON.stringify(fast))

  // In the loop, from the side.
  const loopAt = await put('LOOP-96', 0.36, 128, true)
  const loopBox = await page.evaluate(async (i) => { const pl = (await import('/src/scene/trackRide.ts')).track.course.placed[i]; return [pl.p[0], pl.p[2]] }, loopAt)
  await shotCam({ at: [loopBox[0] + 60, 150, loopBox[1] + 330], look: [loopBox[0] + 20, 90, loopBox[1] + 10], level: 'near' })
  await page.waitForTimeout(2500)
  await shot('loop')
  const up = await page.evaluate(async () => { const r = (await import('/src/scene/trackRide.ts')).track.rider; return r.up.map((v) => Math.round(v * 100) / 100) })
  check(name, 'the bike is on the loop, its up tipped over', up[1] < 0.2, JSON.stringify(up))

  // In the banked hairpin, from above it.
  const bowlAt = await put('BK-64-180', 0.42, 64, true)
  const bowl = await page.evaluate(async (i) => { const pl = (await import('/src/scene/trackRide.ts')).track.course.placed[i], m = Math.floor(pl.n / 2); return [pl.p[0], pl.p[2], pl.p[m * 3], pl.p[m * 3 + 2]] }, bowlAt)
  await shotCam({ at: [bowl[0] + 170, 120, bowl[1] + 150], look: [(bowl[0] + bowl[2]) / 2, 0, (bowl[1] + bowl[3]) / 2 + 64], level: 'near' })
  await page.waitForTimeout(2500)
  await shot('hairpin')
  await shotCam(null)

  // Two laps run at 128 on the device's own numbers (the same steps as the ride, faster than the clock), then the bike
  // put before the gate to ride over its line for real: the lap running, the last and the best under it.
  const laps = await page.evaluate(async () => {
    const { track } = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts'), lap = await import('/src/lib/track/lap.ts')
    const c = track.course, r = f.freshRider()
    f.placeRider(c, r, c.gate, c.def.startS)
    r.v = 128
    const input = { target: 128, accel: 40, decel: 64, yawRate: 0, push: 0, laneOn: true, laneStrength: 1, jump: 0 }
    let t = 0, n = 0
    for (let i = 0; i < 30 * 160 && n < 2; i++) {
      for (const e of f.stepRider(c, track.index, r, 1 / 30, input, t)) {
        if (e.kind !== 'line') continue
        if (e.line === 'start') { if (lap.crossStart(track.laps, e.at, c.checks.length, e.forward) !== null) n++ }
        else lap.crossCheck(track.laps, c.checks.indexOf(e.piece), e.forward)
      }
      t += 1 / 30
    }
    lap.dropLap(track.laps)
    return { last: track.laps.last, best: track.laps.best }
  })
  await put('GATE', 0.3, 128, false)
  await page.waitForTimeout(2600)
  await shot('lap')
  const hud = await page.evaluate(() => (document.querySelector('.track-lap')?.textContent ?? '').replace(/\s+/g, ' ').trim())
  check(name, 'two laps timed at about the course length at 128 g/s; the HUD shows the lap', laps.last > 70 && laps.last < 73 && /\d:\d\d\.\d\d/.test(hud), `${JSON.stringify(laps)} hud:"${hud}"`)
  await accel(false)
  check(name, 'nothing published while riding the course', sent === sentAtSeat, `${sent - sentAtSeat} events`)
  await ctx.close()
}
await browser.close()
console.log(`events answered at the socket (none reached a relay): ${sent}`)
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
