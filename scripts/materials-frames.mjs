/**
 * materials-frames.mjs: the first WALK among many crafted chunks, on a phone's screen with the processor slowed. The same
 * plain in the same ground three times, each in a page of its own: today's terrain; a gate of all seven materials in
 * every chunk (GATES in each); the same cells in plain rock. For each, the seconds while it all comes in and then 12
 * seconds walking: display frames, the page's own work in a frame, its long tasks, and what memory is held.
 * There is no graphics chip here: with DRAW=1 the frames are the software renderer's and only compare with each other.
 * With DRAW=0 (the default) nothing is rasterised, so a frame is the page's own work, all of it, which is what a slow
 * processor has to do. PROFILE=1 names what took the time. LOCAL, a throwaway key, no network.
 *
 *   node scripts/materials-frames.mjs http://localhost:5341 <out dir>     CPU=4 GATES=1 DRAW=0 ROUNDS=3 PROFILE=1 ONLY=crafted
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5341', OUT = process.argv[3] ?? 'materials-frames'
const CPU = Number(process.env.CPU ?? 4), GATES = Number(process.env.GATES ?? 1), DPR = Number(process.env.DPR ?? 1), DRAW = process.env.DRAW === '1', ROUNDS = Number(process.env.ROUNDS ?? 1), PROFILE = process.env.PROFILE === '1'
mkdirSync(OUT, { recursive: true })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] })
const all = []
const KINDS = ['today', 'crafted', 'rock'].filter((k) => !process.env.ONLY || process.env.ONLY.split(',').includes(k))
for (const [round, kind] of Array.from({ length: ROUNDS }, (_, r) => KINDS.map((k) => [r, k])).flat()) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: DPR, isMobile: true, hasTouch: true })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(240_000)
  page.on('pageerror', (e) => console.log(`${kind} page error: ${e.message.slice(0, 300)}`))
  // One key for all three, so one place and one ground.
  const sk = globalThis.key ??= generateSecretKey(), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns, DRAW]) => {
    if (!DRAW) for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'blitFramebuffer', 'clear']) if (P[n]) P[n] = function () {}
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ }
    const raf = window.requestAnimationFrame.bind(window), rec = { on: false, work: [], frames: [], long: [] }
    window.__rec = rec
    let now = 0, sum = 0
    // All the page's callbacks of one frame together are that frame's work.
    window.requestAnimationFrame = (f) => raf((t) => { const a = performance.now(); try { f(t) } finally { if (rec.on) { if (t !== now) { if (now) rec.work.push(sum); now = t; sum = 0 } sum += performance.now() - a } } })
    let last = 0
    const tick = (t) => { if (rec.on && last) rec.frames.push(t - last); last = t; raf(tick) }
    raf(tick)
    try { new PerformanceObserver((l) => { if (rec.on) for (const e of l.getEntries()) rec.long.push(e.duration) }).observe({ entryTypes: ['longtask'] }) } catch { /* none */ }
  }, [pk, ns, DRAW])
  await page.goto(BASE)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  await page.waitForTimeout(8000)
  const cdp = await ctx.newCDPSession(page)
  // The whole field made ready beforehand, so only what the app does with it is measured.
  const made = await page.evaluate(async ({ kind, GATES }) => {
    const t = await import('/src/store/useTerrain.ts'), g = await import('/src/lib/terrain/generate.ts'), s = t.terrainSession, w = s.world, [hx, hy, hz] = t.offsetOf(s, t.headNow())
    const fills = new Map(), at = new Map(w.slots.map((x) => [x.off.join(','), x])), floor = Math.floor(hy) - 2
    for (const slot of w.slots) fills.set(slot.off.join(','), g.generate(slot.base, null, 5).blocks.slice())
    const set = (x, y, z, id) => { const b = fills.get([x >> 5, y >> 5, z >> 5].join(',')); if (b) b[(x & 31) + 32 * ((z & 31) + 32 * (y & 31))] = id }
    const xs = w.slots.map((x) => x.off[0] * 32), zs = w.slots.map((x) => x.off[2] * 32), x0 = Math.min(...xs), x1 = Math.max(...xs) + 32, z0 = Math.min(...zs), z1 = Math.max(...zs) + 32
    // A plain to walk on, 14 high and open.
    for (let x = x0; x < x1; x++) for (let z = z0; z < z1; z++) { set(x, floor, z, 1); for (let y = 1; y < 15; y++) set(x, floor + y, z, 0) }
    let pieces = 0
    if (kind !== 'today') {
      const gate = new Map(), box = (a, b, c, d, e, f, v) => { for (let y = b; y <= e; y++) for (let z = c; z <= f; z++) for (let x = a; x <= d; x++) gate.set(`${x},${y},${z}`, [x, y, z, v]) }
      box(-5, 0, -3, 5, 0, 2, 64); box(-5, 1, -3, 5, 7, -3, 64); box(-1, 1, -3, 1, 5, -3, 0); box(-2, 1, -3, -2, 6, -3, 65); box(2, 1, -3, 2, 6, -3, 65); box(-2, 6, -3, 2, 6, -3, 65)
      for (const q of [-1, 1]) { box(Math.min(3 * q, 4 * q), 2, -3, Math.max(3 * q, 4 * q), 4, -3, 66); box(Math.min(3 * q, 4 * q), 5, -3, Math.max(3 * q, 4 * q), 5, -3, 70) }
      box(-1, 8, -3, 1, 8, -3, 68); box(0, 9, -3, 0, 9, -3, 67)
      for (const x of [-5, 5]) box(x, 1, -2, x, 4, 0, 64)
      box(-4, 1, -2, -2, 1, -2, 68); box(2, 1, -2, 4, 1, -2, 68); box(6, 1, -3, 9, 3, -3, 67); box(7, 1, 0, 9, 1, 1, 69); box(-3, 1, 3, -3, 1, 6, 65); box(3, 1, 3, 3, 1, 6, 65)
      for (const x of [-6, 6]) { box(x, 1, 5, x, 3, 5, 67); box(x, 4, 5, x, 4, 5, 70) }
      for (let cx = x0; cx < x1; cx += 32) for (let cz = z0; cz < z1; cz += 32) for (let n = 0; n < GATES; n++) for (const [x, y, z, v] of gate.values()) {
        const wx = cx + 16 + x, wz = cz + (GATES > 1 ? Math.floor((32 / GATES) * (n + 0.5)) : 16) - 1 + z
        if (Math.abs(wx - hx) < 2 && Math.abs(wz - hz) < 3) continue
        set(wx, floor + 1 + y, wz, v ? (kind === 'rock' ? 1 : v) : 0); if (v) pieces++
      }
    }
    window.__fill = () => { for (const [k, b] of fills) { const slot = at.get(k); w.setBlocks(slot.key, b.slice(), b); slot.own = b.slice(); s.surveyedKeys.add(slot.key) } s.version++ }
    window.__left = () => w.slots.filter((x) => x.dirty).length
    return { chunks: w.slots.length, pieces, head: [hx, hy, hz] }
  }, { kind, GATES })
  /** What the page's own time went to, by function: its own time, and with what it calls. */
  const named = ({ nodes, samples, timeDeltas }) => {
    const own = new Map(), at = new Map(nodes.map((n) => [n.id, n])), up = new Map()
    for (const n of nodes) for (const c of n.children ?? []) up.set(c, n.id)
    const label = (n) => `${n.callFrame.functionName || '?'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`
    const whole = new Map()
    samples.forEach((id, i) => {
      const ms = timeDeltas[i] / 1000, seen = new Set()
      own.set(label(at.get(id)), (own.get(label(at.get(id))) ?? 0) + ms)
      for (let k = id; k !== undefined; k = up.get(k)) { const l = label(at.get(k)); if (!seen.has(l)) { seen.add(l); whole.set(l, (whole.get(l) ?? 0) + ms) } }
    })
    const top = (m, n, keep = () => true) => [...m].filter(([l]) => !/^\(idle|^\(root/.test(l) && keep(l)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([l, v]) => `${Math.round(v)} ${l}`)
    return { own: top(own, 14), whole: top(whole, 30), craft: top(whole, 12, (l) => /craft|limit\.ts|cells\.ts|field\.ts|build\.ts|solid\.ts|walls\.ts|kit\.ts|sky\.ts/i.test(l)) }
  }
  const measure = async (act) => {
    if (PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 1000 }); await cdp.send('Profiler.start') }
    await page.evaluate(() => { const r = window.__rec; r.work = []; r.frames = []; r.long = []; r.on = true })
    const m0 = await cdp.send('Performance.getMetrics'), t0 = Date.now()
    await act()
    const r = await page.evaluate(() => { const r = window.__rec; r.on = false; return { work: r.work, frames: r.frames, long: r.long } })
    const m1 = await cdp.send('Performance.getMetrics'), v = (m, n) => m.metrics.find((x) => x.name === n)?.value ?? 0
    const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b.length ? Math.round(b[Math.min(b.length - 1, Math.floor(p * b.length))]) : null }
    const profile = PROFILE ? named((await cdp.send('Profiler.stop')).profile) : undefined
    const of = (a) => ({ p50: q(a, 0.5), p95: q(a, 0.95), worst: q(a, 1) })
    return { seconds: Math.round((Date.now() - t0) / 1000), shown: r.frames.length, frameMs: of(r.frames), workMs: of(r.work), longTasks: r.long.length, longestTask: q(r.long, 1), scriptMs: Math.round((v(m1, 'ScriptDuration') - v(m0, 'ScriptDuration')) * 1000), over50: r.frames.filter((x) => x > 50).length, over100: r.frames.filter((x) => x > 100).length, profile }
  }
  await cdp.send('Performance.enable')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
  await page.waitForTimeout(3000)
  const start = await measure(() => page.waitForTimeout(5000))
  const arrive = await measure(async () => {
    await page.evaluate(async () => { window.__fill(); (await import('/src/store/padMode.ts')).enterWalk() })
    await page.waitForFunction(() => window.__left() === 0, null, { timeout: 200_000, polling: 500 })
    await page.waitForTimeout(4000)
  })
  const where = () => page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); return t.offsetOf(t.terrainSession, t.headNow()).map(Math.round) })
  const from = await where()
  const walk = await measure(async () => {
    await page.keyboard.down('KeyW')
    await page.evaluate(async () => { const { turnLook } = await import('/src/terrain/terrainInput.ts'); let n = 0; window.__turn = setInterval(() => turnLook(Math.sin(n++ / 12) * 0.03, 0), 50) })
    await page.waitForTimeout(12_000)
    await page.keyboard.up('KeyW')
    await page.evaluate(() => clearInterval(window.__turn))
  })
  const to = await where()
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await page.waitForTimeout(2000)
  await cdp.send('HeapProfiler.collectGarbage')
  const memory = await page.evaluate(() => {
    const mb = (n) => Math.round((n / 1048576) * 10) / 10, seen = new Set(), sums = {}
    window.__scene.traverse((o) => {
      if (!o.isMesh || !/^terrain-(chunk|craft)/.test(o.name)) return
      const k = o.name.startsWith('terrain-craft') ? 'crafted' : 'ground'
      sums[k] ??= { meshes: 0, bytes: 0, triangles: 0 }
      sums[k].meshes++; sums[k].triangles += (o.geometry.index?.count ?? 0) / 3
      for (const a of [...Object.values(o.geometry.attributes), o.geometry.index]) { const arr = a?.isInterleavedBufferAttribute ? a.data.array : a?.array; if (arr && !seen.has(arr.buffer)) { seen.add(arr.buffer); sums[k].bytes += arr.buffer.byteLength } }
    })
    for (const v of Object.values(sums)) v.mb = mb(v.bytes)
    return { heapMB: mb(performance.memory?.usedJSHeapSize ?? 0), shapes: sums }
  })
  if (DRAW && round === 0) await page.screenshot({ path: `${OUT}/frames-${kind}-g${GATES}-c${CPU}.png` })
  const row = { kind, round, CPU, GATES, DRAW, DPR, ...made, from, to, start, arrive, walk, memory }
  all.push(row)
  console.log(JSON.stringify(row))
  await ctx.close()
}
writeFileSync(`${OUT}/frames-g${GATES}-c${CPU}-d${DRAW ? 1 : 0}.json`, JSON.stringify(all, null, 1))
await browser.close()
