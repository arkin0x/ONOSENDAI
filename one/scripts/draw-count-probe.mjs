/**
 * draw-count-probe.mjs: the draw calls of one frame, counted by what draws
 * them (2026-12-06). The owner, at block 101 with about 20 surveyed chunks
 * and no shards near: about 430 draws a frame, 2,300 objects, 650 meshes.
 *
 * LOCAL only: a throwaway identity in LOCAL mode, every non-localhost request
 * refused, every socket answered here (EOSE to a REQ, OK to an EVENT), so
 * nothing reaches a relay. It enters TERRAIN, surveys every chunk in reach
 * (the 3 by 3 by 3 round you, as many as will take), leaves TERRAIN for WALK,
 * and counts FRAMES frames: each draw (WebGLRenderer.renderBufferDirect) by
 * its object's kind, geometry, material and nearest named ancestor, and the
 * render target it drew into.
 *
 * Usage: start the dev server (npx vite --port 5297), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/draw-count-probe.mjs [http://localhost:5297/] [out.json]
 */
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5297/'
const OUT = process.argv[3] ?? null
const FRAMES = Number(process.env.FRAMES ?? 20)
const W = Number(process.env.W ?? 707)
const H = Number(process.env.H ?? 643)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: W, height: H } })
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
await page.waitForTimeout(800)

const entered = await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
console.log('terrain entered', entered)
await page.waitForTimeout(3500)
const surveyed = await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const s = t.terrainSession
  if (!s) return { error: 'no session' }
  const keys = s.world.slots.filter((sl) => sl.inSpace && !sl.own && t.slotInReach(s, sl.key)).map((sl) => sl.key)
  const said = []
  for (const key of keys) {
    await t.useTerrain.getState().survey(key)
    said.push(t.useTerrain.getState().message)
  }
  return { tried: keys.length, own: s.world.slots.filter((sl) => sl.own).length, said: [...new Set(said)] }
})
console.log('survey', JSON.stringify(surveyed))
await page.waitForTimeout(6000)

async function count(label) {
  return page.evaluate(async ({ frames, label }) => {
    const gl = window.__gl
    const scene = window.__scene
    if (!gl || !scene) return { error: 'no __gl or __scene (a dev build?)' }
    const named = (o) => { for (let p = o; p; p = p.parent) if (p.name) return p.name; return '' }
    const top = (o) => { let p = o; while (p.parent && p.parent !== scene) p = p.parent; return p === o ? '' : `${p.type}${p.name ? ':' + p.name : ''}#${scene.children.indexOf(p)}` }
    const byKind = new Map()
    const byTarget = new Map()
    let total = 0
    const real = gl.renderBufferDirect.bind(gl)
    gl.renderBufferDirect = function (camera, sc, geometry, material, object, group) {
      const key = `${object.type}|${geometry?.type ?? '?'}|${material?.type ?? '?'}${material?.name ? ':' + material.name : ''}|${named(object)}|${top(object)}`
      byKind.set(key, (byKind.get(key) ?? 0) + 1)
      const rt = gl.getRenderTarget()
      const t = rt ? `rt ${rt.width}x${rt.height}` : 'screen'
      byTarget.set(t, (byTarget.get(t) ?? 0) + 1)
      total++
      return real(camera, sc, geometry, material, object, group)
    }
    // Every context's draws too (the compass and any held canvas draw in contexts of their own), as the diag counts them.
    const perCanvas = new Map()
    const protos = [window.WebGL2RenderingContext?.prototype, window.WebGLRenderingContext?.prototype].filter(Boolean)
    const undo = []
    for (const P of protos) for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const orig = P[name]
      if (typeof orig !== 'function') continue
      P[name] = function (...a) { const c = this.canvas; const k = `${c?.width}x${c?.height}${c === gl.domElement ? ' (scene)' : ''}`; perCanvas.set(k, (perCanvas.get(k) ?? 0) + 1); return orig.apply(this, a) }
      undo.push(() => { P[name] = orig })
    }
    // A frame is one render of the scene itself (the bloom's passes render quads of their own).
    let sceneRenders = 0
    const realRender = gl.render.bind(gl)
    gl.render = function (sc, cam) { if (sc === scene) sceneRenders++; return realRender(sc, cam) }
    gl.info.autoReset = false
    gl.info.reset()
    const f0 = gl.info.render.frame
    await new Promise((resolve) => { let n = 0; const tick = () => { if (++n > frames) resolve(); else requestAnimationFrame(tick) }; requestAnimationFrame(tick) })
    const drawn = sceneRenders
    gl.render = realRender
    void f0
    const calls = gl.info.render.calls
    gl.info.autoReset = true
    gl.renderBufferDirect = real
    for (const u of undo) u()
    let objects = 0, meshes = 0, visible = 0
    scene.traverse((o) => { objects++; if (o.isMesh || o.isLine || o.isPoints || o.isSprite) meshes++ })
    scene.traverseVisible((o) => { if (o.isMesh || o.isLine || o.isPoints || o.isSprite) visible++ })
    const per = (n) => Math.round((n / Math.max(1, drawn)) * 10) / 10
    const kinds = [...byKind.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => [per(n), k])
    return { label, frames: drawn, rafFrames: frames, callsPerFrame: per(calls), renderBufferDirectPerFrame: per(total), objects, meshes, visible, targets: [...byTarget.entries()].map(([k, n]) => [k, per(n)]), glDrawsByCanvas: [...perCanvas.entries()].map(([k, n]) => [k, per(n)]), kinds }
  }, { frames: FRAMES, label })
}

const inTerrain = await count('TERRAIN')
await page.evaluate(async () => { const m = await import('/src/store/padMode.ts'); m.leaveTerrain(); await new Promise((r) => setTimeout(r, 500)); m.enterWalk() })
await page.waitForTimeout(3000)
const inWalk = await count('after leaving TERRAIN')
const out = { surveyed, inTerrain, inWalk, leaked }
for (const r of [inTerrain, inWalk]) {
  console.log(`\n== ${r.label}: ${r.frames} scene renders in ${r.rafFrames} animation frames; ${r.callsPerFrame} calls/frame (${r.renderBufferDirectPerFrame} object draws), ${r.objects} objects, ${r.meshes} meshes, ${r.visible} visible; targets ${JSON.stringify(r.targets)}; gl draws by canvas ${JSON.stringify(r.glDrawsByCanvas)}`)
  for (const [n, k] of (r.kinds ?? []).slice(0, 40)) console.log(String(n).padStart(6), k)
}
console.log('\nrefused non-local requests:', leaked)
if (OUT) writeFileSync(OUT, JSON.stringify(out, null, 1))
await browser.close()
