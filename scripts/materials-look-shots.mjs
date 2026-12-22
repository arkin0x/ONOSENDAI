/**
 * materials-look-shots.mjs: the crafted materials' own shapes in the real terrain, beside the designer's pictures
 * (ideation/shots/materials/): a gateway built of all seven, each material's board, each in the hand, the placing ghost
 * in the air and against a wall, and a town of ten gateways with what it costs. LOCAL, a throwaway key; every socket is
 * answered here and every other host blocked, so nothing reaches a relay.
 *
 *   node scripts/materials-look-shots.mjs http://localhost:5341 <out dir> [tag]     (W=390 one size, ONLY=gate,hand,hall,alone,walls,farline,dusk,speed,probe, IDS=64,69, SLOW=4 the phone size on a processor slowed that much, KEY=a the same throwaway key and so the same place every run)
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'materials-look', TAG = process.argv[4] ?? 'look'
mkdirSync(OUT, { recursive: true })
const only = process.env.ONLY?.split(','), IDS = (process.env.IDS?.split(',') ?? [64, 65, 66, 67, 68, 69, 70]).map(Number)
const does = (n) => !only || only.includes(n)
const NAMES = { 64: 'hullplate', 65: 'chromeblade', 66: 'darkglass', 67: 'strut', 68: 'coil', 69: 'thruster', 70: 'lens' }

/** Cells as [x, y, z, id], z toward the viewer (the designer's gateway, main.ts room()). */
function cells(fill) {
  const m = new Map()
  fill((x0, y0, z0, x1, y1, z1, v) => { for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) m.set(`${x},${y},${z}`, [x, y, z, v]) })
  return [...m.values()]
}
const GATE = cells((box) => {
  box(-5, 0, -3, 5, 0, 2, 64)
  box(-5, 1, -3, 5, 7, -3, 64); box(-1, 1, -3, 1, 5, -3, 0); box(-5, 7, -3, -5, 7, -3, 0); box(5, 7, -3, 5, 7, -3, 0)
  box(-2, 1, -3, -2, 6, -3, 65); box(2, 1, -3, 2, 6, -3, 65); box(-2, 6, -3, 2, 6, -3, 65)
  for (const s of [-1, 1]) { box(Math.min(3 * s, 4 * s), 2, -3, Math.max(3 * s, 4 * s), 4, -3, 66); box(Math.min(3 * s, 4 * s), 5, -3, Math.max(3 * s, 4 * s), 5, -3, 70) }
  box(-1, 8, -3, 1, 8, -3, 68); box(0, 8, -3, 0, 8, -3, 193); box(0, 9, -3, 0, 9, -3, 67)
  for (const x of [-5, 5]) box(x, 1, -2, x, 4, 0, 64)
  box(-4, 1, -2, -2, 1, -2, 68); box(2, 1, -2, 4, 1, -2, 68); box(-2, 0, 2, 2, 0, 2, 70)
  box(6, 1, -3, 9, 3, -3, 67); box(7, 1, 0, 9, 1, 1, 69)
  box(-3, 1, 3, -3, 1, 6, 65); box(3, 1, 3, 3, 1, 6, 65)
  for (const x of [-6, 6]) { box(x, 1, 5, x, 3, 5, 67); box(x, 4, 5, x, 4, 5, 70) }
  box(0, 1, 6, 0, 1, 6, 64); box(-5, 1, 7, -5, 1, 7, 66)
})
const board = (v) => cells((box) => {
  box(0, 1, 3, 0, 1, 3, v); box(2, 1, 2, 6, 1, 2, v)
  if (v === 69) { box(1, 1, -3, 5, 1, -1, v); box(8, 1, -2, 9, 3, -2, 64); box(8, 2, -1, 9, 3, -1, v) } else { box(1, 1, -2, 6, 3, -2, v); box(6, 1, -1, 6, 3, 0, v); box(8, 1, 1, 8, 3, 1, v) }
})
/** The small hall of all seven from the second design round: hull front with a door, Darkglass windows, a Chromeblade cornice, a Lens on a glowing block over the door, Coils at the wall's foot, Struts, a Thruster deck, and one of each alone in front. */
const HALL = cells((box) => {
  box(-4, 0, -3, 4, 0, 1, 64)
  box(-4, 1, 0, 4, 4, 0, 64); box(-1, 1, 0, 1, 3, 0, 0)
  for (const s of [-1, 1]) box(Math.min(2 * s, 3 * s), 2, 0, Math.max(2 * s, 3 * s), 3, 0, 66)
  box(-4, 5, 0, 4, 6, 0, 65)
  for (const x of [-4, 4]) box(x, 1, -3, x, 4, -1, 64)
  box(0, 4, 0, 0, 4, 0, 70); box(0, 4, -1, 0, 4, -1, 42)
  box(-4, 1, 1, -2, 1, 1, 68); box(2, 1, 1, 4, 1, 1, 68)
  box(5, 1, 0, 6, 4, 0, 67); box(5, 4, -2, 6, 4, -1, 67); box(-2, 7, 0, -2, 9, 0, 67)
  box(-8, 1, 1, -6, 1, 2, 64); box(-8, 2, 2, -8, 2, 2, 69); box(-6, 2, 2, -6, 2, 2, 69)
  box(-3, 1, 5, -3, 1, 5, 66); box(-1, 1, 5, -1, 1, 5, 64); box(1, 1, 5, 1, 1, 5, 65); box(3, 1, 5, 3, 1, 5, 68)
  box(5, 1, 4, 5, 1, 4, 43); box(5, 2, 4, 5, 2, 4, 70)
})
/** A wall 32 by 32 of one material, across the view. */
const wall32 = (v) => cells((box) => box(-16, 1, 0, 15, 32, 0, v))
const TOWN = [0, 1, 2, 3, 4].flatMap((i) => [0, 1].flatMap((j) => GATE.map(([x, y, z, v]) => [x + 18 * i - 36, y, z - 16 * j, v])))

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
let sent = 0
for (const size of [{ w: 1440, h: 900, touch: false }, { w: 390, h: 844, touch: true }].filter((z) => !process.env.W || Number(process.env.W) === z.w)) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  // FAULT=guarded puts not-a-number into every pixel the materials write, as a phone's chip can; FAULT=open does so with
  // the guard taken away, to show that these pictures would tell.
  if (process.env.FAULT) await ctx.route(/\/src\/terrain\/craftMaterial\.ts/, async (route) => {
    const res = await route.fetch(), was = await res.text()
    const now = was.replace('const GUARD = ', `const GUARD = "\\n#define BREAK\\n${process.env.FAULT === 'open' ? '#define UNGUARDED\\n' : ''}" + `)
    if (now === was) throw new Error('no GUARD to break')
    await route.fulfill({ response: res, body: now })
  })
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  if (size.touch && process.env.SLOW) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.SLOW) })
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|program|webgl|worker/i.test(m.text())) console.log(`${s} console: ${m.text().slice(0, 900)}`) })
  const sk = process.env.KEY ? new Uint8Array(createHash('sha256').update(`materials-look ${process.env.KEY}`).digest()) : generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  /** The scene alone, or with the app's own panels and buttons over it (`hud`). */
  const shot = async (name, hud = false) => {
    await page.evaluate((hud) => { let e = document.getElementById('look-bare'); if (!e) { e = document.createElement('style'); e.id = 'look-bare'; document.head.append(e) } window.__scene.__r3f.root.getState().gl.domElement.setAttribute('data-look-scene', ''); e.textContent = hud ? '' : 'body * { visibility: hidden !important } canvas[data-look-scene] { visibility: visible !important }' }, hud)
    await page.waitForTimeout(300)
    await page.screenshot({ path: `${OUT}/${TAG}-${name}-${s}.png` }); console.log(`${s} ${name}`)
  }
  await page.goto(BASE)
  await page.waitForFunction(() => !!window.__scene, null, { timeout: 120000 }).catch(() => console.log(s, 'no scene handle'))
  await page.waitForTimeout(6000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped'); (await import('/src/store/useWalk.ts')).useWalk.setState({ gravity: false }) })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(5000)
  await page.evaluate(async () => { (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }); const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); for (let id = 64; id <= 70; id++) t.carry(id, 40) })
  /** Only this in the world, on a floor of real blocks `down` below the eye, its z = 0 `far` ahead. */
  const stand = (put, { far = 12, down = 3, side = 0, yaw = 0, pitch = -0.1 } = {}) => page.evaluate(async ({ put, far, down, side, yaw, pitch }) => {
    const t = await import('/src/store/useTerrain.ts'), g = await import('/src/lib/terrain/generate.ts')
    const w = t.terrainSession.world, [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    void g
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    // Hills of the game's own ground, as the designer's.
    const h = (x, z) => { const r = Math.imul((x * 374761393 + z * 668265263) | 0, 1274126177); return ((r ^ (r >>> 16)) >>> 0) / 4294967296 }
    const kinds = [1, 2, 3, 1, 40]
    for (let x = -34; x <= 34; x++) for (let z = -8; z <= 40; z++) {
      const flat = Math.abs(x - side) <= 11 && z <= far + 5
      const top = flat ? 0 : Math.round(Math.max(0, 6 * (1 - Math.hypot(x - 15, z - far - 9) / 9), 5 * (1 - Math.hypot(x + 14, z - far - 8) / 9), 4 * (1 - Math.hypot(x, z - far - 18) / 14)) + h(x, z) * 0.9)
      for (let y = Math.max(-1, top - 3); y <= top; y++) w.setCs(hx + x, hy - down + y, hz + z, kinds[Math.floor(h(x + y * 7, z) * 4.3)])
    }
    for (const [x, y, z, id] of put) w.setCs(hx + side - x, hy - down + y, hz + far - z, id)
    t.terrainSession.version++
    const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.yaw = yaw; ti.pitch = pitch
  }, { put, far, down, side, yaw, pitch })
  const hold = (id) => page.evaluate(async (id) => { const t = (await import('/src/store/useTerrain.ts')).useTerrain; if (!t.getState().inventory.hotbar.includes(id)) t.getState().assignSlot(id, 8); t.getState().selectSlot(t.getState().inventory.hotbar.indexOf(id)) }, id)
  /** Nothing crafted in the hand, so no piece stands in the view waiting to be placed. */
  const free = () => page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain, bar = t.getState().inventory.hotbar; t.getState().selectSlot(Math.max(0, bar.findIndex((id) => !(id >= 64 && id <= 70)))) })
  /** The craft meshes shown, their triangles, and the renderer's own counts for the last frame. */
  const costs = () => page.evaluate(async () => {
    let triangles = 0, corners = 0, meshes = 0
    window.__scene.traverse((o) => { if (o.isMesh && o.userData?.craft) { let v = o; while (v && v.visible) v = v.parent; if (v) return; meshes++; triangles += o.geometry.index.count / 3; corners += o.geometry.attributes.position.count } })
    const st = window.__scene.__r3f?.root?.getState?.() ?? null
    return { meshes, triangles, corners, calls: st?.gl.info.render.calls, frameTriangles: st?.gl.info.render.triangles }
  })
  if (does('gate')) {
    await stand(GATE, { far: 13 }); await page.waitForTimeout(7000); await shot('gate')
    console.log(s, 'gate', JSON.stringify(await costs()))
    await stand(GATE, { far: 10, down: 2, side: 4, yaw: -0.35, pitch: 0.05 }); await page.waitForTimeout(6000); await shot('gate-side')
    await stand(GATE, { far: 5, down: 1, pitch: 0.1 }); await page.waitForTimeout(6000); await shot('gate-close')
  }
  if (does('board')) for (const id of IDS) { await stand(board(id), { far: 8, down: 3, side: 4, pitch: -0.25 }); await page.waitForTimeout(4500); await shot(`board-${NAMES[id]}`) }
  if (does('hand')) { await stand(GATE, { far: 13 }); await page.waitForTimeout(5000); for (const id of IDS) { await hold(id); await page.waitForTimeout(2500); await shot(`hand-${NAMES[id]}`, true); await shot(`hand-bare-${NAMES[id]}`) } await free() }
  /** What drawing the scene once costs, in ms: drawn 12 times over by hand and waited for each time, the middle of the last 9. No graphics chip here, so only two of these against each other mean anything. */
  const frameMs = () => page.evaluate(() => {
    const st = window.__scene.__r3f.root.getState(), gl = st.gl, c = gl.getContext(), px = new Uint8Array(4), t = []
    for (let i = 0; i < 12; i++) { const a = performance.now(); gl.setRenderTarget(null); gl.render(st.scene, st.camera); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); t.push(performance.now() - a) }
    return Math.round(t.slice(3).sort((a, b) => a - b)[4] * 10) / 10
  })
  /** A fixed sum, timed: what this machine's processor is worth just now, to set the build times against. */
  const yardMs = () => page.evaluate(() => { const t = []; for (let k = 0; k < 7; k++) { const a = performance.now(); let x = 0; for (let i = 1; i < 3e6; i++) x += Math.sqrt(i) * Math.sin(i); t.push(performance.now() - a); if (x === 7) t.push(0) } return Math.round(t.sort((a, b) => a - b)[3] * 10) / 10 })
  /** How long the builder takes over a chunk holding `put` (cells from 0), the middle of 7 runs, in ms; and the corners it made. */
  const buildMs = (put) => page.evaluate(async (put) => {
    const { buildCraft } = await import('/src/lib/materials/craft/build.ts'), { fieldOf } = await import('/src/lib/materials/craft/cells.ts'), { clearTable } = await import('/src/lib/terrain/blocks.ts')
    const m = new Map(put.map(([x, y, z, v]) => [x + 64 * (y + 64 * z), v])), field = fieldOf(32, [0, 0, 0], (x, y, z) => m.get(x + 64 * (y + 64 * z)) ?? (y < 0 ? 1 : 0)), see = clearTable()
    const t = []; let corners = 0
    for (let i = 0; i < 7; i++) { const a = performance.now(), p = buildCraft(field, see); t.push(performance.now() - a); corners = p && p !== 'blocks' ? (p.solid.floats.length + p.glass.floats.length) / 5 : -1 }
    return { ms: Math.round(t.sort((a, b) => a - b)[3] * 10) / 10, corners }
  }, put)
  if (does('hall')) {
    await stand(HALL, { far: 15, down: 4, side: 1, pitch: -0.12 }); await page.waitForTimeout(14000); await shot('hall')
    console.log(s, 'hall', JSON.stringify(await costs()), 'frame ms', await frameMs(), 'build', JSON.stringify(await buildMs(HALL.map(([x, y, z, v]) => [x + 12, y, z + 8, v]))))
    await stand(HALL, { far: 9, down: 2, side: -2, yaw: 0.25, pitch: 0 }); await page.waitForTimeout(6000); await shot('hall-near')
  }
  if (does('alone')) for (const id of IDS) {
    // One alone from near, and beside it a row of four.
    await stand(cells((box) => { box(1, 1, 0, 1, 1, 0, id); box(-1, 1, -3, 2, 1, -3, id); if (id === 70) { box(3, 0, 0, 3, 0, 0, 42); box(3, 1, 0, 3, 1, 0, id); box(-1, 0, 0, -1, 0, 0, 43); box(-1, 1, 0, -1, 1, 0, id) } }), { far: 5, down: 2, side: 1, pitch: -0.42 }); await page.waitForTimeout(6000); await shot(`alone-${NAMES[id]}`)
  }
  if (does('walls')) for (const id of IDS) {
    await stand(wall32(id), { far: 26, down: 14 }); await page.waitForTimeout(9000); await shot(`wall32-${NAMES[id]}`)
    console.log(s, 'wall32', NAMES[id], JSON.stringify(await costs()), 'frame ms', await frameMs(), 'build', JSON.stringify(await buildMs(cells((box) => box(0, 0, 8, 31, 31, 8, id)))))
  }
  if (only?.includes('speed')) {
    // Each material's 32 by 32 wall and the hall, drawn and built, beside the same cells in stone and a fixed sum on the same machine.
    const line = async (name, put, at, chunk) => {
      await stand(put, at); await page.waitForTimeout(9000); const f = await frameMs()
      await stand(put.map(([x, y, z, v]) => [x, y, z, v >= 64 && v <= 70 ? 1 : v]), at); await page.waitForTimeout(7000); const f0 = await frameMs()
      console.log(s, 'speed', name, JSON.stringify({ frame: f, stone: f0, build: await buildMs(chunk), yard: await yardMs() }))
    }
    for (const id of IDS) await line(NAMES[id], wall32(id), { far: 26, down: 14 }, cells((box) => box(0, 0, 8, 31, 31, 8, id)))
    await line('hall', HALL, { far: 15, down: 4, side: 1, pitch: -0.12 }, HALL.map(([x, y, z, v]) => [x + 12, y, z + 8, v]))
    // The most anybody would build in one view: a 32 by 32 wall of Thrusters with 64 loose Coils before it. Less the Thruster wall's own line above, what the Coils cost.
    const coils = cells((box) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) box(2 * i - 8, 1, 2 * j + 2, 2 * i - 8, 1, 2 * j + 2, 68) })
    await line('thrusters-and-64-coils', [...wall32(69), ...coils], { far: 26, down: 14 }, [...cells((box) => box(0, 0, 8, 31, 31, 8, 69)), ...coils.map(([x, y, z, v]) => [x + 8, 0, z + 9, v])])
    await line('64-coils', coils, { far: 26, down: 14 }, coils.map(([x, y, z, v]) => [x + 8, 0, z + 9, v]))
    await shot('speed-coils')
  }
  if (only?.includes('probe')) for (const id of IDS) {
    // What stands at a few places of the wall's picture: the nearest thing a line from the eye meets there, and how far off.
    await stand(wall32(id), { far: 26, down: 14 }); await page.waitForTimeout(12000); await shot(`probe-${NAMES[id]}`)
    console.log(s, 'probe canvases', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('canvas')].map((c) => { const r = c.getBoundingClientRect(), names = []; for (let v = c.parentElement; v && names.length < 4; v = v.parentElement) names.push(`${v.tagName.toLowerCase()}.${String(v.className).slice(0, 40)}`); return { box: [r.x, r.y, r.width, r.height].map(Math.round), scene: c === window.__scene.__r3f.root.getState().gl.domElement, shown: getComputedStyle(c).visibility, in: names.join(' < ') } }))))
    console.log(s, 'probe', NAMES[id], JSON.stringify(await page.evaluate(() => {
      const st = window.__scene.__r3f.root.getState(), out = []
      for (const [x, y] of [[-0.257, -0.656], [-0.2, -0.5], [-0.62, -0.9], [0.3, 0.2], [0, 0]]) {
        st.raycaster.setFromCamera({ x, y }, st.camera)
        const hits = st.raycaster.intersectObjects(st.scene.children, true).filter((h) => { if (!h.object.isMesh) return false; let v = h.object; while (v && v.visible) v = v.parent; return !v }).slice(0, 4)
        out.push({ at: [x, y], hits: hits.map((h) => { const names = []; for (let v = h.object; v; v = v.parent) names.push(v.name || v.type); return { far: Math.round(h.distance * 100) / 100, type: h.object.type, chain: names.slice(0, 5).join('<'), data: Object.keys(h.object.userData ?? {}).join(','), material: h.object.material?.type, see: h.object.material?.transparent, depth: h.object.material?.depthTest, opacity: h.object.material?.uniforms?.opacity?.value ?? h.object.material?.opacity, size: (() => { h.object.geometry.computeBoundingBox(); const b = h.object.geometry.boundingBox; return [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].map((v) => Math.round(v * 100) / 100) })(), tris: h.object.geometry?.index ? h.object.geometry.index.count / 3 : null, order: h.object.renderOrder } }) })
      }
      return out
    })))
  }
  if (does('farline')) {
    // Past the far line Thrusters, Lens panes and loose Coils are drawn simpler. The same pieces just inside it, just outside it, the moment the line is crossed, and back inside: the corners drawn say which look each picture shows.
    const scene = cells((box) => { box(-7, 1, 0, -4, 1, 0, 69); box(-7, 2, 0, -6, 3, 0, 69); box(-1, 1, 0, 2, 3, 0, 70); box(-1, 1, -1, 2, 3, -1, 42); box(5, 1, 0, 5, 1, 0, 68); box(7, 1, 0, 7, 1, 0, 68); box(9, 1, 0, 10, 2, 0, 68) })
    const at = (far) => ({ far, down: 4, pitch: -0.06 })
    await stand(scene, at(37)); await page.waitForTimeout(9000); await shot('farline-1-inside-37'); console.log(s, 'farline inside 37', JSON.stringify(await costs()))
    await stand(scene, at(43)); await page.waitForTimeout(400); await shot('farline-2-crossing-43'); console.log(s, 'farline crossing 43', JSON.stringify(await costs()))
    await page.waitForTimeout(9000); await shot('farline-3-outside-43'); console.log(s, 'farline outside 43', JSON.stringify(await costs()))
    await stand(scene, at(37)); await page.waitForTimeout(9000); await shot('farline-4-back-37'); console.log(s, 'farline back 37', JSON.stringify(await costs()))
  }
  if (does('dusk')) for (const far of [6, 12, 24, 36]) {
    // The Darkglass cube's dusk on the rock from near and from far, twice each a step apart: it must lie still.
    await stand(cells((box) => { box(0, 1, 0, 0, 1, 0, 66); box(3, 1, 0, 3, 1, 0, 66) }), { far, down: 2 + Math.round(far / 6), side: 1, pitch: -0.3 }); await page.waitForTimeout(5000); await shot(`dusk-${far}`)
  }
  if (does('ghost')) {
    // In the air, then in a gap in a wall of its own: the shape it would take there.
    for (const id of IDS.filter((i) => i !== 70 && i !== 65)) {
      await stand([], { far: 9, down: 2, pitch: 0.05 }); await hold(id); await page.waitForTimeout(3500); await shot(`ghost-air-${NAMES[id]}`)
      // A wall with one cell of it missing, just where the ghost stands (3 ahead, level).
      await stand(cells((box) => { box(-2, 1, 0, 2, 3, 0, id); box(0, 3, 0, 0, 3, 0, 0) }), { far: 3, down: 3, pitch: 0 }); await page.waitForTimeout(3500); await shot(`ghost-join-${NAMES[id]}`)
    }
  }
  await free()
  if (does('limits')) {
    // A ship's hangar of over 4,000 pieces keeps every shape; a mass of Struts through and through is past one chunk's limit.
    const hangar = await page.evaluate(async () => [...(await import('/src/lib/materials/craft/__tests__/builds.ts')).HANGAR].map(([k, v]) => [...k.split(',').map(Number), v]))
    const mass = cells((box) => { box(-14, 1, -16, 14, 14, 0, 67); box(-3, 1, -5, 3, 6, 0, 0) })
    for (const [name, put, at] of [['hangar', hangar.filter(([, , z]) => z < 13), { far: 14, down: 5, pitch: -0.05 }], ['hangar-out', hangar, { far: 34, down: 8, side: 10, yaw: -0.3 }], ['mass', mass, { far: 12, down: 4 }]]) {
      await stand(put, at); await page.waitForTimeout(14000); await shot(name)
      console.log(s, name, put.length, 'pieces', JSON.stringify(await costs()))
    }
  }
  if (does('town')) {
    await stand(TOWN, { far: 13, down: 4 }); await page.waitForTimeout(12000); await shot('town')
    const frame = () => page.evaluate(() => new Promise((done) => { const t = []; let was = performance.now(); const f = (now) => { t.push(now - was); was = now; if (t.length < 25) requestAnimationFrame(f); else done(Math.round(t.slice(5).sort((a, b) => a - b)[10])) }; requestAnimationFrame(f) }))
    // No graphics chip here, so only the two against each other mean anything: the same town, then the same cells as stone.
    console.log(s, 'town', JSON.stringify(await costs()), 'frame ms', await frame())
    await stand(TOWN.map(([x, y, z, v]) => [x, y, z, v ? 1 : 0]), { far: 13, down: 4 }); await page.waitForTimeout(9000)
    console.log(s, 'the same in stone', JSON.stringify(await costs()), 'frame ms', await frame())
  }
  await ctx.close()
}
await browser.close()
console.log('events sent to the stand-in relay:', sent)
