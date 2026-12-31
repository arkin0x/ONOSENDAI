/**
 * chunk-lod-probe.mjs: how many chunks are drawn at each detail level while you sit in a ship on surveyed land all round
 * (owner, 2026-12-30: chunks "get downgraded visually" the moment they leave the middle of the view), what a 180 degree
 * turn on the spot costs a frame, and pictures right after it. The harness is chunks-ahead-strip.mjs's: the page's clock
 * is this script's, the blocks worker's answers are held back as long as a phone would take, LOCAL only, a throwaway
 * identity, every other host refused, every socket answered here. Nothing is ever sent.
 *
 *   node scripts/chunk-lod-probe.mjs http://localhost:5400/ <out dir>    W=1440 H=900 TOUCH=0 FAR=default|24 TAG=after
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/'
const OUT = process.argv[3] ?? 'chunk-lod-probe'
const W = Number(process.env.W ?? 1440), H = Number(process.env.H ?? 900), TOUCH = process.env.TOUCH === '1'
const FAR = process.env.FAR ?? 'default', TAG = process.env.TAG ?? 'run'
const SLOW = Number(process.env.SLOW ?? 1)
const RATIO = Number(process.env.RATIO ?? 1)
const SPAN = Number(process.env.SPAN ?? 3)
mkdirSync(OUT, { recursive: true })
let bad = 0
const STEP = 50
const rest = (ms) => new Promise((r) => setTimeout(r, ms))
const sk = new Uint8Array(createHash('sha256').update('far-fade-strip sun').digest()), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)

async function open(browser, old = process.env.CHUNKS === 'old') {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: RATIO, isMobile: TOUCH, hasTouch: TOUCH })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
      else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1]?.id, true, '']))
    })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(180_000)
  page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
  // The machine's own clock, kept before the page's is held.
  await ctx.addInitScript(() => { const now = performance.now.bind(performance); window.__real = () => now() })
  await page.clock.install({ time: new Date('2026-12-22T00:00:00Z') })
  await page.addInitScript(([pk, ns]) => {
    // The machine's own time, which the clock above does not hold: how long the page's own work in a frame takes.
    const real = window.__real
    window.__timed = (list, f) => { const t = real(); try { return f() } finally { list.push(real() - t) } }
    // A frame is every callback asked for before it. Its own work is timed without what it spends inside the graphics
    // calls (this machine draws on the processor, and a call waits for that), which is told apart; so is what it sends
    // to the card. Between frames the drawing is let finish, so none waits for the one before.
    let asked = [], ids = 0
    const frame = () => {
      const fs = asked; asked = []
      const n = window.__n, gl0 = n.glMs, up0 = n.sent, t = real()
      for (const [, f] of fs) f(performance.now())
      n.frameMs.push(real() - t - (n.glMs - gl0)); n.glFrame.push(n.glMs - gl0); n.sentFrame.push(n.sent - up0)
      if (n.gl) { const p = new Uint8Array(4); n.read.call(n.gl, 0, 0, 1, 1, 6408, 5121, p) }
    }
    window.requestAnimationFrame = (f) => { if (!asked.length) setTimeout(frame, 50); asked.push([++ids, f]); return ids }
    window.cancelAnimationFrame = (id) => { asked = asked.map((q) => (q[0] === id ? [0, () => {}] : q)) }
    // As a phone of today says.
    Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 })
    Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 8, configurable: true })
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
    const n = (window.__n = { frames: 0, draws: 0, tris: 0, work: {}, workMs: 0, frameMs: [], landMs: [], glFrame: [], sentFrame: [], glMs: 0, sent: 0, gl: null, read: null })
    const P = WebGL2RenderingContext.prototype
    n.read = P.readPixels
    // What is sent to the card, and the time inside every graphics call.
    let inside = 0
    for (const name of Object.getOwnPropertyNames(P)) {
      const d = Object.getOwnPropertyDescriptor(P, name)
      if (typeof d.value !== 'function') continue
      const was = d.value, size = { bufferData: 1, bufferSubData: 2, texImage3D: 9, texSubImage3D: 10 }[name]
      P[name] = function (...a) {
        if (size !== undefined) { const v = a[size]; n.sent += typeof v === 'number' ? 0 : ((name === 'bufferSubData' && a[4]) ? a[4] * v.BYTES_PER_ELEMENT : (v?.byteLength ?? 0)); const big = typeof v === 'number' ? 0 : (v?.byteLength ?? 0); if (big > 1.5e6 && !(name === 'bufferSubData' && a[4] * v.BYTES_PER_ELEMENT < 1.5e6)) (n.big ??= []).push(`${name} ${(big / 1e6).toFixed(1)} MB of ${v.constructor.name} in frame ${n.frameMs.length}`) }
        if (this.canvas?.dataset?.scene !== undefined || this.canvas?.closest?.('[data-scene]')) n.gl = this
        if (inside) return was.apply(this, a)
        inside = 1; const t = real()
        try { return was.apply(this, a) } finally { inside = 0; n.glMs += real() - t }
      }
    }
    for (const [name, at] of [['drawElements', 1], ['drawElementsInstanced', 1], ['drawArrays', 2]]) {
      const was = P[name]
      P[name] = function (...a) { n.draws++; if (a[0] === 4) { const t = (a[at] / 3) * (name === 'drawElementsInstanced' ? a[4] : 1); if (Number.isFinite(t)) n.tris += t }; return was.apply(this, a) }
    }
  }, [pk, ns])
  await page.route(/\/src\/scene\/renderBudget\.ts/, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: `${await res.text()}\n;DprGovernor.prototype.frame = () => null;` }) })
  await page.route(/\/src\/lib\/terrain\/makeBlocksClient\.ts/, async (route) => {
    const res = await route.fetch(), was = await res.text()
    // A worker is as busy as the phone's would be: its job counts as done when its answer is let through.
    const idle = /hand\.jobs--;\s*letGo\(\);/, done = idle.test(was) ? '() => { hand.jobs--; letGo(); job.resolve(event.data) }' : '() => job.resolve(event.data)'
    const body = was.replace(idle, '').replace('job.resolve(event.data);', `__hold(w, event.data.type, ${done});`)
    if (body === was) { bad++; console.log('PROBLEM the worker is not held back') }
    await route.fulfill({ response: res, body: `${body}
      const __at = new Map();
      function __hold(w, type, done) {
        const c = ({ generate: 32, mesh: 23, light: 9.3, fine: 4 })[type] ?? 0, now = performance.now(), ms = c * ${SLOW};
        if (window.__n) { window.__n.work[type] = (window.__n.work[type] ?? 0) + 1; window.__n.workMs += ms }
        const at = Math.max(now, __at.get(w) ?? 0) + ms; __at.set(w, at); if (window.__n) window.__n.workers = __at.size; setTimeout(() => (window.__timed ? window.__timed(window.__n.landMs, done) : done()), at - now);
      }` })
  })
  await page.goto(`${URL}?ship=1${FAR === 'default' ? '' : `&far=${FAR}`}${old ? '&chunks=old' : ''}`)
  await page.waitForTimeout(Number(process.env.LOAD ?? 12000))
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
    const f = () => { window.__n.frames++; requestAnimationFrame(f) }; requestAnimationFrame(f)
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  await page.evaluate(async () => { (await import('/src/store/padMode.ts')).enterTerrainMode({ noFall: true }) })
  for (let i = 0; i < 60 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
  await page.evaluate(async () => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x: 0, y: 0, z: 1 }))
  return { ctx, page }
}

/** What each worker of the page holds, MB, by the browser's own count: its heap, and the buffers outside it. */
async function workerHeaps(ctx, page) {
  try {
    const cdp = await ctx.newCDPSession(page), found = [], waits = new Map()
    cdp.on('Target.attachedToTarget', (e) => { if (e.targetInfo.type === 'worker') found.push({ id: e.sessionId, url: e.targetInfo.url }) })
    cdp.on('Target.receivedMessageFromTarget', (e) => { const m = JSON.parse(e.message); waits.get(`${e.sessionId}:${m.id}`)?.(m.result) })
    await cdp.send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: false })
    await rest(500)
    const out = []
    for (const f of found.filter((f) => /blocks/.test(f.url))) {
      const ask = (id, method) => Promise.race([new Promise((r) => { waits.set(`${f.id}:${id}`, r); void cdp.send('Target.sendMessageToTarget', { sessionId: f.id, message: JSON.stringify({ id, method }) }) }), rest(4000)])
      await ask(1, 'HeapProfiler.collectGarbage')
      const h = await ask(2, 'Runtime.getHeapUsage')
      out.push(h ? `${((h.usedSize + (h.embedderHeapUsedSize ?? 0)) / 1e6).toFixed(1)} used of ${(h.totalSize / 1e6).toFixed(1)} + ${((h.backingStorageSize ?? 0) / 1e6).toFixed(1)} buffers` : 'no answer')
    }
    await cdp.detach()
    return `${out.length} blocks workers of ${found.length}: ${out.join(' | ')} MB`
  } catch (e) { return `not counted (${String(e.message).split('\n')[0]})` }
}

const spread = (l) => { const q = [...l].sort((x, y) => x - y), at = (p) => (q[Math.min(q.length - 1, Math.floor(p * q.length))] ?? 0).toFixed(1); return `middle ${at(0.5)}, 95 of 100 under ${at(0.95)}, longest ${(q.at(-1) ?? 0).toFixed(1)} ms of ${q.length}` }
async function run(page, ms) { for (let left = ms; left > 0; left -= STEP) { await page.clock.runFor(STEP); await rest(12) } }
const shipDo = (page, what, ...args) => page.evaluate(async ([what, args]) => { (await import('/src/store/useShip.ts'))[what](...args) }, [what, args])

/** Land all round: the floor below you and posts at your height, SPAN chunks each way. */
const land = (page) => page.evaluate(async (span) => {
  const t = await import('/src/store/useTerrain.ts'), { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane)
  const put = (dx, dy, dz) => { const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y + 32n * BigInt(dy), z: c.z + 32n * BigInt(dz), plane: cs.plane }); s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }) }
  for (let z = -span; z <= span; z++) for (let x = -span; x <= span; x++) { put(x, -1, z); if (Math.abs(x) + Math.abs(z) >= 2 && (x + z) % 3 === 0) put(x, 0, z) }
  s.version++
  void t.syncTerrain()
  return s.surveyedKeys.size
}, SPAN)

/** Every surveyed chunk sorted by what it is drawn as, and whether it is on the screen (its ball in the camera's view). */
const heapOf = async (ctx, page) => { try { const c = await ctx.newCDPSession(page); await c.send('HeapProfiler.collectGarbage'); const h = await c.send('Runtime.getHeapUsage'); await c.detach(); return Math.round(h.usedSize / 1e6) } catch { return null } }
const census = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts'), { parseChunkKey } = await import('/src/lib/terrain/coords.ts'), f = await import('/src/terrain/farTerrain.ts'), ah = await import('/src/terrain/ahead.ts')
  const s = t.terrainSession, o = s.world.origin, cam = window.__camera, scene = window.__scene
  const R = ah.ahead.on ? ah.fullRank() : null
  cam.updateMatrixWorld()
  const inv = cam.matrixWorldInverse, ty = Math.tan((cam.fov * Math.PI) / 360) / (cam.zoom || 1), tx = ty * cam.aspect
  const meshes = new Map()
  let bytes = 0, made = 0
  scene.traverse((m) => { const k = /^terrain-chunk-(.+?)(-clear)?$/.exec(m.name); if (m.isMesh && k && !/wall|outlines/.test(m.name)) { if (!k[2]) { meshes.set(k[1], m); made++ } const g = m.geometry; bytes += (g.index?.array.byteLength ?? 0) + (g.getAttribute('position')?.data?.array.byteLength ?? 0) } })
  // A chunk's middle in the world, from any chunk mesh's own matrix (the same frame for all, shifted by 32 blocks a chunk).
  const ref = [...meshes].find(([, m]) => m.matrixWorld)
  if (!ref) return null
  const offOf = (key) => { const b = parseChunkKey(key); return [Number(b.x - o.x) / 32, Number(b.y - o.y) / 32, Number(b.z - o.z) / 32] }
  const refOff = offOf(ref[0]), refM = ref[1]
  const v = refM.position.clone(), v2 = refM.position.clone()
  const radius = (() => { v.set(0, 0, 0).applyMatrix4(refM.matrixWorld); v2.set(32, 32, 32).applyMatrix4(refM.matrixWorld); return v.distanceTo(v2) / 2 })()
  const youOff = (() => { const at = t.headNow(); return [Number(at.x - o.x) / 32, Number(at.y - o.y) / 32, Number(at.z - o.z) / 32] })()
  const onScreen = (off) => {
    v.set(32 * (off[0] - refOff[0]) + 16, 32 * (off[1] - refOff[1]) + 16, 32 * (off[2] - refOff[2]) + 16).applyMatrix4(refM.matrixWorld).applyMatrix4(inv)
    const z = -v.z
    if (z < -radius) return false
    return Math.abs(v.x) - z * tx <= radius * Math.hypot(1, tx) && Math.abs(v.y) - z * ty <= radius * Math.hypot(1, ty)
  }
  const c = { surveyed: 0, onScreen: 0, fullAll: 0, fullOn: 0, notFullOn: 0, notFullOnNear: [0, 0, 0, 0], nearOn: [0, 0, 0, 0], R, inR: 0, notFullInR: 0 }
  const bands = [4, 6, 8, 10]
  for (const key of s.surveyedKeys) {
    const off = offOf(key), d = Math.hypot(off[0] + 0.5 - youOff[0], off[1] + 0.5 - youOff[1], off[2] + 0.5 - youOff[2])
    const m = meshes.get(key), mat = m && (Array.isArray(m.material) ? m.material[0] : m.material)
    const full = !!m && m.visible && (mat?.uniforms?.appear?.value ?? 1) >= 0.5
    const on = onScreen(off)
    c.surveyed++; if (on) c.onScreen++
    if (full) c.fullAll++
    if (on && full) c.fullOn++
    if (on && !full) c.notFullOn++
    // Inside the radius drawn in full (by ahead.ts's own measure, from where you will be).
    if (on && R !== null && ah.chunkDist(off) <= R) { c.inR++; if (!full) c.notFullInR++ }
    bands.forEach((b, i) => { if (on && d <= b) { c.nearOn[i]++; if (!full) c.notFullOnNear[i]++ } })
  }
  const held = [...s.world.chunks.values()].filter((x) => x.blocks).length
  return { ...c, bands, made, held, meshMB: Math.round(bytes / 1e5) / 10, fine: f.farStats.fine, copies: f.farStats.chunks, copyQuads: f.farStats.quads, geometries: window.__gl?.info?.memory?.geometries ?? null, n: { frames: window.__n.frames, tris: window.__n.tris, draws: window.__n.draws, frameMs: window.__n.frameMs.length, workMs: window.__n.workMs, work: { ...window.__n.work } } }
})
const face = (page, d) => page.evaluate(async (d) => (await import('/src/lib/walkLook.ts')).faceWalkToward(d), d)
const say = (c) => c ? `radius ${c.R === null ? '-' : c.R.toFixed(2)}: on screen inside it ${c.inR}, coarser ${c.notFullInR} | full ${c.fullAll} of ${c.surveyed} surveyed (${c.made} made, ${c.held} held); on screen ${c.onScreen}: full ${c.fullOn}, coarser ${c.notFullOn} | on screen and coarser within ${c.bands.map((b, i) => `${b}: ${c.notFullOnNear[i]}/${c.nearOn[i]}`).join(', ')} chunks | finer copies ${c.fine}, copies ${c.copies} | meshes ${c.meshMB} MB, geometries ${c.geometries}` : 'no census'

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] })
const name = `${TAG}-${W}x${H}-far${FAR}`
try {
  const t00 = Date.now()
  const { ctx, page } = await open(browser, false)
  await page.addStyleTag({ content: 'body * { visibility: hidden !important } canvas[data-scene] { visibility: visible !important }' })
  const got = await page.evaluate(async () => {
    const i = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hotbar.indexOf(1100)
    ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i); await new Promise((r) => setTimeout(r, 3000)); return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
  })
  if (!got) { bad++; console.log('PROBLEM not seated') }
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
  const surveyed = await land(page)
  await face(page, { x: 0, y: -0.15, z: 1 })
  // Until nothing more is made for 3 s of the page's time, or 90 s.
  let was = null
  // Settled drawing small (this machine draws in software), then the real size again for what is counted and shown.
  const small = async (on) => { await page.setViewportSize(on ? { width: Math.round(W / 4), height: Math.round(H / 4) } : { width: W, height: H }); if (!on) await run(page, STEP * 2) }
  const quiet = async (ms) => { await small(true); await run(page, ms); await small(false) }
  await small(true)
  const tl = Date.now()
  let same = 0
  for (let i = 0; i < 400 && Date.now() - tl < Number(process.env.SETTLE_S ?? 140) * 1000; i++) {
    await run(page, 500)
    const n = await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).terrainSession; let m = 0; window.__scene?.traverse((o) => { if (o.isMesh && /^terrain-chunk-/.test(o.name)) m++ }); return JSON.stringify([m, [...t.world.chunks.values()].filter((x) => x.blocks).length, window.__n.work.mesh ?? 0]) })
    if (i % 10 === 0) console.log(`  settling ${i}: ${n} (${Math.round((Date.now() - tl) / 1000)} s)`)
    same = n === was ? same + 1 : 0
    if (i > 6 && same >= 3) break
    was = n
  }
  console.log(`  settled in ${Math.round((Date.now() - tl) / 1000)} s: ${was}`)
  await small(false)
  const c0 = await census(page)
  console.log(`${name}: ${surveyed} surveyed, at rest looking north: ${say(c0)}`)
  writeFileSync(`${OUT}/${name}-0-before-turn.png`, await page.screenshot())
  // A 180 degree turn on the spot over 300 ms (6 frames), then pictures 1 frame, 0.5 s, 1 s and 3 s after.
  const a = await census(page)
  for (let i = 1; i <= 6; i++) { const r = (i / 6) * Math.PI; await face(page, { x: Math.sin(r), y: -0.15, z: Math.cos(r) }); await run(page, STEP) }
  await run(page, STEP)
  const c1 = await census(page)
  writeFileSync(`${OUT}/${name}-1-turned-1-frame.png`, await page.screenshot())
  console.log(`${name}: one frame after a 180 turn: ${say(c1)}`)
  await quiet(400)
  const c2 = await census(page)
  writeFileSync(`${OUT}/${name}-2-turned-0.5s.png`, await page.screenshot())
  console.log(`${name}: 0.5 s after: ${say(c2)}`)
  // Turning on the spot: a full turn round in 0.6 s of the page's time, the frames timed.
  const b0 = await page.evaluate(() => ({ f: window.__n.frameMs.length, tris: window.__n.tris, frames: window.__n.frames, draws: window.__n.draws }))
  for (let i = 0; i < 12; i++) { const r = (i / 12) * 2 * Math.PI; await face(page, { x: Math.sin(r), y: -0.15, z: Math.cos(r) }); await run(page, STEP) }
  const turn = await page.evaluate((f) => ({ ms: window.__n.frameMs.slice(f), gl: window.__n.glFrame.slice(f), tris: window.__n.tris, frames: window.__n.frames, draws: window.__n.draws }), b0.f)
  const fr = Math.max(1, turn.frames - b0.frames)
  console.log(`${name}: turning on the spot, the page's own work a frame: ${spread(turn.ms)} | inside graphics calls (software drawing): ${spread(turn.gl)} | ${Math.round((turn.tris - b0.tris) / fr)} triangles and ${((turn.draws - b0.draws) / fr).toFixed(1)} draws a frame`)
  const c4 = await census(page)
  console.log(`${name}: after turning round: ${say(c4)} | made while turning ${JSON.stringify(Object.fromEntries(Object.entries(c4.n.work).map(([k, v]) => [k, v - (a.n.work[k] ?? 0)])))}`)
  console.log(`${name}: memory: page heap ${await heapOf(ctx, page)} MB, ${c4.meshMB} MB of meshes; ${await workerHeaps(ctx, page)}`)
  await quiet(2400)
  const c3 = await census(page)
  writeFileSync(`${OUT}/${name}-4-after-turning-round.png`, await page.screenshot())
  console.log(`${name}: at rest 2.4 s after turning round: ${say(c3)}`)
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify({ c0, c1, c2, c3, c4, turnMs: turn.ms, turnGl: turn.gl }))
  console.log(`(${Math.round((Date.now() - t00) / 1000)} s of this machine)`)
  await ctx.close()
} finally { await browser.close() }
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
