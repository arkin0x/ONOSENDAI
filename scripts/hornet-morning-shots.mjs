/**
 * hornet-morning-shots.mjs: the Cyber Hornet on the test course (?ship=1&track=1) through the real input path, for the
 * owner's morning try (2026-12-31): the boilerplate of scripts/track-course-shots.mjs (fresh load, GO, keys or taps),
 * then, at each screen:
 *   chase-rest     from behind at rest (the close chase camera), the speed plate and, at a desk, the throttle panel
 *   switch         VIEW to the saddle and back, twice: programs compiled, geometries made and the longest frame, logged
 *   logo-side      the camera turned round to the bike's side at rest (a drag): the lettering clear of the legs
 *   chase-128      ACCEL held to the top: from behind at 128
 *   loop, jump     in the LOOP 96; in the air off the kicker
 *   release        ACCEL let go: every sound started in the next 2.5 s logged (no ACCEL release one-shot)
 *   trail-stopped  stopped, the camera turned round: the upright trail still there behind
 *   trail-side     the camera at the side: the trail as a wall
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: start the dev server, then node scripts/hornet-morning-shots.mjs [http://localhost:5311/] [out dir]
 *   SHOT_SCREEN=390x844 (or 1440x900): one screen only.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-morning'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
  // Only when asked by name (SHOT_SCREEN=412x915): a larger phone.
  ...(process.env.SHOT_SCREEN === '412x915' ? [{ name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }] : []),
]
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
  page.on('pageerror', (e) => { bad++; console.log(`[${name}] page error: ${e.message}`) })
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(`${URL}?ship=1&track=1${process.env.EXTRA ?? ''}`)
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
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  // Where the horizon and the bike's top are on the screen, in pixels from the top (the camera and the bike read from
  // the scene; nothing is drawn): the horizon is the camera's way laid flat on the bike's up, far off.
  const measure = () => page.evaluate(() => {
    const cam = window.__camera, sc = window.__scene
    if (!cam || !sc) return null
    let tyre = null
    sc.traverse((o) => { if (!tyre && o.isMesh && o.name === 'tyre' && o.visible) tyre = o })
    if (!tyre) return null
    const body = tyre.parent?.parent ?? tyre.parent
    const V = cam.position.constructor, H = innerHeight
    const up = new V().setFromMatrixColumn(body.matrixWorld, 1).normalize()
    const fwd = new V(0, 0, -1).applyQuaternion(cam.quaternion)
    const flat = fwd.clone().addScaledVector(up, -fwd.dot(up)).normalize()
    const hz = cam.position.clone().addScaledVector(flat, 1e4).project(cam)
    let top = Infinity
    body.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry) return
      // Every vertex of the bike as drawn (not boxes round its parts).
      const pos = o.geometry.attributes.position
      if (!pos || o.material?.transparent && o.name !== 'tyre') return
      const p = new V()
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(cam)
        if (p.z < 1 && Math.abs(p.x) <= 1.2) top = Math.min(top, (0.5 - p.y / 2) * H)
      }
    })
    const horizon = (0.5 - hz.y / 2) * H
    return { horizon: Math.round(horizon), center: Math.round(H / 2), bikeTop: Math.round(top), gap: Math.round(top - horizon) }
  })
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }); const m = await measure().catch(() => null); console.log(`[${name}] ${what}: horizon ${m?.horizon} px of ${m ? m.center * 2 : '?'} (middle ${m?.center}), bike top ${m?.bikeTop} px, gap ${m?.gap} px`) }

  /** What the page says now: read only. */
  const state = () => page.evaluate(async () => {
    const { track, walkerOnDeck } = await import('/src/scene/trackRide.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const r = track.rider, c = track.course
    // How far your published place (the anchor) is from the bike, gibsons; and whether you are in WALK.
    // placeGap: where you are (the walker; in VIEW, your avatar) from the bike; chainGap: the last published hop's end.
    let gap = null, chain = null
    if (track.laid && cs.anchor) {
      const { toWorld } = await import('/src/lib/track/walls.ts')
      const o = toWorld(track.laid, r.at[0], r.at[1], r.at[2], [0, 0, 0]), l = track.laid.origin
      const d = (p) => Math.round(Math.hypot(Number(p.x - l.x) - o[0], Number(p.y - l.y) - o[1], Number(p.z - l.z) - o[2]))
      gap = d(cs.walking ? cs.cursor ?? cs.anchor : cs.anchor)
      chain = d(cs.anchor)
    }
    return {
      walking: cs.walking, placeGap: gap, chainGap: chain,
      laid: !!track.laid, walls: track.walls.length, gravity: w.gravity, falling: !!w.falling, onDeck: !!walkerOnDeck(),
      anchor: cs.anchor ? [String(cs.anchor.x % 100000n), String(cs.anchor.y % 100000n), String(cs.anchor.z % 100000n)] : null,
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c ? c.placed[r.piece].def.id : null, frac: c ? Math.round((r.s / c.placed[r.piece].L) * 100) / 100 : 0,
      mode: r.mode, v: Math.round(r.v), speed: Math.round(f.speed), clock: Math.round(track.clock * 100) / 100, last: track.laps.last, best: track.laps.best, started: track.laps.startedAt,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(60); s = await state() } return s }

  // The HUD's controls, found by what they say (a phone's) or the keys (a desk's).
  const tapText = async (re) => { await page.locator('button').filter({ hasText: re }).first().tap() }
  const hold = async (re, on) => {
    const b = page.locator('button').filter({ hasText: re }).first()
    if (!on && !(await b.isVisible().catch(() => false))) { await page.mouse.up().catch(() => {}); return }
    const box = await b.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    if (on) await page.mouse.down(); else await page.mouse.up()
  }
  const slotKey = await page.evaluate(async () => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { HORNET } = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf(HORNET.itemId)
  })
  const pressHornet = async () => {
    if (touch) await page.locator('.terrain-slot').nth(slotKey).tap()
    else await page.keyboard.press(`Digit${slotKey + 1}`)
  }
  const gravityOn = async () => { if (touch) { const b = page.locator('button').filter({ hasText: /GRAVITY/ }).first(); if (await b.isVisible().catch(() => false)) { await b.tap(); return } } await page.keyboard.press('KeyZ') }
  const accel = async (on) => { if (touch) await hold(/ACCEL/, on); else if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft') }

  // Every sound started, with its length (an AudioBufferSourceNode's buffer), read only.
  await page.evaluate(() => {
    const P = AudioBufferSourceNode.prototype, was = P.start
    window.__sounds = []
    P.start = function (...a) { window.__sounds.push({ t: performance.now(), s: Math.round((this.buffer?.duration ?? -1) * 100) / 100, loop: !!this.loop }); return was.apply(this, a) }
  })
  const s0 = await state()
  check(name, 'the course is laid at the start', s0.laid && s0.walls > 100, JSON.stringify(s0))
  if (!s0.gravity) await gravityOn()
  await page.waitForTimeout(2500)
  await pressHornet()
  const s3 = await until((s) => s.riding, 6000)
  check(name, 'the Hornet sat in on the deck', s3.seated === 'hornet' && s3.riding, JSON.stringify(s3))
  await dismiss()
  const outside = () => page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  const viewKey = async () => { if (touch) { const b = page.locator('button').filter({ hasText: /VIEW/ }).first(); if (await b.isVisible().catch(() => false)) { await b.tap(); return } } await page.keyboard.press('KeyV') }
  if (!(await outside())) await viewKey()
  await page.waitForTimeout(2500)
  await shot('chase-rest')
  const plate = await page.evaluate(() => { const p = document.querySelector('.ship-speed')?.getBoundingClientRect(), b = document.querySelector('.terrain-hotbar')?.getBoundingClientRect(); return p && b ? { plateRight: Math.round(p.right), barRight: Math.round(b.right) } : null })
const plateBox = await page.evaluate(() => {
    const p = document.querySelector('.ship-speed')?.getBoundingClientRect()
    if (!p) return null
    const hits = []
    for (const el of document.querySelectorAll('button, .ship-throttle, .terrain-hotbar, [role="slider"]')) {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el)
      if (!r.width || cs.visibility === 'hidden' || cs.display === 'none' || el.closest('.ship-speed')) continue
      if (r.left < p.right && r.right > p.left && r.top < p.bottom && r.bottom > p.top) hits.push((el.textContent || el.className).trim().slice(0, 24))
    }
    return { left: Math.round(p.left), right: Math.round(p.right), top: Math.round(p.top), bottom: Math.round(p.bottom), hits }
  })
  console.log(`[${name}] speed readout ${JSON.stringify(plateBox)}`)
  if (touch) check(name, 'the speed readout clears every touch control, whole on the screen', !!plateBox && plateBox.hits.length === 0 && plateBox.left >= 0 && plateBox.right <= opts.viewport.width, JSON.stringify(plateBox))
  else   check(name, "the speed plate's right edge on the hotbar's", !!plate && Math.abs(plate.plateRight - plate.barRight) <= 2, JSON.stringify(plate))
  if (process.env.SHORT) { await shot('speed-readout'); await ctx.close(); continue }
  if (!touch) check(name, 'the throttle panel shows at a desk', await page.evaluate(() => { const t = document.querySelector('.ship-throttle-desk'); return !!t && getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().height > 50 }))

  // VIEW to the saddle and back, twice.
  const switchOnce = async () => {
    await page.evaluate(() => { window.__ft = []; let last = performance.now(); const f = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 400) requestAnimationFrame(f) }; requestAnimationFrame(f) })
    await page.waitForTimeout(2000)
    const before = await page.evaluate(() => window.__ft.splice(0))
    const made = () => page.evaluate(() => ({ p: window.__gl?.info.programs?.length ?? -1, g: window.__gl?.info.memory.geometries ?? -1 }))
    const m0 = await made(), wasOut = await outside()
    await viewKey()
    await page.waitForTimeout(3000)
    const m1 = await made()
    const after = await page.evaluate(() => window.__ft.splice(0))
    const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0
    console.log(`[${name}] switch ${wasOut ? 'to saddle' : 'to chase'}: ${m1.p - m0.p} programs compiled, ${m1.g - m0.g} geometries made; longest frame ${Math.round(Math.max(...after))} ms after (median before ${Math.round(med(before))} ms)`)
    return m1.p - m0.p
  }
  let compiled = 0
  for (let k = 0; k < 2; k++) { compiled += await switchOnce(); compiled += await switchOnce() }
  check(name, 'no shader compiled by switching views', compiled === 0, `${compiled}`)
  if (!(await outside())) await viewKey()
  await page.waitForTimeout(1500)

  // The camera turned with a drag on the scene, by `dx` pixels.
  const turn = async (dx) => {
    const W = opts.viewport.width, H = opts.viewport.height, x0 = W * 0.5, y0 = H * 0.42
    if (touch) {
      const cdp = await ctx.newCDPSession(page)
      const pt = (x) => [{ x, y: y0, id: 1 }]
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x0) })
      for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x0 + (dx * i) / 12) }); await page.waitForTimeout(40) }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await page.mouse.move(x0, y0); await page.mouse.down()
      for (let i = 1; i <= 12; i++) { await page.mouse.move(x0 + (dx * i) / 12, y0); await page.waitForTimeout(40) }
      await page.mouse.up()
    }
    await page.waitForTimeout(1500)
  }
  // A drag in 3rd person goes into VIEW (cursor mode), as the owner did: back into WALK for the next shot.
  const backToWalk = async (why) => {
    const st = await state()
    if (st.walking) return
    console.log(`[${name}] ${why}: the drag went into VIEW (cursor mode), your place ${st.placeGap} g from the bike; back into WALK`)
    await page.evaluate(() => { import('/src/store/padMode.ts').then((m) => m.enterWalk({ noFall: true })); return 1 })
    await until((x) => x.walking, 8000)
    await page.waitForTimeout(1500)
  }
  const W = opts.viewport.width

  await accel(true)
  const s4 = await until((s) => s.v >= 127, 30000)
  await page.waitForTimeout(1500)
  await shot('chase-128')
  check(name, 'ACCEL held: 128 g/s on the course', s4.v >= 127, JSON.stringify(s4))
  const took = { loop: false, jump: false }
  const t0 = Date.now()
  let s = s4
  // Your published place against the bike while riding: how far behind it is, and how often it moves.
  const gaps = [], chains = [], moves = []
  let lastAnchor = s4.anchor?.join()
  while (Date.now() - t0 < 150000 && !(took.loop && took.jump)) {
    s = await state()
    if (s.placeGap !== null && s.walking) { gaps.push(s.placeGap); chains.push(s.chainGap); if (s.anchor.join() !== lastAnchor) { moves.push(Date.now()); lastAnchor = s.anchor.join() } }
    if (!s.riding || !s.seated) break
    if (!took.loop && s.piece === 'LOOP-96' && s.frac > 0.3) { await shot('loop'); took.loop = true }
    if (!took.top && process.env.EXTRA?.includes('hornetspeed=256') && s.v >= 250 && /^ST/.test(s.piece ?? '')) { await shot('straight-256'); took.top = true; console.log(`[${name}] straight at ${s.v} g/s on ${s.piece}`) }
    if (!took.jump && s.mode === 'air') { await page.waitForTimeout(150); await shot('jump'); took.jump = true }
    await page.waitForTimeout(40)
  }
  check(name, 'the loop and the jump ridden', took.loop && took.jump, JSON.stringify({ took, s }))
  const sets = await page.evaluate(async () => ({ ...(await import('/src/scene/trackRide.ts')).walkerSet }))
  console.log(`[${name}] the walker set down under the bike ${sets.ok} times, refused ${sets.no}`)
  const iv = moves.slice(1).map((t, i) => t - moves[i]).sort((a, b) => a - b)
  console.log(`[${name}] while riding (${gaps.length} reads): you (the walker) from the bike median ${gaps.sort((a, b) => a - b)[gaps.length >> 1]} g, most ${gaps[gaps.length - 1]} g; the published chain behind the bike median ${chains.sort((a, b) => a - b)[chains.length >> 1]} g, most ${chains[chains.length - 1]} g; the published place moved ${moves.length} times, median ${iv[iv.length >> 1]} ms apart (page time on this loaded machine)`)
  // Wherever it is now: ACCEL let go, every sound started in the next 2.5 s.
  const s5 = await state()
  const t1 = await page.evaluate(() => performance.now())
  await accel(false)
  await page.waitForTimeout(2500)
  const heard = await page.evaluate((t1) => window.__sounds.filter((x) => x.t >= t1), t1)
  const table = await page.evaluate(async () => Object.keys((await import('/src/lib/ships/hornet/hornetVoice.ts')).HORNET_TURBINE.shots))
  console.log(`[${name}] ACCEL let go at ${s5.v} g/s (${s5.piece}, seated ${s5.seated}): sounds started in 2.5 s: ${JSON.stringify(heard)}; one-shots in the table: ${table.join(', ')}`)
  check(name, 'no ACCEL release one-shot: none in the table, no sound of its length (1.15 s) started on letting go', !table.includes('accelRelease') && !heard.some((x) => !x.loop && Math.abs(x.s - 1.15) < 0.06), JSON.stringify(heard))
  // Thrown at the kicker's landing on this slow machine (frames of a second, the ride's step held to a quarter): back
  // in the seat where you stand, a few seconds of riding, then stopped there for the rotate and the side shots.
  if ((await state()).seated !== 'hornet') {
    const s5b = await state()
    console.log(`[${name}] out of the seat after the jump: ${JSON.stringify(s5b)}`)
    await pressHornet()
    const s5c = await until((x) => x.riding, 8000)
    console.log(`[${name}] back in the seat: riding ${s5c.riding}, on ${s5c.piece}`)
    const c0 = s5c.clock
    await accel(true)
    await until((x) => x.clock - c0 > 5 || !x.riding, 60000)
    await accel(false)
  }
  // Stopped: throttle down, then the camera round to look back along the trail, then at its side.
  if (!touch) { await page.keyboard.down('KeyS'); await until((s) => s.v < 1, 20000); await page.keyboard.up('KeyS') } else await until((s) => s.v < 1, 25000)
  await page.waitForTimeout(1500)
  const s6 = await state()
  check(name, 'stopped far along the course, still seated', s6.v < 1 && s6.seated === 'hornet', JSON.stringify(s6))
  // The owner's bug (2026-12-30): far along the course, in 3rd person, the camera rotated into VIEW (cursor mode): the
  // bike back at the start. Now your published place is where the bike is, in WALK and after the rotate, and the bike
  // is drawn on the course there (the shots after the drag are in VIEW, as his were).
  check(name, 'far along the course, in WALK, your place is where the bike is (within 3 g)', s6.placeGap !== null && s6.placeGap <= 3, JSON.stringify(s6))
  const bikeAt = () => page.evaluate(async () => {
    const { track } = await import('/src/scene/trackRide.ts')
    const cam = window.__camera, sc = window.__scene
    let tyre = null
    sc?.traverse((o) => { if (!tyre && o.isMesh && o.name === 'tyre' && o.visible) tyre = o })
    if (!tyre || !track.valid) return null
    const V = cam.position.constructor, r = track.rider
    const want = new V(r.at[0], r.at[1], r.at[2]).applyMatrix4(track.M), got = new V().setFromMatrixPosition(tyre.matrixWorld)
    const k = Math.pow(2, (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().scaleExp)
    return Math.round(got.distanceTo(want) * k * 10) / 10
  })
  await turn(W * 0.45)
  const s7 = await state()
  const b7 = await bikeAt()
  await shot('logo-side')
  console.log(`[${name}] after the rotate: in ${s7.walking ? 'WALK' : 'VIEW (cursor mode)'}, your place ${s7.placeGap} g from the bike, the bike drawn ${b7} g from where it rides (a wheel's half length is about 2)`)
  check(name, 'after the rotate, your place where the bike is and the bike drawn on the course there', s7.placeGap !== null && s7.placeGap <= 3 && b7 !== null && b7 < 4, JSON.stringify({ s7, b7 }))
  await turn(W * 0.45)
  await shot('trail-stopped')
  await turn(-W * 0.25)
  await shot('trail-side')
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
