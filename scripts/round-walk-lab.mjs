/**
 * round-walk-lab.mjs - walking on round things: a plain faceted ball with a well at its middle, both put in the page by
 * hand (no bag, no event), and the walk driven by keys. All the way round, jumping, running, stopped on the far side,
 * landing from the air above, beside and below, and a page load while standing on the underside. It prints numbers and
 * draws a few pictures. LOCAL: a fresh key, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then
 *   BALLS=60:4:1,120:8:1 FACES=1280 node scripts/round-walk-lab.mjs [http://127.0.0.1:5173/] [out dir]
 * A ball is <gibsons across>:<cores>:<strength>[:<gibsons to the side of its top the walk starts, off its edge lines>].
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'round-walk-lab', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
const BALLS = (process.env.BALLS ?? '60:4:1,120:8:1,200:16:1').split(',').map((b) => b.split(':').map(Number))
const SUB = { 80: 1, 320: 2, 1280: 3, 5120: 4 }[process.env.FACES ?? '1280'] ?? 3
const size = { w: 390, h: 844 }
for (const [across, cores, strength, side = 0] of BALLS) for (let tries = 0, ok = false; tries < 4 && !ok; tries++) {
const R = across / 2; const NAME = `${across}-${cores}c-${strength}x${side ? `-off${side}` : ''}`
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log('page error', e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE/i.test(m.text())) console.log('console', m.text().slice(0, 400)) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL, { waitUntil: 'load' })
  await page.waitForTimeout(9000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.waitForTimeout(1000)
  const menu = () => page.evaluate(() => [...document.querySelectorAll('h2, h3, summary, button, span, div')].some((e) => e.childElementCount === 0 && e.innerText?.trim() === 'IDENTITY' && e.offsetParent !== null))
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await page.evaluate(async () => { (await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false }) })
  const hold = () => page.evaluate(async () => {
    const [hold, w, f, c, F, T] = await Promise.all([import('/src/store/wellHold.ts'), import('/src/store/useWalk.ts'), import('/src/store/walkFluid.ts'), import('/src/store/useCyberspace.ts'), import('/src/store/fluidSwitch.ts'), import('/src/store/useToast.ts')])
    window.__m = { ...hold, ...w, fluidState: f.fluidState, C: c.useCyberspace, F: F.useFluidWalk, T: T.useToast }
  })
  await hold()
  /** Where this key begins, and comes back to on every page load: the last phase puts the ball over its head there. */
  const home = await page.evaluate(() => { const p = window.__m.C.getState().position; return [p.x, p.y, p.z].map(String) })
  const inRoom = Number(BigInt(home[1]) & 4095n)
  if (inRoom > 4096 - R - 40 || inRoom < 40) { console.log(NAME, 'home is at the edge of its room: another key'); continue }
  // The ball and its well, in every page: `at` its middle, `late` ms before the well is there.
  const install = (o) => page.evaluate(async ({ R, SUB, cores, strength, from, late, home }) => {
    const { swellGround } = await import('/src/store/fixtures/wellGround.ts')
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace; const S = (await import('/src/store/useShards.ts')).useShards
    const { wellField } = await import('/src/store/wellHold.ts')
    const h = C.getState().position; const room = (v) => ((v >> 12n) << 12n) + 1000n
    const mid = from === 'room' ? { x: room(h.x), y: room(h.y), z: room(h.z) } : { x: BigInt(home[0]), y: BigInt(home[1]) + BigInt(from), z: BigInt(home[2]) }
    const g = (1 + Math.sqrt(5)) / 2
    let v = [[-1, g, 0], [1, g, 0], [-1, -g, 0], [1, -g, 0], [0, -1, g], [0, 1, g], [0, -1, -g], [0, 1, -g], [g, 0, -1], [g, 0, 1], [-g, 0, -1], [-g, 0, 1]]
    let f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    const unit = (p) => { const l = Math.hypot(...p); return p.map((x) => x / l) }
    v = v.map(unit)
    for (let n = 0; n < SUB; n++) {
      const seen = new Map(); const half = (a, b) => { const k = a < b ? `${a},${b}` : `${b},${a}`; if (!seen.has(k)) { seen.set(k, v.length); v.push(unit(v[a].map((x, i) => (x + v[b][i]) / 2))) } return seen.get(k) }
      f = f.flatMap(([a, b, c]) => { const x = half(a, b), y = half(b, c), z = half(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]] })
    }
    const vertices = v.map((p, n) => { const t = p.map((x) => Math.round(x * R * 120)); const w = t.map((x) => Math.floor(x / 120)); return { p: w, t: t.map((x, a) => x - w[a] * 120), c: n % 3 ? [0.12, 0.13, 0.16] : [0.3, 0.34, 0.4] } })
    const plane = C.getState().plane
    const item = { key: 'lab-ball', type: 'shard', plane, height: 84, mine: false, shard: { ...swellGround(), id: 'lab-ball', name: 'Ball', extent: 128, vertices, faces: f }, at: mid }
    const was = S.getState().worldItems
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), item], discovered: { ...st.discovered } }))
    const lab = { key: 'lab-well', at: mid, plane, cores, strength }
    window.__lab = { mid, R, facets: f.length }
    await new Promise((r) => setTimeout(r, late))
    const set = wellField.set.bind(wellField); wellField.set = (list, now, instant) => set([...list, lab], now, instant)
    wellField.set([], performance.now(), late === 0)
    return { faces: f.length, wells: wellField.n }
  }, { R, SUB, cores, strength, home, ...o })
  const stand = (d, gravity) => page.evaluate(({ d, gravity }) => {
    const { C, useWalk: W } = window.__m; const m = window.__lab.mid
    W.getState().exit(); const at = { x: m.x + BigInt(d[0]), y: m.y + BigInt(d[1]), z: m.z + BigInt(d[2]) }
    C.setState({ position: { ...at }, cursor: { ...at }, anchor: { ...at }, scaleExp: 0 })
    W.getState().setGravity(false); W.getState().enter(); W.getState().setGravity(gravity); return true
  }, { d, gravity })
  const now = () => page.evaluate(() => {
    const { wellHold, wellWalker, wellView, wellField, useWalk, C, F, T, fluidState } = window.__m; const s = fluidState(); const c = C.getState(); const L = window.__lab; const w = useWalk.getState()
    const from = (p) => [Number(p.x - L.mid.x), Number(p.y - L.mid.y), Number(p.z - L.mid.z)]
    const g = from(c.cursor); const P = [g[0] + s.frac.x, g[1] + s.frac.y, g[2] + s.frac.z]; const l = Math.hypot(...P); const u = wellView.turned ? [...wellView.up] : [0, 1, 0]
    const st = wellHold.stand
    return { P, h: l - L.R, tilt: Math.acos(Math.max(-1, Math.min(1, (P[0] * u[0] + P[1] * u[1] + P[2] * u[2]) / l))) * 180 / Math.PI, speed: Math.hypot(...wellWalker.v), held: wellHold.active, ground: wellWalker.grounded, core: wellWalker.onCore, gravity: w.gravity, falling: w.falling, paused: F.getState().paused, walking: c.walking, wells: wellField.n,
      gib: g, signed: from(c.position), head: c.atHead(), queue: w.queue.length, open: w.open !== null, running: w.running !== null, behind: w.behind, stand: st ? `${st.dir}${st.axis}` : null, wish: [wellWalker.wish?.fwd ?? null, wellWalker.wish?.strafe ?? null], toast: T.getState().toast?.label ?? null }
  })
  const say = (what, o) => console.log(NAME, what, JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)))
  const shot = async (name) => { await drawn(true); await page.clock.runFor(50); await page.screenshot({ timeout: 120000, path: `${OUT}/${NAME}-${name}.png` }); await drawn(false) }
  // Nothing drawn while it walks, so a lap takes a minute and not ten.
  const drawn = (on) => page.evaluate((on) => { const gl = window.__gl; gl.__render ??= gl.render; gl.render = on ? gl.__render : () => {} }, on)
  const run = async (ms, each) => { for (let t = 0; t < ms; t += 100) { await page.clock.runFor(100); await new Promise((r) => setTimeout(r, 15)); if (each) { const s = await now(); if (await each(s) === false) return } } }
  const deg = (a, b) => Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b))))) * 180 / Math.PI

  await page.waitForFunction(() => window.__scene && window.__camera && window.__gl, null, { timeout: 120000 })
  // First, with a chain nothing has moved: the page loaded with you standing on the underside, its well read a moment
  // later; then loaded with you 12 under it. No position is set by hand here, and nothing is pressed.
  const loaded = async (name, from, late) => {
    await page.evaluate(() => { window.__m?.useWalk.getState().setGravity(true); localStorage.setItem('onosendai:walkGravity', 'on') }); await page.waitForTimeout(500)
    await page.reload({ waitUntil: 'load' }); await hold(); await install({ from, late })
    const path = []; let off = false
    for (let k = 0; k < 24; k++) { await page.waitForTimeout(500); const s = await now(); off ||= !s.gravity; if (k % 2) path.push([+s.h.toFixed(1), s.held, s.ground]) }
    const s = await now(); say(`${name}, height above it, held, on it, every second`, { path }); say(name, { gravityWentOff: off, ...s })
    await page.screenshot({ timeout: 120000, path: `${OUT}/${NAME}-${name}.png` })
  }
  await loaded('load-underside', Math.round(R) + 1, 900)
  await loaded('load-12-under', Math.round(R) + 12, 900)
  // Down onto it from below and from the side, in the page's own time: how long, where, and whether it stays.
  if (process.env.LAPS === '0') {
    await page.reload({ waitUntil: 'load' }); await hold(); say('ball', await install({ from: 'room', late: 0 })); await page.waitForTimeout(4000)
    for (const [name, d] of [['below', [0, -R - 12, 0]], ['side', [R + 12, 0, 0]]]) {
      await stand(d, true); const path = []; let landed = null; const t0 = Date.now()
      for (let k = 0; k < 40; k++) { await page.waitForTimeout(250); const s = await now(); if (s.ground && landed === null) landed = (Date.now() - t0) / 1000; if (k % 4 === 3) path.push([+s.h.toFixed(1), s.held, s.ground]) }
      const a = await now(); await page.waitForTimeout(5000); const b = await now()
      say(`fell from ${name}, height above it, held, on it, every second`, { path }); say(`fell from ${name}`, { landed, aside: deg(d, b.P), driftAfter: Math.hypot(...a.P.map((x, i) => x - b.P[i])), ...b })
      await page.screenshot({ timeout: 120000, path: `${OUT}/${NAME}-fell-${name}.png` })
    }
    ok = true; continue
  }
  say('ball', await install({ from: 'room', late: 0 }))
  if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await stand([0, R + 12, 0], false); await page.waitForTimeout(4000)
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000); await drawn(false)
  // 1. Down onto the top, from 12 over it.
  await stand([side, R + 12, 0], true); await run(4000); const top = await now(); say('landed on top', top); await shot('1-top')
  // 2. Round: walking to the far side, a jump every 45 degrees, a stop there, then running back round.
  let last = top.P, total = 0, still = 0, at = 45, t = 0; const lap = { hMin: 9, hMax: -9, tilt: 0, air: 0, frames: 0, stalls: [], jumps: [], paused: 0, off: 0, freed: 0 }
  const rest = top.h; const legs = async (until, limit) => {
    const from = t
    await run(limit, async (s) => {
      t += 100; const step = deg(last, s.P); total += step; last = s.P; lap.frames++
      if (!s.ground && s.h > rest + 0.6) lap.air++
      if (s.paused) lap.paused++
      if (!s.gravity || !s.held) lap.off++
      lap.hMin = Math.min(lap.hMin, s.h); lap.hMax = Math.max(lap.hMax, s.h); lap.tilt = Math.max(lap.tilt, s.tilt)
      still = step * R * Math.PI / 180 < 0.05 ? still + 1 : 0
      if (still === 20) { lap.stalls.push(Math.round(total)); say('stalled', { total, ...s }) }
      if (still > 40 || !s.held) {
        say('stuck or let go', { total, ...s }); await shot(`stuck-${Math.round(total)}`)
        if (!s.held || lap.freed >= 6) return false
        // What frees it: a step to the side, then a jump, each still walking on.
        for (const [how, k, ms] of [['a step to the side', 'd', 400], ['a jump', ' ', 120]]) {
          await page.keyboard.down(k); await page.clock.runFor(ms); await page.keyboard.up(k); await page.clock.runFor(1500); const q = await now(); const went = deg(s.P, q.P) * R * Math.PI / 180
          say('tried', { how, went, P: q.P, stand: q.stand, speed: q.speed }); total += deg(last, q.P); last = q.P
          if (went > 4) break
        }
        lap.freed++; still = 0
      }
      if (total >= at) { at += 45; await page.keyboard.down(' '); await page.clock.runFor(120); await page.keyboard.up(' '); t += 120; lap.jumps.push(Math.round(total)) }
      if (total >= until) return false
    })
    return (t - from) / 1000
  }
  await page.keyboard.down('w'); const walkS = await legs(180, 260000)
  say('walked half round', { total, seconds: walkS, far: deg(top.P, last), ...lap })
  await page.keyboard.up('w'); await run(2500); const a = await now(); await run(6000); const b = await now()
  say('stopped on the far side', { drift: Math.hypot(...a.P.map((x, i) => x - b.P[i])), ...b }); await shot('2-far-side')
  last = b.P; still = 0; await page.keyboard.down('Shift'); await page.keyboard.down('w'); const runS = await legs(360, 200000)
  await page.keyboard.up('w'); await page.keyboard.up('Shift'); await run(2500)
  const back = await now(); say('ran the rest', { total, seconds: runS, fromStart: deg(top.P, back.P), ...lap }); say('back on top', back); await shot('3-back')
  // 3. Down onto it from the side and from below.
  for (const [name, d] of [['side', [R + 12, 0, 0]], ['below', [0, -R - 12, 0]]]) {
    await stand(d, true); let landed = null, n = 0, was = null; const path = []
    await run(8000, async (s) => { n += 100; if (s.ground && landed === null) landed = n / 1000; if (n % 500 === 0) path.push([+s.h.toFixed(1), s.ground, s.queue, s.behind]); if (was && Math.hypot(...was.P.map((x, i) => x - s.P[i])) > 4 && s.speed < 25) say('thrown', { n, from: was.P, to: s.P, queue: s.queue, signed: s.signed, toast: s.toast }); was = s }); const s = await now(); say('height every half second', { path })
    say(`landed from ${name}`, { landed, moved: deg(d, s.P), ...s }); await shot(`4-from-${name}`)
  }
  ok = true
} catch (e) { console.log(NAME, 'FAILED', String(e).slice(0, 600)) } finally { await browser.close() }
}
