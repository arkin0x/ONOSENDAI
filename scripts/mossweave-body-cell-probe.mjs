/**
 * mossweave-body-cell-probe.mjs: whether Mossweave reads the block your body is at, or the walk's gibson alone.
 *
 * Fluid WALK keeps a smooth position, some way from its gibson's middle (store/walkFluid.ts `frac`). A diagonal step
 * moves the gibson one over while the body is still up to a quarter of a block inside the one beside it
 * (lib/fluidWalk.ts dueCrossing), and stays so until the body has walked that last quarter. Walked at a shallow angle
 * that is most of a second. Whatever then reads the gibson alone reads the block beside the one you are at.
 *
 * Two walks, each in a page opened as a player opens it, every frame of the walk written down:
 *
 * | Walk | The scene | Wrong when |
 * |---|---|---|
 * | wall | a rock floor, and a wall ahead that is rock in front of you and Mossweave from the next column on, the side you drift to | the wall has you while the block in front of your body is rock |
 * | floor | a rock floor that is Mossweave from the next column on, the side you drift to | Mossweave is underfoot (the slow walk, the ring, the soft footfall) or has you while the block under your body is rock |
 *
 * The wall walk also asks that the wall does take you, on the very frame your body comes in front of its Mossweave,
 * and says how long that was after reaching the wall, by the walk's own clock. Each line of the
 * log gives the gibson, the smooth position, the block your body is at, and what was read.
 * At 412x915 and 1440x900, in LOCAL with a throwaway key; every socket is answered here and every other host blocked,
 * so nothing reaches a relay.
 *
 *   node scripts/mossweave-body-cell-probe.mjs http://localhost:5341 <out dir>
 *   ANGLE=2 degrees off straight (2), RUN=10 blocks to the wall (10), W=412 one size, ONLY=wall|floor one walk
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341'
const OUT = process.argv[3] ?? 'mossweave-body-cell-probe'
mkdirSync(OUT, { recursive: true })
const ANGLE = Number(process.env.ANGLE ?? 2)
const RUN = Number(process.env.RUN ?? 10)
const SIZES = [{ w: 1440, h: 900, touch: false }, { w: 412, h: 915, touch: true }].filter((s) => !process.env.W || Number(process.env.W) === s.w)
const WALKS = ['wall', 'floor'].filter((w) => !process.env.ONLY || process.env.ONLY === w)
const AX = ['x', 'y', 'z']
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
const bad = []
const check = (s, what, ok, got) => { console.log(`${s} ${ok ? 'ok' : 'WRONG'}: ${what}${got === undefined ? '' : ` (${JSON.stringify(got)})`}`); if (!ok) bad.push(`${s} ${what}`) }

for (const size of SIZES) for (const walk of WALKS) {
  const s = `${size.w}x${size.h} ${walk}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => { console.log(`${s} page error: ${e.message}`); bad.push(`${s} page error`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  await page.goto(`${BASE}/`)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  // Asked until the terrain is there: a slow machine takes its time to open.
  for (let i = 0; i < 30; i++) {
    await page.evaluate(async (again) => { if (again) await (await import('/src/store/useTerrain.ts')).useTerrain.getState().enter().catch(() => undefined); else (await import('/src/store/padMode.ts')).enterTerrainMode() }, i > 0)
    await page.waitForTimeout(4000)
    if (await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession !== null)) break
    console.log(`${s} waiting for the terrain (${i + 1})`)
  }
  await page.waitForTimeout(3000)
  // Open air all round, yours to build in.
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
  })
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; for (const [id, n] of (await import('/src/lib/materials/materialGrant.ts')).KIT) t.getState().carry(id, n) })
  await page.waitForTimeout(6000)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 900); t.carry(1, 2400); (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }) })
  const place = (blocks) => page.evaluate(async (blocks) => {
    const t = await import('/src/store/useTerrain.ts')
    const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    const st = () => t.useTerrain.getState()
    let n = 0
    for (const [x, y, z, id] of blocks) {
      if (!st().inventory.hotbar.includes(id)) st().assignSlot(id, 8)
      st().selectSlot(st().inventory.hotbar.indexOf(id))
      if (st().place(null, { cell: [hx + x, hy + y, hz + z], eye: null })) n++
    }
    return n
  }, blocks)
  const look = async (right) => { await page.evaluate(async (dx) => (await import('/src/lib/walkLook.ts')).walkLookBy(dx, 0), (right * size.w) / 360); await page.waitForTimeout(1800) }
  // A rock floor to stand on first, so the walk and its facing are there to read.
  const first = []
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) first.push([a, -1, b, 1])
  await place(first)
  await page.evaluate(async () => { (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true); (await import('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true, paused: false }) })
  await page.waitForTimeout(2500)
  await page.locator('canvas').first().click({ position: { x: 5, y: 5 }, force: true }).catch(() => {})
  await page.waitForTimeout(1500)
  // The way you face, flat: which axis is ahead, and how many degrees off it toward the other.
  const facing = () => page.evaluate(async () => {
    const f = (await import('/src/lib/walkEye.ts')).walkFacing
    const main = Math.abs(f.forward.x) > Math.abs(f.forward.z) ? 'x' : 'z', side = main === 'x' ? 'z' : 'x'
    return { valid: f.valid, main, side, dir: f.forward[main] > 0 ? 1 : -1, off: (Math.atan2(f.forward[side], Math.abs(f.forward[main])) * 180) / Math.PI }
  })
  // Asked until it has come round: on a slow machine the scene writes it a frame or two after the look.
  const turned = async (from) => { let x = await facing(); for (let i = 0; i < 40 && (!x.valid || (from !== null && Math.abs(x.off - from) < 0.05)); i++) { await page.waitForTimeout(250); x = await facing() } return x }
  const f0 = await turned(null)
  await look(ANGLE)
  const f1 = await turned(f0.off)
  // What a degree of look turns the facing, as measured; then the rest of the way to ANGLE off straight.
  const gain = (f1.off - f0.off) / ANGLE
  const want = f1.off >= 0 ? ANGLE : -ANGLE
  const more = Math.abs(gain) > 0.2 ? (want - f1.off) / gain : 0
  if (Math.abs(more) > 0.02) await look(more)
  const f = Math.abs(more) > 0.02 ? await turned(f1.off) : f1
  check(s, `you face ${ANGLE} degrees off straight, within 0.3`, f.valid && f.main === f0.main && Math.abs(Math.abs(f.off) - ANGLE) <= 0.3, { before: f0.off, after: f.off, main: f.main, dir: f.dir })
  const M = f.main === 'x' ? 0 : 2, S = f.main === 'x' ? 2 : 0
  const sd = f.off >= 0 ? 1 : -1
  // Along the way you face, to the side you drift to, and up: as a block's place from where you stand.
  const at = (along, side, y, id) => { const c = [0, y, 0, id]; c[M] = along * f.dir; c[S] = side * sd; return c }
  const scene = []
  // The floor walk goes on until your body is over the Mossweave: twice the way.
  const LONG = walk === 'floor' ? 2 * RUN : RUN
  for (let a = -3; a <= LONG + 2; a++) for (let b = -6; b <= 6; b++) {
    if (Math.abs(a) <= 1 && Math.abs(b) <= 1) continue
    scene.push(at(a, b, -1, walk === 'floor' && b >= 1 ? 71 : 1))
  }
  if (walk === 'wall') for (let y = 0; y <= 5; y++) for (let b = -6; b <= 6; b++) scene.push(at(RUN, b, y, b >= 1 ? 71 : 1))
  check(s, 'the scene was built', (await place(scene)) === scene.length)
  await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.getState().selectSlot(Math.max(0, inv.hotbar.indexOf(1000))); (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }) })
  await page.waitForTimeout(5000)
  await page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }))

  // Every frame of the walk, written down in the page: the gibson, the smooth position, what Mossweave read.
  await page.evaluate(async ([M, dir]) => {
    const t = await import('/src/store/useTerrain.ts'), fl = await import('/src/store/walkFluid.ts'), mc = await import('/src/store/mossCaught.ts')
    const ms = await import('/src/lib/materials/mossSteps.ts'), w = await import('/src/store/useWalk.ts'), clock = await import('/src/lib/stallDt.ts'), cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const log = []
    const start = t.offsetOf(t.terrainSession, t.headNow())
    window.__probe = { log, start, on: true, zoom: cs.getState().scaleExp }
    const tick = () => {
      if (!window.__probe.on) return
      const st = fl.fluidState(), c = t.offsetOf(t.terrainSession, t.headNow()), d = w.walkDown()
      const frac = [st.frac.x, st.frac.y, st.frac.z]
      const body = [0, 1, 2].map((i) => Math.round(c[i] + frac[i]))
      const blk = (p) => t.terrainSession.world.blockCs(p[0], p[1], p[2])
      const held = []
      for (const [k, h] of st.held) if (!h.edge) held.push(k)
      log.push({ t: performance.now(), wt: clock.walkNow(), cell: c.slice(), frac, body, caught: mc.useMossCaught.getState().caught, moss: ms.mossUnderfoot(), down: `${d.dir > 0 ? '+' : '-'}${d.axis}`, held, air: w.fallState() !== null, anchored: st.anchor !== null, under: [blk([c[0], c[1] - 1, c[2]]), blk([body[0], body[1] - 1, body[2]])], ahead: [blk(c.map((v, i) => (i === M ? v + dir : v))), blk(body.map((v, i) => (i === M ? v + dir : v)))] })
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }, [M, f.dir])
  const begun = await page.evaluate(() => ({ start: window.__probe.start, zoom: window.__probe.zoom }))
  await page.keyboard.down('KeyW')
  // Until the wall has you (and a moment more), or the floor walk has gone its length, or too long.
  const far = (l) => Math.abs(l.cell[M] - begun.start[M]) >= LONG - 1
  let waited = 0
  for (; waited < 40000; waited += 100) {
    await page.waitForTimeout(100)
    const done = await page.evaluate(([M, base, most, wall]) => { const l = window.__probe.log; const e = l[l.length - 1]; return e ? (wall ? e.caught : Math.abs(e.cell[M] - base) >= most) : false }, [M, begun.start[M], LONG - 1, walk === 'wall'])
    if (done) break
  }
  if (walk === 'wall') await page.screenshot({ path: `${OUT}/${walk}-${size.w}x${size.h}.png` })
  await page.waitForTimeout(400)
  await page.keyboard.up('KeyW')
  const log = await page.evaluate(() => { window.__probe.on = false; return window.__probe.log })
  writeFileSync(`${OUT}/${walk}-${size.w}x${size.h}.json`, JSON.stringify({ facing: f, start: begun.start, zoom: begun.zoom, frames: log }))
  const rel = (c) => { const o = [c[0] - begun.start[0], c[1] - begun.start[1], c[2] - begun.start[2]]; return { along: o[M] * f.dir, side: o[S] * sd, up: o[1] } }
  const line = (l) => { const c = rel(l.cell), b = rel(l.body); return { ms: Math.round(l.t - log[0].t), gibson: [c.along, c.side, c.up], offset: { along: Math.round(l.frac[M] * f.dir * 1000) / 1000, side: Math.round(l.frac[S] * sd * 1000) / 1000 }, bodyAt: [b.along, b.side, b.up], caught: l.caught, mossUnderfoot: l.moss, down: l.down, held: l.held } }
  check(s, 'the walk is at the zoom of one gibson a step, and fluid', begun.zoom === 0 && log.some((l) => l.anchored), { zoom: begun.zoom, frames: log.length })
  // How far the smooth position got from its gibson's middle, to the side.
  const most = log.reduce((m, l) => Math.max(m, Math.abs(l.frac[S])), 0)
  const apart = log.filter((l) => l.body[S] !== l.cell[S])
  console.log(`${s} frames ${log.length}; the offset to the side reached ${Math.round(most * 1000) / 1000} of a block; the body was in the column beside its gibson's for ${apart.length} frames${apart.length ? `, ${Math.round(apart[apart.length - 1].t - apart[0].t)} ms from first to last` : ''}`)
  if (walk === 'wall') {
    const i = log.findIndex((l) => l.caught)
    check(s, 'the wall takes you', i >= 0, { waited, last: log.length ? line(log[log.length - 1]) : null })
    if (i >= 0) {
      // The frame it took you (the view starts to turn on it; the gibson has not moved for it), and the one before.
      const l = log[i], was = log[Math.max(0, i - 1)]
      const name = (id) => (id === 71 ? 'Mossweave' : id === 1 ? 'rock' : `block ${id}`)
      const key = `${AX[M]}${f.dir > 0 ? '+' : '-'}`
      console.log(`${s} the frame before it took you: ${JSON.stringify(line(was))}`)
      console.log(`${s} the frame it took you: ${JSON.stringify(line(l))}`)
      console.log(`${s} that frame, in front of the gibson: ${name(l.ahead[0])}; in front of the body: ${name(l.ahead[1])}`)
      check(s, 'the wall that takes you is the one the walk is held by, the way you face', l.down === `${f.dir > 0 ? '+' : '-'}${AX[M]}` && l.held.includes(key), { down: l.down, held: l.held })
      check(s, 'the wall that has you is Mossweave in front of your body, not only in front of the gibson beside you', l.ahead[1] === 71, { gibsonColumn: rel(l.cell).side, bodyColumn: rel(l.body).side, offsetSide: Math.round(l.frac[S] * sd * 1000) / 1000, inFrontOfGibson: name(l.ahead[0]), inFrontOfBody: name(l.ahead[1]) })
      // How long you were held at the wall with Mossweave in front of your body before it took you.
      const first = log.findIndex((x, n) => n <= i && x.held.includes(key) && x.ahead[1] === 71)
      const rock = log.filter((x, n) => n < i && x.held.includes(key) && x.ahead[1] !== 71)
      check(s, 'it takes you the frame your body comes in front of the Mossweave, not later', first === i, { framesLate: first >= 0 ? i - first : null, msLate: first >= 0 ? Math.round(l.t - log[first].t) : null })
      // From reaching the wall to being taken, by the walk's own clock (a stalled frame is not time passing there) and by
      // how far the body slid along the wall meanwhile: the wait is the body coming in front of the Mossweave, nothing else.
      const reach = log.findIndex((x, n) => n <= i && x.held.includes(key))
      if (reach >= 0) console.log(`${s} reached the wall on frame ${reach}, taken on frame ${i}: ${Math.round(l.wt - log[reach].wt)} ms of the walk's clock (${Math.round(l.t - log[reach].t)} ms on this machine), the body ${Math.round(Math.abs(l.frac[S] - log[reach].frac[S]) * 1000) / 1000} of a block further along the wall; the offset to the side was ${Math.round(log[reach].frac[S] * sd * 1000) / 1000} on reaching it and ${Math.round(l.frac[S] * sd * 1000) / 1000} when taken`)
      console.log(`${s} held at the wall in front of rock for ${rock.length} frames${rock.length ? ` (${Math.round(log[i].t - rock[0].t)} ms before it took you)` : ''}; held with Mossweave in front of the body for ${first >= 0 ? Math.round(l.t - log[first].t) : 0} ms before it took you`)
    }
  } else {
    // On the ground only, and before the walk has gone its length: Mossweave read while the block under the body is rock.
    const ground = log.filter((l) => !l.air && !far(l))
    const wrong = ground.filter((l) => (l.moss || l.caught) && l.under[1] !== 71)
    const late = ground.filter((l) => !l.moss && l.under[1] === 71 && l.under[0] !== 71)
    check(s, 'the walk came onto the Mossweave', log.some((l) => l.moss && l.under[1] === 71), { frames: log.length })
    if (wrong.length) {
      console.log(`${s} first frame Mossweave was read with rock under the body: ${JSON.stringify({ ...line(wrong[0]), underGibson: wrong[0].under[0], underBody: wrong[0].under[1] })}`)
      console.log(`${s} last such frame: ${JSON.stringify({ ...line(wrong[wrong.length - 1]), underGibson: wrong[wrong.length - 1].under[0], underBody: wrong[wrong.length - 1].under[1] })}`)
    }
    check(s, 'Mossweave is never underfoot, and never has you, while the block under your body is rock', wrong.length === 0, { frames: wrong.length, ms: wrong.length ? Math.round(wrong[wrong.length - 1].t - wrong[0].t) : 0 })
    console.log(`${s} frames with Mossweave under the body, rock under the gibson, and nothing read: ${late.length}`)
  }
  await ctx.close()
}
await browser.close()
check('all', 'nothing was sent to a relay', sent === 0, sent)
console.log(bad.length ? `NOT GOOD: ${bad.join('; ')}` : 'ALL GOOD')
process.exit(bad.length ? 1 : 0)
