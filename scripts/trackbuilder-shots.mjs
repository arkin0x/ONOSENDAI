/**
 * trackbuilder-shots.mjs: the track builder (?trackbuilder=1: lib/track/builder/, store/trackBuilder.ts) played the way
 * the owner would, through the real input path: a fresh load of `?ship=1&undertow=1&trackbuilder=1` (preview grants
 * only), GO, then the builder's own controls: taps on a phone, keys on a desk. The page is read, not written, except
 * where a step says so (the perf track is loaded from its text, as LOAD does).
 *
 *   01-new        TRACK, then CYBER HORNET: the start gate at your feet, the first road piece's ghost snapped on
 *   02-ghost      STRAIGHT 512 picked: its ghost on the open end
 *   03-flipped    CURVE 128 picked and FLIP on: the ghost turns the other way
 *   04-loop       nine pieces laid, the open end near the start: CLOSES
 *   05-close      the CLOSE group: the closing pieces lit green
 *   06-closed     placed: CLOSED, the whole loop from above (WHOLE)
 *   07-picked     a placed piece tapped in the scene: lit yellow, REPLACE
 *   08-hornet     RIDE, GRAVITY, the Hornet's slot: riding the built loop; a whole lap timed at the gate
 *   09-leap-ghost a new UNDERTOW track: THE LEAP picked from HILLS, its ghost on the gate; 09-pipes the WALLS group
 *   10-newkit     a loop of the new pieces (leap, half-pipe, hairpins, pipe, boost, wave), from its text, as LOAD does
 *   11-leap       RIDE in UNDERTOW: off KICKER 6 at 230, in the air; then landed on LANDING 512
 *   12-halfpipe   up the half-pipe's wall; 13-hairpin round the hairpin; 14-pipe in the pipe; the boost pad's push
 *   16-wrackline  WRACKLINE, the ready-made hard course, from the menu; 17a..g its hardest stretch in UNDERTOW, posed
 *   18-stack-*    SHOT_FROM=stack: UNDERTOW's preview (`&course=wrackline`), WRACKLINE over THE TIDEWAY: its gate, its fallaway and kicker, THE TIDEWAY under it
 *   19-lift-*     SHOT_FROM=stack SHOT_COURSE=tideway: the LIFT pad on THE TIDEWAY's gate, up to WRACKLINE and back down
 *   15-long       a 120 piece track (loaded from its text): frame times, CPU slowed 4x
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
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program|track|undefined|null|TypeError/i.test(m.text())) { bad++; console.log(`[${name}] console: ${m.text().slice(0, 900)}`) } })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  if (process.env.SHOT_LT) await page.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([Math.round(e.startTime), Math.round(e.duration)]) }).observe({ type: 'longtask', buffered: true }) } catch {} })
  const STACK = process.env.SHOT_FROM === 'stack'
  const START = process.env.SHOT_COURSE ?? 'wrackline'
  await page.goto(STACK ? `${URL}?ship=1&undertow=1${START === 'tideway' ? '' : `&course=${START}`}` : `${URL}?ship=1&undertow=1&trackbuilder=1`)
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
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const { trackOn } = await import('/src/lib/track/switch.ts')
    return {
      walking: !!cs.walking, anchor: !!cs.anchor, trackOn: trackOn(), valid: track.valid, hasCourse: !!c,
      open: b.open, sheet: b.sheet, kit: b.build?.kit ?? null, steps: b.build?.steps.length ?? 0, item: b.item, group: b.group, flip: b.flip, cursor: b.cursor,
      closes: b.close?.options.length ?? 0, near: !!b.close?.near, closed: !!b.close?.closed, courseClosed: !!b.laid?.course.closed, thumbs: Object.keys((await import('/src/scene/trackBuilderThumbs.ts')).useBuilderThumbs.getState()).length,
      laid: !!track.laid, walls: track.walls.length, gravity: w.gravity, falling: !!w.falling, onDeck: !!walkerOnDeck(),
      seated: sh.seated?.id ?? null, riding: track.riding, piece: c && c.placed[r.piece] ? c.placed[r.piece].def.id : null, v: Math.round(r.v), last: track.laps.last, started: track.laps.startedAt,
    }
  })
  const until = async (test, ms) => { const t0 = Date.now(); let s = await state(); while (Date.now() - t0 < ms) { if (test(s)) return s; await page.waitForTimeout(80); s = await state() } return s }
  /**
   * A control tapped (a phone) or clicked (a desk) where the page draws it: found by its class and what it says or its label,
   * then pressed at its middle, as a finger would. (Found in the page itself: locators' text matching stalls on this page.)
   */
  const find = (f) => page.evaluate(([cls, text, label]) => {
    for (const e of document.querySelectorAll(cls === 'button' ? 'button' : `.${cls}`)) {
      if (label && e.getAttribute('aria-label') !== label) continue
      if (text && !(e.textContent ?? '').replace(/\s+/g, ' ').includes(text)) continue
      e.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
      const r = e.getBoundingClientRect()
      if (r.width === 0 || r.height === 0 || e.disabled) continue
      return [r.x + r.width / 2, r.y + r.height / 2]
    }
    return null
  }, f)
  const tap = async (f) => {
    const t0 = Date.now()
    let at = await find(f)
    while (!at && Date.now() - t0 < 20000) { await page.waitForTimeout(150); at = await find(f) }
    if (!at) {
      await shot('zz-stuck').catch(() => undefined)
      console.log(`[${name}] stuck: no ${JSON.stringify(f)} ${JSON.stringify(await state().catch(() => null))}`)
      throw new Error(`no ${JSON.stringify(f)}`)
    }
    if (touch) await page.touchscreen.tap(at[0], at[1]); else await page.mouse.click(at[0], at[1])
  }
  const btn = (label) => (label === 'Ride' ? ['tb-ride', null, 'Ride'] : ['tb-act', null, label])
  const says = (cls, text) => [cls, text, null]
  const group = (text) => says('tb-group', text)
  const thumb = (label) => ['tb-thumb', null, label]
  /** A piece picked and placed: on a phone two taps on its thumbnail, on a desk its number key and Enter. */
  const lay = async (groupText, label, flip = false) => {
    if (touch) {
      const before = (await state()).steps
      await tap(group(groupText))
      await page.waitForTimeout(300)
      await tap(thumb(label))
      await page.waitForTimeout(400)
      if (flip) await tap(btn('FLIP'))
      await tap(btn('PLACE'))
      const after = await until((x) => x.steps > before, 3000)
      if (after.steps !== before + 1) console.log(`[${name}] laying ${label}: ${before} -> ${after.steps} pieces`)
    } else {
      await tap(group(groupText))
      const n = await page.evaluate((l) => [...document.querySelectorAll('.tb-strip .tb-thumb')].findIndex((e) => e.getAttribute('aria-label') === l), label)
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
  /** Out of the craft: the ride let go, then its slot pressed until you stand. */
  const getOut = async (id) => {
    await page.evaluate(async () => { (await import('/src/scene/trackRide.ts')).track.paused = false })
    for (let i = 0; i < 3; i++) {
      await pressSlot(await slotOf(id))
      const s = await until((x) => !x.seated, 3000)
      if (!s.seated) return
    }
    console.log(`[${name}] still in ${id}`)
  }
  const pressSlot = async (k) => {
    if (!touch) { await page.keyboard.press(`Digit${k + 1}`); return }
    const at = await page.evaluate((k) => { const e = document.querySelectorAll('.terrain-slot')[k]; if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] }, k)
    if (at) await page.touchscreen.tap(at[0], at[1])
  }
  const gravityOn = async () => {
    const w = await state(); if (w.gravity) return
    if (touch && await find(['button', 'GRAVITY', null])) await tap(['button', 'GRAVITY', null]); else await page.keyboard.press('KeyZ')
  }
  const accel = async (on) => {
    if (touch) {
      const at = await find(['button', 'ACCEL', null])
      if (!at) { console.log(`[${name}] no ACCEL`); return }
      await page.mouse.move(at[0], at[1])
      if (on) await page.mouse.down(); else await page.mouse.up()
    } else if (on) await page.keyboard.down('ShiftLeft'); else await page.keyboard.up('ShiftLeft')
  }
  /** The craft put on a piece, at speed, and let go (or held there, `hold`): a pose to see it on the new pieces. */
  const put = (spec) => page.evaluate(async (spec) => {
    const tr = await import('/src/scene/trackRide.ts')
    const t = tr.track, c = t.course, r = t.rider
    const pl = c.placed.find((q) => q.def.id === spec.id)
    r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = spec.s; r.w = spec.w ?? 0; r.psi = 0; r.v = spec.v
    t.paused = !!spec.hold
    if (t.index) (await import('/src/lib/track/follow.ts')).stepRider(c, t.index, r, 0, { target: r.v, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
    return pl.index
  }, spec)
  /** The builder's whole-track view, whichever view it is in now. */
  const whole = async () => {
    const v = await page.evaluate(async () => (await import('/src/store/trackBuilder.ts')).useTrackBuilder.getState().view)
    if (v === 'overview') return
    if (touch) await tap(btn('WHOLE')); else await page.keyboard.press('KeyV')
  }
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await page.waitForTimeout(1500) }

  // ---- UNDERTOW's preview without the builder (`&course=wrackline`): WRACKLINE laid over THE TIDEWAY, started on WRACKLINE
  if (STACK) {
    await gravityOn()
    const s0 = await until((x) => x.laid, 30000)
    const ids = await page.evaluate(async () => (await import('/src/scene/trackRide.ts')).track.course?.courses.map((c) => c.def.id))
    check(name, 'the stack laid: WRACKLINE over THE TIDEWAY', s0.laid && JSON.stringify(ids) === '["wrackline","tideway"]', JSON.stringify({ ids, s0 }))
    await page.waitForTimeout(2000)
    await shot('18-stack-gate')
    await pressSlot(await slotOf('undertow'))
    const s1 = await until((x) => x.riding, 10000)
    const on = () => page.evaluate(async () => (await import('/src/scene/trackRide.ts')).track.on)
    check(name, `UNDERTOW starts on ${START}, its own laps`, s1.riding && (await on()) === START, JSON.stringify({ on: await on(), s1 }))
    if (START === 'tideway') {
      // The LIFT (lib/track/lift.ts): the pad on THE TIDEWAY's gate takes you up to WRACKLINE's, and back down.
      const onGate = (course, spec) => page.evaluate(async ([course, spec]) => {
        const tr = await import('/src/scene/trackRide.ts')
        const t = tr.track, c = t.course, r = t.rider
        const pl = c.placed.find((q) => q.course === course && q.def.id === 'HV-GATE')
        r.mode = 'road'; r.face = 'top'; r.piece = pl.index; r.s = spec.s; r.w = spec.w; r.psi = 0; r.v = spec.v ?? 0
        t.paused = !!spec.hold
        if (t.index) (await import('/src/lib/track/follow.ts')).stepRider(c, t.index, r, 0, { target: 0, accel: 1, decel: 1, yawRate: 0, push: 0, laneOn: false, laneStrength: 1, jump: 0 })
      }, [course, spec])
      const where = () => page.evaluate(async () => { const t = (await import('/src/scene/trackRide.ts')).track; return { on: t.on, course: t.course.placed[t.rider.piece]?.course, y: Math.round(t.rider.at[1]), s: Math.round(t.rider.s), w: Math.round(t.rider.w) } })
      await dismiss()
      await view(true)
      await onGate('tideway', { s: 96, w: -15, hold: true }); await page.waitForTimeout(1800); await shot('19-lift-pad')
      await view(false)
      await onGate('tideway', { s: 110, w: -15, hold: true }); await page.waitForTimeout(1500); await shot('19-lift-pad-seat')
      await view(true)
      await onGate('tideway', { s: 182, w: -15 })
      const y0 = (await where()).y
      // (Timed in the ride's own steps: a slow software renderer takes longer in wall time.)
      const waitFor = async (test, ms) => { const t0 = Date.now(); let w = await where(); while (!test(w) && Date.now() - t0 < ms) { await page.waitForTimeout(100); w = await where() } return w }
      const mid = await waitFor((w) => w.y > y0 + 120, 20000)
      await shot('19-lift-rising')
      await waitFor((w) => w.course === 'wrackline', 20000)
      await page.waitForTimeout(800)
      const top = await where()
      await shot('19-lift-top')
      check(name, 'the LIFT pad carries you up, smoothly, onto WRACKLINE\'s gate, its laps running', mid.y > y0 + 20 && top.course === 'wrackline' && top.on === 'wrackline' && Math.abs(top.s - 182) <= 2 && Math.abs(top.w + 15) <= 2, JSON.stringify({ y0, mid, top }))
      await page.waitForTimeout(2500)
      check(name, 'set down, it waits: still on WRACKLINE while you stay on the pad', (await where()).course === 'wrackline', JSON.stringify(await where()))
      await onGate('wrackline', { s: 240, w: -15 }); await page.waitForTimeout(3000)
      await onGate('wrackline', { s: 182, w: -15 })
      const yTop = (await where()).y
      await waitFor((w) => w.y < yTop - 120, 20000); await shot('19-lift-falling')
      await waitFor((w) => w.course === 'tideway', 20000)
      await page.waitForTimeout(800)
      const down = await where()
      check(name, 'and the pad on WRACKLINE takes you back down to THE TIDEWAY', down.course === 'tideway' && down.on === 'tideway', JSON.stringify(down))
      await shot('19-lift-down')
      await ctx.close(); continue
    }
    await dismiss()
    await view(true)
    await put({ id: 'HV-FALL-512', s: 120, w: 0, v: 200, hold: true }); await page.waitForTimeout(1500); await shot('18-stack-fallaway')
    await put({ id: 'HV-KICK-6', s: 100, v: 220, hold: true }); await page.waitForTimeout(1500); await shot('18-stack-kicker')
    // Down on THE TIDEWAY: its corkscrew, WRACKLINE overhead; then its own laps run.
    await put({ id: 'HV-CORK-1024', s: 60, v: 180, hold: true }); await page.waitForTimeout(1500); await shot('18-stack-tideway')
    // Rolled over at the top of THE TIDEWAY's corkscrew: the road above your head is WRACKLINE.
    for (const [tag, at] of [['a', 420], ['b', 512], ['c', 600]]) { await put({ id: 'HV-CORK-1024', s: at, v: 180, hold: true }); await page.waitForTimeout(1500); await shot(`18-stack-over${tag}`) }
    await ctx.close()
    continue
  }

  // ---- a new Hornet track
  let hasEntry = false
  for (let i = 0; i < 150 && !hasEntry; i++) { hasEntry = !!(await find(['tb-entry.is-placed', null, null])); if (!hasEntry) await page.waitForTimeout(200) }
  if (!hasEntry) {
    const why = await page.evaluate(async () => ({
      flag: (await import('/src/lib/track/builder/flag.ts')).trackBuilderOn(),
      preview: (await import('/src/lib/blueprint/devGrant.ts')).previewHost(),
      terrain: (await import('/src/store/useTerrain.ts')).useTerrain.getState().active,
      entry: document.querySelectorAll('.tb-entry').length, lap: document.querySelectorAll('.terrainview').length, href: location.href,
    }))
    await shot('00-no-entry')
    check(name, 'the TRACK plate is there', false, JSON.stringify(why))
    await ctx.close()
    continue
  }
  if (process.env.SHOT_STOP === 'entry') { await shot('00-entry'); await ctx.close(); continue }
  /** The TRACK plate pressed until the builder is open (it may still be finding its place on the first try). */
  const openIt = async () => {
    for (let i = 0; i < 4; i++) {
      if ((await state()).open) return true
      await page.waitForTimeout(800)
      await tap(['tb-entry', null, null])
      const o = await until((s) => s.open, 3000)
      if (o.open) return true
      console.log(`[${name}] TRACK pressed, not open yet (${i + 1})`)
    }
    return false
  }
  check(name, 'TRACK opens the builder', await openIt())
  if (!process.env.SHOT_FROM) {
  await page.waitForTimeout(600)
  await tap(says('tb-kit', 'CYBER HORNET'))
  const s1 = await until((s) => s.laid && s.thumbs > 20, 30000)
  await page.waitForTimeout(1500)
  await shot('01-new')
  if (process.env.SHOT_GROUPS) {
    const at = await find(group('TURNS'))
    const under = await page.evaluate(([x, y]) => document.elementsFromPoint(x, y).slice(0, 5).map((e) => `${e.tagName}.${String(e.className?.baseVal ?? e.className).split(' ').join('.')}`), at)
    await tap(group('TURNS'))
    await page.waitForTimeout(1500)
    const g1 = (await state()).group
    await page.evaluate(() => { for (const b of document.querySelectorAll('.tb-group')) if (b.textContent.includes('HILLS')) b.click() })
    await page.waitForTimeout(800)
    const g2 = (await state()).group
    console.log(`[${name}] groups: at ${JSON.stringify(at)} under ${JSON.stringify(under)}; after a tap on TURNS: ${g1}; after a JS click on HILLS: ${g2}`)
    await ctx.close(); continue
  }
  if (process.env.SHOT_LAY) {
    console.log(`[${name}] lay check: ${await page.evaluate(async () => {
      const tr = await import('/src/scene/trackRide.ts')
      const before = { laid: !!tr.track.laid, valid: tr.track.valid, dbg: globalThis.__tbDbg, urls: performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /trackRide|trackBuilder|switch\.ts|flag\.ts|useCyberspace/.test(n)).map((n) => n.replace(/^https?:\/\/[^/]+/, '')) }
      let pc, err = null
      try { pc = tr.placeCourse() } catch (e) { err = String(e?.stack ?? e).slice(0, 600) }
      return JSON.stringify({ before, pc, err, laid: !!tr.track.laid, valid: tr.track.valid })
    })}`)
    await page.waitForTimeout(2500)
    await shot('00-after-lay')
    console.log(`[${name}] later: ${await page.evaluate(async () => { const tr = await import('/src/scene/trackRide.ts'); let n = 0; const t0 = performance.now(); await new Promise((d) => { const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else d() }; requestAnimationFrame(f) }); return JSON.stringify({ laid: !!tr.track.laid, valid: tr.track.valid, rafs: n }) })}`)
    await ctx.close(); continue
  }
  if (process.env.SHOT_PROF) {
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start')
    await page.waitForTimeout(6000)
    const { profile } = await cdp.send('Profiler.stop')
    const self = new Map(), dt = profile.timeDeltas, byId = new Map(profile.nodes.map((n) => [n.id, n]))
    for (let i = 0; i < profile.samples.length; i++) { const n = byId.get(profile.samples[i]); const f = n.callFrame; const k = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000) }
    const total = [...self.values()].reduce((a, b) => a + b, 0)
    console.log(`[${name}] profile ${Math.round(total)} ms:\n` + [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `  ${Math.round(v)} ms ${k}`).join('\n'))
    await ctx.close(); continue
  }
  if (process.env.SHOT_DOM) { console.log(await page.evaluate(async () => {
    const cam = await import('/src/scene/trackBuilderCam.ts')
    const pts = [[30, 885], [74, 885], [118, 885], [295, 885], [360, 885], [392, 130], [30, 740], [380, 740]]
    const name = (e) => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').join('.')}`
    const earth = [...document.querySelectorAll('body *')].filter((e) => e.children.length === 0 && /EARTH|^D$/.test(e.textContent ?? '')).map((e) => { const out = []; for (let x = e; x && out.length < 5; x = x.parentElement) out.push(name(x)); return out.join(' < ') })
    return JSON.stringify({ earth, camOn: cam.builderCamOn(), at: pts.map(([x, y]) => [x, y, document.elementsFromPoint(x, y).slice(0, 3).map(name)]) })
  })); await ctx.close(); continue }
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
  check(name, 'nine pieces laid (the gate and eight), the open end near the start, and it closes', s4.steps === 8 && s4.near && s4.closes > 0, JSON.stringify(s4))
  await tap(group('CLOSE'))
  await page.waitForTimeout(1500)
  await shot('05-close')
  if (touch) await tap(btn('PLACE')); else await page.keyboard.press('Enter')
  await page.waitForTimeout(400)
  await whole()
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

  if (process.env.SHOT_STOP === 'ride') { await ctx.close(); continue }
  // ---- ride it in the Hornet
  await tap(btn('Ride'))
  const s8b = await until((s) => s.riding, 10000)
  check(name, 'RIDE: the builder away, and you in the Hornet on the gate (a Hornet track), nothing else pressed', !s8b.open && s8b.seated === 'hornet' && s8b.riding && s8b.piece === 'GATE' && s8b.walls > 50, JSON.stringify(s8b))
  await dismiss()
  await view(true)
  await accel(true)
  await page.waitForTimeout(6000)
  await shot('08-hornet')
  const s8c = await until((s) => s.last !== null || !s.riding, 150000)
  await accel(false)
  check(name, 'a whole lap of the built loop, timed at the gate', s8c.last !== null && s8c.last > 5, JSON.stringify(s8c))
  await getOut('hornet')
  await page.waitForTimeout(800)

  }
  if (process.env.SHOT_FROM !== 'wrack') {
  // ---- a new UNDERTOW track: the new pieces in the palette, then a loop of them (loaded from its text, as LOAD does)
  await openIt()
  if ((await state()).kit) { await tap(btn('MENU')); await tap(says('tb-btn', 'NEW TRACK')) }
  await tap(says('tb-kit', 'UNDERTOW'))
  await until((s) => s.kit === 'hover' && s.thumbs > 100, 40000)
  await tap(group('HILLS'))
  await tap(thumb('THE LEAP'))
  await page.waitForTimeout(1800)
  await shot('09-leap-ghost')
  const s9a = await state()
  check(name, 'UNDERTOW: THE LEAP picked, its ghost on the gate', s9a.kit === 'hover' && s9a.item === 'LEAP', JSON.stringify(s9a))
  await tap(group('WALLS'))
  await page.waitForTimeout(1500)
  await shot('09-pipes')
  const kitText = '{"track":1,"kit":"hover","name":"NEW KIT TEST","pieces":[["HV-ST-512"],["LEAP"],["HV-HALFPIPE-512"],["HV-HP-128"],["HV-PIPE-512"],["HV-ST-512"],["HV-BOOST"],["HV-WAVE-768"],["HV-ST-256"],["HV-HP-128"],["FIT","",0,0,144]]}'
  const loaded = await page.evaluate(async (t) => (await import('/src/store/trackBuilder.ts')).trackBuilder.load(t), kitText)
  await page.waitForTimeout(500)
  await whole()
  await page.waitForTimeout(3000)
  const s10 = await state()
  await shot('10-newkit')
  check(name, 'the new-piece loop (leap, half-pipe, hairpins, pipe, boost, wave) laid and closed', loaded === null && s10.closed && s10.courseClosed, JSON.stringify({ loaded, ...s10 }))
  await tap(btn('Ride'))
  const s11a = await until((s) => s.riding, 10000)
  if (!s11a.riding) console.log(`[${name}] why not seated: ${JSON.stringify(await page.evaluate(async () => {
    const tr = await import('/src/scene/trackRide.ts'), sh = await import('/src/store/useShip.ts'), te = await import('/src/store/useTerrain.ts'), d = await import('/src/lib/ships/shipDef.ts')
    const w = (await import('/src/store/useWalk.ts')).useWalk.getState()
    return { toGate: tr.walkerToGate(), onDeck: tr.walkerOnDeck(), canSit: sh.canSit(), inHand: te.shipInHand()?.id ?? null, hotbar: te.useTerrain.getState().inventory.hotbar, undertow: d.UNDERTOW.itemId, kinds: d.SHIP_KINDS.map((k) => k.id), gravity: w.gravity, laid: !!tr.track.laid }
  }))}`)
  check(name, 'RIDE on a hovercraft track: you in the last hovercraft (UNDERTOW) on the gate', s11a.seated === 'undertow' && s11a.riding && s11a.piece === 'HV-GATE', JSON.stringify(s11a))
  await dismiss()
  await view(true)
  await accel(true)
  await page.waitForTimeout(2500)
  // The leap: onto KICKER 6 at 230, then the air off its lip.
  await put({ id: 'HV-KICK-6', s: 120, v: 230 })
  const mode = () => page.evaluate(async () => (await import('/src/scene/trackRide.ts')).track.rider.mode)
  let flew = false
  for (let i = 0; i < 80 && !flew; i++) { flew = (await mode()) !== 'road'; if (!flew) await page.waitForTimeout(50) }
  await page.waitForTimeout(150)
  const s11 = await state()
  await shot('11-leap')
  check(name, 'UNDERTOW leaves the kicker\'s lip into the air', flew, JSON.stringify(s11))
  const landed = await until((s) => s.piece === 'HV-LAND-512' || s.piece === 'HV-HALFPIPE-512', 8000)
  check(name, 'UNDERTOW flew the leap and landed on its landing', landed.riding && (landed.piece === 'HV-LAND-512' || landed.piece === 'HV-HALFPIPE-512'), JSON.stringify({ s11, landed }))
  await accel(false)
  await put({ id: 'HV-HALFPIPE-512', s: 256, w: -46, v: 200, hold: true })
  await page.waitForTimeout(1500)
  await shot('12-halfpipe')
  await put({ id: 'HV-HP-128', s: 200, w: 0, v: 110, hold: true })
  await page.waitForTimeout(1500)
  await shot('13-hairpin')
  await put({ id: 'HV-PIPE-512', s: 256, w: 0, v: 220, hold: true })
  await page.waitForTimeout(1500)
  await shot('14-pipe')
  await put({ id: 'HV-BOOST', s: 20, v: 180 })
  await page.waitForTimeout(1800)
  const sb = await state()
  console.log(`[${name}] after the boost pad, no ACCEL: ${sb.v} g/s on ${sb.piece}`)
  check(name, 'the boost pad pushes UNDERTOW on without ACCEL', sb.v >= 180, JSON.stringify(sb))
  await getOut('undertow')
  await page.waitForTimeout(800)

  }
  // ---- WRACKLINE, the ready-made hard course: from the menu, the whole of it, then its hardest stretch in UNDERTOW
  await openIt()
  if ((await state()).kit) await tap(btn('MENU'))
  await page.waitForTimeout(1200)
  await shot('16-menu')
  await tap(says('tb-saved__row', 'WRACKLINE'))
  await page.waitForTimeout(600)
  const v16 = await page.evaluate(async () => (await import('/src/store/trackBuilder.ts')).useTrackBuilder.getState().view)
  await whole()
  await page.waitForTimeout(3000)
  const s16 = await state()
  await shot('16-wrackline')
  check(name, 'WRACKLINE loads from the menu, closed', s16.kit === 'hover' && s16.closed && s16.courseClosed && s16.steps === 22, JSON.stringify(s16))
  await tap(btn('Ride'))
  const s17 = await until((s) => s.riding, 10000)
  check(name, 'UNDERTOW on WRACKLINE', s17.seated === 'undertow' && s17.riding, JSON.stringify(s17))
  await dismiss()
  await view(true)
  // The hardest stretch, posed along it: the boost pad, the radius 256 corner it throws you at, the S, the hairpin.
  const strip = [
    ['a-boost', { id: 'HV-BOOST', s: 64, v: 256 }],
    ['b-pace', { id: 'HV-PACE', s: 128, v: 256 }],
    ['c-corner', { id: 'HV-CN-256-90', s: 200, w: 30, v: 240 }],
    ['d-s', { id: 'HV-S-512', s: 200, w: -20, v: 230 }],
    ['e-s', { id: 'HV-S-512', s: 600, w: 20, v: 220 }],
    ['f-hairpin', { id: 'HV-HP-128', s: 120, w: 24, v: 128 }],
    ['g-hairpin', { id: 'HV-HP-128', s: 300, w: 24, v: 128 }],
  ]
  for (const [tag, spec] of strip) { await put({ ...spec, hold: true }); await page.waitForTimeout(1300); await shot(`17${tag}`) }
  await getOut('undertow')
  await page.waitForTimeout(800)

  if (process.env.SHOT_STOP === 'long') { await ctx.close(); continue }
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
  await shot('15-long')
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
