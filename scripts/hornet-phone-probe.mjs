/**
 * hornet-phone-probe.mjs: the owner's phone test of 2026-12-31 reproduced on the test course (?ship=1&track=1), at
 * 390x844 and his phone's 411x525 (1078x1376 at 2.625): the switch between the saddle and the chase view (where the
 * camera and the drawn bike are against where the bike rides, frame by frame), and the loop ridden slowly in the saddle
 * (the camera's up against the bike's, frame by frame), with pictures. Same boilerplate as hornet-morning-shots.mjs.
 * Usage: node scripts/hornet-phone-probe.mjs [url] [out dir]; SHOT_SCREEN=390x844 or 411x525 for one.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/hornet-phone-probe'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }

const SCREENS = [
  { name: '390x844', viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '411x525', viewport: { width: 411, height: 525 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 },
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2.625 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  { name: '1440x900@2', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 },
]
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || process.env.SHOT_SCREEN.split(',').includes(x.name))) {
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

  /** A thumb on the throttle (real touch): up `up` px and sideways `side` px from its middle, held `holdMs`, then lifted. */
  const thumb = async (up, side = 0, holdMs = 0) => {
    const b = await page.locator('.ship-throttle').first().boundingBox()
    const cdp = await ctx.newCDPSession(page)
    const x0 = b.x + b.width / 2, y0 = b.y + b.height * 0.75
    const pt = (x, y) => [{ x, y, id: 7 }]
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(x0, y0) })
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(x0 + (side * i) / 10, y0 - (up * i) / 10) }); await page.waitForTimeout(30) }
    if (holdMs) await page.waitForTimeout(holdMs)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  /** Where the camera and the drawn bike are against where the bike rides (gibsons), and the camera's up against the bike's (degrees). */
  const pose = () => page.evaluate(async () => {
    const { track } = await import('/src/scene/trackRide.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const cam = window.__camera, sc = window.__scene
    if (!cam || !track.valid) return null
    let tyre = null
    sc.traverse((o) => { if (!tyre && o.isMesh && o.name === 'tyre' && o.visible) { let v = true; for (let p = o; p; p = p.parent) if (!p.visible) v = false; if (v) tyre = o } })
    const V = cam.position.constructor, r = track.rider, k = 2 ** cs.scaleExp
    const at = new V(r.at[0], r.at[1], r.at[2]).applyMatrix4(track.M)
    const q = new cam.quaternion.constructor(); track.M.decompose(new V(), q, new V())
    const up = new V(r.camUp[0], r.camUp[1], r.camUp[2]).applyQuaternion(q).normalize()
    const cup = new V(0, 1, 0).applyQuaternion(cam.quaternion)
    const cfw = new V(0, 0, -1).applyQuaternion(cam.quaternion)
    const fw = new V(r.fwd[0], r.fwd[1], r.fwd[2]).applyQuaternion(q).normalize()
    const deg = (a, b) => Math.round((Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 1800) / Math.PI) / 10
    const bike = tyre ? new V().setFromMatrixPosition(tyre.matrixWorld) : null
    return { riding: track.riding, piece: track.course?.placed[r.piece].def.id, v: Math.round(r.v), mode: r.mode, cam: Math.round(cam.position.distanceTo(at) * k * 10) / 10, bike: bike ? Math.round(bike.distanceTo(at) * k * 10) / 10 : null, upDeg: deg(cup, up), fwdDeg: deg(cfw, fw), walking: cs.walking }
  })
  const sample = async (ms, every = 120) => { const out = []; const t0 = Date.now(); while (Date.now() - t0 < ms) { out.push(await pose()); await page.waitForTimeout(every) } return out }

  // 0. SIZES=1: only the speed's places at this size (owner, 2026-12-31): from behind, the readout's right edge on the
  // hotbar's and JUMP/ACCEL clear of it; in the seat, the Chevron and its digits as one, low over the bike.
  if (process.env.SIZES) {
    if (!(await outside())) await viewKey()
    await page.waitForTimeout(2500)
    const rects = await page.evaluate(() => {
      const r = (q) => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return b.width ? [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] : null }
      const pad = [...document.querySelectorAll('.walkside > .touchpad__key')].map((e) => e.getBoundingClientRect()).filter((b) => b.width)
      return { speed: r('.ship-speed'), hotbar: r('.terrain-hotbar'), pad: pad.length ? [Math.round(Math.min(...pad.map((b) => b.left))), Math.round(Math.min(...pad.map((b) => b.top))), Math.round(Math.max(...pad.map((b) => b.right))), Math.round(Math.max(...pad.map((b) => b.bottom)))] : null, lift: document.documentElement.style.getPropertyValue('--speed-lift') }
    })
    const ov = rects.speed && rects.pad && rects.pad[0] < rects.speed[2] && rects.pad[2] > rects.speed[0] && rects.pad[1] < rects.speed[3] && rects.pad[3] > rects.speed[1]
    check(name, 'from behind: the readout right edge on the hotbar right edge, just over it, JUMP/ACCEL clear', !!rects.speed && !!rects.hotbar && Math.abs(rects.speed[2] - rects.hotbar[2]) <= 1 && rects.speed[3] <= rects.hotbar[1] && !ov, JSON.stringify(rects))
    await shot('sizes-chase')
    if (process.env.LAYOUT) console.log(`[${name}] fixed: ${JSON.stringify(await page.evaluate(() => {
      const out = [], W = innerWidth, H = innerHeight
      for (const e of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(e); if (cs.position !== 'fixed' && cs.position !== 'absolute') continue
        const b = e.getBoundingClientRect(); if (!b.width || !b.height || b.width * b.height > W * H * 0.4 || cs.visibility === 'hidden' || cs.display === 'none') continue
        const p = e.parentElement && getComputedStyle(e.parentElement).position; if (p === 'fixed' || p === 'absolute') continue
        out.push(`${(e.className && e.className.baseVal === undefined ? e.className : e.tagName).toString().split(' ').slice(0, 2).join('.')} ${[b.left, b.top, b.right, b.bottom].map(Math.round).join(',')}`)
      }
      return out
    }))}`)
    await viewKey(); await page.waitForTimeout(2500)
    await shot('sizes-saddle')
    // The pad's keys on foot again: their own green (owner, 2026-12-31: the ship's colors only while seated).
    await page.evaluate(async () => { (await import('/src/store/useShip.ts')).exitShip() })
    await page.waitForTimeout(2500)
    const keyRgb = await page.evaluate(() => { const e = document.querySelector('.walkside .touchpad__key--jump'); return e ? getComputedStyle(e).borderColor + ' / ' + (document.querySelector('.walkside')?.getAttribute('data-ship-keys') ?? 'none') : 'no pad' })
    console.log(`[${name}] on foot: JUMP ${keyRgb}`)
    await shot('keys-on-foot')
    await ctx.close()
    continue
  }

  // VISOR=1: the saddle's visor (owner's pick, 2026-12-31): straight, leaned and looking down a little at the decal.
  if (process.env.VISOR) {
    if (await outside()) await viewKey()
    await page.waitForTimeout(2500)
    await shot('visor-straight')
    // Looking down a little: LOOK held a quarter of a radian down.
    await page.evaluate(async () => { const m = await import('/src/lib/ships/rideLook.ts'); m.rideLook.held = true; m.rideLook.pitch = -0.3 })
    await page.waitForTimeout(800)
    await shot('visor-down')
    await page.evaluate(async () => { const m = await import('/src/lib/ships/rideLook.ts'); m.rideLook.held = false })
    await page.waitForTimeout(1500)
    // Leaned: riding and steering hard right, held while the picture is taken.
    if (touch) {
      const b = await page.locator('.ship-throttle').first().boundingBox()
      const cdp = await ctx.newCDPSession(page)
      const x0 = b.x + b.width / 2, y0 = b.y + b.height * 0.75
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 5 }] })
      for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + Number(process.env.LEANX ?? 4.5) * i, y: y0 - 7.5 * i, id: 5 }] }); await page.waitForTimeout(30) }
      await page.waitForTimeout(2500)
      console.log(`[${name}] leaned: ${JSON.stringify(await page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight; return { lean: Math.round((f.lean * 1800) / Math.PI) / 10, speed: Math.round(f.speed) } }))}`)
      await shot('visor-lean')
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await page.keyboard.press('KeyW'); await page.keyboard.press('KeyW')
      await page.waitForTimeout(2500)
      await page.keyboard.down('KeyD'); await page.waitForTimeout(1200)
      console.log(`[${name}] leaned: ${JSON.stringify(await page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight; return { lean: Math.round((f.lean * 1800) / Math.PI) / 10, speed: Math.round(f.speed) } }))}`)
      await shot('visor-lean')
      await page.keyboard.up('KeyD')
    }
    // The start on getting on (owner, 2026-12-31): off and on again, looking down at the dash; the canvas every 0.2 s.
    if (process.env.RITUAL) {
      await page.evaluate(async () => { (await import('/src/store/useShip.ts')).exitShip() })
      await page.waitForTimeout(2500)
      await page.evaluate(async () => { const m = await import('/src/lib/ships/rideLook.ts'); window.__pitch = innerHeight > innerWidth ? -0.8 : -0.42; if (!window.__pitchLoop) { window.__pitchLoop = true; const keep = () => { if (window.__pitch != null) { m.rideLook.held = true; m.rideLook.pitch = window.__pitch } requestAnimationFrame(keep) }; requestAnimationFrame(keep) } })
      await pressHornet()
      await page.waitForTimeout(3000)
      await page.evaluate(async () => { const m = await import('/src/lib/ships/rideLook.ts'); window.__pitch = innerHeight > innerWidth ? -0.8 : -0.42; if (!window.__pitchLoop) { window.__pitchLoop = true; const keep = () => { if (window.__pitch != null) { m.rideLook.held = true; m.rideLook.pitch = window.__pitch } requestAnimationFrame(keep) }; requestAnimationFrame(keep) } })
      // Six moments of the start held still in turn (lib/ships/ignition.ts hold): before, the key turning, turned, the
      // button in and lighting, lit, running.
      const moments = [0, 0.15, 0.3, 0.37, 0.6, 1.2]
      const dir = `${OUT}/ritual-${name}`
      const { mkdirSync } = await import('node:fs'); mkdirSync(dir, { recursive: true })
      for (const [i, t] of moments.entries()) {
        await page.evaluate(async (t) => { (await import('/src/lib/ships/ignition.ts')).ignition.hold = t }, t)
        await page.waitForTimeout(1200)
        await page.screenshot({ path: `${dir}/${i}-t${t.toFixed(2)}.png`, timeout: 120000 })
        if (i === 0) await shot('visor-dash-unlit')
      }
      await page.evaluate(async () => { (await import('/src/lib/ships/ignition.ts')).ignition.hold = null })
      const { execFileSync } = await import('node:child_process')
      try { execFileSync('/data/bin/ffmpeg', ['-loglevel', 'error', '-y', '-pattern_type', 'glob', '-i', `${dir}/*.png`, '-vf', 'scale=480:-1,tile=6x1', '-frames:v', '1', `${OUT}/ritual-strip-${name}.png`]) } catch (e) { console.log(`[${name}] strip failed: ${e.message}`) }
      await page.waitForTimeout(800)
      await shot('visor-dash-lit')
      console.log(`[${name}] ritual: ${moments.length} moments held still: ${moments.join(', ')} s`)
      // The tag swinging (owner, 2026-12-31): looking down at the dash, a hard lean then a jump and its landing, a frame
      // every 0.25 s.
      if (process.env.TAGSWING) {
        const { writeFileSync, mkdirSync: mk } = await import('node:fs')
        await page.evaluate(async () => { const m = await import('/src/lib/ships/rideLook.ts'); window.__pitch = innerHeight > innerWidth ? -0.8 : -0.42; if (!window.__pitchLoop) { window.__pitchLoop = true; const keep = () => { if (window.__pitch != null) { m.rideLook.held = true; m.rideLook.pitch = window.__pitch } requestAnimationFrame(keep) }; requestAnimationFrame(keep) } })
        await page.evaluate(() => {
          const c = document.querySelector('canvas'); window.__tag = []; const t0 = performance.now()
          const tick = () => { if (performance.now() - t0 >= window.__tag.length * 250) window.__tag.push(c.toDataURL('image/jpeg', 0.8)); if (window.__tag.length < 16) requestAnimationFrame(tick) }
          requestAnimationFrame(tick)
        })
        if (touch) {
          const b = await page.locator('.ship-throttle').first().boundingBox()
          const cdp = await ctx.newCDPSession(page)
          const x0 = b.x + b.width / 2, y0 = b.y + b.height * 0.75
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 7 }] })
          for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + 4.5 * i, y: y0 - 7.5 * i, id: 7 }] }); await page.waitForTimeout(30) }
          await page.waitForTimeout(1400)
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0, y: y0 - 75, id: 7 }] })
          await page.waitForTimeout(500)
          const j = page.locator('.walkside .touchpad__key--jump').first()
          await j.dispatchEvent('pointerdown'); await page.waitForTimeout(120); await j.dispatchEvent('pointerup')
          await page.waitForTimeout(2500)
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        } else {
          await page.keyboard.down('KeyW'); await page.keyboard.down('KeyD'); await page.waitForTimeout(1500); await page.keyboard.up('KeyD')
          await page.waitForTimeout(400); await page.keyboard.press('Space'); await page.waitForTimeout(2500); await page.keyboard.up('KeyW')
        }
        const t1 = Date.now()
        while (Date.now() - t1 < 60000 && (await page.evaluate(() => window.__tag.length)) < 16) await page.waitForTimeout(250)
        const urls = await page.evaluate(() => window.__tag)
        const dir = `${OUT}/tagswing-${name}`; mk(dir, { recursive: true })
        urls.forEach((u, i) => writeFileSync(`${dir}/${String(i).padStart(2, '0')}.jpg`, Buffer.from(u.split(',')[1], 'base64')))
        console.log(`[${name}] tag swing: ${urls.length} frames 0.25 s apart (lean, then a jump and landing)`)
      }
    }
    await ctx.close()
    continue
  }

  // ROLL=1: a full roll round the inside of the tunnel from the chase camera (owner, 2026-12-31: "I whip around the
  // seam"): put in the tunnel's middle, held heading across, a frame strip of the roll.
  if (process.env.ROLL) {
    const { writeFileSync, mkdirSync } = await import('node:fs')
    const { execFileSync } = await import('node:child_process')
    if (!(await outside())) await viewKey()
    await page.waitForTimeout(1500)
    if (touch) await thumb(75); else { await page.keyboard.down('KeyW'); await page.waitForTimeout(800); await page.keyboard.up('KeyW') }
    await until((x) => x.v >= 40, 30000)
    const got = await page.evaluate(async () => {
      const { track } = await import('/src/scene/trackRide.ts')
      const { placeRider } = await import('/src/lib/track/follow.ts')
      const c = track.course, tun = c.placed.find((q) => q.def.id === 'TUN')
      const v = track.rider.v
      placeRider(c, track.rider, tun.index, tun.L / 2 - 60)
      track.rider.v = v
      const canvas = document.querySelector('canvas'); window.__roll = []; window.__ups = []
      const t0 = performance.now()
      const hold = () => {
        track.rider.psi = Math.PI / 2 - 0.12
        const t = performance.now() - t0
        if (t >= window.__roll.length * 220 && window.__roll.length < 14) { window.__roll.push(canvas.toDataURL('image/jpeg', 0.7)); window.__ups.push([...track.rider.up].map((x) => +x.toFixed(2)).join(' ') + ' w ' + track.rider.w.toFixed(1)) }
        if (window.__roll.length < 14 && t < 60000) requestAnimationFrame(hold)
      }
      requestAnimationFrame(hold)
      return { v, L: tun.L }
    })
    const t1 = Date.now()
    while (Date.now() - t1 < 90000 && (await page.evaluate(() => window.__roll.length)) < 14) await page.waitForTimeout(300)
    const urls = await page.evaluate(() => window.__roll), ups = await page.evaluate(() => window.__ups)
    const dir = `${OUT}/roll-${name}`; mkdirSync(dir, { recursive: true })
    urls.forEach((u, i) => writeFileSync(`${dir}/${String(i).padStart(2, '0')}.jpg`, Buffer.from(u.split(',')[1], 'base64')))
    try { execFileSync('/data/bin/ffmpeg', ['-loglevel', 'error', '-y', '-i', `${dir}/%02d.jpg`, '-vf', 'scale=300:-1,tile=7x2', '-frames:v', '1', `${OUT}/roll-strip-${name}.png`]) } catch (e) { console.log(`[${name}] strip failed: ${e.message}`) }
    console.log(`[${name}] roll at ${got.v.toFixed(0)} g/s: ${urls.length} frames; up and across: ${ups.join(' | ')}`)
    await ctx.close()
    continue
  }

  // CHAIN=1: the split ring and the tag from the saddle over a lean and a landing (owner, 2026-12-31: "disconnect the
  // keyring from the 'remove' tag so they jingle jangle together at odd angles"): screenshots at the screen's own
  // resolution while it leans and jumps, and the angle between the ring's length and the tag's at each.
  if (process.env.CHAIN) {
    const { mkdirSync } = await import('node:fs')
    if (await outside()) { await viewKey(); await page.waitForTimeout(1500) }
    await page.evaluate(async () => { const m = await import('/src/lib/ships/rideLook.ts'); window.__pitch = innerHeight > innerWidth ? -0.62 : -0.42; const keep = () => { if (window.__pitch != null) { m.rideLook.held = true; m.rideLook.pitch = window.__pitch } requestAnimationFrame(keep) }; requestAnimationFrame(keep) })
    await page.waitForTimeout(3000)
    const dir = `${OUT}/chain-${name}`; mkdirSync(dir, { recursive: true })
    await page.evaluate(async () => {
      const { THREE } = await import('/src/lib/ships/hornet/kit.ts')
      const c = document.querySelector('canvas'); window.__ch = []; window.__gap = []; const t0 = performance.now()
      const down = (o) => new THREE.Vector3(0, -1, 0).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()))
      const tick = () => {
        if (performance.now() - t0 >= window.__ch.length * 200) {
          window.__ch.push(c.toDataURL('image/jpeg', 0.92))
          let ring = null, tag = null; window.__scene.traverse((o) => { if (o.name === 'ignTag' && !ring) ring = o; if (o.name === 'ignTagLink' && !tag) tag = o })
          window.__gap.push(ring && tag ? Math.round((down(ring).angleTo(down(tag)) * 180) / Math.PI) : -1)
        }
        if (window.__ch.length < 24) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
    const shots = (async () => {
      const t1 = Date.now()
      while (Date.now() - t1 < 120000 && (await page.evaluate(() => window.__ch.length)) < 24) await page.waitForTimeout(300)
      const { writeFileSync } = await import('node:fs')
      const urls = await page.evaluate(() => window.__ch)
      urls.forEach((u, k) => writeFileSync(`${dir}/${String(k).padStart(2, '0')}.jpg`, Buffer.from(u.split(',')[1], 'base64')))
      gaps.push(...(await page.evaluate(() => window.__gap)))
    })()
    const gaps = []
    if (touch) {
      const b = await page.locator('.ship-throttle').first().boundingBox()
      const cdp = await ctx.newCDPSession(page)
      const x0 = b.x + b.width / 2, y0 = b.y + b.height * 0.75
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 7 }] })
      for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + 4.5 * i, y: y0 - 7.5 * i, id: 7 }] }); await page.waitForTimeout(30) }
      await page.waitForTimeout(1600)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0, y: y0 - 75, id: 7 }] })
      await page.waitForTimeout(500)
      const j = page.locator('.walkside .touchpad__key--jump').first()
      await j.dispatchEvent('pointerdown'); await page.waitForTimeout(200); await j.dispatchEvent('pointerup')
      await page.waitForTimeout(3000)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await page.keyboard.down('KeyW'); await page.keyboard.down('KeyD'); await page.waitForTimeout(1600); await page.keyboard.up('KeyD')
      await page.waitForTimeout(400); await page.keyboard.down('Space'); await page.waitForTimeout(220); await page.keyboard.up('Space'); await page.waitForTimeout(3000); await page.keyboard.up('KeyW')
    }
    await shots
    console.log(`[${name}] chain: ring to tag angle per shot (deg): ${gaps.join(' ')}`)
    await ctx.close()
    continue
  }

  // DASH=1: the dash from the saddle on a desktop (owner, 2026-12-31: "the keyring/tag/button look blurry from first
  // person"), looking down at it: the canvas at its own size, what lies between the eye and each part, the drawing size.
  if (process.env.DASH) {
    const { writeFileSync } = await import('node:fs')
    if (await outside()) { await viewKey(); await page.waitForTimeout(1500) }
    await page.evaluate(async () => { const m = await import('/src/lib/ships/rideLook.ts'); window.__pitch = -0.42; const keep = () => { if (window.__pitch != null) { m.rideLook.held = true; m.rideLook.pitch = window.__pitch } requestAnimationFrame(keep) }; requestAnimationFrame(keep) })
    await page.waitForTimeout(3500)
    const got = await page.evaluate(async () => {
      const { THREE } = await import('/src/lib/ships/hornet/kit.ts')
      const scene = window.__scene, cam = window.__camera, canvas = document.querySelector('canvas')
      const meshes = []; scene.traverse((o) => { if (o.isMesh && o.visible) meshes.push(o) })
      const ray = new THREE.Raycaster(), eye = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld), out = {}
      for (const nm of ['ignTagStrap', 'ignKey', 'ignGlow']) {
        const t = meshes.find((m) => m.name === nm) ?? (() => { let f = null; scene.traverse((o) => { if (!f && o.name === nm) f = o }); return f })()
        if (!t) { out[nm] = 'missing'; continue }
        const c = new THREE.Vector3(); new THREE.Box3().setFromObject(t).getCenter(c)
        ray.set(eye, c.clone().sub(eye).normalize()); ray.near = 0; ray.far = eye.distanceTo(c) + 0.5
        out[nm] = ray.intersectObjects(meshes, false).slice(0, 6).map((h) => `${h.object.name || h.object.material?.type}${h.object.material?.transparent ? '(t)' : ''}@${h.distance.toFixed(3)}`).join(' ')
      }
      const tag = (() => { let f = null; scene.traverse((o) => { if (!f && o.name === 'ignTagStrap') f = o }); return f })()
      const map = tag?.material?.map
      return { css: [canvas.clientWidth, canvas.clientHeight], px: [canvas.width, canvas.height], dpr: devicePixelRatio, tex: map ? { w: map.image?.width, h: map.image?.height, mip: map.generateMipmaps, aniso: map.anisotropy, min: map.minFilter } : null, hits: out }
    })
    console.log(`[${name}] dash: ${JSON.stringify(got)}`)
    const url = await page.evaluate(() => document.querySelector('canvas').toDataURL('image/png'))
    writeFileSync(`${OUT}/dash-canvas-${name}.png`, Buffer.from(url.split(',')[1], 'base64'))
    await page.screenshot({ path: `${OUT}/dash-page-${name}.png` })
    await ctx.close()
    continue
  }

  // SCEN=jump,wheels,loop: the round's checks, each a frame strip (owner, 2026-12-31). jump: at 0, 8, 64 and 128 g/s
  // from behind, the bike upright through the air; wheels: from the side at 8, 32 and 128 g/s; loop: LOOP-96 at 64 and
  // 128 g/s, from the saddle and from behind.
  if (process.env.SCEN) {
    const { writeFileSync, mkdirSync } = await import('node:fs')
    const { execFileSync } = await import('node:child_process')
    const scen = process.env.SCEN.split(',')
    const setView = async (behind) => { if ((await outside()) !== behind) { await viewKey(); await page.waitForTimeout(1200) } }
    // Put the bike on a piece at a speed, held there each frame; `side`: a camera beside the wheels.
    const run = async (opts) => page.evaluate(async (o) => {
      window.__shipFlight = (await import('/src/lib/ships/flight.ts')).shipFlight
      const { track } = await import('/src/scene/trackRide.ts')
      const { placeRider } = await import('/src/lib/track/follow.ts')
      const c = track.course, pl = c.placed.find((q) => q.def.id === o.piece) ?? c.placed.find((q) => q.def.id.startsWith(o.piece))
      placeRider(c, track.rider, pl.index, o.at ?? 20)
      track.rider.v = o.v
      if (o.span) o.every = Math.max(40, ((pl.L - (o.at ?? 20)) / Math.max(1, o.v)) * 1000 / o.n)
      const canvas = document.querySelector('canvas'); window.__f = []; window.__log = []
      const t0 = performance.now()
      const hold = () => {
        const r = track.rider
        if (r.mode === 'road' && performance.now() - t0 < (o.holdMs ?? 1e9)) { r.v = o.v; r.psi = o.psi ?? 0 }
        if (o.side) {
          const u = r.up, f = r.fwd, rt = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]]
          const lead = r.v * 0.12; track.shot = { at: [0, 1, 2].map((k) => r.at[k] + rt[k] * o.side + u[k] * 0.9 + f[k] * (lead - 0.2)), look: [0, 1, 2].map((k) => r.at[k] + u[k] * 0.6 + f[k] * lead), up: [...u] }
        }
        const t = performance.now() - t0
        if (t >= (o.wait ?? 600) + window.__f.length * o.every && window.__f.length < o.n) {
          window.__f.push(canvas.toDataURL('image/jpeg', 0.75))
          let tyre = null; const tyres = new Set(); window.__scene?.traverse((m) => { if (m.name === 'tyre' && m.material?.map) { tyres.add(m.material); if (!tyre && m.visible && m.parent?.visible !== false) tyre = m.material } })
          const sf = window.__shipFlight
          window.__log.push(`${[...tyres].map((t) => `u ${t.map.offset.x.toFixed(2)} ${t.map.image?.width}`).join(',')} sf ${sf ? (sf.forward ?? 0).toFixed(0) + '/' + sf.speed.toFixed(0) : '-'} ${r.mode} v${r.v.toFixed(0)} fwd ${[...r.fwd].map((x) => x.toFixed(2)).join(' ')} up ${[...r.up].map((x) => x.toFixed(2)).join(' ')}`)
        }
        if (window.__f.length < o.n && t < 60000) requestAnimationFrame(hold); else track.shot = null
      }
      requestAnimationFrame(hold)
      return pl.def.id
    }, opts)
    const collect = async (tag, n) => {
      const t1 = Date.now()
      while (Date.now() - t1 < 90000 && (await page.evaluate(() => window.__f.length)) < n) await page.waitForTimeout(200)
      const urls = await page.evaluate(() => window.__f), log = await page.evaluate(() => window.__log)
      const dir = `${OUT}/${tag}-${name}`; mkdirSync(dir, { recursive: true })
      urls.forEach((u, i) => writeFileSync(`${dir}/${String(i).padStart(2, '0')}.jpg`, Buffer.from(u.split(',')[1], 'base64')))
      try { execFileSync('/data/bin/ffmpeg', ['-loglevel', 'error', '-y', '-i', `${dir}/%02d.jpg`, '-vf', `scale=240:-1,tile=${Math.min(n, 8)}x${Math.ceil(n / 8)}`, '-frames:v', '1', `${OUT}/${tag}-strip-${name}.png`]) } catch (e) { console.log(`[${name}] strip failed: ${e.message}`) }
      console.log(`[${name}] ${tag}: ${log.join(' | ')}`)
    }
    const jumpKey = async () => { if (touch) { const b = page.locator('button').filter({ hasText: /JUMP/ }).first(); await b.tap().catch(() => {}) } else { await page.keyboard.down('Space'); await page.waitForTimeout(220); await page.keyboard.up('Space') } }
    if (scen.includes('jump')) {
      await setView(true)
      for (const v of [0, 8, 64, 128]) {
        await run({ piece: 'ST', at: 30, v, every: 110, n: 12, wait: 700 })
        await page.waitForTimeout(650); await jumpKey()
        await collect(`jump-${v}`, 12)
      }
    }
    if (scen.includes('wheels')) {
      await setView(true)
      for (const v of [8, 32, 128]) { await run({ piece: 'ST', at: 20, v, every: 60, n: 8, side: 5, wait: 900 }); await collect(`wheels-${v}`, 8) }
    }
    if (scen.includes('glass')) {
      // The owner's symptom (2026-12-31): from the saddle, round the Barrel, the Barrel Bend, the Bore, the Braid and
      // LOOP-96, each piece end to end at 64 g/s.
      await setView(false)
      for (const pc of ['BARREL', 'BARREL-BEND', 'BORE', 'BRAID', 'LOOP-96']) { await run({ piece: pc, at: 1, v: 64, psi: /BARREL|BORE/.test(pc) ? 0.6 : 0, span: true, n: 16, wait: 0 }); await collect(`glass-1p-${pc}`, 16) }
    }
    if (scen.includes('rolls')) {
      for (const behind of [false, true]) {
        await setView(behind)
        for (const v of [64, 128]) { await run({ piece: 'BORE', at: 1, v, psi: 0.6, span: true, n: 24, wait: 0 }); await collect(`bore-${behind ? '3p' : '1p'}-${v}`, 24) }
      }
    }
    if (scen.includes('loop')) {
      for (const behind of [false, true]) {
        await setView(behind)
        for (const v of [64, 128]) { await run({ piece: 'LOOP-96', at: 1, span: true, v, every: v === 64 ? 160 : 90, n: 16, wait: 0 }); await collect(`loop-${behind ? '3p' : '1p'}-${v}`, 16) }
      }
    }
    await ctx.close()
    continue
  }

  // TRAILSW=1: the trail through view switches (owner, 2026-12-31: "when i stop and go into 3rd person, my light trail
  // veers off in this odd direction"): ridden from behind, then from the saddle with a turn, stopped, back behind, LOOK
  // dragged, the view switched twice more; the trail must stay where it was ridden and the bike where it stopped.
  if (process.env.TRAILSW) {
    const { execFileSync } = await import('node:child_process')
    const where = async () => { const s = await state(); return `${s.piece} ${s.frac} v ${s.v}` }
    if (!(await outside())) await viewKey()
    await page.waitForTimeout(1500)
    await thumb(75)
    await until((x) => x.v >= 30, 30000)
    await page.waitForTimeout(2500)
    await shot('trail-a-riding-behind')
    console.log(`[${name}] where: end of riding behind ${await where()}`)
    await viewKey(); await page.waitForTimeout(800)
    console.log(`[${name}] where: just in the saddle ${await where()}`)
    await thumb(60, 40, 2500)
    console.log(`[${name}] where: after the saddle ride ${await where()}`)
    // stopped: the throttle all the way down
    await page.waitForTimeout(300); await thumb(-75)
    if ((await state()).v > 5) await page.locator('.ship-throttle').first().dblclick().catch(() => page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop()))
    const st = await until((x) => x.v < 1, 30000)
    console.log(`[${name}] stopped from the saddle: v ${st.v}`)
    await page.waitForTimeout(1000)
    const stopped = await where()
    await viewKey(); await page.waitForTimeout(2000)
    console.log(`[${name}] where: back behind ${await where()}`)
    await shot('trail-b-stopped-behind')
    // The trail as drawn: every lit stretch between two points laid, its length (render units); a beam joining where it
    // was left to the bike would be one stretch many times longer than the rest.
    const lit = await page.evaluate(() => {
      const out = []
      window.__scene?.traverse((m) => {
        if (!m.isMesh || m.renderOrder !== 2 || !m.material?.vertexColors || !m.geometry.getAttribute('color')) return
        const pos = m.geometry.getAttribute('position'), col = m.geometry.getAttribute('color'), n = m.geometry.drawRange.count / 12 + 1
        if (!Number.isFinite(n) || n < 2) return
        const on = (i) => col.getX(i * 3) + col.getY(i * 3) + col.getZ(i * 3) > 0.01
        const L = []
        for (let i = 1; i < n; i++) if (on(i) && on(i - 1)) L.push(Math.hypot(pos.getX(i * 3) - pos.getX(i * 3 - 3), pos.getY(i * 3) - pos.getY(i * 3 - 3), pos.getZ(i * 3) - pos.getZ(i * 3 - 3)))
        L.sort((x, y) => x - y)
        const P = (i) => [pos.getX(i * 3), pos.getY(i * 3), pos.getZ(i * 3)].map((v) => Math.round(v * 100) / 100)
        const litIdx = []; for (let i = 0; i < n; i++) if (on(i)) litIdx.push(i)
        out.push({ points: n, lit: L.length, median: L[Math.floor(L.length / 2)] ?? 0, longest: L[L.length - 1] ?? 0, head: P(0), p1: P(1), p5: P(Math.min(5, n - 1)), lastLit: litIdx.length ? P(litIdx[litIdx.length - 1]) : null, firstLit: litIdx.length ? litIdx[0] : null, cam: window.__camera ? [window.__camera.position.x, window.__camera.position.y, window.__camera.position.z].map((v) => Math.round(v * 100) / 100) : null })
      })
      return out
    })
    console.log(`[${name}] trail stretches when back behind, stopped: ${JSON.stringify(lit)}`)
    // What is drawn at a few points of the screen under the bike (the owner's "veers off" wedge): every mesh the ray from
    // the camera meets there, nearest first.
    const picks = await page.evaluate(() => {
      const cam = window.__camera, sc = window.__scene, V = cam.position.constructor
      const res = []
      for (const [cx, cy] of [[0.5, 0.85], [0.4, 0.9], [0.3, 0.75], [0.6, 0.8]]) {
        const o = new V().setFromMatrixPosition(cam.matrixWorld)
        const d = new V(cx * 2 - 1, -(cy * 2 - 1), 0.5).unproject(cam).sub(o).normalize()
        const hits = []
        const a = new V(), b = new V(), c = new V(), e1 = new V(), e2 = new V(), pv = new V(), tv = new V(), qv = new V()
        sc.traverseVisible((m) => {
          if (!(m.isMesh || m.isPoints || m.isLine) || !m.geometry?.getAttribute('position')) return
          const g = m.geometry, pos = g.getAttribute('position'), idx = g.index
          const total = idx ? idx.count : pos.count
          const end = Math.min(total, Number.isFinite(g.drawRange.count) ? g.drawRange.start + g.drawRange.count : total)
          if (end > 900000 || !m.isMesh) { if (!m.isMesh) hits.push({ t: -1, kind: m.type, path: m.name || m.parent?.name || '' }); return }
          let best = Infinity
          for (let i = g.drawRange.start || 0; i + 2 < end; i += 3) {
            const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2
            a.fromBufferAttribute(pos, ia).applyMatrix4(m.matrixWorld); b.fromBufferAttribute(pos, ib).applyMatrix4(m.matrixWorld); c.fromBufferAttribute(pos, ic).applyMatrix4(m.matrixWorld)
            e1.subVectors(b, a); e2.subVectors(c, a); pv.crossVectors(d, e2)
            const det = e1.dot(pv); if (Math.abs(det) < 1e-14) continue
            tv.subVectors(o, a); const u = tv.dot(pv) / det; if (u < 0 || u > 1) continue
            qv.crossVectors(tv, e1); const v = d.dot(qv) / det; if (v < 0 || u + v > 1) continue
            const t = e2.dot(qv) / det; if (t > 0 && t < best) best = t
          }
          if (best < Infinity) {
            const chain = []; let p = m; while (p && chain.length < 6) { chain.push(p.name || p.type); p = p.parent }
            hits.push({ t: Math.round(best * 1000) / 1000, path: chain.join('<'), mat: m.material?.type, blend: m.material?.blending, color: m.material?.color?.getHexString?.(), vc: !!m.material?.vertexColors, ro: m.renderOrder, tris: Math.round(end / 3), inst: !!m.isInstancedMesh })
          }
        })
        hits.sort((x, y) => x.t - y.t)
        res.push({ at: [cx, cy], hits: hits.filter((h) => h.t >= 0).slice(0, 6) })
      }
      return res
    })
    console.log(`[${name}] picked: ${JSON.stringify(picks)}`)
    const tr = lit.find((t) => t.lit > 3)
    check(name, 'no lit stretch of the trail is a beam (longest under 6x the median)', !!tr && tr.longest < 6 * Math.max(tr.median, 1e-6), JSON.stringify(lit))
    const b = await page.locator('.walklook').first().boundingBox().catch(() => null)
    if (b) {
      const cdp = await ctx.newCDPSession(page)
      const x0 = b.x + b.width / 2, y0 = b.y + b.height / 2
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 9 }] })
      for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + 9 * i, y: y0, id: 9 }] }); await page.waitForTimeout(30) }
      await shot('trail-c-look-held')
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    await page.waitForTimeout(2500)
    await shot('trail-d-look-let-go')
    await viewKey(); await page.waitForTimeout(1500); await viewKey(); await page.waitForTimeout(2000)
    await shot('trail-e-switched-twice')
    const after = await where()
    check(name, 'the bike stays where it stopped through LOOK and the switches', stopped.split(' v ')[0] === after.split(' v ')[0], `${stopped} -> ${after}`)
    try { execFileSync('/data/bin/ffmpeg', ['-loglevel', 'error', '-y', ...['a-riding-behind', 'b-stopped-behind', 'c-look-held', 'd-look-let-go', 'e-switched-twice'].flatMap((k) => ['-i', `${OUT}/trail-${k}-${name}.png`]), '-filter_complex', '[0][1][2][3][4]hstack=5,scale=1800:-1', `${OUT}/trail-strip-${name}.png`]) } catch (e) { console.log(`[${name}] strip failed: ${e.message}`) }
    console.log(`[${name}] trail through the switches: stopped at ${stopped}, after ${after}`)
    await ctx.close()
    continue
  }

  // SWITCH=1: the switch frame by frame (owner, 2026-12-31: "the bike moving up or down when I go from 3rd to first
  // person"): the canvas of the ten frames after each switch, both ways, at rest and moving, into one strip each.
  if (process.env.SWITCH) {
    const { writeFileSync } = await import('node:fs')
    const { execFileSync } = await import('node:child_process')
    const tenFrames = async (tag) => {
      // Armed in the page first: from the frame the view changes, the canvas of each of the next ten.
      await page.evaluate(async () => {
        const { useFollowView } = await import('/src/store/followView.ts')
        const was = useFollowView.getState().on, c = document.querySelector('canvas')
        window.__frames = []
        const watch = () => {
          if (window.__frames.length || useFollowView.getState().on !== was) { try { window.__frames.push(c.toDataURL('image/jpeg', 0.7)) } catch { window.__frames.push(null) } }
          if (window.__frames.length < 10) requestAnimationFrame(watch)
        }
        requestAnimationFrame(watch)
      })
      await viewKey()
      const t0 = Date.now()
      while (Date.now() - t0 < 60000 && (await page.evaluate(() => window.__frames.length)) < 10) await page.waitForTimeout(200)
      const urls = await page.evaluate(() => window.__frames)
      const dir = `${OUT}/frames-${tag}-${name}`
      const { mkdirSync } = await import('node:fs'); mkdirSync(dir, { recursive: true })
      urls.forEach((u, i) => { if (u) writeFileSync(`${dir}/${String(i).padStart(2, '0')}.jpg`, Buffer.from(u.split(',')[1], 'base64')) })
      try { execFileSync('/data/bin/ffmpeg', ['-loglevel', 'error', '-y', '-i', `${dir}/%02d.jpg`, '-vf', 'scale=270:-1,tile=10x1', '-frames:v', '1', `${OUT}/switch-strip-${tag}-${name}.png`]) } catch (e) { console.log(`[${name}] strip failed: ${e.message}`) }
      console.log(`[${name}] ten frames after the switch (${tag}): ${OUT}/switch-strip-${tag}-${name}.png, now ${(await outside()) ? 'behind' : 'in the saddle'}`)
    }
    if (!(await outside())) await viewKey()
    await page.waitForTimeout(2000)
    for (const k of [0, 1]) { await tenFrames(`rest${k}-to-saddle`); await page.waitForTimeout(1500); await tenFrames(`rest${k}-to-behind`); await page.waitForTimeout(1500) }
    if (touch) await thumb(75); else { await page.keyboard.down('KeyW'); await page.waitForTimeout(800); await page.keyboard.up('KeyW') }
    await until((x) => x.v >= 25, 30000)
    for (const k of [0, 1]) { await tenFrames(`moving${k}-to-saddle`); await page.waitForTimeout(1200); await tenFrames(`moving${k}-to-behind`); await page.waitForTimeout(1200) }
    await shot('switch-end')
    await ctx.close()
    continue
  }

  // 1. A little riding, then stopped: the switch both ways, sampled.
  if (!(await outside())) await viewKey()
  await page.waitForTimeout(1500)
  await thumb(75)
  const s1 = await until((x) => x.v >= 30, 30000)
  await page.waitForTimeout(3000)
  await thumb(-75)
  await until((x) => x.v < 1, 20000)
  await page.waitForTimeout(1500)
  console.log(`[${name}] stopped after a little riding: ${JSON.stringify(await state())}`)
  for (let k = 0; k < 2; k++) {
    const was = await outside()
    await shot(`switch${k}-before-${was ? 'chase' : 'saddle'}`)
    await viewKey()
    const sm = await sample(2500)
    await shot(`switch${k}-after-${was ? 'saddle' : 'chase'}`)
    console.log(`[${name}] switch ${k} ${was ? 'chase->saddle' : 'saddle->chase'}: ${JSON.stringify(sm.map((x) => x && [x.cam, x.bike, x.upDeg]))}`)
  }
  // 3. LOOK while riding (owner, 2026-12-31): a drag on the ball turns the view round the bike, never the bike, and eases back.
  const lookDrag = async (dx) => {
    const b = await page.locator('.walklook').first().boundingBox().catch(() => null)
    if (!b) return null
    const cdp = await ctx.newCDPSession(page)
    const x0 = b.x + b.width / 2, y0 = b.y + b.height / 2
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 9 }] })
    for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * i) / 10, y: y0, id: 9 }] }); await page.waitForTimeout(30) }
    const held = await pose()
    const psi0 = held && (await page.evaluate(async () => (await import('/src/scene/trackRide.ts')).track.rider.psi))
    await shot(`look-held-${(await outside()) ? 'chase' : 'saddle'}`)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(2500)
    const back = await pose()
    const psi1 = await page.evaluate(async () => (await import('/src/scene/trackRide.ts')).track.rider.psi)
    return { held: held && held.fwdDeg, back: back && back.fwdDeg, heading: Math.round((psi1 - psi0) * 1800 / Math.PI) / 10 }
  }
  for (let k = 0; k < 2; k++) {
    const where = (await outside()) ? 'chase' : 'saddle'
    console.log(`[${name}] LOOK dragged 80 px from the ${where}: ${JSON.stringify(await lookDrag(80))} (camera from the bike's way while held and 2.5 s after letting go, degrees; the bike's heading change)`)
    await viewKey(); await page.waitForTimeout(1500)
  }
  // 4. The thumb's steer (owner, 2026-12-31): sideways after the drag takes hold, the steer the bike reads, at rest.
  for (const side of [8, 15, 30, 50, 75]) {
    const b = await page.locator('.ship-throttle').first().boundingBox()
    const cdp = await ctx.newCDPSession(page)
    const x0 = b.x + b.width / 2, y0 = b.y + b.height * 0.75
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 8 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0, y: y0 - 8, id: 8 }] })
    for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (side * i) / 6, y: y0 - 8, id: 8 }] }); await page.waitForTimeout(30) }
    await page.waitForTimeout(600)
    const st = await page.evaluate(async () => ({ side: (await import('/src/lib/ships/drive.ts')).shipDrive.side, strafe: (await import('/src/lib/ships/flight.ts')).shipFlight.strafe }))
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(400)
    console.log(`[${name}] thumb ${side} px sideways after the drag took hold: push ${st.side.toFixed(3)}, steer ${Number(st.strafe).toFixed(3)}`)
  }
  // 2. The saddle, the throttle's first step (32), round the loop: the camera's up against the bike's.
  if (await outside()) await viewKey()
  await page.waitForTimeout(1500)
  await thumb(75)
  await until((x) => x.v >= 30, 30000)
  const t0 = Date.now(), rows = []
  let took = 0
  while (Date.now() - t0 < 240000) {
    const p = await pose()
    if (!p || !p.riding) break
    if (/LOOP/.test(p.piece ?? '')) { rows.push(p); if (took < 4 && rows.length % 6 === 0) { await shot(`loop-saddle-${took}`); took++ } }
    else if (rows.length > 10) break
    await page.waitForTimeout(80)
  }
  const ups = rows.map((x) => x.upDeg), fws = rows.map((x) => x.fwdDeg)
  console.log(`[${name}] saddle round the loop at ~32: ${rows.length} reads; camera up from the bike's up: most ${Math.max(...ups)} deg, median ${ups.sort((a, b) => a - b)[ups.length >> 1]}; camera way from the bike's: most ${Math.max(...fws)} deg`)
  console.log(`[${name}] rows: ${JSON.stringify(rows.map((x) => [x.v, x.upDeg, x.fwdDeg, x.mode]))}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(0)
