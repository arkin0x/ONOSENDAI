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
for (const dx of [64, 96, 128, 160, 224]) {
  await moveTo(dx)
  await view(`away-${dx}`, [40, 22, 75])
}
results.leaked = leaked
writeFileSync(`${OUT}/${LABEL}-results.json`, JSON.stringify(results, null, 1))
console.log('refused non-local requests:', leaked)
await ctx.close()
await browser.close()
