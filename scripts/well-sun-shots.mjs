/**
 * well-sun-shots.mjs - the black sun in a gravity well's silver (src/scene/wellCore.ts, src/scene/wellMirror.ts): one
 * sun in it, never two, at every distance. On the sunward side of a core, the sun 30 degrees off straight over you:
 * standing on a core of 32 gibsons, floating a little above one, and standing on a core of 4, at 412 and 1440 wide. Every view the reflection draws is watched: the sun is in none
 * of them, and in every view of your own. Each picture's violet in the silver is counted in groups too, for the log
 * only (hyperspace's lines are violet as well). The well is another owner's, set straight into this page's own store: nothing is placed, signed or published.
 * "before" draws the sun in the live reflection too, as it was (WHEN=after for the pictures as it is alone). LOCAL: a fresh key, every socket answered here, every other host blocked.
 *
 * Usage: start the dev server, then
 *   node scripts/well-sun-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|412 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, readFileSync } from 'node:fs'
import { PNG } from 'pngjs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-sun-shots', ...WIDTHS] = process.argv
/** The pictures: how far down you look for each, in pixels of a drag, one after another. */
/**
 * Where you are for each picture: on a core of 32 (your eye 1.03 radii from its centre), floating a little above one
 * (1.4 radii), and on a core of 4 (1.22 radii). `turn` is the drag, in pixels, that brings the sun's reflection into view.
 */
const PLACES = { surface: { cores: 32, far: null, turn: [0, 45] }, above: { cores: 32, far: 1.4, turn: [207, 35] }, small: { cores: 4, far: null, turn: [0, 45] } }
const CASES = (process.env.CASES ?? 'surface,above,small').split(',')
const WHENS = (process.env.WHEN ?? 'before,after').split(',')
mkdirSync(OUT, { recursive: true })
let wrong = 0
const check = (ok, what) => { console.log(ok ? 'ok   ' : 'WRONG', what); if (!ok) wrong++ }

/** The groups of violet in a picture's rows above `bottom`: [pixels, x, y] each, largest first, none under 40 pixels. */
function violet(file, top, bottom) {
  const png = PNG.sync.read(readFileSync(file)); const { width: w, data } = png; const h = Math.min(png.height, bottom)
  const is = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) { const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]; is[i] = b > 70 && b > g * 1.35 && r > g * 1.1 && b >= r * 0.9 ? 1 : 0 }
  // Joined across gaps of a few pixels: a low resolution ring is one sun, not its dozen steps.
  const G = 6; const gw = Math.ceil(w / G), gh = Math.ceil(h / G); const cell = new Uint16Array(gw * gh)
  for (let y = Math.max(0, top); y < h; y++) for (let x = 0; x < w; x++) if (is[y * w + x]) cell[Math.floor(y / G) * gw + Math.floor(x / G)]++
  const seen = new Uint8Array(gw * gh); const groups = []
  for (let s = 0; s < gw * gh; s++) {
    if (!cell[s] || seen[s]) continue
    let n = 0, sx = 0, sy = 0; const todo = [s]; seen[s] = 1
    while (todo.length) {
      const c = todo.pop(); const cx = c % gw, cy = (c - cx) / gw; n += cell[c]; sx += cx * cell[c]; sy += cy * cell[c]
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= gw || y >= gh) continue; const k = y * gw + x; if (cell[k] && !seen[k]) { seen[k] = 1; todo.push(k) } }
    }
    if (n >= 40) groups.push([n, Math.round(sx / n * G), Math.round(sy / n * G)])
  }
  return groups.sort((a, b) => b[0] - a[0])
}

for (const W of WIDTHS.length ? WIDTHS.map(Number) : [412, 1440]) for (const place of CASES) for (const when of WHENS) {
const { cores: CORES, far: FAR, turn: TURN } = PLACES[place]
const size = W === 412 ? { w: 412, h: 915, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  if (when !== 'after') await page.route(/scene\/(wellMirror|wellCore|BlackSun)\.tsx?/, async (route) => {
    const r = await route.fetch(); const was = await r.text()
    let old = was.replace('keepOutOfMirror(group.current)', 'undefined').replace(/float sun = [^;]*;/, 'float sun = 0.0;')
    console.log('as it was', when, route.request().url().replace(/.*\//, '').replace(/\?.*/, ''), old !== was)
    await route.fulfill({ response: r, body: old })
  })
  page.on('pageerror', (e) => console.log('page error', e.message))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|GLSL|THREE/i.test(m.text())) console.log('console', m.text().slice(0, 1200)) })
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
  await page.evaluate(async () => { (await import('/src/store/useLayers.ts')).useLayers.setState({ dots: false, nebulas: false, walkAvatarHidden: true }) })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(3000)
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(8) })
  // Another owner's well, its core's sunward side two gibsons from you, so the sun is 30 degrees off straight over you once it has you: into the store (what is drawn) and the field (what pulls).
  console.log(W, place, when, 'well', JSON.stringify(await page.evaluate(async ([cores, far]) => {
    const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const { useGravityWells } = await import('/src/store/useGravityWells.ts')
    const { wellField } = await import('/src/store/wellHold.ts')
    const { placementKey } = await import('/src/lib/gravityWell/wellRules.ts')
    const h = headNow(); const d = far === null ? cores + 3 : cores * far
    const well = { owner: 'f'.repeat(64), id: 'e'.repeat(64), at: { x: h.x, y: h.y - BigInt(Math.round(d * 0.5)), z: h.z - BigInt(Math.round(d * 0.866)) }, plane: cs.plane, cores, strength: '1', placed: 1, createdAt: 1, out: false }
    const set = () => {
      // Floating, gravity is off: it is there and does not pull you.
      wellField.set([{ key: `${placementKey(well)}|1`, at: well.at, plane: well.plane, cores, strength: 1, instant: true }], performance.now())
      useGravityWells.setState((s) => ({ owners: [{ owner: well.owner, wells: [well] }], version: s.version + 1 }))
    }
    set()
    window.__keepWell = setInterval(() => { if (useGravityWells.getState().owners[0]?.owner !== well.owner) set() }, 500)
    return { cores, far }
  }, [CORES, FAR])))
  await page.evaluate(async (stand) => { const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(stand); w.getState().enter() }, FAR === null)
  await page.waitForTimeout(Number(process.env.SETTLE ?? 20000))
  // Every view the reflection draws from here on: was the sun in it? And in your own view?
  await page.evaluate(() => {
    const gl = window.__gl; const draw = gl.render.bind(gl); window.__sunSeen = { mirror: [], own: [] }
    const sun = () => { let f = null; window.__scene.traverse((o) => { if (!f && o.isMesh && o.geometry?.type === 'RingGeometry' && o.parent?.parent && o.material?.color?.getHexString?.() === '9258d1') f = o.parent.parent }); return f }
    gl.render = (scene, camera) => {
      const s = scene === window.__scene ? sun() : null
      if (s) { let seen = true; for (let n = s; n; n = n.parent) if (!n.visible) seen = false; (gl.getRenderTarget()?.isWebGLCubeRenderTarget ? window.__sunSeen.mirror : camera === window.__camera ? window.__sunSeen.own : []).push(seen) }
      return draw(scene, camera)
    }
  })
  // You stand on it facing the sun, as the app starts: its reflection lies in the silver ahead of you. Looking down at it, a step at a time.
  {
    const name = place
    await page.evaluate(async ([dx, dy]) => { (await import('/src/lib/walkLook.ts')).walkLookBy(dx, dy) }, TURN)
    await page.waitForTimeout(2500)
    // Software rendering is about a frame a second: draw a view every frame until all of them are fresh.
    await page.evaluate(async () => { const m = await import('/src/scene/wellMirror.ts'); const e = m.WELL_MIRROR.every; m.WELL_MIRROR.every = 1; const v = m.wellMirrorStats.views; const t = performance.now(); while (m.wellMirrorStats.views < v + 14 && performance.now() - t < 40000) await new Promise((r) => setTimeout(r, 200)); m.WELL_MIRROR.every = e })
    await page.waitForTimeout(1500)
    if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
    const state = await page.evaluate(async () => {
      const m = await import('/src/scene/wellMirror.ts'); const { walkLookDirection } = await import('/src/store/walkFluid.ts')
      const w = m.mirrorWellsForTest().find((x) => x.shown); const c = window.__camera; const f = walkLookDirection().forward
      // Where the ball's edge is on the screen, straight ahead: the sun's reflection is under it, the sun itself over it.
      let horizon = null
      if (w) { const to = c.position.clone().sub(w.centre); const d = to.length(); const up = to.clone().divideScalar(d); const fl = new c.position.constructor(0, 0, -1).applyQuaternion(c.quaternion); fl.addScaledVector(up, -fl.dot(up)).normalize(); const dip = Math.acos(Math.min(1, w.rc / d)); const p = c.position.clone().addScaledVector(fl, Math.cos(dip) * 100).addScaledVector(up, -Math.sin(dip) * 100).project(c); horizon = Math.round((1 - p.y) / 2 * innerHeight) }
      return w ? { radii: +(c.position.distanceTo(w.centre) / w.rc).toFixed(3), reflecting: +w.mat.uniforms.uReflOn.value.toFixed(2), forward: [f.x, f.y, f.z].map((v) => +v.toFixed(2)), horizon } : null
    })
    const file = `${OUT}/${size.w}-${name}-${when}.png`
    await page.screenshot({ timeout: 120000, path: file })
    // Counted in the silver alone: under the ball's edge, over the controls and the hotbar (the Singularity core's own picture is violet).
    const suns = state ? violet(file, state.horizon + 4, Math.round(size.h * (size.touch ? 0.68 : 0.8))) : []
    console.log(W, name, when, JSON.stringify({ ...state, suns }))
    check(!!state && state.reflecting > 0.9, `${W} ${name} ${when}: the core is reflecting (${state?.radii} radii from its centre)`)
  }
  const sun = await page.evaluate(() => ({ mirror: window.__sunSeen.mirror.length, inMirror: window.__sunSeen.mirror.filter(Boolean).length, own: window.__sunSeen.own.length, inOwn: window.__sunSeen.own.filter(Boolean).length }))
  console.log(W, place, when, 'the sun', JSON.stringify(sun))
  check(sun.own > 0 && sun.inOwn === sun.own, `${W} ${place} ${when}: the sun is in the sky in every view of your own (${sun.inOwn} of ${sun.own})`)
  if (when === 'after') check(sun.mirror >= 12 && sun.inMirror === 0, `${W} ${place} after: the sun is in none of the views the reflection drew (${sun.inMirror} of ${sun.mirror}): the silver's own is the one sun`)
  if (when === 'before') check(sun.mirror >= 12 && sun.inMirror === sun.mirror, `${W} ${place} before: the sun was in every view the reflection drew (${sun.inMirror} of ${sun.mirror}): two suns`)
  console.log('events refused by the stub:', sent)
  check(sent === 0, `${W} ${place} ${when}: nothing was sent`)
} finally { await browser.close() }
}
console.log(wrong === 0 ? 'ALL GOOD' : `${wrong} WRONG`)
process.exit(wrong === 0 ? 0 : 1)
