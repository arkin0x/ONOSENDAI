/**
 * glassworks-shots.mjs: THE GLASSWORKS over THE MERIDIAN over THE GAUNTLET (lib/track/stack.ts), in the real app at
 * `?ship=1&track=1&course=<the level>` (preview grants only). On foot onto the start line, the Hornet's slot pressed,
 * then for the pictures the ride is paused and the bike put where each picture wants it by the ride's own code
 * (lib/track/follow.ts placeRider and stepRider, the Hornet's own lane, rail and air righting), the camera the ride's
 * chase camera, or a camera of its own (scene/trackRide.ts track.shot) for the views from afar and through the glass.
 *
 *   SHOT_SET=glassworks  the chase view on each glass piece, through the Pane at a second rider (the camera riding its
 *                        underside), a roll round the Barrel and the Bore, a Drop exit from underneath
 *   SHOT_SET=braidin     THE BRAID (INSIDE) swapped in (&braid=in): its chase views
 *   SHOT_SET=gauntlet    chase views round the Gauntlet, a Spire climb and crest, the corkscrew and the Drill Spire
 *   SHOT_SET=stack       the three levels from afar
 *   SHOT_SET=steer       first person, steered hard across in every tube (the Bore, Barrel, Barrel Bend, the Braid's
 *                        tubes), both ways, at 32, 64 and 128: a strip each; SHOT_COURSE=glassworks-in for the inside Braid
 *   SHOT_SET=lap         SHOT_COURSE's whole lap ridden in play, ACCEL held, hands off: its time on the HUD
 *
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: start the dev server, then node scripts/glassworks-shots.mjs [http://localhost:5311/] [out dir]
 *   SHOT_SCREEN=1078x1376 (or 1440x900): one screen only.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/glassworks-shots'
const SET = process.env.SHOT_SET ?? 'glassworks'
const COURSE = process.env.SHOT_COURSE || (SET === 'gauntlet' ? 'gauntlet' : SET === 'stack' ? 'meridian' : 'glassworks')
mkdirSync(OUT, { recursive: true })
const ONLY = (process.env.SHOT_ONLY ?? '').split(',').filter(Boolean)
const wanted = (what) => !ONLY.length || ONLY.some((o) => what === o || what.startsWith(`${o}-`))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=4096'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '1078x1376', viewport: { width: 1078, height: 1376 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
const DEG = Math.PI / 180

for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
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
  page.on('crash', () => console.log(`[${name}] the page crashed (${new Date().toISOString()})`))
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // Once to let the dev server find every module the game asks for (a server that has to re-bundle them part way
  // through a load gives that page two copies of React), then the load the pictures come from.
  await page.goto(`${URL}?ship=1&track=1`)
  await page.waitForTimeout(20000)
  await page.goto(`${URL}?ship=1&track=1&course=${COURSE.replace(/-in$/, '')}${SET === 'braidin' || COURSE.endsWith('-in') ? '&braid=in' : ''}`)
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
    await (await import('/src/lib/ships/hornet/data.ts')).loadHornet()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  const ready = await page.evaluate(async () => !!(await import('/src/scene/trackRide.ts')).track.course).catch(() => false)
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  const state = () => page.evaluate(async () => {
    const { track } = await import('/src/scene/trackRide.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const r = track.rider, c = track.course
    return { laid: !!track.laid, gravity: w.gravity, seated: sh.seated?.id ?? null, riding: track.riding, on: track.on, course: c ? c.placed[r.piece].course : null, piece: c ? c.placed[r.piece].def.id : null, mode: r.mode, v: Math.round(r.v), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(80); s = await state() } return s }
  const tapText = async (re) => { await page.locator('button').filter({ hasText: re }).first().tap() }
  const hold = async (re, on) => {
    const b = page.locator('button').filter({ hasText: re }).first()
    const box = await b.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    if (on) await page.mouse.down(); else await page.mouse.up()
  }
  const slotKey = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(HORNET.itemId)
  })
  // The slot's key on every screen: these pictures are of the course, not a test of the hotbar.
  const pressHornet = async () => { await page.keyboard.press(`Digit${slotKey + 1}`) }
  const accel = async (on) => { if (touch) await hold(/ACCEL/, on); else if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft') }

  // On foot on the asked level's start line, GRAVITY on, then the Hornet.
  const s0 = await state()
  // A tap where the button shows; on a screen that tucks it away, its key (the pictures, not a test of the HUD).
  if (!s0.gravity) { if (touch) await page.locator('button').filter({ hasText: /GRAVITY/ }).first().tap({ timeout: 4000 }).catch(() => page.keyboard.press('KeyZ')); else await page.keyboard.press('KeyZ') }
  await page.waitForTimeout(2500)
  await pressHornet()
  const s1 = await until((s) => s.riding, 8000)
  check(name, `on ${COURSE}'s start line, the Hornet sat in: on that course's gate`, s1.riding && (s1.course === COURSE || s1.course === `${COURSE}-in`) && s1.piece === 'GATE', JSON.stringify(s1))
  if (!s1.riding) { console.log(`[${name}] not riding (course laid before: ${ready}): no pictures`); await ctx.close(); continue }
  await dismiss()
  const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  // The chase view, or (SHOT_SET=steer) the rider's own.
  if (out !== (SET !== 'steer')) await page.keyboard.press('KeyV')
  await page.waitForTimeout(1500)

  if (SET === 'lap') {
    await accel(true)
    const t0 = Date.now()
    let s = s1, lost = false
    while (Date.now() - t0 < 270000) {
      s = await state()
      if (!s.riding || !s.seated) { lost = true; break }
      if (s.last !== null) break
      await page.waitForTimeout(100)
    }
    await accel(false)
    await page.waitForTimeout(800)
    await shot(`lap-${COURSE}`)
    const hud = await page.evaluate(() => (document.querySelector('.track-lap')?.textContent ?? '').replace(/\s+/g, ' ').trim())
    check(name, `a whole lap of ${COURSE} ridden in play, ACCEL held, hands off, never off: timed by its own gate`, !lost && s.last !== null && s.on === COURSE, `${JSON.stringify(s)} hud:"${hud}" wall ${(Date.now() - t0) / 1000} s`)
    await ctx.close()
    continue
  }

  /**
   * The bike put on a piece by the ride's own code, paused there: `id` (the nth on `course`) at `s`, across `w`, heading
   * `psi`, at `v`, then `steps` frames ridden with the Hornet's own lane (unless lane: false), rail and air righting
   * (`cont`: on from where it is). The camera the chase one (`cam` null) or `cam(frame)` of its own.
   */
  const put = (spec) => page.evaluate(async (spec) => {
    const tr = await import('/src/scene/trackRide.ts'), f = await import('/src/lib/track/follow.ts'), sf = await import('/src/lib/track/surface.ts')
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    const { steerRate } = await import('/src/lib/ships/ground/ride.ts')
    const t = tr.track, c = t.course, r = t.rider, g = HORNET.ground
    t.paused = true
    if (!spec.cont) {
      const idx = c.placed.findIndex((q) => q.course === (spec.course ?? 'glassworks') && q.def.id === spec.id)
      if (idx < 0) return { error: `no ${spec.id}` }
      f.placeRider(c, r, idx, spec.s ?? 0)
      r.w = spec.w ?? 0; r.psi = spec.psi ?? 0; r.v = spec.v ?? 128
    }
    const lane = spec.lane ?? true
    const push = spec.push ?? 0
    for (let i = 0; i < Math.max(1, spec.steps ?? 1); i++) f.stepRider(c, t.index, r, 1 / 30, { target: r.v, accel: 40, decel: 64, yawRate: r.mode === 'road' ? steerRate(push, r.v, g) : 0, push, laneOn: lane, laneStrength: g.lane.strength, top: 128, rail: g.lane.rail, jump: spec.jumpAt === i ? 25.8 : 0, airRight: g.airRight })
    t.shot = null
    if (spec.under) {
      // A second rider on the piece's underside, a little behind: its seat, looking up through the glass at the bike.
      const pl = c.placed[r.piece], fr = sf.frameAt(pl, Math.max(0, r.s - spec.under), sf.freshFrame())
      const d = fr.sec.th + 2.4
      const at = [0, 1, 2].map((k) => fr.p[k] - fr.U[k] * d + fr.R[k] * (spec.across ?? 0))
      t.shot = { at, look: [0, 1, 2].map((k) => r.at[k] + r.up[k] * 1.2), up: [0, 1, 2].map((k) => -fr.U[k]) }
    }
    if (spec.at) t.shot = { at: spec.at, look: spec.look, up: spec.up ?? [0, 1, 0] }
    if (spec.wide) {
      // A camera off to one side of the bike: `wide` = [behind, above, to its right], gibsons, in the bike's frame.
      const u = r.up, fw = r.fwd, rt = [fw[1] * u[2] - fw[2] * u[1], fw[2] * u[0] - fw[0] * u[2], fw[0] * u[1] - fw[1] * u[0]]
      const [b, h, x] = spec.wide
      t.shot = { at: [0, 1, 2].map((k) => r.at[k] - fw[k] * b + u[k] * h + rt[k] * x), look: [...r.at], up: [...u] }
    }
    return { mode: r.mode, piece: c.placed[r.piece].def.id, s: Math.round(r.s), w: Math.round(r.w * 10) / 10, face: r.face, up: r.up.map((x) => Math.round(x * 100) / 100), at: r.at.map((x) => Math.round(x)) }
  }, spec)
  const frame = async (what, spec, wait = 1600) => {
    if (!wanted(what)) return { skipped: true }
    // A jump to a new place: the light trail cut, not joined across it (it lays nothing in first person, and cuts after
    // half a second without a point: lib/ships/hornet/hornetOutside.ts TRAIL_GAP_S), so no beam from the last place.
    if (!spec.cont) await page.keyboard.press('KeyV')
    const got = await put(spec)
    if (!spec.cont) { await page.waitForTimeout(800); await page.keyboard.press('KeyV') }
    if (got.error) { check(name, what, false, got.error); return got }
    await page.waitForTimeout(wait)
    await shot(what)
    console.log(`[${name}] ${what}: ${JSON.stringify(got)}`)
    return got
  }
  const strip = async (what, first, every, n) => {
    if (!wanted(what)) return []
    const seen = []
    seen.push(await frame(`${what}-0`, first, 2000))
    for (let k = 1; k < n; k++) seen.push(await frame(`${what}-${k}`, { cont: true, steps: every, lane: first.lane, push: first.push }, 1400))
    return seen
  }

  if (SET === 'glassworks') {
    const d = await frame('drop-top', { id: 'DROP/0', s: 190 })
    if (!d.skipped) check(name, 'on the Drop', d.piece === 'DROP/0' && d.mode === 'road')
    await frame('drop-catch', { id: 'DROP/1', s: 300 })
    await frame('barrel', { id: 'BARREL', s: 200 })
    await frame('barrel-bend', { id: 'BARREL-BEND', s: 200 })
    await frame('pane', { id: 'PANE', s: 120 })
    await frame('bore', { id: 'BORE', s: 150 })
    await frame('braid-in', { id: 'BRAID/0', s: 150 })
    await frame('braid-tube', { id: 'BRAID/1', s: 400 })
    await frame('braid-out', { id: 'BRAID/4', s: 60 })
    await frame('saucer', { id: 'SAUCER', s: 300 })
    // Through the glass: the camera is a second rider on the Pane's underside, 18 behind, looking up at the bike.
    await frame('through-pane', { id: 'PANE', s: 200, under: 18, across: 3 })
    // Round the Barrel (outside) and the Bore (inside) at 64, 70 degrees off the road's way, no lane: a whole roll.
    const rb = await strip('roll-barrel', { id: 'BARREL', s: 150, psi: 70 * DEG, v: 64, lane: false }, 13, 7)
    if (rb.length) check(name, 'a whole roll round the Barrel, on its top all the way', rb.every((x) => x.piece === 'BARREL' && x.face === 'top' && x.mode === 'road'), JSON.stringify(rb.map((x) => x.up)))
    const ro = await strip('roll-bore', { id: 'BORE', s: 110, psi: 70 * DEG, v: 64, lane: false }, 9, 7)
    if (ro.length) check(name, 'a whole roll round the Bore, inside, on its top all the way', ro.every((x) => x.piece === 'BORE' && x.face === 'top' && x.mode === 'road'), JSON.stringify(ro.map((x) => x.up)))
    // Off the Drop from underneath: the lip, the fall righting itself, the catch road.
    const dx = await strip('drop-under', { id: 'DROP/0', s: 150, w: 0.97 * Math.PI * 24, steps: 18 }, 9, 7)
    if (dx.length) check(name, 'off the Drop from underneath: through the air onto the catch road', dx.some((x) => x.mode === 'air') && dx[dx.length - 1].piece === 'DROP/1' && dx[dx.length - 1].mode === 'road', JSON.stringify(dx.map((x) => `${x.piece}:${x.mode}:${x.face}`)))
  } else if (SET === 'steer') {
    // Steered hard across, first person: on the face you are on all the way round, never through to the outside.
    const tubes = COURSE.endsWith('-in') ? [['BRAID-IN/0', 120], ['BRAID-IN/1', 300], ['BRAID-IN/2', 600]] : [['BORE', 120], ['BARREL', 200], ['BARREL-BEND', 200], ['BRAID/0', 120], ['BRAID/1', 300], ['BRAID/2', 600]]
    for (const [id, s0] of tubes) for (const v of [32, 64, 128]) for (const push of [1, -1]) {
      const what = `steer-${id.replace('/', '')}-${v}-${push > 0 ? 'right' : 'left'}`
      const seen = await strip(what, { course: COURSE, id, s: s0, v, push }, 8, 6)
      if (seen.length) check(name, `${what}: on the top face, on the road, every frame`, seen.every((x) => x.mode !== 'road' || x.face === 'top'), JSON.stringify(seen.map((x) => `${x.piece}:${x.mode}:${x.face}:${x.w}`)))
    }
  } else if (SET === 'braidin') {
    const I = { course: 'glassworks-in' }
    await frame('braidin-in', { ...I, id: 'BRAID-IN/0', s: 150 })
    await frame('braidin-tube', { ...I, id: 'BRAID-IN/1', s: 400 })
    await frame('braidin-out', { ...I, id: 'BRAID-IN/4', s: 60 })
  } else if (SET === 'gauntlet') {
    const G = { course: 'gauntlet' }
    for (const [what, id, s] of [['twist-360', 'TWIST-360', 100], ['brink', 'BRINK', 60], ['pillar', 'PILLAR', 300], ['roll-180', 'ROLL-180', 120], ['island', 'ISLAND/0', 150], ['overhang-256', 'OVERHANG-256', 150], ['cove', 'COVE', 100], ['overhang-128', 'OVERHANG-128', 80]]) await frame(`ga-${what}`, { ...G, id, s })
    // The same frame again with the bike's light trail hidden (additive, vertex coloured, drawn second): whatever the
    // trail drew across the picture goes with it, and nothing of the course does.
    if (wanted('ga-brink-notrail')) {
      const hid = await page.evaluate(() => { let n = 0; window.__scene?.traverse((o) => { const m = o.material; if (o.isMesh && o.renderOrder === 2 && m && m.vertexColors && m.blending === 2 && o.visible) { o.visible = false; o.userData.shotHid = true; n++ } }); return n })
      await page.waitForTimeout(800)
      await shot('ga-brink-notrail')
      console.log(`[${name}] ga-brink-notrail: ${hid} trail meshes hidden`)
      await page.evaluate(() => window.__scene?.traverse((o) => { if (o.userData.shotHid) { o.visible = true; delete o.userData.shotHid } }))
    }
    await frame('ga-brink-20', { ...G, id: 'BRINK', s: 20 })
    await frame('ga-brink-100', { ...G, id: 'BRINK', s: 100 })
    await frame('ga-brink-wide', { ...G, id: 'BRINK', s: 60, wide: [90, 60, -70] })
    await frame('ga-brink-wide2', { ...G, id: 'BRINK', s: 60, wide: [-40, 80, 90] })
    const L = await page.evaluate(async () => { const t = (await import('/src/scene/trackRide.ts')).track; const L = {}; for (const q of t.course.placed) if (q.course === 'gauntlet') L[q.def.id] = q.L; return L })
    const every = (id, n) => Math.max(1, Math.round(((L[id] / 128) * 30) / n))
    await strip('ga-spire', { ...G, id: 'SPIRE-256', s: 4 }, every('SPIRE-256', 6), 7)
    await strip('ga-cork', { ...G, id: 'CORK', s: 4 }, every('CORK', 4), 5)
    await strip('ga-drill', { ...G, id: 'DRILL-512', s: 4 }, every('DRILL-512', 5), 6)
  } else if (SET === 'stack') {
    const box = await page.evaluate(async () => {
      const { track } = await import('/src/scene/trackRide.ts'), { courseBox } = await import('/src/lib/track/stack.ts')
      return track.course.courses.map((c) => ({ id: c.def.id, ...courseBox(track.course.placed.filter((q) => q.course === c.def.id).length ? { placed: track.course.placed.filter((q) => q.course === c.def.id) } : c) }))
    })
    const lo = [0, 1, 2].map((k) => Math.min(...box.map((b) => b.lo[k]))), hi = [0, 1, 2].map((k) => Math.max(...box.map((b) => b.hi[k])))
    const mid = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2)
    console.log(`[${name}] stack box ${JSON.stringify({ lo, hi, levels: box.map((b) => [b.id, Math.round(b.lo[1]), Math.round(b.hi[1])]) })}`)
    await page.evaluate(() => { window.__fogFixed = [9000, 12000] })
    await frame('stack-side', { id: 'GATE', course: 'meridian', s: 40, at: [mid[0] + 2300, mid[1] + 60, mid[2] + 1500], look: mid }, 4000)
    await frame('stack-high', { id: 'GATE', course: 'meridian', s: 40, at: [mid[0] + 1700, mid[1] + 1900, mid[2] + 2300], look: mid }, 4000)
    await frame('stack-gates', { id: 'GATE', course: 'meridian', s: 40, at: [700, 0, 420], look: [0, -40, -60] }, 4000)
    await page.evaluate(() => { window.__fogFixed = undefined })
  }
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
check('all', 'nothing sent to a relay', sent === 0, String(sent))
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
