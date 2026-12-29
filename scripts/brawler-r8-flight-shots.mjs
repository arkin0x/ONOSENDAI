// Round 8: a seat missile frame by frame on a virtual clock stepped 10 ms at a time (performance.now and setTimeout
// both virtual once the seat is taken; LATE ms added to every timer, as a busy phone runs them late), 390x844.
// Its drawn middle every step (src/lib/ships/brawler/seatTrace.ts, the shader's sums) into a CSV.
// node brawler-r8-flight-shots.mjs <url> <out>   MODE=all (default), splay, one, five or gun; LATE=30 ms on every timer
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5327/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-r7/shots'
const TAG = process.env.TAG ?? 'r8'
const STEP = 10
const MODE = process.env.MODE ?? 'all'
const LATE = Number(process.env.LATE ?? 30)
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
})
const page = await ctx.newPage()
page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
// A throwaway key, the same every session (KEYSEED), so each session sits in the same place: a run split into windows
// of frames sees one flight. It never signs anything that leaves (every socket is answered here).
const seed = Number(process.env.KEYSEED ?? 7)
const sk = process.env.KEYSEED === 'random' ? generateSecretKey() : new Uint8Array(32).map((_, i) => (i * 37 + seed * 11 + 1) & 255)
const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  // The virtual clock: null runs on the real one.
  const real = performance.now.bind(performance)
  window.__vt = null
  performance.now = () => (window.__vt ?? real())
  window.__real = real
  // Virtual timers while the clock is virtual: queued, run in order of when they fall due (plus __late), by __flush.
  const rst = window.setTimeout.bind(window), rct = window.clearTimeout.bind(window)
  window.__vq = []; window.__late = 0
  let id = 1e9
  window.setTimeout = (fn, ms, ...args) => { if (window.__vt == null || typeof fn !== 'function') return rst(fn, ms, ...args); const h = id++; window.__vq.push({ h, due: window.__vt + Math.max(0, Number(ms) || 0) + window.__late, fn, args }); return h }
  window.clearTimeout = (h) => { if (typeof h === 'number' && h >= 1e9) window.__vq = window.__vq.filter((q) => q.h !== h); else rct(h) }
  window.__flush = (T) => {
    for (let guard = 0; guard < 10000; guard++) {
      let best = null
      for (const q of window.__vq) if (q.due <= T && (!best || q.due < best.due)) best = q
      if (!best) break
      window.__vq = window.__vq.filter((q) => q !== best)
      window.__vt = best.due
      try { best.fn(...best.args) } catch (e) { console.log('timer error ' + e) }
    }
    window.__vt = T
  }
}, [pk, ns])
await page.goto(`${URL}?ship=1&swarm=1&salvage=2`)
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
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
  return t.useTerrain.getState().active && !!t.terrainSession
})
console.log(`GO opened ${entered}`)
await page.waitForTimeout(4000)
const dismiss = () => page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
await dismiss(); await dismiss()
await page.evaluate(async () => { (await import('/src/lib/swarm/swarmProfiles.ts')).useSwarmProfile.getState().choose('focus') })
const sat = await page.evaluate(async () => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain
  const { BRAWLER } = await import('/src/lib/ships/shipDef.ts')
  const i = t.getState().inventory.hotbar.indexOf(BRAWLER.itemId)
  if (i < 0) return 'not on the bar'
  ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
  await new Promise((r) => setTimeout(r, 7000))
  return `${(await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'}`
})
console.log(`seat ${sat}`)
await dismiss()
const WALL = Number(process.env.WALL ?? 30)
const wall = await page.evaluate(async (W) => {
  const t = await import('/src/store/useTerrain.ts'), c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor
  await new Promise((r) => setTimeout(r, 300))
  const s = t.terrainSession, e = c.eye, l = c.look
  // Every chunk the wall would stand in surveyed first (its middle and both ends), then the wall; nearer if none.
  let n = 0
  for (const d of [W, W - 8, W + 8, W - 14]) {
    if (s && e && l) {
      const fl = Math.hypot(l[0], l[2]) || 1, fx = l[0] / fl, fz = l[2] / fl
      for (const w of [0, -8, 8]) {
        const at = s.world.locate(Math.round(e[0] + fx * d - fz * w), Math.round(e[1]), Math.round(e[2] + fz * d + fx * w))
        if (at.slot && !at.slot.surveyed) { await t.useTerrain.getState().survey(at.slot.key); await new Promise((r) => setTimeout(r, 1500)) }
      }
    }
    for (let k = 0; k < 3 && !n; k++) { n = t.useTerrain.getState().testWall(d); if (!n) await new Promise((r) => setTimeout(r, 1000)) }
    if (n) return `${n} at ${d}`
  }
  return n
}, WALL)
console.log(`wall ${wall}`)
await page.waitForTimeout(2500)
await dismiss()
const docked = await page.evaluate(async () => { const w = await import('/src/lib/ships/seatWeapon.ts'); return { docked: w.seatPod.docked, missiles: w.seatPod.missiles } })
console.log(`pod ${JSON.stringify(docked)}`)

const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), n)
// One step: the clock to T, its timers run, a frame drawn at T, then where each traced missile is drawn.
const step = (T, slots, draw = true) => page.evaluate(async ([T, slots, draw]) => {
  window.__flush(T)
  // Drawn, and the canvas read in the same frame, after the scene's own frame (its callback was asked for first).
  const png = draw ? await new Promise((r) => requestAnimationFrame(() => r(window.__gl.domElement.toDataURL('image/png')))) : null
  const tr = await import('/src/lib/ships/brawler/seatTrace.ts'), sw = await import('/src/store/useSwarm.ts'), fl = await import('/src/lib/swarm/swarmFlight.ts')
  const ls = await import('/src/lib/ships/brawler/launch.ts'), tm = await import('/src/lib/ships/brawler/tubeMissiles.ts'), sp = await import('/src/lib/ships/brawler/splay.ts')
  const cam = window.__camera, fx = window.__scene.getObjectByName('swarm-fx')
  if (!cam || !fx || !ls.brawlerSeat.rig) return { rows: [], err: 'no camera, swarm or seat' }
  const mesh = fx.children[1]
  const view = cam.matrixWorldInverse.clone().multiply(mesh.matrixWorld)
  const ctx = { rig: ls.brawlerSeat.rig, place: ls.brawlerSeat.place, shape: tm.tubeMissileShape(), view, field: fx.matrix.getMaxScaleOnAxis() }
  const P = sw.swarmPool.paths, now = sw.swarmClock(T)
  const rows = []
  for (const [name, slot] of slots) {
    const at = slot * 32, t = now - P[at + 3]
    const e = [0, 0, 0], w = [0, 0, 0], q = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0]
    const vis = tr.seatDrawn(P, at, t, ctx, e)
    if (vis) tr.eyeToWorld(e, ctx, w)
    fl.posAt(P, at, t, q)
    fl.posAt(P, at, Math.max(0, t - 5e-4), a); fl.posAt(P, at, t + 5e-4, b)
    const speed = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 1e-3
    rows.push([name, slot, +(t * 1000).toFixed(1), vis ? 1 : 0, ...e.map((x) => +x.toFixed(4)), ...w.map((x) => +x.toFixed(4)), ...q.map((x) => +x.toFixed(4)), +speed.toFixed(3), +(P[at + 7] * 1000).toFixed(1), +(fl.endOf(P, at) * 1000).toFixed(1), +P[at + 23].toFixed(4), +P[at + 27].toFixed(3), +sp.splayAt(T).toFixed(3)])
  }
  return { rows, png }
}, [T, slots, draw])
const launch = (T) => page.evaluate(async (T) => {
  const sw = await import('/src/store/useSwarm.ts')
  const ok = sw.launchOne(T)
  return { ok, slot: (sw.swarmPool.next + sw.swarmPool.size - 1) % sw.swarmPool.size }
}, T)
const splay = (out, T) => page.evaluate(async ([out, T]) => { (await import('/src/lib/ships/brawler/splay.ts')).holdSplay(out, T) }, [out, T])
// Straight from the compositor (CDP, optimised for speed): page.screenshot took 3 to 11 s a frame here.
const cdp = await page.context().newCDPSession(page)
const shot = async (name) => { const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64')) }
// The scene's canvas as drawn (what the frames show; no page text over it): far quicker here than a page capture.
const save = (name, url) => { if (url) writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')) }
const grab = async (name) => save(name, await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(window.__gl.domElement.toDataURL('image/png'))))))
const pad = (n) => String(Math.round(n)).padStart(4, '0')
const HEAD = 'missile,slot,t_ms,visible,eye_x,eye_y,eye_z,world_x,world_y,world_z,path_x,path_y,path_z,speed_cps,tf_ms,end_ms,dash,splay_at_launch,splay_now,drawn'
const FROM = Number(process.env.FROM || 0), UPTO = Number(process.env.UPTO || 1e9)

let T = await page.evaluate(() => { window.__vt = window.__real(); return window.__vt })
await frames(3)
await page.evaluate((L) => { window.__late = L }, LATE)
const t0 = Date.now()
const wanted = (m) => MODE === 'all' || MODE.split(',').includes(m)

// The launchers swing out as LAUNCH is held, and back when it is let go: a frame every 50 ms.
const splayShots = async (label) => {
  await splay(true, T)
  for (let k = 0; k <= 10; k++) save(`${TAG}-splay-${label}-out-${pad(k * 50)}ms`, (await step(T + k * 50, [])).png)
  T += 600
  await splay(false, T)
  for (let k = 0; k <= 10; k++) save(`${TAG}-splay-${label}-back-${pad(k * 50)}ms`, (await step(T + k * 50, [])).png)
  T += 600
}

// Missiles from the seat, a frame and a trace row every 10 ms until each is done.
const salvo = async (label, launches) => {
  // Held: the launchers out before the first launch (the warm-up is 3 s; they are out after 0.4 s).
  await splay(true, T - 1000)
  await step(T, [])
  const slots = [], rows = [], info = []
  const last = launches[launches.length - 1]
  const T0 = T
  for (let k = 0; ; k++) {
    const now = T0 + k * STEP
    for (let i = 0; i < launches.length; i++) if (launches[i] === k * STEP) {
      await page.evaluate((t) => window.__flush(t), now)
      const r = await launch(now)
      info.push({ i, at: k * STEP, ...r })
      if (r.ok) slots.push([i + 1, r.slot])
    }
    // Frames FROM to UPTO (ms after the first launch) drawn and taken; the rest only stepped (a session's share).
    const take = k * STEP >= FROM && k * STEP <= UPTO
    const a = Date.now()
    const r = await step(now, slots, take)
    if (r.err) { console.log(r.err); break }
    rows.push(...r.rows.map((row) => [...row, take ? 1 : 0]))
    const b = Date.now()
    if (take) save(`${TAG}-${label}-${pad(k * STEP)}ms`, r.png)
    if (take && (k % 10 === 0)) console.log(`${label} ${k * STEP} ms: step ${b - a} ms, shot ${Date.now() - b} ms`)
    const done = k * STEP > last && r.rows.length && r.rows.every((row) => row[2] > row[15] + 50)
    if (done || k > 400) { T = now + 200; break }
  }
  await splay(false, T)
  console.log(`${label} launches ${JSON.stringify(info)}`)
  writeFileSync(`${OUT}/${TAG}-${label}-trace${process.env.FROM ? `-from${FROM}` : ''}.csv`, [HEAD, ...rows.map((r) => r.join(','))].join('\n') + '\n')
  console.log(`${label} rows ${rows.length}, ${Date.now() - t0} ms so far`)
}

if (wanted('splay')) await splayShots('seat')
if (wanted('one')) await salvo('one', [0])
if (wanted('five')) {
  // Five at random intervals (seeded, 20 to 220 ms apart).
  let s = Number(process.env.SEED ?? 1229), at = 0
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 }
  const launches = []
  for (let i = 0; i < 5; i++) { launches.push(at); at += 20 + Math.round(rnd() * 20) * 10 }
  await salvo('five', launches)
}
if (wanted('gun')) {
  // The gatling on the real clock (its loop runs on setInterval): the coil of tracers and the grey pieces, from the
  // seat, then from outside (VIEW), where the launchers swing out too.
  await page.evaluate(() => { window.__vt = null; window.__late = 0 })
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).holdFire() })
  await page.waitForTimeout(3600)
  for (let k = 0; k < 4; k++) { await grab(`${TAG}-gatling-coil-seat-${k + 1}`); await page.waitForTimeout(250) }
  await grab(`${TAG}-fragments-grey-seat`)
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire() })
  await page.keyboard.press('KeyV')
  const outside = await page.evaluate(async () => {
    const fv = (await import('/src/store/followView.ts')).useFollowView, t0 = performance.now()
    while (performance.now() - t0 < 6000) { if (fv.getState().outside) return true; await new Promise((r) => setTimeout(r, 100)) }
    return false
  })
  console.log(`outside ${outside}`)
  await page.waitForTimeout(1500)
  await page.evaluate(async () => { (await import('/src/lib/ships/brawler/splay.ts')).holdSplay(true, performance.now()) })
  for (let k = 0; k < 3; k++) { await page.waitForTimeout(150); await grab(`${TAG}-splay-outside-out-${k + 1}`) }
  await page.waitForTimeout(400)
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).holdFire() })
  await page.waitForTimeout(3600)
  for (let k = 0; k < 3; k++) { await grab(`${TAG}-gatling-coil-outside-${k + 1}`); await page.waitForTimeout(250) }
  await grab(`${TAG}-fragments-grey-outside`)
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire(); (await import('/src/lib/ships/brawler/splay.ts')).holdSplay(false, performance.now()) })
  for (let k = 0; k < 3; k++) { await page.waitForTimeout(150); await grab(`${TAG}-splay-outside-back-${k + 1}`) }
}
console.log(`frames took ${Date.now() - t0} ms`)
await page.evaluate(() => { window.__vt = null })
await ctx.close()
await browser.close()
console.log('done')
