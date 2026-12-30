// Round 9: the Brawler from the seat on a virtual clock (performance.now and setTimeout virtual once seated), at any
// size (W, H). MODE (comma list):
//   missiles  a long LAUNCH hold (store/useSwarm.ts holdLaunch, the real barrage) of HOLD ms; every STEP ms each missile's
//             drawn middle on the screen (lib/ships/brawler/seatTrace.ts, the shader's sums) into a CSV, and for every
//             launch how far its first drawn point is from the nearest tube mouth as the cockpit draws it, px. Frames every
//             SHOT ms into TAG-missiles-WxH-NNNNms.png.
//   tilt      the launchers at rest and swung out (LAUNCH held): TAG-tilt-rest-WxH.png, TAG-tilt-held-WxH.png
//   rest      the seat at rest: TAG-pods-rest-WxH.png
//   keys      the throttle from the keyboard (first person, then third), sequences, into TAG-keys-WxH.json
//   gun       the gatling held (real clock): TAG-tracers-seat-WxH-N.png, then from outside TAG-tracers-outside-WxH-N.png
//   outside   from outside (VIEW): TAG-ring-outside-WxH.png, TAG-no-bars-outside-WxH.png
//   hud       the seat at rest, the dash HUD where it lies: TAG-hud-WxH.png
//   buttons   HARDPOINT closed and open: TAG-hardpoint-WxH-closed.png, TAG-hardpoint-WxH-open.png
//   flip      the launchers' flip and a launch, real clock: from the seat TAG-flip-seat-WxH-{rest,mid,flipped,firing}.png,
//             then from behind TAG-flip-third-WxH-{rest,mid,flipped,firing}.png and TAG-triangles-{seat,third}-WxH.png
// node brawler-r9-shots.mjs <url> <out>
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5327/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/brawler-r9/shots'
const TAG = process.env.TAG ?? 'r9'
const W = Number(process.env.W ?? 1500), H = Number(process.env.H ?? 1560)
const SIZE = `${W}x${H}`
const STEP = Number(process.env.STEP ?? 20)
const SHOT = Number(process.env.SHOT ?? 100)
const HOLD = Number(process.env.HOLD ?? 6000)
const SHOT_FROM = Number(process.env.SHOT_FROM ?? 3000), SHOT_TO = Number(process.env.SHOT_TO ?? 4600)
const MODE = process.env.MODE ?? 'missiles'
const LATE = Number(process.env.LATE ?? 10)
const PHONE = W < 900
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: process.env.MOBILE !== '0', deviceScaleFactor: 1 })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
// Every socket answered here: nothing ever leaves (no event is published).
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
})
const page = await ctx.newPage()
page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const seed = Number(process.env.KEYSEED ?? 7)
const sk = new Uint8Array(32).map((_, i) => (i * 37 + seed * 11 + 1) & 255)
const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  const real = performance.now.bind(performance)
  window.__vt = null
  performance.now = () => (window.__vt ?? real())
  window.__real = real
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
// Who stops an Escape keydown (the Esc check in buttons): each stop on one is noted with its stack.
await page.addInitScript(() => {
  window.__escStops = []
  for (const name of ['stopPropagation', 'stopImmediatePropagation', 'preventDefault']) {
    const was = Event.prototype[name]
    Event.prototype[name] = function (...a) {
      if (this.type === 'keydown' && this.key === 'Escape') window.__escStops.push(`${name} at ${this.eventPhase} ${new Error().stack.split('\n').slice(2, 5).join(' | ')}`)
      return was.apply(this, a)
    }
  }
})
await page.goto(`${URL}?ship=1&swarm=1&salvage=2`)
await page.waitForTimeout(3000)
await page.evaluate(async () => { (await import('/src/store/useTutorial.ts')).useTutorial.getState().end?.('skipped') }).catch(() => undefined)
await page.waitForTimeout(9000)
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
await page.waitForTimeout(3000)
const dismiss = () => page.evaluate(() => {
  for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
  for (let i = 0; i < 6; i++) document.querySelector('.bp-unlock__close')?.click()
})
await dismiss(); await dismiss()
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
// New-blueprint chips that come up later cover the view: each is dismissed the moment it shows.
await page.evaluate(() => { new MutationObserver(() => document.querySelector('.bp-unlock__close')?.click()).observe(document.body, { childList: true, subtree: true }) })
const wall = await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), c = (await import('/src/lib/terrain/terrainCursor.ts')).terrainCursor
  await new Promise((r) => setTimeout(r, 300))
  const s = t.terrainSession, e = c.eye, l = c.look
  let n = 0
  for (const d of [30, 22, 38, 16]) {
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
})
console.log(`wall ${wall}`)
await page.waitForTimeout(2500)
await dismiss()
const info = await page.evaluate(async () => {
  const w = await import('/src/lib/ships/seatWeapon.ts'), ls = await import('/src/lib/ships/brawler/launch.ts'), cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
  return { docked: w.seatPod.docked, missiles: w.seatPod.missiles, hand: ls.brawlerSeat.hand, place: ls.brawlerSeat.place, axes: cs.getState().axes(), fov: window.__camera?.fov, aspect: window.__camera?.aspect }
})
console.log(`info ${JSON.stringify(info)}`)

const cdp = await page.context().newCDPSession(page)
const shot = async (name) => { const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }); writeFileSync(`${OUT}/${name}.png`, Buffer.from(data, 'base64')) }
const pad = (n) => String(Math.round(n)).padStart(5, '0')
const wanted = (m) => MODE.split(',').includes(m)
const frames = (n) => page.evaluate((n) => new Promise((r) => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), n)

// The clock made virtual from here, for the missiles and the tilt.
let T = 0
const virtual = async () => { T = await page.evaluate((L) => { window.__vt = window.__real(); window.__late = L; return window.__vt }, LATE); await frames(3) }
const realClock = () => page.evaluate(() => { window.__flush(window.__vt ?? 0); window.__vt = null; window.__late = 0 })
// One step: the clock to T, its timers run, a frame drawn, then each live missile as drawn, on the screen (px), and
// each launched since the last step: its first drawn point against the tube mouths as the cockpit draws them.
const step = (T, draw = true) => page.evaluate(async ([T, draw]) => {
  window.__flush(T)
  if (draw) await new Promise((r) => requestAnimationFrame(() => r()))
  const tr = await import('/src/lib/ships/brawler/seatTrace.ts'), sw = await import('/src/store/useSwarm.ts')
  const ls = await import('/src/lib/ships/brawler/launch.ts'), tm = await import('/src/lib/ships/brawler/tubeMissiles.ts'), md = await import('/src/lib/ships/brawler/model.ts')
  const sp = await import('/src/lib/ships/brawler/splay.ts')
  const THREE = await import('/node_modules/.vite/deps/three.js').catch(() => null)
  const cam = window.__camera, fx = window.__scene.getObjectByName('swarm-fx')
  if (!cam || !fx || !ls.brawlerSeat.rig) return { rows: [], err: 'no camera, swarm or seat' }
  const mesh = fx.children[1]
  const view = cam.matrixWorldInverse.clone().multiply(mesh.matrixWorld)
  const ctx = { rig: ls.brawlerSeat.rig, place: ls.brawlerSeat.place, shape: tm.tubeMissileShape(), view, field: fx.matrix.getMaxScaleOnAxis() }
  const P = sw.swarmPool.paths, now = sw.swarmClock(T)
  const Wd = window.innerWidth, Hd = window.innerHeight
  const V = cam.position.constructor
  const toPx = (x, y, z) => { const v = new V(x, y, z).applyMatrix4(cam.projectionMatrix); return [(v.x * 0.5 + 0.5) * Wd, (0.5 - v.y * 0.5) * Hd, z < 0 && Math.abs(v.x) <= 1.05 && Math.abs(v.y) <= 1.05] }
  // Every tube mouth of both launchers as drawn now (the cockpit's matrix, the launchers swung out as they are now).
  const M = ls.brawlerSeat.rig.constructor
  const mouths = []
  for (const side of [1, -1]) {
    const m = new M().multiplyMatrices(ls.brawlerSeat.rig, md.launcherMatrix(ls.brawlerSeat.place, side, new M(), sp.splayAt(T)))
    for (const t of ls.TUBES_LOCAL) { const v = new V(t[0], t[1], t[2]).applyMatrix4(m); mouths.push(toPx(v.x, v.y, v.z)) }
  }
  window.__seen = window.__seen ?? {}
  const rows = [], born = []
  for (let slot = 0; slot < sw.swarmPool.size; slot++) {
    const at = slot * 32, t = now - P[at + 3]
    const e = [0, 0, 0]
    // Its nose (the point that leaves the mouth first): lib/swarm/dartShape.ts DART_NOSE.
    if (!tr.seatDrawn(P, at, t, ctx, e, [0, 0, 0.48])) continue
    const [sx, sy, on] = toPx(e[0], e[1], e[2])
    const key = `${slot}:${P[at + 3].toFixed(4)}`
    let first = 0, near = -1
    if (!window.__seen[key]) {
      window.__seen[key] = 1; first = 1
      near = Math.min(...mouths.map((q) => Math.hypot(q[0] - sx, q[1] - sy)))
      born.push({ slot, t: +(t * 1000).toFixed(1), sx: +sx.toFixed(1), sy: +sy.toFixed(1), near: +near.toFixed(1), lead: P[at + 26], tube: P[at + 31], side: P[at + 15], splay: +P[at + 27].toFixed(2) })
    }
    rows.push([slot, +(t * 1000).toFixed(1), +sx.toFixed(1), +sy.toFixed(1), on ? 1 : 0, first, +near.toFixed(1), P[at + 26], P[at + 31], P[at + 15]])
  }
  return { rows, born, phase: sw.useSwarm.getState().phase, splay: sp.splayAt(T), mouths: mouths.map((q) => [+q[0].toFixed(0), +q[1].toFixed(0)]), idled: window.__idled ?? null }
}, [T, draw])

if (wanted('rest')) {
  await frames(10)
  await shot(`${TAG}-pods-rest-${SIZE}`)
}

if (wanted('tilt')) {
  await virtual()
  await step(T)
  await shot(`${TAG}-tilt-rest-${SIZE}`)
  await page.evaluate(async (T) => { (await import('/src/lib/ships/brawler/splay.ts')).holdSplay(true, T) }, T)
  for (let k = 1; k <= 10; k++) await step(T + k * 50)
  T += 500
  await shot(`${TAG}-tilt-held-${SIZE}`)
  await page.evaluate(async (T) => { (await import('/src/lib/ships/brawler/splay.ts')).holdSplay(false, T) }, T)
  for (let k = 1; k <= 10; k++) await step(T + k * 50)
  T += 600
  await realClock()
}

if (wanted('missiles')) {
  await virtual()
  await step(T)
  const T0 = T
  await page.evaluate(async (T) => {
    const sw = await import('/src/store/useSwarm.ts')
    // Who ends a hold: the stack of the change to idle.
    sw.useSwarm.subscribe((s, p) => { if (s.phase === 'idle' && p.phase !== 'idle') window.__idled = new Error('idle').stack })
    sw.holdLaunch(T)
  }, T)
  const all = [], born = []
  let last = null
  const END = Number(process.env.END ?? HOLD + 2500)
  for (let k = 0; k * STEP <= END; k++) {
    const now = T0 + k * STEP
    if (k * STEP === HOLD) await page.evaluate(async () => { (await import('/src/store/useSwarm.ts')).releaseLaunch() })
    const spinning = k * STEP < 2900
    if (spinning && k * STEP % Number(process.env.SPIN ?? 100) !== 0) continue
    const take = SHOT > 0 && k * STEP % SHOT === 0 && k * STEP >= SHOT_FROM && k * STEP <= SHOT_TO
    const r = await step(now, take)
    if (r.err) { console.log(r.err); break }
    if (r.idled && !last?.idled) console.log(`idle at ${k * STEP} ms: ${r.idled}`)
    last = r
    all.push(...r.rows.map((row) => [k * STEP, ...row]))
    born.push(...r.born.map((b) => ({ at: k * STEP, ...b })))
    if (take) await shot(`${TAG}-missiles-${SIZE}-${pad(k * STEP)}ms`)
    if (k % 50 === 0) console.log(`missiles ${k * STEP} ms: ${r.phase}, ${r.rows.length} drawn, ${born.length} born`)
  }
  writeFileSync(`${OUT}/${TAG}-missiles-${SIZE}.csv`, ['at_ms,slot,t_ms,sx,sy,on,first,near_px,lead,tube,side', ...all.map((r) => r.join(','))].join('\n') + '\n')
  writeFileSync(`${OUT}/${TAG}-missiles-${SIZE}-born.json`, JSON.stringify({ size: SIZE, info, mouths: last?.mouths, born }, null, 1))
  const worst = born.reduce((a, b) => Math.max(a, b.near), 0)
  console.log(`missiles born ${born.length}, worst first point from a tube mouth ${worst.toFixed(1)} px, no lead ${born.filter((b) => !b.lead).length}, no tube ${born.filter((b) => !b.tube).length}`)
  await realClock()
}

if (wanted('keys')) {
  // The throttle's ease and step every 100 ms through a key sequence: first person, then third (V).
  const sample = () => page.evaluate(async () => { const s = (await import('/src/store/useShip.ts')).useShip.getState(); const f = (await import('/src/lib/ships/flight.ts')).shipFlight; return { step: s.step, ease: +s.ease.toFixed(3), burn: s.burn, speed: +f.speed.toFixed(2), asked: +f.asked.toFixed(2), fe: +f.ease.toFixed(3), t: Math.round(performance.now()) } })
  const run = async (label) => {
    const out = { label, hold: [], shift: [] }
    // W held 3 s with the keyboard's own repeats (every 33 ms after 500 ms), then let go.
    await page.keyboard.down('KeyW')
    const t0 = Date.now()
    let next = 500
    while (Date.now() - t0 < 3000) {
      const el = Date.now() - t0
      if (el >= next) { await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', repeat: true, bubbles: true }))); next += 33 }
      if (el % 100 < 35) out.hold.push({ ms: el, ...(await sample()) })
      await page.waitForTimeout(15)
    }
    await page.keyboard.up('KeyW')
    await page.waitForTimeout(800)
    out.afterHold = await sample()
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop())
    await page.waitForTimeout(300)
    // W, then Shift; W let go; then Shift let go.
    await page.keyboard.down('KeyW'); await page.waitForTimeout(700)
    await page.keyboard.down('Shift'); await page.waitForTimeout(500)
    out.shift.push({ at: 'w+shift', ...(await sample()) })
    await page.keyboard.up('KeyW'); await page.waitForTimeout(300)
    out.shift.push({ at: 'w up', ...(await sample()) })
    await page.keyboard.up('Shift'); await page.waitForTimeout(900)
    out.shift.push({ at: 'shift up +900ms', ...(await sample()) })
    await page.waitForTimeout(2000)
    out.shift.push({ at: 'shift up +2900ms', ...(await sample()) })
    await page.evaluate(async () => (await import('/src/store/useShip.ts')).allStop())
    await page.waitForTimeout(300)
    return out
  }
  const first = await run('first person')
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(2500)
  const outside = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside)
  const third = await run(`third person (outside ${outside})`)
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(1500)
  writeFileSync(`${OUT}/${TAG}-keys-${SIZE}.json`, JSON.stringify({ first, third }, null, 1))
  for (const r of [first, third]) console.log(`${r.label}: hold end ${JSON.stringify(r.hold.at(-1))}, after ${JSON.stringify(r.afterHold)}, shift ${JSON.stringify(r.shift)}`)
}

if (wanted('gun')) {
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).holdFire() })
  await page.waitForTimeout(3600)
  for (let k = 0; k < 3; k++) { await shot(`${TAG}-tracers-seat-${SIZE}-${k + 1}`); await page.waitForTimeout(170) }
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire() })
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).holdFire() })
  await page.waitForTimeout(3600)
  for (let k = 0; k < 3; k++) { await shot(`${TAG}-tracers-outside-${SIZE}-${k + 1}`); await page.waitForTimeout(170) }
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).releaseFire() })
  await page.waitForTimeout(1500)
  await shot(`${TAG}-ring-outside-${SIZE}`)
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(2000)
}

if (wanted('outside')) {
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(3000)
  await shot(`${TAG}-ring-outside-${SIZE}`)
  await shot(`${TAG}-no-bars-outside-${SIZE}`)
  await page.evaluate(async () => { (await import('/src/lib/ships/brawler/splay.ts')).holdSplay(true, performance.now()) })
  await page.waitForTimeout(700)
  await shot(`${TAG}-tilt-outside-held-${SIZE}`)
  await page.evaluate(async () => { (await import('/src/lib/ships/brawler/splay.ts')).holdSplay(false, performance.now()) })
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(1500)
}

if (wanted('hud')) {
  await frames(10)
  await shot(`${TAG}-hud-${SIZE}`)
}

if (wanted('buttons')) {
  await frames(5)
  await shot(`${TAG}-hardpoint-${SIZE}-closed`)
  await page.evaluate(async () => { (await import('/src/store/useSeatWeapon.ts')).toggleWeaponMenu() })
  await page.waitForTimeout(1500)
  await frames(3)
  await shot(`${TAG}-hardpoint-${SIZE}-open`)
  const boxes = await page.evaluate(() => {
    const r = (sel) => [...document.querySelectorAll(sel)].map((e) => { const b = e.getBoundingClientRect(); return [sel, Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)] }).filter((b) => b[3] > b[1])
    return [...r('.terrain-act--weapon'), ...r('.terrain-act--fire'), ...r('.terrain-act--launch'), ...r('.terrain-hotbar, .hotbar'), ...r('.ship-throttle'), ...r('[aria-label^="Jump"], .walk-jump, .walkpad__jump'), ...r('[aria-label^="Down"], .walk-down')]
  })
  console.log(`buttons ${JSON.stringify(boxes)}`)
  console.log(`button looks ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.terrain-tools--weapon, .terrain-tools--weapon .terrain-act')].map((e) => { const c = getComputedStyle(e); return [e.className, c.getPropertyValue('--terrain-line'), c.getPropertyValue('--seat-main'), c.getPropertyValue('--border-c'), c.opacity, c.visibility, c.animationName] })))}`)
  await dismiss(); await page.waitForTimeout(300)
  const before = await page.evaluate(async () => (await import('/src/store/useSeatWeapon.ts')).useWeaponMenu.getState().open)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const viaKey = await page.evaluate(async () => (await import('/src/store/useSeatWeapon.ts')).useWeaponMenu.getState().open)
  if (viaKey) await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true })))
  await page.waitForTimeout(300)
  console.log(`Esc stops ${JSON.stringify(await page.evaluate(() => window.__escStops))}`)
  console.log(`Esc: open before ${before}, after the key ${viaKey}, after a window keydown ${await page.evaluate(async () => (await import('/src/store/useSeatWeapon.ts')).useWeaponMenu.getState().open)}, focus ${await page.evaluate(() => document.activeElement?.tagName + '.' + document.activeElement?.className)}`)
}

if (wanted('missrt')) {
  // A long LAUNCH hold on the real clock (each frame here takes a while to draw): every frame that can be taken from the
  // barrage's start, and where each launch's mouth came from (lib/ships/brawler/launch.ts launchTally).
  const VIEW = process.env.VIEW ?? 'seat'
  if (VIEW === 'third') { await page.keyboard.press('KeyV'); await page.waitForTimeout(3000) }
  await frames(5)
  await page.evaluate(async () => { (await import('/src/store/useSwarm.ts')).holdLaunch() })
  await page.waitForFunction(async () => (await import('/src/store/useSwarm.ts')).useSwarm.getState().phase === 'firing', null, { timeout: 15000 }).catch(() => undefined)
  const t0 = Date.now()
  let n = 0
  while (Date.now() - t0 < Number(process.env.RT_MS ?? 3500)) {
    const el = Date.now() - t0
    // GRAB=1: the scene's canvas as drawn (no page over it), far quicker here than a page capture.
    if (process.env.GRAB === '1') {
      const url = await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(window.__gl.domElement.toDataURL('image/png')))))
      writeFileSync(`${OUT}/${TAG}-missiles-${VIEW}-${SIZE}-${pad(el)}ms.png`, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'))
    } else await shot(`${TAG}-missiles-${VIEW}-${SIZE}-${pad(el)}ms`)
    n++
  }
  await page.evaluate(async () => { (await import('/src/store/useSwarm.ts')).releaseLaunch() })
  const tally = await page.evaluate(async () => ({ ...(await import('/src/lib/ships/brawler/launch.ts')).launchTally }))
  console.log(`missrt ${VIEW}: ${n} frames, launches ${JSON.stringify(tally)}`)
}

if (wanted('flip')) {
  const take = async (where) => {
    await frames(5)
    await shot(`${TAG}-flip-${where}-${SIZE}-rest`)
    await page.evaluate(async () => { (await import('/src/store/useSwarm.ts')).holdLaunch() })
    await page.waitForTimeout(170)
    await shot(`${TAG}-flip-${where}-${SIZE}-mid`)
    await page.waitForTimeout(500)
    await shot(`${TAG}-flip-${where}-${SIZE}-flipped`)
    // The barrage once the warm-up is through (store/useSwarm.ts LAUNCH_SPINUP_MS).
    await page.waitForFunction(async () => (await import('/src/store/useSwarm.ts')).useSwarm.getState().phase === 'firing', null, { timeout: 15000 }).catch(() => undefined)
    for (let k = 0; k < 3; k++) { await page.waitForTimeout(k ? 220 : 400); await shot(`${TAG}-flip-${where}-${SIZE}-firing-${k + 1}`) }
    await shot(`${TAG}-triangles-${where}-${SIZE}`)
    await page.evaluate(async () => { (await import('/src/store/useSwarm.ts')).releaseLaunch() })
    await page.waitForTimeout(2500)
    await shot(`${TAG}-flip-${where}-${SIZE}-back`)
  }
  await take('seat')
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(3000)
  await take('third')
  await shot(`${TAG}-no-bars-outside-${SIZE}`)
  await page.keyboard.press('KeyV')
  await page.waitForTimeout(1500)
}

await page.evaluate(() => { window.__vt = null }).catch(() => undefined)
await ctx.close()
await browser.close()
console.log('done')
