/**
 * undertow-well-probe.mjs (investigation, owner 2027-01-01: "hovercrafts just don't seem to work on wells at all"): a
 * 32-core well placed away from THE TIDEWAY, the walker stood on its core, then seated in a racer (SHIP=undertow, or
 * hornet to compare), the drive held and then a turn held: what the seat, the walk, the well and the drive say each half
 * second, and a frame from behind now and then. Nothing is asserted: it prints what happens.
 * In LOCAL with a throwaway key; every socket is answered here, so nothing reaches a relay.
 * Usage: node scripts/undertow-well-probe.mjs [http://localhost:5311/] [out dir]; SHOT_SCREEN=412x915 (or 1440x900); SHIP=undertow|hornet.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/undertow-well-probe'
const SHIP = process.env.SHIP ?? 'undertow'
mkdirSync(OUT, { recursive: true })
let bad = 0, sent = 0
const check = (screen, what, ok, extra = '') => { if (!ok) bad++; console.log(`[${screen}] ${ok ? 'ok  ' : 'FAIL'} ${what}${extra ? ` ${extra}` : ''}`) }
const SCREENS = [
  { name: '412x915', viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, hasTouch: false, isMobile: false, deviceScaleFactor: 1 },
]
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
for (const screen of SCREENS.filter((x) => !process.env.SHOT_SCREEN || x.name === process.env.SHOT_SCREEN)) {
  const { name, asked: _a, ...opts } = screen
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
  await page.goto(`${URL}?ship=1&undertow=1`)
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
    return t.useTerrain.getState().active && !!t.terrainSession
  })
  console.log(`[${name}] GO: ${entered}`)
  await page.waitForTimeout(5000)
  await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
  const frames = (n) => page.evaluate((n) => new Promise((r) => { let i = 0; const f = () => (++i >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f) }), n)
  // The well: 32 cores (16 if that is all), 300 gibsons to one side of the start (clear of THE TIDEWAY), the walker put
  // over its top with GRAVITY on, so the well takes it onto its core.
  const placed = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const inv = t.useTerrain.getState().inventory
    t.useTerrain.setState({ inventory: { ...inv, counts: { ...inv.counts, 196: 80 } } })
    const C = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const cs = C.getState()
    const w = await import('/src/store/useGravityWells.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const h0 = t.headNow()
    const far = { x: h0.x + 300n, y: h0.y, z: h0.z }
    C.setState({ position: { ...far }, cursor: { ...far } })
    await new Promise((r) => setTimeout(r, 1500))
    // Placed as a player places one: 12 gibsons ahead, 3 up (scripts/ship-well-shots.mjs).
    const h = t.headNow(); const f = walkLookDirection().forward
    const lx = Math.abs(f.x) > Math.abs(f.z) ? Math.sign(f.x) : 0, lz = lx === 0 ? Math.sign(f.z) || -1 : 0
    const at = { x: h.x + BigInt(lx * 12), y: h.y + 3n, z: h.z + BigInt(lz * 12) }
    let why = w.beginWellPlacing(at, cs.plane, h)
    for (let k = 0; why && k < 20; k++) { await new Promise((r) => setTimeout(r, 500)); why = w.beginWellPlacing(at, cs.plane, h) }
    let cores = 32
    let fail = w.placeWell(cores, '1', h)
    if (fail) { cores = 16; w.beginWellPlacing(at, cs.plane, h); fail = w.placeWell(cores, '1', h) }
    window.__probeWell = { x: String(at.x), y: String(at.y), z: String(at.z) }
    await new Promise((r) => setTimeout(r, 1500))
    // The walker over its top, GRAVITY on: the well takes it down onto the core.
    const over = { x: at.x, y: at.y + BigInt(cores + 10), z: at.z }
    C.setState({ position: { ...over }, cursor: { ...over } })
    await new Promise((r) => setTimeout(r, 500))
    ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(true)
    return { why, fail, cores }
  })
  console.log(`[${name}] well: ${JSON.stringify(placed)}`)
  const state = () => page.evaluate(async () => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const { wellHold, wellWalker, wellView } = await import('/src/store/wellHold.ts')
    const { fluidState } = await import('/src/store/walkFluid.ts')
    const sh = (await import('/src/store/useShip.ts')).useShip.getState()
    const d = (await import('/src/lib/ships/drive.ts')).shipDrive
    const f = (await import('/src/lib/ships/flight.ts')).shipFlight
    const ga = (await import('/src/store/groundAhead.ts')).groundAheadState
    const w = window.__probeWell
    const fr = fluidState().frac
    const p = [Number(cs.cursor.x - BigInt(w.x)) + fr.x, Number(cs.cursor.y - BigInt(w.y)) + fr.y, Number(cs.cursor.z - BigInt(w.z)) + fr.z]
    const r2 = (v) => Math.round(v * 100) / 100
    const toast = document.querySelector('.toast, [class*="toast"]')?.textContent?.slice(0, 80) ?? null
    let riding = null
    try { riding = (await import('/src/scene/trackRide.ts')).track.riding } catch {}
    // The camera against the core: the mesh as big as the core (its bounding sphere's radius the core's), its middle in
    // the world, and how far the camera is from it, in core radii (under 1: inside the core).
    let cam = null
    const sc = window.__scene, camera = window.__camera
    if (sc && camera) {
      let core = null
      sc.traverse((o) => { const g = o.geometry; if (!core && o.isMesh && o.visible && g) { if (!g.boundingSphere) g.computeBoundingSphere(); const rr = g.boundingSphere?.radius ?? 0; const sx = o.matrixWorld.getMaxScaleOnAxis?.() ?? 1; if (Math.abs(rr * sx - 32) < 1.5) core = o } })
      if (core) {
        const c = core.geometry.boundingSphere.center.clone().applyMatrix4(core.matrixWorld)
        const R = core.geometry.boundingSphere.radius * core.matrixWorld.getMaxScaleOnAxis()
        cam = { share: r2(camera.position.distanceTo(c) / R), R: r2(R), name: core.name || core.parent?.name || '' }
      } else cam = 'no core mesh found'
    }
    const { walkFacing } = await import('/src/lib/walkEye.ts').catch(() => ({ walkFacing: null }))
    const fw = walkFacing?.valid ? [walkFacing.forward.x, walkFacing.forward.y, walkFacing.forward.z].map(r2) : null
    return {
      cam, fw, strafe: r2(f.strafe ?? 0),
      seated: sh.seated?.id ?? null, gravity: (await import('/src/store/useWalk.ts')).useWalk.getState().gravity, walking: cs.walking,
      held: wellHold.active, grounded: wellWalker.grounded, onCore: wellWalker.onCore, up: wellView.up?.map?.(r2), r: r2(Math.hypot(...p)), p: p.map(r2),
      cruise: r2(d.cruise), cap: d.cap === Infinity ? 'inf' : r2(d.cap), ahead: d.ahead === Infinity ? 'inf' : r2(d.ahead), groundAhead: { clear: ga.clear, most: ga.most === Infinity ? 'inf' : r2(ga.most) },
      speed: r2(f.speed), asked: r2(f.asked ?? 0), accel: r2(f.accel ?? 0), riding, toast,
    }
  })
  await page.waitForTimeout(6000)
  const s0 = await state()
  console.log(`[${name}] on foot, before the seat: ${JSON.stringify(s0)}`)
  await page.screenshot({ path: `${OUT}/p0-foot-${name}.png`, timeout: 120000 })
  const sat = await page.evaluate(async (id) => {
    const t = (await import('/src/store/useTerrain.ts')).useTerrain
    const { shipKind } = await import('/src/lib/ships/shipDef.ts')
    const k = shipKind(id)
    const i = t.getState().inventory.hotbar.indexOf(k.itemId)
    if (i < 0) return `not on the bar (${k.itemId})`
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i)
    await new Promise((r) => setTimeout(r, 2500))
    return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id ?? 'not seated'
  }, SHIP)
  console.log(`[${name}] sit ${SHIP}: ${sat}`)
  const view = async (outside) => { const out = await page.evaluate(async () => (await import('/src/store/followView.ts')).useFollowView.getState().outside); if (out !== outside) await page.keyboard.press('KeyV'); await frames(30) }
  await view(true)
  console.log(`[${name}] seated, still: ${JSON.stringify(await state())}`)
  await page.screenshot({ path: `${OUT}/p1-seated-${name}.png`, timeout: 120000 })
  // The drive: W held (a desk) or the top detent (a phone's pad, set directly: the probe is about the ride, not the pad).
  if (opts.hasTouch) await page.evaluate(async () => { const p = await import('/src/lib/ships/undertow/pad.ts'); p.hoverPad.locked = true })
  await page.keyboard.down('KeyW')
  for (let i = 1; i <= 8; i++) {
    await page.waitForTimeout(500)
    console.log(`[${name}] drive ${i * 0.5}s: ${JSON.stringify(await state())}`)
  }
  // Every frame for a while, in the page: the camera's least share of the core radius (under 1: inside the core), and
  // the plane the path goes round in (p x v), before and after D is held.
  const sweep = (turn) => page.evaluate(async ([turn]) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const { fluidState } = await import('/src/store/walkFluid.ts')
    const w = window.__probeWell
    const at = () => { const c = cs.getState(); const fr = fluidState().frac; return [Number(c.cursor.x - BigInt(w.x)) + fr.x, Number(c.cursor.y - BigInt(w.y)) + fr.y, Number(c.cursor.z - BigInt(w.z)) + fr.z] }
    let core = null
    window.__scene.traverse((o) => { const g = o.geometry; if (!core && o.isMesh && o.visible && g) { if (!g.boundingSphere) g.computeBoundingSphere(); if (Math.abs((g.boundingSphere?.radius ?? 0) * o.matrixWorld.getMaxScaleOnAxis() - 32) < 1.5) core = o } })
    let least = 9, n = 0
    const planes = []
    let prev = at()
    const t0 = performance.now()
    while (performance.now() - t0 < 2000) {
      await new Promise((r) => requestAnimationFrame(r))
      n++
      if (core) { const c = core.geometry.boundingSphere.center.clone().applyMatrix4(core.matrixWorld); const R = core.geometry.boundingSphere.radius * core.matrixWorld.getMaxScaleOnAxis(); least = Math.min(least, window.__camera.position.distanceTo(c) / R) }
      const p = at(), v = [p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]]
      const nn = [p[1] * v[2] - p[2] * v[1], p[2] * v[0] - p[0] * v[2], p[0] * v[1] - p[1] * v[0]], L = Math.hypot(...nn)
      if (L > 1e-6) planes.push(nn.map((x) => x / L))
      prev = p
    }
    const a = planes[0], z = planes[planes.length - 1]
    const turned = a && z ? Math.round((Math.acos(Math.max(-1, Math.min(1, a[0] * z[0] + a[1] * z[1] + a[2] * z[2]))) * 180) / Math.PI) : null
    return { frames: n, least: Math.round(least * 100) / 100, pathPlaneTurnedDeg: turned }
  }, [turn])
  console.log(`[${name}] 2 s straight, every frame: ${JSON.stringify(await sweep(false))}`)
  // Top, side and underside frames, taken as the craft passes each.
  const upY = async () => (await page.evaluate(async () => (await import('/src/store/wellHold.ts')).wellView.up[1]))
  for (const [what, test] of [['top', (y) => y > 0.85], ['side', (y) => Math.abs(y) < 0.25], ['under', (y) => y < -0.85]]) {
    let y = await upY()
    for (let k = 0; k < 60 && !test(y); k++) { await page.waitForTimeout(40); y = await upY() }
    await page.screenshot({ path: `${OUT}/well-${what}-${name}.png`, timeout: 120000 })
    console.log(`[${name}] frame ${what}: up.y at the ask ${Math.round(y * 100) / 100}`)
  }
  await view(false)
  for (const [what, test] of [['top', (y) => y > 0.85], ['side', (y) => Math.abs(y) < 0.25], ['under', (y) => y < -0.85]]) {
    let y = await upY()
    for (let k = 0; k < 60 && !test(y); k++) { await page.waitForTimeout(40); y = await upY() }
    await page.screenshot({ path: `${OUT}/seat-${what}-${name}.png`, timeout: 120000 })
  }
  console.log(`[${name}] seat, 2 s straight, every frame: ${JSON.stringify(await sweep(false))}`)
  await view(true)
  // A turn held: D, every frame.
  await page.keyboard.down('KeyD')
  console.log(`[${name}] 2 s with D held, every frame: ${JSON.stringify(await sweep(true))}`)
  await page.screenshot({ path: `${OUT}/p3-turn-${name}.png`, timeout: 120000 })
  await page.keyboard.up('KeyD'); await page.keyboard.up('KeyW')
  console.log(`[${name}] events answered at the socket here (none reached a relay): ${sent}`)
  await ctx.close()
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'DONE')
process.exit(0)
