/**
 * trackbuilder-shots.mjs: the track builder (?trackbuilder=1: lib/track/builder/, store/trackBuilder.ts) played the way
 * the owner would, through the real input path: a fresh load of `?ship=1&undertow=1&trackbuilder=1` (preview grants
 * only), GO, then the builder's own controls: taps on a phone, keys on a desk. The page is read, not written, except
 * where a step says so (the perf track is loaded from its text, as LOAD does).
 *
 *   01-new        TRACK, then CYBER HORNET: the start gate at your feet, the first road piece's ghost snapped on
 *   02-ghost      STRAIGHT 512 picked: its ghost on the open end
 *   03-flipped    CURVE 128 picked and FLIP on: the ghost turns the other way
 *   04-loop       eight pieces placed, the open end near the start: CLOSES
 *   05-close      the CLOSE group: the closing pieces lit green
 *   06-closed     placed: CLOSED, the whole loop from above (WHOLE)
 *   07-picked     a placed piece tapped in the scene: lit yellow, REPLACE
 *   08-hornet     RIDE, GRAVITY, the Hornet's slot: riding the built loop; a whole lap timed at the gate
 *   09-hover      a new UNDERTOW track built and closed (WHOLE)
 *   10-undertow   RIDE in UNDERTOW on it, from behind
 *   11-long       a 120 piece track (loaded from its text): frame times, CPU slowed 4x
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/trackbuilder-shots.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900).
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/trackbuilder-shots'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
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
  await page.goto(`${URL}?ship=1&undertow=1&trackbuilder=1`)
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
    await (await import('/src/lib/ships/undertow/data.ts')).loadUndertow()
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  if (!entered) { check(name, 'GO opened', false); await ctx.close(); continue }
  await page.waitForTimeout(5000)
  const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  await dismiss()
  const shot = async (what) => { await page.screenshot({ path: `${OUT}/${what}-${name}.png`, timeout: 120000 }) }

  /** What the page says now: read only. */
  const state = () => page.evaluate(async () => {
    const { track, walkerOnDeck } = await import('/src/scene/trackRide.ts')
    const b = (await import('/src/store/trackBuilder.ts')).useTrackBuilder.getState()
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const r = track.rider, c = track.course
    return {
      open: b.open, sheet: b.sheet, kit: b.build?.kit ?? null, steps: b.build?.steps.length ?? 0, item: b.item, group: b.group, flip: b.flip, cursor: b.cursor,
      closes: b.close?.options.length ?? 0, near: !!b.close?.near, closed: !!b.close?.closed, courseClosed: !!b.laid?.course.closed, thumbs: Object.keys((await import('/src/scene/trackBuilderThumbs.ts')).useBuilderThumbs.getState()).length,
      laid: !!track.laid, walls: track.walls.length, gravity: w.gravity, falling: !!w.falling, onDeck: !!walkerOnDeck(),
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c && c.placed[r.piece] ? c.placed[r.piece].def.id : null, v: Math.round(r.v), last: track.laps.last, started: track.laps.startedAt,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(80); s = await state() } return s }
  const tap = async (loc) => { if (touch) await loc.tap(); else await loc.click() }
  const btn = (label) => page.locator(`button[aria-label="${label}"]`).first()
  const group = (text) => page.locator('.tb-group').filter({ hasText: new RegExp(`^${text}$`) }).first()
  const thumb = (label) => page.locator(`.tb-thumb[aria-label="${label}"]`).first()
  /** A piece picked and placed: on a phone two taps on its thumbnail, on a desk its number key and Enter. */
  const lay = async (groupText, label, flip = false) => {
    if (touch) {
      await tap(group(groupText))
      await tap(thumb(label))
      if (flip) await tap(btn('FLIP'))
      await tap(flip ? btn('PLACE') : thumb(label))
    } else {
      await tap(group(groupText))
      const n = await page.locator('.tb-strip .tb-thumb').evaluateAll((els, l) => els.findIndex((e) => e.getAttribute('aria-label') === l), label)
      await page.keyboard.press(String((n + 1) % 10))
      if (flip) await page.keyboard.press('KeyF')
      await page.keyboard.press('Enter')
    }
    await page.waitForTimeout(250)
  }
  const slotOf = (id) => page.evaluate(async (id) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const d = await import('/src/lib/ships/shipDef.ts')
    return t.getState().inventory.hotbar.indexOf((id === 'hornet' ? d.HORNET : d.UNDERTOW).itemId)
  }, id)
  const pressSlot = async (k) => { if (touch) await page.locator('.terrain-slot').nth(k).tap(); else await page.keyboard.press(`Digit${k + 1}`) }
  const gravityOn = async () => { const w = await state(); if (w.gravity) return; if (touch) await page.locator('button').filter({ hasText: /GRAVITY/ }).first().tap(); else await page.keyboard.press('KeyZ') }
  const accel = async (on) => {
    if (touch) {
      const b = page.locator('button').filter({ hasText: /ACCEL/ }).first()
      const box = await b.boundingBox()
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      if (on) await page.mouse.down(); else await page.mouse.up()
    } else if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft')
  }
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }

  // ---- a new Hornet track
  await tap(page.locator('.tb-entry'))
  await page.waitForTimeout(600)
  await tap(page.locator('.tb-kit').filter({ hasText: 'CYBER HORNET' }))
  const s1 = await until((s) => s.laid && s.thumbs > 20, 30000)
  await page.waitForTimeout(1500)
  await shot('01-new')
  check(name, 'a new track: the gate laid at your feet, the first road piece ghosted, thumbnails made', s1.open && s1.kit === 'hornet' && s1.steps === 0 && s1.laid && s1.item === 'ST-64' && s1.thumbs > 20, JSON.stringify(s1))

  await tap(thumb('STRAIGHT 512'))
  await page.waitForTimeout(1500)
  await shot('02-ghost')
  await tap(btn('PLACE'))
  await page.waitForTimeout(300)
  await tap(group('TURNS'))
  await tap(thumb('CURVE 128'))
  if (touch) await tap(btn('FLIP')); else await page.keyboard.press('KeyF')
  await page.waitForTimeout(1500)
  await shot('03-flipped')
  const s3 = await state()
  check(name, 'CURVE 128 picked, FLIP on', s3.item === 'CV-128-90' && s3.flip && s3.steps === 1, JSON.stringify(s3))
  if (touch) await tap(btn('PLACE')); else await page.keyboard.press('Enter')
  await page.waitForTimeout(250)
  // A loop turning right: the rest of it.
  await lay('ROAD', 'STRAIGHT 256')
  await lay('TURNS', 'CURVE 128', true)
  await lay('ROAD', 'STRAIGHT 512')
  await lay('ROAD', 'STRAIGHT 128')
  await lay('TURNS', 'CURVE 128', true)
  await lay('ROAD', 'STRAIGHT 256')
  await page.waitForTimeout(1500)
  const s4 = await state()
  await shot('04-loop')
  check(name, 'eight pieces laid, the open end near the start, and it closes', s4.steps === 7 && s4.near && s4.closes > 0, JSON.stringify(s4))
  await tap(group('CLOSE'))
  await page.waitForTimeout(1500)
  await shot('05-close')
  if (touch) await tap(btn('PLACE')); else await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  if (touch) await tap(btn('WHOLE')); else await page.keyboard.press('KeyV')
  await page.waitForTimeout(2500)
  const s6 = await state()
  await shot('06-closed')
  check(name, 'closed exactly: 10 or more pieces, the course a closed circuit', s6.closed && s6.courseClosed && s6.steps + 1 >= 10, JSON.stringify(s6))

  // A placed piece tapped in the scene: the third piece's middle, where the camera draws it.
  const at = await page.evaluate(async () => {
    const cam = await import('/src/scene/trackBuilderCam.ts')
    const b = (await import('/src/store/trackBuilder.ts')).useTrackBuilder.getState()
    const i = b.laid.stepOf.indexOf(2)
    return cam.builderScreenPoint(i, 0.5, innerWidth, innerHeight)
  })
  if (at) await (touch ? page.touchscreen.tap(at[0], at[1]) : page.mouse.click(at[0], at[1]))
  await page.waitForTimeout(1500)
  const s7 = await state()
  await shot('07-picked')
  check(name, 'a placed piece tapped in the scene is picked: REPLACE', s7.cursor === 2, JSON.stringify({ at, ...s7 }))
  if (!touch) await page.keyboard.press('Escape'); else await page.evaluate(async () => (await import('/src/store/trackBuilder.ts')).trackBuilder.pickStep(null))

  // ---- ride it in the Hornet
  await tap(btn('Ride'))
  await page.waitForTimeout(1200)
  await gravityOn()
  await page.waitForTimeout(2500)
  const s8a = await state()
  check(name, 'RIDE: the builder away, standing on the start gate', !s8a.open && s8a.gravity && !s8a.falling && s8a.onDeck && s8a.walls > 50, JSON.stringify(s8a))
  await pressSlot(await slotOf('hornet'))
  const s8b = await until((s) => s.riding, 10000)
  check(name, 'the Hornet sat in on the gate: riding the built track', s8b.seated === 'hornet' && s8b.riding && s8b.piece === 'GATE', JSON.stringify(s8b))
  await dismiss()
  await view(true)
  await accel(true)
  await page.waitForTimeout(6000)
  await shot('08-hornet')
  const s8c = await until((s) => s.last !== null || !s.riding, 150000)
  await accel(false)
  check(name, 'a whole lap of the built loop, timed at the gate', s8c.last !== null && s8c.last > 5, JSON.stringify(s8c))
  await pressSlot(await slotOf('hornet'))
  await page.waitForTimeout(1500)

  // ---- a new UNDERTOW track, built and closed
  await tap(page.locator('.tb-entry'))
  await page.waitForTimeout(600)
  await tap(btn('MENU'))
  await tap(page.locator('.tb-btn').filter({ hasText: 'NEW TRACK' }))
  await tap(page.locator('.tb-kit').filter({ hasText: 'UNDERTOW' }))
  await until((s) => s.kit === 'hover' && s.thumbs > 35, 30000)
  await lay('ROAD', 'CHANNEL 512')
  await lay('ROAD', 'CHANNEL 256')
  await lay('TURNS', 'SWEEPER 512')
  await lay('ROAD', 'CHANNEL 512')
  await lay('TURNS', 'SWEEPER 512')
  await lay('HILLS', 'DIP AND CREST')
  await lay('ROAD', 'CHANNEL 256')
  await lay('TURNS', 'SWEEPER 512')
  const s9a = await state()
  check(name, 'UNDERTOW: eight channels laid, near the start, and it closes', s9a.kit === 'hover' && s9a.steps === 8 && s9a.closes > 0, JSON.stringify(s9a))
  await tap(group('CLOSE'))
  if (touch) await tap(btn('PLACE')); else await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  const v9 = await page.evaluate(async () => (await import('/src/store/trackBuilder.ts')).useTrackBuilder.getState().view)
  if (v9 !== 'overview') { if (touch) await tap(btn('WHOLE')); else await page.keyboard.press('KeyV') }
  await page.waitForTimeout(2500)
  const s9 = await state()
  await shot('09-hover')
  check(name, 'UNDERTOW track closed exactly', s9.closed && s9.courseClosed, JSON.stringify(s9))
  await tap(btn('Ride'))
  await page.waitForTimeout(1500)
  await gravityOn()
  await page.waitForTimeout(2500)
  await pressSlot(await slotOf('undertow'))
  const s10a = await until((s) => s.riding, 10000)
  check(name, 'UNDERTOW sat in on the built track', s10a.seated === 'undertow' && s10a.riding && s10a.piece === 'HV-GATE', JSON.stringify(s10a))
  await dismiss()
  await view(true)
  await accel(true)
  await page.waitForTimeout(7000)
  await shot('10-undertow')
  const s10 = await state()
  await accel(false)
  check(name, 'UNDERTOW riding the built track at speed', s10.riding && s10.v > 60, JSON.stringify(s10))
  await pressSlot(await slotOf('undertow'))
  await page.waitForTimeout(1500)

  // ---- a long track: 120 pieces, loaded from its text (as LOAD does), the CPU slowed 4x
  const perf = await page.evaluate(async () => {
    const st = await import('/src/store/trackBuilder.ts')
    const ring = [['ST-512'], ['CV-128-45'], ['ST-256'], ['CV-128-45', 'm'], ['RAMP-32'], ['ST-128'], ['RAMP-32', 'b'], ['CV-256-45'], ['LOOP-96'], ['SB-96'], ['ST-512'], ['CV-128-90', 'b']]
    const pieces = []
    while (pieces.length < 119) pieces.push(...ring)
    const text = JSON.stringify({ track: 1, kit: 'hornet', name: 'LONG', pieces: pieces.slice(0, 119) })
    st.trackBuilder.openBuilder()
    const t0 = performance.now()
    const err = st.trackBuilder.load(text)
    const loadMs = performance.now() - t0
    const s = st.useTrackBuilder.getState()
    const t1 = performance.now()
    st.trackBuilder.pickItem('ST-256'); st.trackBuilder.place()
    const placeMs = performance.now() - t1
    st.trackBuilder.setView('overview')
    return { err, loadMs: Math.round(loadMs), placeMs: Math.round(placeMs), pieces: s.laid.course.placed.length }
  })
  const cdp = await ctx.newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  await page.waitForTimeout(4000)
  const frames = async () => page.evaluate(() => new Promise((done) => {
    const ts = []
    const f = (t) => { ts.push(t); if (ts.length < 90) requestAnimationFrame(f); else { const d = ts.slice(1).map((x, i) => x - ts[i]).sort((a, b) => a - b); done({ median: Math.round(d[d.length >> 1]), p95: Math.round(d[Math.floor(d.length * 0.95)]) }) } }
    requestAnimationFrame(f)
  }))
  const fOverview = await frames()
  await shot('11-long')
  await page.evaluate(async () => (await import('/src/store/trackBuilder.ts')).trackBuilder.setView('follow'))
  await page.waitForTimeout(3000)
  const fFollow = await frames()
  const tPlace = await page.evaluate(async () => {
    const st = await import('/src/store/trackBuilder.ts')
    const t0 = performance.now(); st.trackBuilder.pickItem('ST-128'); st.trackBuilder.place(); return Math.round(performance.now() - t0)
  })
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  console.log(`[${name}] long track: ${JSON.stringify(perf)}; CPU 4x slower: frame ms overview ${JSON.stringify(fOverview)}, close up ${JSON.stringify(fFollow)}, one PLACE ${tPlace} ms`)
  check(name, 'the 120 piece track laid from its text', perf.err === null && perf.pieces >= 120, JSON.stringify(perf))
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
