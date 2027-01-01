/**
 * materials-blocks-perf.mjs: what a busy build of crafted materials costs to draw, to set one look against another
 * (placed materials read as blocks, 2026-12-31). It starts its own dev server, puts a ship's hangar of over 4,000
 * pieces and a town of ten gateways (src/lib/materials/craft/__tests__/builds.ts) in the world, and prints for each the
 * draw calls, triangles, corners, the time to draw one frame (the middle of 9, drawn by hand) and the same cells in
 * stone. No graphics chip here, so only two runs against each other mean anything, back to back: the frame times are the
 * fastest and the middle of 12 (with REPEAT=n, of n rounds of the build and its stone), and the server is shared;
 * withOverWithout is the middle of 10 frames drawn with the pieces over the same frame without them, by turns, which a
 * busy server disturbs least. LOCAL, one fixed throwaway key, so every run stands at the same
 * place under the same sky (a new key each run put the camera somewhere else); every socket is answered here and every
 * other host blocked. With a third argument it serves that checkout instead (the base to measure against; its own
 * builds.ts is used).
 *
 *   node scripts/materials-blocks-perf.mjs [tag] [out dir] [checkout]      (run it through /data/bin/browser-slot)
 */
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { getPublicKey, nip19 } from 'nostr-tools'
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = process.argv[4] ?? join(dirname(fileURLToPath(import.meta.url)), '..')
const TAG = process.argv[2] ?? 'now', OUT = process.argv[3] ?? '', ONLY = process.env.ONLY ?? ''
if (OUT) mkdirSync(OUT, { recursive: true })
const server = await createServer({ root: ROOT, logLevel: 'error', server: { port: 5393, strictPort: false, host: '127.0.0.1', hmr: false } })
await server.listen()
const BASE = `http://127.0.0.1:${server.httpServer.address().port}/`
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
  const sk = new Uint8Array(createHash('sha256').update('materials-blocks-perf fixed throwaway').digest()), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  await page.goto(BASE)
  await page.waitForFunction(() => !!window.__scene, null, { timeout: 180000 })
  await page.waitForTimeout(6000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped'); (await import('/src/store/useWalk.ts')).useWalk.setState({ gravity: false }) })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(5000)
  const stand = (name, stone, { far, down, side = 0, yaw = 0, pitch = -0.1 }) => page.evaluate(async ({ name, stone, far, down, side, yaw, pitch }) => {
    const t = await import('/src/store/useTerrain.ts'), b = await import('/src/lib/materials/craft/__tests__/builds.ts')
    const w = t.terrainSession.world, [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    for (const slot of w.slots) { const e = new Uint8Array(32768); w.setBlocks(slot.key, e.slice(), e); slot.surveyed = true; slot.generated = e.slice(); slot.own = e.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    for (let x = -34; x <= 34; x++) for (let z = -16; z <= 40; z++) w.setCs(hx + x, hy - down - 1, hz + z, 1)
    for (const [k, id] of b[name]) { const [x, y, z] = k.split(',').map(Number); w.setCs(hx + side - x, hy - down + y, hz + far - z, stone ? 1 : id) }
    t.terrainSession.version++
    const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.yaw = yaw; ti.pitch = pitch
  }, { name, stone, far, down, side, yaw, pitch })
  const costs = () => page.evaluate(() => {
    let triangles = 0, corners = 0, meshes = 0
    window.__scene.traverse((o) => { if (o.isMesh && o.userData?.craft) { let v = o; while (v && v.visible) v = v.parent; if (v) return; meshes++; triangles += o.geometry.index.count / 3; corners += o.geometry.attributes.position.count } })
    const st = window.__scene.__r3f.root.getState(), gl = st.gl, c = gl.getContext(), px = new Uint8Array(4), t = []
    for (let i = 0; i < 14; i++) { const a = performance.now(); gl.setRenderTarget(null); gl.render(st.scene, st.camera); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); t.push(performance.now() - a) }
    const f = t.slice(2).sort((a, b) => a - b), ms = (v) => Math.round(v * 10) / 10, calls = gl.info.render.calls, frameTriangles = gl.info.render.triangles
    // What the crafted pieces add, frame by frame: drawn with them and without them by turns, so a busy server slows both alike.
    const craft = []; window.__scene.traverse((o) => { if (o.isMesh && o.userData?.craft && o.visible) craft.push(o) })
    const one = () => { const a = performance.now(); gl.setRenderTarget(null); gl.render(st.scene, st.camera); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); return performance.now() - a }
    const pairs = []
    for (let i = 0; i < (craft.length ? 10 : 0); i++) { const w = one(); craft.forEach((o) => { o.visible = false }); const b = one(); craft.forEach((o) => { o.visible = true }); pairs.push(w / b) }
    pairs.sort((a, b) => a - b)
    // The same with only the solid pieces (no glass), to tell what the glass costs.
    const solid = []
    for (let i = 0; i < (craft.length ? 10 : 0); i++) { craft.forEach((o) => { o.visible = !o.userData.craft.glass }); const w = one(); craft.forEach((o) => { o.visible = false }); const b = one(); craft.forEach((o) => { o.visible = true }); solid.push(w / b) }
    solid.sort((a, b) => a - b)
    return { solidOverWithout: solid.length ? Math.round(solid[solid.length >> 1] * 1000) / 1000 : null, craftMeshes: meshes, craftTriangles: triangles, craftCorners: corners, calls, frameTriangles, frameMin: ms(f[0]), frameMs: ms(f[5]), withOverWithout: pairs.length ? Math.round(pairs[pairs.length >> 1] * 1000) / 1000 : null }
  })
  for (const [name, at] of [['HANGAR', { far: 34, down: 8, side: 10, yaw: -0.3 }], ['TOWN', { far: 13, down: 4 }]].filter(([n]) => !ONLY || n === ONLY)) {
    // REPEAT times each, the build then the same cells in stone, so a busy moment on the server is not taken for either.
    const made = [], stone = []
    for (let r = 0; r < Number(process.env.REPEAT ?? 1); r++) {
      await stand(name, false, at); await page.waitForTimeout(20000)
      if (OUT && !r) await page.screenshot({ path: join(OUT, `perf-${TAG}-${name.toLowerCase()}.png`) })
      made.push(await costs())
      await stand(name, true, at); await page.waitForTimeout(12000)
      stone.push(await costs())
    }
    const least = (a, k) => Math.min(...a.map((c) => c[k])), mid = (a, k) => a.map((c) => c[k]).sort((p, q) => p - q)[a.length >> 1]
    console.log(JSON.stringify({ tag: TAG, build: name, ...made[0], frameMin: least(made, 'frameMin'), frameMs: mid(made, 'frameMs'), withOverWithout: mid(made, 'withOverWithout'), solidOverWithout: mid(made, 'solidOverWithout'), stoneFrameMin: least(stone, 'frameMin'), stoneFrameMs: mid(stone, 'frameMs'), stoneCalls: stone[0].calls, runs: made.map((c, i) => [c.frameMin, stone[i].frameMin, c.withOverWithout]) }))
  }
  await ctx.close()
} finally { await browser.close(); await server.close() }
