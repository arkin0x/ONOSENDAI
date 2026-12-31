/**
 * materials-blocks-perf.mjs: what a busy build of crafted materials costs to draw, to set one look against another
 * (placed materials read as blocks, 2026-12-31). It starts its own dev server, puts a ship's hangar of over 4,000
 * pieces and a town of ten gateways (src/lib/materials/craft/__tests__/builds.ts) in the world, and prints for each the
 * draw calls, triangles, corners, the time to draw one frame (the middle of 9, drawn by hand) and the same cells in
 * stone. No graphics chip here, so only two runs against each other mean anything. LOCAL, a throwaway key; every
 * socket is answered here and every other host blocked.
 *
 *   node scripts/materials-blocks-perf.mjs [tag] [out dir]      (run it through /data/bin/browser-slot)
 */
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const TAG = process.argv[2] ?? 'now', OUT = process.argv[3] ?? ''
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
  const sk = generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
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
    for (let i = 0; i < 12; i++) { const a = performance.now(); gl.setRenderTarget(null); gl.render(st.scene, st.camera); c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px); t.push(performance.now() - a) }
    return { craftMeshes: meshes, craftTriangles: triangles, craftCorners: corners, calls: gl.info.render.calls, frameTriangles: gl.info.render.triangles, frameMs: Math.round(t.slice(3).sort((a, b) => a - b)[4] * 10) / 10 }
  })
  for (const [name, at] of [['HANGAR', { far: 34, down: 8, side: 10, yaw: -0.3 }], ['TOWN', { far: 13, down: 4 }]]) {
    await stand(name, false, at); await page.waitForTimeout(20000)
    if (OUT) await page.screenshot({ path: join(OUT, `perf-${TAG}-${name.toLowerCase()}.png`) })
    const made = await costs()
    await stand(name, true, at); await page.waitForTimeout(12000)
    const stone = await costs()
    console.log(JSON.stringify({ tag: TAG, build: name, ...made, stoneFrameMs: stone.frameMs, stoneCalls: stone.calls }))
  }
  await ctx.close()
} finally { await browser.close(); await server.close() }
