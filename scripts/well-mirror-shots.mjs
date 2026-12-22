/**
 * well-mirror-shots.mjs - a gravity well's reflection (scene/wellMirror.ts): the mirror ball over authored ground with
 * your avatar in it, the same with "Hide avatar in WALK" on and with a shard worn, and what a view of it costs beside the one it replaced (one 130 degree
 * view, 128 pixels square, 96 on a phone, every 4th frame). LOCAL: a fresh key, every socket answered here, every other host blocked;
 * nothing is signed for a relay or published.
 *
 * DOTS=1: with the field's dots on, which it otherwise leaves out. GROUND=0: no ground, so the whole ball shows.
 *
 * Usage: start the dev server, then
 *   node scripts/well-mirror-shots.mjs [http://127.0.0.1:5173/] [out dir] [1440|390 ...]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
const [, , URL = 'http://127.0.0.1:5173/', OUT = 'well-mirror-shots', ...WIDTHS] = process.argv
mkdirSync(OUT, { recursive: true })
for (const W of WIDTHS.length ? WIDTHS.map(Number) : [1440, 390]) {
const size = W === 390 ? { w: 390, h: 844, touch: true } : { w: 1440, h: 900, touch: false }
const browser = await chromium.launch({ args: ['--no-sandbox', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
try {
  const ctx = await browser.newContext({ viewport: { width: size.w, height: size.h }, isMobile: size.touch, hasTouch: size.touch, deviceScaleFactor: 1 })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: shots'])) } }) })
  const page = await ctx.newPage()
  if (process.env.OLD) await page.route(/scene\/wellMirror\.ts/, async (route) => {
    const r = await route.fetch(); const was = await r.text()
    const old = was.replace('v.fov = 90;', 'v.fov = -90;').replace('v.up.negate();', '')
    console.log('the old faces', old !== was)
    await route.fulfill({ response: r, body: old })
  })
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
  await page.evaluate(async (dots) => { (await import('/src/store/useLayers.ts')).useLayers.setState({ dots, nebulas: false }) }, !!process.env.DOTS)
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  for (let k = 0; k < 60; k++) {
    if (await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts[196] ?? 0) > 0) break
    await page.waitForTimeout(500)
  }
  console.log('placed', JSON.stringify(await page.evaluate(async () => {
    const { headNow } = await import('/src/store/useTerrain.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const w = await import('/src/store/useGravityWells.ts')
    const h = headNow(); const f = walkLookDirection().forward
    const lx = Math.abs(f.x) > Math.abs(f.z) ? Math.sign(f.x) : 0, lz = lx === 0 ? Math.sign(f.z) || -1 : 0
    const at = { x: h.x + BigInt(lx * 12), y: h.y + 1n, z: h.z + BigInt(lz * 12) }
    let why = w.beginWellPlacing(at, cs.plane, h)
    for (let k = 0; why && k < 20; k++) { await new Promise((r) => setTimeout(r, 500)); why = w.beginWellPlacing(at, cs.plane, h) }
    return { why, placed: w.placeWell(4, '1', h) }
  })))
  // Ground all round, authored (fixtures/wellGround.ts): nine tiles, as a landscape has.
  if (process.env.GROUND !== '0') await page.evaluate(async () => {
    const g = await import('/src/store/fixtures/wellGround.ts'); const { headNow } = await import('/src/store/useTerrain.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const h = headNow()
    const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems
    const mine = []
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const [n, make] of [['a', g.swellGround], ['b', g.terraceGround]]) mine.push({ key: `t${n}${i}${k}`, type: 'shard', plane: cs.plane, height: 84, mine: false, shard: { ...make(), id: `t${n}`, extent: 32 }, at: { x: h.x + BigInt(i * 64 - 10), y: h.y - 2n, z: h.z + BigInt(k * 64) } })
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
  })
  await page.evaluate(async () => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(4); const w = (await import('/src/store/useWalk.ts')).useWalk; w.getState().setGravity(false); w.getState().enter() })
  await page.waitForTimeout(6000)
  const ball = () => page.evaluate(async () => {
    const m = await import('/src/scene/wellMirror.ts')
    const w = m.mirrorWellsForTest().find((x) => x.shown); const c = window.__camera
    if (!w) return null
    const p = w.centre.clone().project(c); const q = w.centre.clone().add(c.up.clone().multiplyScalar(w.rc)).project(c)
    const cx = (p.x + 1) / 2 * innerWidth, cy = (1 - p.y) / 2 * innerHeight, r = Math.abs(q.y - p.y) / 2 * innerHeight * 1.15
    const x = Math.max(0, cx - r), y = Math.max(0, cy - r)
    return { x, y, width: Math.min(innerWidth - x, 2 * r), height: Math.min(innerHeight - y, 2 * r) }
  })
  const shot = async (name) => {
    if (await menu()) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
    // Software rendering is about a frame a second: draw a view every frame until all of them are fresh.
    await page.evaluate(async () => { const m = await import('/src/scene/wellMirror.ts'); const e = m.WELL_MIRROR.every; m.WELL_MIRROR.every = 1; const v = m.wellMirrorStats.views; const t = performance.now(); while (m.wellMirrorStats.views < v + 14 && performance.now() - t < 60000) await new Promise((r) => setTimeout(r, 200)); m.WELL_MIRROR.every = e })
    await page.screenshot({ timeout: 120000, path: `${OUT}/${size.w}-${name}.png` })
    const b = await ball(); if (b) await page.screenshot({ timeout: 120000, path: `${OUT}/${size.w}-${name}-close.png`, clip: b })
    console.log('shot', name, JSON.stringify(b))
  }
  // A glow and plain points, authored here, one each side of you and nearer the ball: seen straight and in the reflection.
  // OLD=1: the faces drawn as three's own cube camera draws them, its field of view of -90 degrees.
  await page.evaluate(async () => {
    const { swellGround } = await import('/src/store/fixtures/wellGround.ts'); const { headNow } = await import('/src/store/useTerrain.ts')
    const { walkLookDirection } = await import('/src/store/walkFluid.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState(); const h = headNow(); const f = walkLookDirection().forward
    const S = (await import('/src/store/useShards.ts')).useShards; const was = S.getState().worldItems
    const lx = Math.abs(f.x) > Math.abs(f.z) ? Math.sign(f.x) : 0, lz = lx === 0 ? Math.sign(f.z) || -1 : 0
    const { constrain, ...plain } = swellGround()
    const dots = (c) => { const v = []; for (let i = 0; i < 5; i++) for (let k = 0; k < 5; k++) v.push({ p: [i - 2, k, 0], c }); return v }
    const make = (id, c, extra) => ({ ...plain, id, name: id, mode: 'points', extent: 8, faces: [], vertices: dots(c), extra })
    const at = (side) => ({ x: h.x + BigInt(lx * 4 - lz * side), y: h.y + 2n, z: h.z + BigInt(lz * 4 + lx * side) })
    const mine = [
      { key: 'glow', type: 'shard', plane: cs.plane, height: 84, mine: true, shard: make('glow', [1, 0.6, 0.1], { pointsize: 24, glow: ['light', 90, 80] }), at: at(5) },
      { key: 'dots', type: 'shard', plane: cs.plane, height: 84, mine: true, shard: make('dots', [0.3, 1, 0.5], {}), at: at(-3) },
    ]
    S.setState((st) => ({ worldItems: (...a) => [...was(...a), ...mine], discovered: { ...st.discovered } }))
  })
  await page.waitForTimeout(5000)
  await shot(process.env.OLD ? 'glow-old' : 'glow')
  if (process.env.OLD) continue
  await shot('you')
  // DOTS=1: the field's dots on, as they are for everyone, and once more at their size on the screen.
  if (process.env.DOTS) {
    const share = (own) => page.evaluate((own) => { window.__scene.traverse((o) => { const u = o.isPoints && o.material.uniforms; if (u?.uFarPx && u.uViewShare) { window.__share ??= u.uViewShare; u.uViewShare = own ? { value: 1 } : window.__share } }) }, own)
    await share(true); await shot('dots-screen-size'); await share(false); await shot('dots')
  }
  // "Hide avatar in WALK" on: nothing of you is drawn round the eye.
  await page.evaluate(async () => { (await import('/src/store/useLayers.ts')).useLayers.setState({ walkAvatarHidden: true }) })
  await page.waitForTimeout(4000)
  await shot('hidden-in-walk')
  // Wearing a shard, authored here: a figure two gibsons tall, one arm up, so left and right can be told apart.
  await page.evaluate(async () => {
    ;(await import('/src/store/useLayers.ts')).useLayers.setState({ walkAvatarHidden: false })
    const { swellGround } = await import('/src/store/fixtures/wellGround.ts')
    const pubkey = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
    const vertices = [], faces = []
    const gem = (x, y, z, rx, ry, rz, c) => {
      const n = vertices.length
      for (const d of [[rx, 0, 0], [-rx, 0, 0], [0, 0, rz], [0, 0, -rz], [0, ry, 0], [0, -ry, 0]]) { const t = [x + d[0], y + d[1], z + d[2]].map((v) => Math.round(v * 120)); const p = t.map((v) => Math.floor(v / 120)); vertices.push({ p, t: t.map((v, i) => v - p[i] * 120), c }) }
      for (const [a, b] of [[0, 2], [2, 1], [1, 3], [3, 0]]) faces.push([n + a, n + b, n + 4], [n + a, n + 5, n + b])
    }
    gem(0, 0, 0, 0.45, 0.9, 0.3, [0.9, 0.5, 0.15]); gem(0, 1.25, 0, 0.28, 0.35, 0.28, [1, 0.85, 0.6])
    gem(0.6, 0.85, 0, 0.14, 0.7, 0.14, [0.2, 0.8, 0.9]); gem(-0.55, -0.1, 0, 0.14, 0.6, 0.14, [0.2, 0.8, 0.9])
    const { constrain, ...plain } = swellGround()
    ;(await import('/src/store/tryEye.ts')).useTryEye.setState({ pubkey, shard: { ...plain, id: 'figure', name: 'Figure', extent: 4, vertices, faces } })
  })
  await page.waitForTimeout(4000)
  await shot('figure')
  // DUMP=1: what stands within two gibsons of the eye, for finding what a reflection shows there.
  if (process.env.DUMP) console.log('near', JSON.stringify(await page.evaluate(() => {
    const out = []; const at = window.__camera.position.clone(); const p = at.clone()
    window.__scene.traverse((o) => { if (!o.geometry) return; let seen = true; const path = []; for (let n = o; n; n = n.parent) { if (!n.visible) seen = false; path.push(n.name || n.type) } o.getWorldPosition(p); if (p.distanceTo(at) < 2) out.push([seen, path.slice(0, 5).join('<'), o.geometry.attributes.position?.count ?? 0, o.material.type, o.material.color?.getHexString?.() ?? '']) })
    return out
  })))
  // What each kind of view costs, drawn and read back so the picture is really made: the one before, and this one's six faces.
  console.log(`${size.w} cost`, JSON.stringify(await page.evaluate(async () => {
    const m = await import('/src/scene/wellMirror.ts')
    const gl = window.__gl, main = window.__camera
    const w = m.mirrorWellsForTest().find((x) => x.shown)
    const scene = window.__scene
    // The page's own three, by the address its modules import it from.
    const { WebGLRenderTarget: Target } = await import((await (await fetch('/src/scene/wellMirror.ts')).text()).match(/from "([^"]*three\.js[^"]*)"/)[1])
    const touch = matchMedia('(pointer: coarse)').matches
    const px = new Uint8Array(4)
    const cost = (fov, side, ways) => {
      const t = new Target(side, side); const c = new main.constructor(fov, 1, w.rc * 0.5, main.far)
      c.position.copy(w.centre)
      const sum = { ms: 0, calls: 0, triangles: 0, n: 0 }
      const auto = gl.info.autoReset; gl.info.autoReset = false
      const was = w.group.visible; w.group.visible = false
      for (let rep = 0; rep < 13; rep++) for (const d of ways) {
        c.lookAt(w.centre.x + d[0], w.centre.y + d[1], w.centre.z + d[2] + 1e-4); c.updateMatrixWorld()
        gl.info.reset(); const t0 = performance.now()
        gl.setRenderTarget(t); gl.clear(); gl.render(scene, c); gl.readRenderTargetPixels(t, 0, 0, 1, 1, px)
        if (rep > 2) { sum.ms += performance.now() - t0; sum.calls += gl.info.render.calls; sum.triangles += gl.info.render.triangles; sum.n++ }
      }
      gl.setRenderTarget(null); w.group.visible = was; gl.info.autoReset = auto; t.dispose()
      return { ms: +(sum.ms / sum.n).toFixed(2), calls: +(sum.calls / sum.n).toFixed(1), triangles: Math.round(sum.triangles / sum.n) }
    }
    const to = main.position.clone().sub(w.centre)
    return {
      before: { ...cost(130, touch ? 96 : 128, [[to.x, to.y, to.z]]), every: 4 },
      now: { ...cost(90, touch ? m.WELL_MIRROR.sizeTouch : m.WELL_MIRROR.size, [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]), every: m.WELL_MIRROR.every },
    }
  })))
  console.log('events refused by the stub:', sent)
} finally { await browser.close() }
}
