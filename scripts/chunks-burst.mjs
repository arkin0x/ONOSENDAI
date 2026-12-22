/**
 * chunks-ahead-strip.mjs: how far off the chunk dead ahead shows its real blocks, on one approach over surveyed land in
 * a ship at 22 and at 64 blocks a second (or on foot), with a strip of it at 200, 150, 100 and 60 blocks; and what it
 * costs: triangles and draws a frame, the blocks worker's time a second, meshes' memory. And what a look round makes anew.
 *
 * The page's clock is this script's (as far-fade-strip.mjs). The blocks worker's answers are held back by that clock as
 * long as a phone would take: a fixed time a job (this server's own, measured), SLOW times over, one job at a time.
 * LOCAL only: a throwaway identity, every other host refused, every socket answered here.
 *
 *   node scripts/chunks-ahead-strip.mjs http://localhost:5400/ <out dir>     ONLY=22,22o,64,64o,foot,footo,look  SLOW=2  CRAFT=1
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/'
const OUT = process.argv[3] ?? 'chunks-ahead-strip'
const ONLY = (process.env.ONLY ?? '22,64').split(',')
const SLOW = Number(process.env.SLOW ?? 2)
const RATIO = Number(process.env.RATIO ?? 1)
mkdirSync(OUT, { recursive: true })
let bad = 0
/** The page draws a frame each this many ms of its own time, as a slow phone does. */
const STEP = 50
const rest = (ms) => new Promise((r) => setTimeout(r, ms))
const sk = new Uint8Array(createHash('sha256').update('far-fade-strip sun').digest()), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)

async function open(browser, old = process.env.CHUNKS === 'old') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: RATIO, isMobile: true, hasTouch: true })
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
  await page.goto(`${URL}?ship=1&far=8${old ? '&chunks=old' : ''}`)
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
/** Every stretch of the page's work with no rest in it, from a CPU profile: the longest, and what ran in them (the script's own calls and the wait for the drawing left out). */
function longest(profile, most = 8) {
  const node = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map()
  for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id)
  const name = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`
  const stack = (id) => { const s = []; for (let i = id; i !== undefined; i = up.get(i)) s.push(node.get(i)); return s }
  const kinds = new Map(profile.nodes.map((n) => { const s = stack(n.id), f = n.callFrame.functionName; return [n.id, f === '(idle)' || f === '(program)' || f === '(root)' ? 'rest' : s.some((q) => q.callFrame.functionName === 'readPixels' || /UtilityScript|evaluate/.test(q.callFrame.functionName)) ? 'ours' : 'page'] }))
  const runs = []
  let cur = null
  profile.samples.forEach((id, i) => {
    const d = profile.timeDeltas[i + 1] ?? 0, k = kinds.get(id)
    if (k === 'rest') { if (cur && (cur.gap += d) > 1500) { runs.push(cur); cur = null } return }
    if (k === 'ours') return
    cur ??= { us: 0, gap: 0, by: new Map() }
    cur.us += d; cur.gap = 0
    const seen = new Set()
    for (const n of stack(id)) { if (!/\/src\//.test(n.callFrame.url)) continue; const w = name(n); if (!seen.has(w)) { seen.add(w); cur.by.set(w, (cur.by.get(w) ?? 0) + d) } }
    const self = `self:${name(node.get(id))}`; cur.by.set(self, (cur.by.get(self) ?? 0) + d)
  })
  if (cur) runs.push(cur)
  const all = new Map()
  for (const r of runs) for (const [k, v] of r.by) all.set(k, (all.get(k) ?? 0) + v)
  const total = `   over the flight, ms: ${[...all].sort((x, y) => y[1] - x[1]).slice(0, 60).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)}`).join(', ')}`
  runs.sort((a, b) => b.us - a.us)
  return `${runs.length} stretches, ${spread(runs.map((r) => r.us / 1000))}\n${runs.slice(0, most).map((r) => `   ${(r.us / 1000).toFixed(0)} ms: ${[...r.by].sort((x, y) => y[1] - x[1]).slice(0, 14).map(([k, v]) => `${k} ${(v / 1000).toFixed(0)}`).join(', ')}`).join('\n')}\n${total}`
}
const spread = (l) => { const q = [...l].sort((x, y) => x - y), at = (p) => (q[Math.min(q.length - 1, Math.floor(p * q.length))] ?? 0).toFixed(1); return `middle ${at(0.5)}, 95 of 100 under ${at(0.95)}, three longest ${q.slice(-3).reverse().map((v) => v.toFixed(1)).join(' ')} ms of ${q.length}` }

/** Frames between two looks at the counts: the page's own work, the graphics calls', and what was sent to the card. */
const frames2 = (a, b) => `the page's own work a frame, this machine's: ${spread(b.frameMs.slice(a.frameMs.length))} | inside graphics calls: ${spread(b.glFrame.slice(a.glFrame.length))} | sent to the card a frame, MB: ${spread(b.sentFrame.slice(a.sentFrame.length).map((v) => v / 1e6)).replace(/ ms of/, ' of')} | an answer landing: ${spread(b.landMs.slice(a.landMs.length))}`

const shipDo = (page, what, ...args) => page.evaluate(async ([what, args]) => { (await import('/src/store/useShip.ts'))[what](...args) }, [what, args])

/** Land: every chunk of these ranges surveyed, by chunk offset from yours now, but `keep`'s; returns the key of `keep`, dead ahead. */
const land = (page, [x0, x1], [z0, z1], keep) => page.evaluate(async ([x0, x1, z0, z1, keep]) => {
  const t = await import('/src/store/useTerrain.ts'), { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane)
  const put = (dx, dy, dz) => {
    const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y + 32n * BigInt(dy), z: c.z + 32n * BigInt(dz), plane: cs.plane })
    s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }); return key
  }
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) { put(x, -1, z); if (Math.abs(x) >= 2 && (x + z) % 3 === 0) put(x, 0, z) }
  const key = put(...keep)
  s.version++
  void t.syncTerrain()
  return key
}, [x0, x1, z0, z1, keep])

/** CRAFT=1: the chunk dead ahead and the two before it built full of crafted blocks, each as soon as it is held. How many cells so far. */
const craft = (page, key) => page.evaluate(async (key) => {
  const t = await import('/src/store/useTerrain.ts'), s = t.terrainSession, { parseChunkKey } = await import('/src/lib/terrain/coords.ts'), done = (window.__crafted ??= { keys: new Set(), cells: 0 })
  const b = parseChunkKey(key), o = s.world.origin, at = [Number(b.x - o.x), Number(b.y - o.y), Number(b.z - o.z)].map((v) => Math.floor(v / 32))
  for (const back of [0, 1, 2]) {
    const slot = s.world.slotAt(at[0], at[1], at[2] - back)
    if (!slot?.blocks || done.keys.has(slot.key)) continue
    done.keys.add(slot.key)
    // Towers and walls of every kind, two cells apart, from the bottom up.
    for (let y = 2; y < 30; y++) for (let z = 4; z < 28; z += 3) for (let x = 4; x < 28; x += 3) if (y < 8 + ((x * 7 + z * 3) % 20)) { if (s.world.setCs(32 * slot.off[0] + x, 32 * slot.off[1] + y, 32 * slot.off[2] + z, 64 + ((x + 2 * z + (y >> 2)) % 7))) done.cells++ }
    s.version++
  }
  return done.cells
}, key)

/** HEAP=1: what each function made on the heap, itself and with those it called, whether it was let go since or not. */
function made(p) {
  const by = new Map(), self = new Map()
  const name = (f) => `${f.functionName || '(anonymous)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber}`
  const walk = (n, over) => {
    const k = name(n.callFrame), fresh = !over.has(k)
    if (fresh) over.add(k)
    self.set(k, (self.get(k) ?? 0) + n.selfSize)
    let sum = n.selfSize
    for (const c of n.children) sum += walk(c, over)
    if (fresh) { over.delete(k); by.set(k, (by.get(k) ?? 0) + sum) }
    return sum
  }
  const all = walk(p.head, new Set())
  const top = (m, n) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => `${k} ${(v / 1e6).toFixed(1)}`).join(', ')
  return `${(all / 1e6).toFixed(1)} in all\n   by itself: ${top(self, 40)}\n   with those called: ${top(by, 50)}`
}

/** The chunk dead ahead: how far off its near face is, whether it is drawn in real blocks, and what is held. */
const say = (page, key) => page.evaluate(async (key) => {
  const t = await import('/src/store/useTerrain.ts'), { parseChunkKey } = await import('/src/lib/terrain/coords.ts'), f = await import('/src/terrain/farTerrain.ts'), { fieldEdge } = await import('/src/terrain/fieldRing.ts')
  const at = t.headNow(), b = parseChunkKey(key), l = (await import('/src/lib/ships/flight.ts')).shipFlight
  const d = Number(b.z - at.z), m = window.__scene?.getObjectByName(`terrain-chunk-${key}`), [near, far] = fieldEdge()
  const mat = m && (Array.isArray(m.material) ? m.material[0] : m.material)
  // Real blocks: its mesh drawn, more than half in, and nearer than the middle of the band where blocks drop by distance.
  const real = !!m && m.visible && (mat.uniforms.appear?.value ?? 1) > 0.5 && d < (near + far) / 2
  const slot = t.terrainSession.world.slotByKey(key), state = `${slot?.blocks ? 'made' : t.terrainSession.building.has(key) ? 'making' : 'none'}${m ? (m.visible ? ' drawn' : ' hidden') : ''} ${(mat?.uniforms.appear?.value ?? 0).toFixed(1)}`
  let meshes = 0, bytes = 0, drawn = 0
  window.__scene?.traverse((o) => { if (o.isMesh && /^terrain-chunk-(?!wall|outlines)/.test(o.name)) { meshes++; if (o.visible) drawn++; const g = o.geometry; bytes += (g.index?.array.byteLength ?? 0) + (g.getAttribute('position')?.data?.array.byteLength ?? 0) } })
  const held = [...t.terrainSession.world.chunks.values()].filter((s) => s.blocks).length
  return { d, real, state, speed: Math.round(l.speed), meshes, drawn, mb: Math.round(bytes / 1e5) / 10, held, copies: f.farStats.chunks, fine: f.farStats.fine ?? 0, quads: f.farStats.quads, n: { ...window.__n, work: { ...window.__n.work }, gl: null, read: null, frameMs: window.__n.frameMs.slice(), glFrame: window.__n.glFrame.slice(), sentFrame: window.__n.sentFrame.slice(), landMs: window.__n.landMs.slice() } }
}, key)

async function run(page, ms) { for (let left = ms; left > 0; left -= STEP) { await page.clock.runFor(STEP); await rest(12) } }

async function strip(browser, name, frames) {
  const w = 390, h = 520
  const page = await (await browser.newContext({ viewport: { width: Math.min(4, frames.length) * (w + 4), height: Math.ceil(frames.length / 4) * (h + 22) } })).newPage()
  await page.setContent(`<body style="margin:0;background:#fff;display:grid;grid-template-columns:repeat(4,${w + 4}px);font:14px monospace">${frames.map((f) => `<div style="height:${h + 22}px"><img width="${w}" height="${h}" src="data:image/png;base64,${f.png}"><div>${f.say}</div></div>`).join('')}</body>`)
  await page.screenshot({ path: `${OUT}/${name}.png` })
  await page.close()
}
const shot = async (page) => (await page.screenshot({ clip: { x: 0, y: 100, width: 390, height: 520 } })).toString('base64')

/** How much of the picture changes from each frame to the next: the share of points that move by over 24 of 255 in any colour, above the cockpit. */
async function changes(browser, item, frames) {
  const page = await (await browser.newContext()).newPage()
  const out = await page.evaluate(async (all) => {
    const read = async (b) => { const im = new Image(); im.src = `data:image/png;base64,${b}`; await im.decode(); const c = document.createElement('canvas'); c.width = 390; c.height = 100; const x = c.getContext('2d'); x.drawImage(im, 0, -240); return x.getImageData(140, 0, 130, 100).data }
    const d = []; for (const b of all) d.push(await read(b))
    return d.slice(1).map((n, i) => { let c = 0; for (let j = 0; j < n.length; j += 4) if (Math.max(Math.abs(n[j] - d[i][j]), Math.abs(n[j + 1] - d[i][j + 1]), Math.abs(n[j + 2] - d[i][j + 2])) > 24) c++; return Math.round((c * 1000) / (n.length / 4)) / 10 })
  }, frames.map((f) => f.png))
  console.log(`${item}: percent of the points round the chunk ahead that change, frame by frame: ${out.join(' ')}`)
  await page.close()
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
  for (const item of ONLY) {
    // `22o`: the old way, in the same run as the new, so that both have the same machine.
    const what = item.replace(/o$/, '')
    const t00 = Date.now()
    const { ctx, page } = await open(browser, item !== what || undefined)
    await page.addStyleTag({ content: 'body * { visibility: hidden !important } canvas[data-scene] { visibility: visible !important }' })
    // How fast this machine is just now: the same work every time, so that runs on different machines can be compared.
    const pace = await page.evaluate(() => {
      const work = () => { const m = new Map(); let h = 7; for (let i = 0; i < 60000; i++) { const o = { i, v: [i, i * 0.5, h] }; m.set(`${i % 5000}`, o); h = Math.imul(h ^ o.v[0], 0x01000193) ^ (h >>> 15) } return [...m.values()].sort((x, y) => (x.i % 97) - (y.i % 97)).length + h }
      for (let i = 0; i < 5; i++) work()
      const ms = []
      for (let i = 0; i < 15; i++) { const t = window.__real(); work(); ms.push(window.__real() - t) }
      return ms.sort((x, y) => x - y)[7]
    })
    console.log(`${item}: this machine's pace: ${pace.toFixed(2)} ms`)
    const flies = what === '22' || what === '64', speed = Number(what), foot = what === 'foot'
    if (flies) {
      const got = await page.evaluate(async () => {
        const i = (await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.hotbar.indexOf(1100)
        ;(await import('/src/terrain/Hotbar.tsx')).pressSlot(i); await new Promise((r) => setTimeout(r, 3000)); return (await import('/src/store/useShip.ts')).useShip.getState().seated?.id
      })
      if (!got) { bad++; console.log('PROBLEM not seated') }
    }
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 500))
    if (flies) { await shipDo(page, 'setThrottle', 2); if (speed === 64) await shipDo(page, 'holdBurn', true) }
    await run(page, flies ? 3000 : 300)
    if (flies || foot) {
      if (foot) await page.keyboard.down('KeyW')
      const cdp = process.env.PROFILE ? await ctx.newCDPSession(page) : null
      const heap = process.env.HEAP ? await page.context().newCDPSession(page) : null
      await cdp?.send('Profiler.enable'); await cdp?.send('Profiler.setSamplingInterval', { interval: 500 })
      // Land that begins past what is drawn, and the chunk dead ahead a way into it.
      const key = foot ? await land(page, [-4, 4], [4, 14], [0, 0, 7]) : await land(page, [-4, 4], [9, 24], [0, 0, 14])
      const frames = [], marks = foot ? [150, 120, 90, 60] : [200, 150, 100, 60], rows = []
      let real = null, from = null, last = null, peak = 0
      const burst = []; let after = -1
      const ds = [], cpu = process.env.CPU ? await ctx.newCDPSession(page) : null, spent = []
      await cpu?.send('Performance.enable', { timeDomain: 'threadTicks' })
      const task = async () => (await cpu.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000
      let crafted = 0
      for (let i = 0; i < 2000; i++) {
        const cells = process.env.CRAFT ? await craft(page, key) : 0
        if (process.env.CRAFT) crafted = Math.max(crafted, await page.evaluate(() => { let n = 0; window.__scene?.traverse((o) => { if (/^terrain-craft-/.test(o.name) && o.name !== 'terrain-craft-ghost' && o.visible) n++ }); return n }))
        const s = await say(page, key)
        ds.push(s.d)
        if (foot) s.speed = ds.length > 40 ? Math.round((ds.at(-41) - s.d) / 2) : 99
        if (from && last && s.n.frames > last.frames) peak = Math.max(peak, (s.n.tris - last.tris) / (s.n.frames - last.frames))
        last = s.n
        if (from === null && s.d <= 260) { from = { s, t: 0, i }; await cdp?.send('Profiler.start'); if (heap) await heap.send('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }) }
        if (from && !real && s.real) real = { d: s.d, s: ((s.d / Math.max(1, s.speed))).toFixed(1) }
        while (marks.length && s.d <= marks[0]) { marks.shift(); frames.push({ png: await shot(page), say: `${s.d} blocks${s.real ? ', real blocks' : ''}` }) }
        // Every frame round the moment the chunk dead ahead is all in real blocks: 14 before, and 5 after.
        if (from && s.d <= 170 && (after < 0 || after > 0)) {
          burst.push({ png: await shot(page), say: `${s.d.toFixed ? s.d.toFixed(1) : s.d} blocks, ${i * STEP} ms${s.real ? ', all real' : ''}` })
          if (after < 0 && burst.length > 15) burst.shift()
          if (after < 0 && s.real) after = 5
          else if (after > 0 && --after === 0) { await strip(browser, `burst-${item}`, burst); await changes(browser, item, burst) }
        }
        if (i % 5 === 0) rows.push({ i, ...s, n: { ...s.n, frameMs: s.n.frameMs.length, landMs: s.n.landMs.length, glFrame: s.n.glFrame.at(-1), sentFrame: s.n.sentFrame.at(-1) } })
        if (s.d <= 44 || (i > 20 && s.speed < 2)) {
          const sec = ((i - from.i) * STEP) / 1000, a = from.s.n, b = s.n, fr = Math.max(1, b.frames - a.frames)
          console.log(`${item}: real blocks at ${real ? `${real.d} blocks, ${real.s} s before reaching it` : 'never'} | speed ${s.speed} | over ${sec.toFixed(1)} s: ${Math.round((b.tris - a.tris) / fr)} triangles and ${((b.draws - a.draws) / fr).toFixed(1)} draws a frame, worker ${Math.round((b.workMs - a.workMs) / sec)} ms a second ${JSON.stringify(Object.fromEntries(Object.entries(b.work).map(([k, v]) => [k, v - (a.work[k] ?? 0)])))} | most ${Math.max(...rows.map((r) => r.meshes))} meshes, ${Math.max(...rows.map((r) => r.drawn))} drawn, ${Math.max(...rows.map((r) => r.mb))} MB, ${Math.max(...rows.map((r) => r.held))} held, ${Math.max(...rows.map((r) => r.fine))} finer, ${Math.max(...rows.map((r) => r.quads))} copy rectangles`)
          if (heap) console.log(`${item}: made on the heap over the flight, MB: ${made((await heap.send('HeapProfiler.stopSampling')).profile)}`)
          if (cdp) console.log(`${item}: work with no rest: ${longest((await cdp.send('Profiler.stop')).profile)}`)
          console.log(`${item}: the most triangles in a frame ${Math.round(peak)} | memory: ${await workerHeaps(ctx, page)}`)
          console.log(`${item}: ${frames2(a, b)}`)
          if (process.env.SENT) console.log(`${item}: sent whole, over 1.5 MB, frames ${a.frameMs.length} to ${b.frameMs.length}:\n   ${(await page.evaluate(() => window.__n.big ?? [])).join('\n   ')}`)
          if (process.env.CRAFT) console.log(`${item}: ${JSON.stringify(await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).terrainSession, f = await import('/src/lib/materials/craft/field.ts'), names = []; window.__scene?.traverse((o) => { if (/craft/.test(o.name)) names.push([o.name, o.visible]) }); return { names, slots: t.world.slots.filter((x) => f.slotHasCraft(x)).map((x) => [x.key, !!x.crafted, x.dirty]), on: (await import('/src/lib/materials/released.ts')).materialsOn() } }))}`)
          if (cells) console.log(`${item}: ${cells} crafted blocks ahead, at most ${crafted} meshes of them drawn`)
          if (cpu) console.log(`${item}: the page's processor time a frame (its own thread, waits left out): ${spread(spent)}`)
          break
        }
        const t0 = cpu && from ? await task() : 0
        await run(page, STEP)
        if (cpu && from) spent.push(await task() - t0)
      }
      if (!real) { bad++; console.log('PROBLEM never in real blocks') }
      if (frames.length < 4) { bad++; console.log(`PROBLEM ${frames.length} pictures of 4`) }
      await strip(browser, `approach-${item}`, frames)
      writeFileSync(`${OUT}/approach-${what}.json`, JSON.stringify(rows))
    } else {
      // Standing on land all round. A look round, a quarter turn at a time and back: what is made again.
      const key = await land(page, [-6, 6], [-6, 10], [0, 0, 3])
      let was = null
      for (let i = 0; i < 60; i++) { await run(page, 500); const n = (await say(page, key)).n; if (was && i > 6 && JSON.stringify(n.work) === JSON.stringify(was.work)) break; was = n }
      const turn = async (x, z, name) => {
        const a = await say(page, key)
        await page.evaluate(async ([x, z]) => (await import('/src/lib/walkLook.ts')).faceWalkToward({ x, y: 0, z }), [x, z])
        await run(page, 4000)
        const b = await say(page, key), fr = Math.max(1, b.n.frames - a.n.frames)
        console.log(`look ${name}: made ${JSON.stringify(Object.fromEntries(Object.entries(b.n.work).map(([k, v]) => [k, v - (a.n.work[k] ?? 0)])))} in 4 s, ${b.meshes} meshes, ${b.drawn} drawn, ${b.held} held, ${b.mb} MB, ${Math.round((b.n.tris - a.n.tris) / fr)} triangles and ${((b.n.draws - a.n.draws) / fr).toFixed(1)} draws a frame`)
        frames.push({ png: await shot(page), say: name })
      }
      const frames = []
      await turn(0, 1, 'ahead'); await turn(1, 0, 'right'); await turn(0, 1, 'ahead again'); await turn(0, -1, 'behind'); await turn(0, 1, 'ahead again')
      // Looked round quickly: three times round in six seconds, up and down a little, then still.
      const a = await say(page, key)
      let most = 0, prev = a.n
      for (let i = 0; i < 120; i++) {
        const t = (i / 40) * 2 * Math.PI
        await page.evaluate(async (d) => (await import('/src/lib/walkLook.ts')).faceWalkToward(d), { x: Math.sin(t), y: 0.3 * Math.sin(t * 1.7), z: Math.cos(t) })
        await run(page, STEP)
        const s = await say(page, key)
        if (s.n.frames > prev.frames) most = Math.max(most, (s.n.tris - prev.tris) / (s.n.frames - prev.frames))
        prev = s.n
      }
      await run(page, 2000)
      const b = await say(page, key)
      console.log(`look round quickly: made ${JSON.stringify(Object.fromEntries(Object.entries(b.n.work).map(([k, v]) => [k, v - (a.n.work[k] ?? 0)])))} in 8 s, the most triangles in a frame ${Math.round(most)} | ${frames2(a.n, b.n)} | memory: ${await workerHeaps(ctx, page)}`)
      frames.forEach((f, i) => writeFileSync(`${OUT}/look-${i}-${f.say.replace(/ /g, '-')}.png`, Buffer.from(f.png, 'base64')))
    }
    console.log(`(${Math.round((Date.now() - t00) / 1000)} s of this machine)`)
    await ctx.close()
  }
} finally { await browser.close() }
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
