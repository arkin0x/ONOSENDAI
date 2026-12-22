/**
 * ship-dots-film.mjs: what lines up in view as a ship picks up speed (owner, 2026-12-22: "the way the gridlines line up as
 * you move gives the false impression of lateral movement"), and the terrain's dots dimmed for it (lib/ships/dotDim.ts).
 *
 *   MODE=stills   the seat and VIEW from behind at 0, 8, 14, 20 and 36 gibsons a second
 *   MODE=film     every frame of a second from the seat at 14, 18, 22 and 36, straight along the grid and 8 degrees off it
 *   MODE=scan     the same flights, each thing in view by itself: the brightest of a band across the screen, a frame a
 *                 line, time going down. A line that leans away from the middle goes by as it should; one that leans in,
 *                 or both sides leaning one way, looks like moving sideways.
 *   DIM=off       the dots as they were
 *
 * The page's clock is this script's: a frame is 16 ms of flight however long it takes to draw. LOCAL only: a throwaway
 * identity, every other host refused, every socket answered here.
 *   node scripts/ship-dots-film.mjs http://localhost:5300/ <out dir>
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5300/').replace(/\/?$/, '/'), OUT = process.argv[3] ?? 'ship-dots-film'
const MODE = process.env.MODE ?? 'stills', DIM = process.env.DIM !== 'off', TAG = DIM ? 'after' : 'before'
const SHIP = process.env.SHIP ?? 'skiff', FRAMES = Number(process.env.FRAMES ?? 60)
mkdirSync(OUT, { recursive: true })
let bad = 0
const rest = (ms) => new Promise((r) => setTimeout(r, ms))
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: Number(process.env.DPR ?? 1) })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id ?? '', true, ''])) })
})
const page = await ctx.newPage(), began = Date.now()
const log = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(3)} s  ${s}`)
page.setDefaultTimeout(120_000); page.setDefaultNavigationTimeout(120_000)
page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) { bad++; console.log(`console: ${m.text().slice(0, 400)}`) } })
const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
await page.clock.install({ time: new Date('2026-12-22T00:00:00Z') })
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(`${URL}?ship=1&far=8`)
await page.waitForTimeout(12000)
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  ;(await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true })
  const t = await import('/src/store/useTerrain.ts')
  if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  await t.syncTerrain()
  ;(await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)
})
await page.waitForTimeout(4000)
await page.evaluate(() => { for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click() })
const seat = await page.evaluate(async (id) => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain, { shipKind } = await import('/src/lib/ships/shipDef.ts')
  ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(t.getState().inventory.hotbar.indexOf(shipKind(id).itemId))
  await new Promise((r) => setTimeout(r, 2500))
  return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
}, SHIP)
if (seat !== SHIP) { bad++; console.log(`PROBLEM seated in ${seat}`) }
log('seated')
const ship = (fn, arg) => page.evaluate(async ([fn, arg]) => { (await import('/src/store/useShip.ts'))[fn](arg) }, [fn, arg])
const face = (to) => page.evaluate(async (to) => (await import('/src/lib/walkLook.ts')).faceWalkToward(to), to)
/** Any speed the throttle has no step for: the most the ship may ask for, held there. */
const cap = (v) => page.evaluate(async (v) => { const d = (await import('/src/lib/ships/drive.ts')).shipDrive; Object.defineProperty(d, 'cap', { configurable: true, get: () => v ?? Infinity, set: () => {} }) }, v)
const speedNow = () => page.evaluate(async () => { const f = (await import('/src/lib/ships/flight.ts')).shipFlight; let left = null; window.__scene.traverse((o) => { if (o.name === 'terrain-dots') left = o.material.uniforms.uShip?.value }); return { speed: Math.round(f.speed * 10) / 10, dots: left === null || left === undefined ? null : Math.round(left * 1000) / 1000 } })
/** Surveyed ground under the way ahead, in this page's own session: nothing sent or kept. */
const lay = (dir) => page.evaluate(async (dir) => {
  const t = await import('/src/store/useTerrain.ts'), { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane)
  for (let n = -3; n <= 20; n++) for (let w = -5; w <= 5; w++) {
    const x = Math.round(n * dir.x + w * dir.z), z = Math.round(n * dir.z - w * dir.x)
    const key = chunkKey({ x: c.x + 32n * BigInt(x), y: c.y - 32n, z: c.z + 32n * BigInt(z), plane: cs.plane })
    s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 })
  }
  s.version++
  await t.syncTerrain()
}, dir)
/** Time passed with few pictures drawn: one a twentieth of a second. */
const run = async (ms) => { for (let left = ms; left > 0; left -= 50) { await page.clock.fastForward(50); await rest(4) } }
if (!DIM) await page.evaluate(() => { const go = () => window.__scene.traverse((o) => { if (o.name === 'terrain-dots' && o.material.uniforms.uShip) Object.defineProperty(o.material.uniforms.uShip, 'value', { get: () => 1, set: () => {} }) }); go(); setInterval(go, 200) })
const setSpeed = async (v) => {
  const k = await page.evaluate(async (id) => { const k = (await import('/src/lib/ships/shipDef.ts')).shipKind(id); return { steps: [...k.steps], burn: k.burn } }, SHIP)
  const i = k.steps.findIndex((s) => s >= v), burn = i < 0
  await ship('holdBurn', false); await ship('setThrottle', burn ? k.steps.length - 1 : i); if (burn) await ship('holdBurn', true); await cap(v === 0 || k.steps[i] === v || (burn && k.burn === v) ? null : v)
  await run(2600)
}
/** One frame drawn of each thing by itself: the brightest in a band above the middle and one below, a line of the scan. */
const scan = () => page.evaluate(async () => {
  const gl = window.__gl, scene = window.__scene, cam = window.__camera
  // three as the page has it, wherever the dev server keeps it.
  const RT = window.__rt ??= new (await import((await (await fetch('/src/scene/PortalMirrors.tsx')).text()).match(/"([^"]*\/three\.js[^"]*)"/)[1])).WebGLRenderTarget(390, 844)
  const all = []; scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) all.push(o) })
  const under = (o, name) => { for (let p = o; p; p = p.parent) if (p.name && p.name.startsWith(name)) return true; return false }
  const kinds = {
    dots: (o) => o.name === 'terrain-dots',
    near: (o) => /^terrain-chunk-/.test(o.name),
    far: (o) => under(o, 'terrain-far-holder'),
    'room grid': (o) => under(o, 'rooms'),
    lines: (o) => o.isLine && !under(o, 'rooms') && !under(o, 'ship'),
    'other points': (o) => o.isPoints && o.name !== 'terrain-dots' && !under(o, 'ship'),
  }
  const vis = all.map((o) => o.visible), out = {}, px = new Uint8Array(390 * 90 * 4), bg = scene.background
  scene.background = null
  const was = gl.getRenderTarget(), clear = gl.autoClear
  gl.autoClear = true
  const mask = all.map((o) => o.layers.mask)
  for (const [kind, is] of Object.entries(kinds)) {
    let n = 0
    // The room's grid breathes: at its brightest here.
    if (kind === 'room grid') all.forEach((o) => { if (is(o) && o.material.uniforms?.time) o.material.uniforms.time.value = 3.5 })
    all.forEach((o, i) => { const on = is(o); o.layers.mask = on ? mask[i] : 0; if (on && vis[i]) n++ })
    gl.setRenderTarget(RT); gl.clear(); gl.render(scene, cam)
    const rows = []
    for (const y of kind === 'room grid' || kind === 'lines' ? [640, 520] : [430, 300]) {
      gl.readRenderTargetPixels(RT, 0, y, 390, 40, px)
      const row = new Array(390).fill(0)
      for (let r = 0; r < 40; r++) for (let x = 0; x < 390; x++) { const j = (r * 390 + x) * 4, v = Math.max(px[j], px[j + 1], px[j + 2]); if (v > row[x]) row[x] = v }
      rows.push(row)
    }
    out[kind] = { n, rows }
  }
  all.forEach((o, i) => { o.layers.mask = mask[i] })
  gl.setRenderTarget(was); gl.autoClear = clear; scene.background = bg
  return out
})
const dirs = ([['straight', { x: 0, y: 0, z: 1 }], ['off', { x: Math.sin(0.14), y: 0, z: Math.cos(0.14) }]]).filter(([n]) => MODE === 'stills' || !process.env.WAY || process.env.WAY === n)
await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
if (MODE === 'stills') {
  await face(dirs[1][1]); await lay(dirs[1][1]); await run(1500); await rest(9000); await run(2500)
  log('ground laid')
  for (const v of (process.env.AT ?? '0,8,14,20,36').split(',').map(Number)) {
    await setSpeed(v)
    for (const where of ['seat', 'behind']) {
      if (where === 'behind') { await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView()); await run(2600) }
      const s = await speedNow(); log(`${v} ${where} ${TAG}: ${JSON.stringify(s)}`)
      if (Math.abs(s.speed - v) > 1.5) { bad++; console.log('PROBLEM not at that speed') }
      await page.screenshot({ path: `${OUT}/${where}-${String(v).padStart(2, '0')}-${TAG}.png` })
      if (where === 'behind') { await page.evaluate(async () => (await import('/src/store/viewToggle.ts')).pressView()); await run(2600) }
    }
  }
} else for (const [name, dir] of dirs) {
  await setSpeed(0); await face(dir); await lay(dir); await run(1500); await rest(9000); await run(1500)
  for (const v of (process.env.AT ?? '14,18,22,36').split(',').map(Number)) {
    await setSpeed(v)
    log(`${name} ${v} ${TAG}: ${JSON.stringify(await speedNow())}`)
    const lines = []
    for (let i = 0; i < FRAMES; i++) {
      await page.clock.runFor(16); await rest(4)
      if (MODE === 'film') await page.screenshot({ path: `${OUT}/${name}-${v}-${TAG}-${String(i).padStart(3, '0')}.jpg`, type: 'jpeg', quality: 88, clip: { x: 0, y: 100, width: 390, height: 520 } })
      else lines.push(await scan())
    }
    if (MODE === 'scan') writeFileSync(`${OUT}/scan-${name}-${v}.json`, JSON.stringify(lines))
  }
}
await browser.close()
console.log(bad ? `PROBLEMS ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
