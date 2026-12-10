/**
 * chunk-distance-probe.mjs: how far your field's chunks are drawn, what it
 * costs, and how the far placeholder cubes look (owner, 2026-12-09: "id like
 * to make chunks visible at a greater distance. they disappear too soon. and
 * when they disappear id like something to remain to indicate they are
 * there, maybe just a dark gray cube that fades in?").
 *
 * LOCAL only: a throwaway identity in LOCAL mode, every non-localhost request
 * refused, every socket answered here (EOSE to a REQ, OK to an EVENT), so
 * nothing reaches a relay. It lands at block 101's port and surveys a field of
 * chunks under you there (generated ground, the app's own generator):
 *
 * - FIXTURE=town (default): 26 chunks scattered within 4 chunks of you,
 *   about the owner's block 101 (about 20 surveyed chunks, diag 2026-12-06).
 * - FIXTURE=dense: every chunk of a 9 by 9 under you (81), the worst case.
 *
 * Then it counts, for each camera, the draw calls of one scene render, its
 * triangles, and how long a render takes to finish (gl.finish, median of
 * RENDERS renders: software GL here, so a relative measure only), and shoots
 * the picture. Run it once on the code before a change and once after.
 *
 * Usage: start the dev server (npx vite --port 53xx), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   PHONE=1 node scripts/chunk-distance-probe.mjs http://localhost:53xx/ <out dir> <label>
 * PHONE=1 is 390 by 844 with touch (a touch screen draws at a ratio of 1.5 at
 * most, renderBudget.ts); without it, 1440 by 900 with a mouse.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5300/'
const OUT = process.argv[3] ?? 'chunk-distance'
const LABEL = process.argv[4] ?? 'shot'
const PHONE = process.env.PHONE === '1'
const FIXTURE = process.env.FIXTURE ?? 'town'
const RENDERS = Number(process.env.RENDERS ?? 9)
const SHOTS = process.env.SHOTS !== '0'
/** Another ring than the device's (terrain/fieldRing.ts), to compare: RING=3. */
const RING = process.env.RING ? Number(process.env.RING) : null
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext(PHONE
  ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
  : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
let leaked = 0
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => { leaked++; return r.abort() })
await ctx.routeWebSocket(/.*/, (ws) => {
  ws.onMessage((raw) => {
    let m
    try { m = JSON.parse(String(raw)) } catch { return }
    if (!Array.isArray(m)) return
    if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
    else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, true, '']))
  })
})
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
page.on('console', (m) => { if (m.type() === 'error' && /shader|program|GLSL|WebGL/i.test(m.text())) console.log(`console: ${m.text().slice(0, 400)}`) })
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
})
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})

if (RING !== null) await page.evaluate(async (r) => (await import('/src/terrain/fieldRing.ts')).setFieldRing(r), RING)

// Block 101's port, two gibsons above the top of the chunk layer the field is laid in.
const landed = await page.evaluate(async () => {
  const { coordPlace } = await import('/src/lib/coordRoute.ts')
  const { BLOCK_101_ROOT } = await import('/src/demo/script.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
  const { position, plane } = coordPlace(BLOCK_101_ROOT)
  const p = { x: position.x, y: (position.y & ~31n) + 2n, z: position.z }
  cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: 0, plane, anchorPlane: plane, headPlane: plane })
  return { x: String(p.x), y: String(p.y), z: String(p.z), plane }
})
landed.mode = await page.evaluate(async () => (await import('/src/store/padMode.ts')).currentPadMode())
await page.waitForTimeout(2000)
// The field can take a while on a loaded machine: up to 30 s more.
for (let i = 0; i < 30 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)

const laid = await page.evaluate(async (fixture) => {
  const t = await import('/src/store/useTerrain.ts')
  const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession
  if (!s) return { error: 'no field' }
  const at = t.headNow()
  const c = chunkOf(at.x, at.y, at.z, cs.plane)
  const keys = []
  for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) {
    // The town: a fixed scatter, about a third of the 9 by 9, the middle 3 by 3 always.
    const h = ((dx + 7) * 73 + (dz + 11) * 151) % 97
    if (fixture !== 'dense' && !(Math.abs(dx) <= 1 && Math.abs(dz) <= 1) && h % 3 !== 0) continue
    keys.push(chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n, z: c.z + 32n * BigInt(dz), plane: cs.plane }))
  }
  for (const k of keys) s.surveyedKeys.add(k)
  s.version++
  await t.syncTerrain()
  return { chunks: keys.length, ring: (await import('/src/terrain/fieldRing.ts')).fieldRing() }
}, FIXTURE)
console.log(`${LABEL}: landed ${JSON.stringify(landed)}, laid ${JSON.stringify(laid)}`)

/** Wait for the field to settle: nothing building, and the chunk meshes the same for 3 s. */
async function settle(maxMs = 90_000) {
  const t0 = Date.now()
  let last = -1, same = 0
  while (Date.now() - t0 < maxMs) {
    const n = await page.evaluate(async () => {
      const t = await import('/src/store/useTerrain.ts')
      let meshes = 0
      window.__scene?.traverse((o) => { if (o.name?.startsWith('terrain-chunk-') && o.name !== 'terrain-chunk-wall') meshes++ })
      return (t.terrainSession?.building.size ?? 0) > 0 ? -2 : meshes
    })
    if (n >= 0 && n === last) { if (++same >= 3) return n } else same = 0
    last = n
    await page.waitForTimeout(1000)
  }
  return last
}
console.log(`${LABEL}: settled with ${await settle()} chunk meshes`)

/** The draws, triangles and render time of the scene as it stands, with the camera held where `aim` put it. */
async function measure(at = null) {
  return page.evaluate(async ([renders, at]) => {
    const gl = window.__gl, scene = window.__scene, cam = window.__camera
    if (!gl || !scene || !cam) return { error: 'no __gl, __scene or __camera (a dev build?)' }
    const place = () => {
      if (!at) return
      const r = window.__rig?.()
      if (!r) return
      const [d, up, turn] = at
      const [tx, ty, tz] = r.target
      const a = (up * Math.PI) / 180, b = (turn * Math.PI) / 180
      cam.position.set(tx + Math.sin(b) * Math.cos(a) * d, ty + Math.sin(a) * d, tz + Math.cos(b) * Math.cos(a) * d)
      cam.lookAt(tx, ty, tz)
      cam.updateMatrixWorld()
      // The far boxes fade near the camera (scene/ChunkFarCubes.tsx uCam, set in its frame from the app's camera): told
      // of this one too, as their own frame would.
      scene.traverse((o) => {
        if (o.name !== 'terrain-far-cubes' || !o.isInstancedMesh) return
        o.updateMatrixWorld()
        o.material.uniforms.uCam?.value.copy(cam.position).applyMatrix4(o.matrixWorld.clone().invert())
      })
    }
    // Two real frames first, so the field's own frame work (what is shown, the cubes) has run for this camera.
    for (let i = 0; i < 2; i++) { place(); await new Promise((r) => requestAnimationFrame(() => r())) }
    place()
    const ctx = gl.getContext()
    const px = new Uint8Array(4)
    gl.setRenderTarget(null)
    const times = []
    let calls = 0, triangles = 0
    const auto = gl.info.autoReset
    gl.info.autoReset = false
    const pos = cam.position.clone(), quat = cam.quaternion.clone()
    for (let i = 0; i < renders; i++) {
      cam.position.copy(pos); cam.quaternion.copy(quat); cam.updateMatrixWorld()
      gl.info.reset()
      const t0 = performance.now()
      gl.render(scene, cam)
      // A pixel read back waits for the GPU (finish alone may not, in Chromium's command buffer).
      ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
      times.push(performance.now() - t0)
      calls = gl.info.render.calls; triangles = gl.info.render.triangles
    }
    gl.info.autoReset = auto
    times.sort((a, b) => a - b)
    let chunkMeshes = 0, chunkDrawn = 0, cubes = 0
    scene.traverse((o) => {
      if (o.name?.startsWith('terrain-chunk-') && o.name !== 'terrain-chunk-wall') { chunkMeshes++; if (o.visible) chunkDrawn++ }
      if (o.name === 'terrain-far-cubes' && o.visible) cubes = o.count
    })
    const canvas = gl.domElement
    return { calls, triangles, renderMs: Math.round(times[Math.floor(times.length / 2)] * 10) / 10, chunkMeshes, chunkDrawn, cubes, canvas: `${canvas.width}x${canvas.height}` }
  }, [RENDERS, at])
}

const results = { label: LABEL, phone: PHONE, fixture: FIXTURE, landed, laid, views: {} }

/** Only the scene on screen: every other element hidden (visibility, so nothing moves). */
async function hideHud() {
  await page.evaluate(() => {
    if (document.getElementById('probe-hide')) return
    window.__gl?.domElement.classList.add('probe-scene')
    const st = document.createElement('style')
    st.id = 'probe-hide'
    st.textContent = '* { visibility: hidden !important } canvas.probe-scene { visibility: visible !important }'
    document.head.appendChild(st)
  })
}

/** Measure the scene as it stands (the camera where `at` puts it, or where the app has it) and shoot it. */
async function view(name, at = null) {
  await hideHud()
  await page.waitForTimeout(1200)
  const m = await measure(at)
  results.views[name] = m
  if (SHOTS) await page.screenshot({ path: `${OUT}/${LABEL}-${name}.png` })
  console.log(`${LABEL} ${name}: ${JSON.stringify(m)}`)
}

/** Move you `dx` gibsons along x from where you landed, and wait for the field to follow. */
async function moveTo(dx) {
  await page.evaluate(async ([landed, dx]) => {
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const p = { x: BigInt(landed.x) + BigInt(dx), y: BigInt(landed.y), z: BigInt(landed.z) }
    cs.setState({ position: p, cursor: { ...p }, anchor: { ...p } })
  }, [landed, dx])
  await page.waitForTimeout(2500)
  await settle(30_000)
}

// MAIN: TERRAIN's first-person eye, as the app leaves it.
await view('main')
// VIEW: the third-person camera at your avatar (the VIEW button).
await page.evaluate(async () => { const v = await import('/src/store/viewToggle.ts'); setTimeout(() => v.pressView(), 0) })
await page.waitForTimeout(3000)
results.viewMode = await page.evaluate(async () => (await import('/src/store/padMode.ts')).currentPadMode())
await settle(30_000)
// The usual orbit, then pulled back, then far back and high (the whole town), each looking at you.
await view('view-usual', [26, 25, 0])
await view('view-back', [90, 30, 35])
await view('view-far', [220, 35, 35])
// Walking away along x: the chunks you leave behind, looked back at from behind and above you.
const ONLY = process.env.ONLY ? Number(process.env.ONLY) : null
for (const dx of ONLY !== null ? [ONLY] : [64, 96, 128, 160, 224]) {
  await moveTo(dx)
  await view(`away-${dx}`, [40, 22, 75])
}
// A stand-in shard in a far chunk, behind its box: drawn as an opaque shard face is (scene/shardFaces.ts: three's
// transparent list at opacity 1, renderOrder 0), a tall pillar standing up out of the box, with a region-outline-style
// line box round it (renderOrder 9, no depth written). Nothing behind a box may vanish: it is darkened, and shows.
// A stand-in, not a signed shard: the probe sends no events. Shot with the boxes, then with them hidden, to compare.
if (process.env.SHARD !== '0') {
  const at = [40, 22, 75]
  await measure(at)
  const placed = await page.evaluate(async () => {
    // The app's own copy of three (the same module URL the page loaded).
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/deps\/three\.js/.test(n))
    const THREE = url ? await import(url).catch(() => null) : null
    const scene = window.__scene, cam = window.__camera
    let cubes = null
    scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh && o.visible && o.count) cubes = o })
    if (!cubes || !THREE) return { error: cubes ? 'no three' : 'no boxes' }
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3()
    let best = null
    for (let i = 0; i < cubes.count; i++) {
      cubes.getMatrixAt(i, m)
      m.decompose(p, q, sc)
      const w = p.clone().applyMatrix4(cubes.matrixWorld)
      const ndc = w.clone().project(cam)
      const d = w.distanceTo(cam.position)
      if (Math.abs(ndc.x) > 0.75 || Math.abs(ndc.y) > 0.75 || ndc.z > 1 || sc.y < 20 || d < 60 || d > 200) continue
      // The box that shows most: the furthest from you (Chebyshev, as the boxes fade in), so the pillar is well behind a solid face.
      const you = cubes.material.uniforms.uYou.value
      const score = -Math.max(Math.abs(p.x - you.x), Math.abs(p.y - you.y), Math.abs(p.z - you.z))
      if (!best || score < best.score) best = { i, score, p: p.clone(), s: sc.clone(), d }
    }
    if (!best) return { error: 'no box in view' }
    const g = new THREE.Group()
    g.name = 'probe-standin'
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(6, best.s.y + 24, 6), new THREE.MeshBasicMaterial({ color: 0xff3fb4, transparent: true, opacity: 1 }))
    pillar.position.set(best.p.x, best.p.y + 12, best.p.z)
    pillar.renderOrder = 0
    const lines = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(14, 14, 14)), new THREE.LineBasicMaterial({ color: 0x9a7bff, transparent: true, depthWrite: false }))
    lines.position.set(best.p.x, best.p.y - best.s.y / 2 + 9, best.p.z)
    lines.renderOrder = 9
    g.add(pillar, lines)
    cubes.add(g)
    window.__probeStandin = g
    return { box: best.i, distance: Math.round(best.d), boxHeight: best.s.y }
  })
  console.log(`${LABEL} shard stand-in: ${JSON.stringify(placed)}`)
  if (!placed.error) {
    await page.waitForTimeout(600)
    await measure(at)
    if (SHOTS) await page.screenshot({ path: `${OUT}/${LABEL}-shard-behind-box.png` })
    await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh) o.material.visible = false }) })
    await measure(at)
    if (SHOTS) await page.screenshot({ path: `${OUT}/${LABEL}-shard-behind-box-boxes-hidden.png` })
    await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh) o.material.visible = true }); window.__probeStandin?.removeFromParent() })
  }
}
// Stand-ins IN FRONT of a box wall: a points-mode shard (its vertex dots, DOTS_ORDER 1.75, no depth written), a glowing
// shard's halo (additive, OVERLAY_ORDER 2, no depth written) and a tour or item box (MARK_ORDER 9, no depth written),
// set between the camera and a box. The boxes draw before all of them (CUBE_ORDER 0.5), so with the boxes shown or
// hidden they must look the same: each stand-in's own pixels are compared across the two shots.
if (process.env.SHARD !== '0') {
  const at = [40, 22, 75]
  await measure(at)
  // The box to stand in front of: one seen bare (no block before it), found by shooting the view with the boxes shown
  // and hidden and taking, of the boxes whose middle is on screen, the one whose middle changes most.
  const candidates = await page.evaluate(() => {
    const scene = window.__scene, cam = window.__camera
    let cubes = null
    scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh && o.visible && o.count) cubes = o })
    if (!cubes) return []
    const m = cubes.matrixWorld.clone(), im = cubes.instanceMatrix.array, W = window.innerWidth, H = window.innerHeight, out = []
    for (let i = 0; i < cubes.count; i++) {
      const w = { x: im[i * 16 + 12], y: im[i * 16 + 13], z: im[i * 16 + 14] }
      const v = new cam.position.constructor(w.x, w.y, w.z).applyMatrix4(m)
      const d = v.distanceTo(cam.position), n = v.clone().project(cam)
      if (Math.abs(n.x) > 0.8 || Math.abs(n.y) > 0.8 || n.z > 1 || d < 60 || d > 200) continue
      out.push({ i, X: Math.round((n.x + 1) / 2 * W), Y: Math.round((1 - n.y) / 2 * H) })
    }
    return out
  })
  const bareOn = await page.screenshot()
  await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh) o.material.visible = false }) })
  await measure(at)
  const bareOff = await page.screenshot()
  await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh) o.material.visible = true }) })
  await measure(at)
  const chosen = await page.evaluate(async ([a, b, list]) => {
    const load = async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x }
    const A = await load(a), B = await load(b)
    let best = null
    for (const c of list) {
      const pa = A.getImageData(c.X, c.Y, 1, 1).data, pb = B.getImageData(c.X, c.Y, 1, 1).data
      const diff = Math.abs(pa[0] - pb[0]) + Math.abs(pa[1] - pb[1]) + Math.abs(pa[2] - pb[2])
      if (!best || diff > best.diff) best = { ...c, diff }
    }
    return best
  }, [bareOn.toString('base64'), bareOff.toString('base64'), candidates])
  console.log(`${LABEL} in-front box: ${JSON.stringify(chosen)}`)
  const placed = await page.evaluate(async (chosenI) => {
    const url = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/deps\/three\.js/.test(n))
    const THREE = url ? await import(url).catch(() => null) : null
    const scene = window.__scene, cam = window.__camera
    let cubes = null
    scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh && o.visible && o.count) cubes = o })
    if (!cubes || !THREE) return { error: cubes ? 'no three' : 'no boxes' }
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3()
    if (chosenI == null) return { error: 'no box in view' }
    cubes.getMatrixAt(chosenI, m)
    m.decompose(p, q, sc)
    const bw = p.clone().applyMatrix4(cubes.matrixWorld)
    const best = { i: chosenI, w: bw, d: bw.distanceTo(cam.position) }
    // A third of the way from the camera to the box: well in front of it, and of the band.
    const front = cam.position.clone().lerp(best.w, 0.33)
    const local = cubes.worldToLocal(front.clone())
    const scale = cubes.matrixWorld.getMaxScaleOnAxis()
    const u = 2.5 / scale
    const g = new THREE.Group()
    g.name = 'probe-standin-front'
    g.position.copy(local)
    // The points-mode shard: a 4x4x4 lattice of dots, left of the middle.
    const dots = []
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) for (let z = 0; z < 4; z++) dots.push(-3 * u + x * u * 0.6, y * u * 0.6 - u, z * u * 0.6)
    const pg = new THREE.BufferGeometry()
    pg.setAttribute('position', new THREE.Float32BufferAttribute(dots, 3))
    const points = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0x5fe8ff, size: 7, sizeAttenuation: false, transparent: true, depthWrite: false }))
    points.renderOrder = 1.75
    // The glowing shard's halo: additive, right of the middle.
    const glow = new THREE.Mesh(new THREE.SphereGeometry(u * 0.9, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffb030, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
    glow.position.set(2.5 * u, 0, 0)
    glow.renderOrder = 2
    // The tour's green box, below the middle.
    const mark = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(u * 1.6, u * 1.6, u * 1.6)), new THREE.LineBasicMaterial({ color: 0x39ff6a, transparent: true, depthWrite: false }))
    mark.position.set(0, -2.2 * u, 0)
    mark.renderOrder = 9
    g.add(points, glow, mark)
    cubes.add(g)
    g.updateMatrixWorld(true)
    window.__probeStandinFront = g
    // Screen pixels to compare: every dot, the halo's middle, each corner of the mark.
    const W = window.innerWidth, H = window.innerHeight
    const px = (v) => { const n = v.clone().project(cam); return [Math.round((n.x + 1) / 2 * W), Math.round((1 - n.y) / 2 * H)] }
    const samples = []
    for (let k = 0; k < dots.length; k += 3) samples.push(['dot', ...px(new THREE.Vector3(dots[k], dots[k + 1], dots[k + 2]).applyMatrix4(g.matrixWorld))])
    samples.push(['glow', ...px(new THREE.Vector3().applyMatrix4(glow.matrixWorld))])
    const e = mark.geometry.attributes.position
    for (let k = 0; k < e.count; k++) samples.push(['mark', ...px(new THREE.Vector3().fromBufferAttribute(e, k).applyMatrix4(mark.matrixWorld))])
    // And the box itself, beside the stand-ins, which must differ (the boxes are there).
    const beside = px(best.w.clone().add(new THREE.Vector3(0, 0, 0)))
    return { box: best.i, distance: Math.round(best.d), samples, beside }
  }, chosen ? chosen.i : null)
  console.log(`${LABEL} in-front stand-in: ${JSON.stringify({ ...placed, samples: placed.samples?.length })}`)
  if (!placed.error) {
    await page.waitForTimeout(600)
    await measure(at)
    const on = await page.screenshot({ path: SHOTS ? `${OUT}/${LABEL}-shard-in-front-of-box.png` : undefined })
    await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh) o.material.visible = false }) })
    await measure(at)
    const off = await page.screenshot({ path: SHOTS ? `${OUT}/${LABEL}-shard-in-front-of-box-boxes-hidden.png` : undefined })
    await page.evaluate(() => { window.__scene.traverse((o) => { if (o.name === 'terrain-far-cubes' && o.isInstancedMesh) o.material.visible = true }); window.__probeStandinFront?.removeFromParent() })
    const cmp = await page.evaluate(async ([a, b, samples, beside]) => {
      const load = async (b64) => { const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); return x }
      const A = await load(a), B = await load(b)
      const at = (x, X, Y) => Array.from(x.getImageData(X, Y, 1, 1).data.slice(0, 3))
      const worst = {}
      for (const [kind, X, Y] of samples) {
        const pa = at(A, X, Y), pb = at(B, X, Y)
        const d = Math.max(...pa.map((v, k) => Math.abs(v - pb[k])))
        if (!worst[kind] || d > worst[kind].d) worst[kind] = { d, X, Y, on: pa, hidden: pb }
      }
      return { worst, box: { on: at(A, beside[0], beside[1]), hidden: at(B, beside[0], beside[1]) } }
    }, [on.toString('base64'), off.toString('base64'), placed.samples, placed.beside])
    results.inFront = cmp
    console.log(`${LABEL} in-front compare (max channel difference per stand-in, boxes on vs hidden): ${JSON.stringify(cmp)}`)
  }
}
results.leaked = leaked
writeFileSync(`${OUT}/${LABEL}-results.json`, JSON.stringify(results, null, 1))
console.log('refused non-local requests:', leaked)
await ctx.close()
await browser.close()
