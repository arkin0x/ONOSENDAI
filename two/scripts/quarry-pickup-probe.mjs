/**
 * quarry-pickup-probe.mjs: what picking up Quarry Charge drops costs the main
 * thread (owner, 2026-12-03: "I get really bad frame drops when I pick up
 * blocks left over after a quarry charge").
 *
 * Runs in one page, each with a fresh cloud of drops of six kinds:
 *   A. a full blast's worth (7 by 7 by 7, 343 drops) round you, all flying in;
 *   D. the same 343 round you with 3,000 more left over farther off (several
 *      blasts' worth, floating out of reach): the leftovers the owner meant;
 *   B. leftovers: 120 drops in a line beyond 7 gibsons, walked through one
 *      cell every 120 ms, so they come in a few at a time.
 * For each, under a CPU profile: the pickup path's main-thread time (the
 * inclusive time of the functions that carry a drop, write it away, record it
 * for sync and write the drops' instances again, by name), how many drops
 * were carried, the GPU buffer bytes written, and the frames
 * (requestAnimationFrame gaps; this machine renders in software, so the
 * frames are slow throughout and only the pickup path's own time compares).
 *
 * Nothing reaches a relay: every non-localhost request is refused, every
 * socket is answered here, LOCAL is set before load, and no EVENT is made.
 *
 * Usage: start the dev server (npx vite --port 5299; started again after any
 * source change, or the page's own modules differ from the ones imported
 * here), then
 *   node scripts/quarry-pickup-probe.mjs [http://localhost:5299/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5299/'
const OUT = process.argv[3] ?? '/tmp/quarry-pickup-probe'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 844, height: 390 } })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
// Sockets answered here: a REQ ends at once; anything else is never answered and goes nowhere.
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
// The GPU buffer bytes written (instances and geometry), counted at the context.
await page.addInitScript(() => {
  const gl = { buf: 0, bufBytes: 0 }
  window.__glc = gl
  // bufferSubData(target, offset, data, srcOffset, length) sends `length` elements of `data` when given, else all of it.
  const size = (a) => {
    const i = a.findIndex((x) => x && typeof x === 'object' && 'byteLength' in x)
    if (i < 0) return 0
    const d = a[i]
    return typeof a[i + 2] === 'number' && a[i + 2] > 0 && d.BYTES_PER_ELEMENT ? a[i + 2] * d.BYTES_PER_ELEMENT : d.byteLength
  }
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue
    for (const name of ['bufferData', 'bufferSubData']) {
      const o = C.prototype[name]
      if (o) C.prototype[name] = function (...a) { gl.buf++; gl.bufBytes += size(a); return o.apply(this, a) }
    }
  }
})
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
// TERRAIN by the pad, or by the store itself when the pad's way in is held back (a newcomer's gate).
const entered = await page.evaluate(async () => {
  await (await import('/src/store/padMode.ts')).enterTerrainMode()
  const t = await import('/src/store/useTerrain.ts')
  if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  await t.syncTerrain()
  return t.useTerrain.getState().active && !!t.terrainSession
})
if (!entered) { console.log('TERRAIN did not open'); process.exit(1) }
await page.waitForTimeout(3500)
await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  for (let i = 0; i < 4; i++) { const key = t.surveyTarget(); if (!key) break; await t.useTerrain.getState().survey(key) }
})
await page.waitForTimeout(2500)
// Open air round you, the first-visit steps done, and some blocks already held (the bag as a player has it).
await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const s = t.terrainSession
  const w = t.offsetOf(s, t.headNow())
  const cells = []
  for (let y = 0; y <= 8; y++) for (let z = -9; z <= 9; z++) for (let x = -9; x <= 9; x++) cells.push([w[0] + x, w[1] + y, w[2] + z])
  t.useTerrain.getState().blast(cells)
  t.useTerrain.setState({ hint: 3 })
  t.useTerrain.getState().gainCharges(7)
})
await page.evaluate(() => { const later = [...document.querySelectorAll('button')].find((b) => /^\s*LATER\s*$/.test(b.textContent ?? '')); later?.click() })
await page.waitForTimeout(1500)

// The frames.
await page.evaluate(() => {
  const w = window
  w.__probe = { frames: [], on: false }
  let last = performance.now()
  const loop = (t) => { if (w.__probe.on) w.__probe.frames.push(t - last); last = t; requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
})

/** Drops of six kinds: `cells` as offsets from the feet, kept as a blast keeps them. */
const seed = (cells) => page.evaluate(async (cells) => {
  const t = await import('/src/store/useTerrain.ts')
  const { useQuarry } = await import('/src/store/useQuarry.ts')
  const { makeDrop } = await import('/src/lib/terrain/quarry.ts')
  const db = await import('/src/lib/terrain/terrainDb.ts')
  const s = t.terrainSession
  const h = t.headNow()
  const now = Date.now()
  const drops = cells.map(([x, y, z], i) => makeDrop(h.x + BigInt(x), h.y + BigInt(y), h.z + BigInt(z), s.plane, 1 + (i % 6), now))
  if (s.db) await db.writeDrops(s.db, s.owner, drops)
  useQuarry.setState({ owner: s.owner, drops, version: useQuarry.getState().version + 1 })
  return drops.length
}, cells)
const left = () => page.evaluate(async () => (await import('/src/store/useQuarry.ts')).useQuarry.getState().drops.length)
const pct = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))] }

const cdp = await ctx.newCDPSession(page)
await cdp.send('Profiler.enable')
await cdp.send('Profiler.setSamplingInterval', { interval: 100 })

/**
 * The pickup path in a profile: the time inside the functions that carry drops and write them away, by name (the
 * store's take or its batch, the IndexedDB writes, the sync record, the drops' instances), each sample counted once,
 * under the outermost of them.
 */
const PATH = /^(take|flushPickups|collect|collectDrops|noteInventory|writeInventoryAndDrops|carryDrops|putMany|update src\/scene\/quarryDrops|write src\/scene\/quarryDrops|apply src\/scene\/quarryDrops|schedulePrune|pickupSound)\b/
function pathTime(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const parent = new Map()
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  const label = (cf) => `${cf.functionName || '(anon)'} ${cf.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}`
  let total = 0, js = 0
  const by = new Map()
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = (profile.timeDeltas[i] ?? 0) / 1000
    let id = profile.samples[i]
    const leaf = byId.get(id)?.callFrame.functionName
    if (leaf && !/^\((idle|program|garbage collector|root)\)$/.test(leaf)) js += dt
    let hit = null
    while (id !== undefined) { const l = label(byId.get(id).callFrame); if (PATH.test(l)) hit = l.split(' ')[0]; id = parent.get(id) }
    if (hit) { total += dt; by.set(hit, (by.get(hit) ?? 0) + dt) }
  }
  return { pathMs: +total.toFixed(1), jsMs: +js.toFixed(1), byOuter: Object.fromEntries([...by].map(([k, v]) => [k, +v.toFixed(1)])) }
}

const results = []
async function run(name, go) {
  const gl0 = await page.evaluate(() => ({ ...window.__glc }))
  await page.evaluate(() => { window.__probe.frames = []; window.__probe.on = true })
  await cdp.send('Profiler.start')
  const t0 = Date.now()
  const seeded = await go()
  const { profile } = await cdp.send('Profiler.stop')
  const frames = await page.evaluate(() => { window.__probe.on = false; return window.__probe.frames })
  const gl1 = await page.evaluate(() => ({ ...window.__glc }))
  // Carried: the drops gone (none evaporates in these few seconds).
  const picked = seeded - (await left())
  const p = pathTime(profile)
  const out = {
    run: name, wallMs: Date.now() - t0, picked, ...p,
    pathMsPerPickup: +(p.pathMs / Math.max(1, picked)).toFixed(3),
    gpuBufferKB: Math.round((gl1.bufBytes - gl0.bufBytes) / 1024),
    frames: { n: frames.length, p50: +pct(frames, 0.5).toFixed(1), p95: +pct(frames, 0.95).toFixed(1), max: +Math.max(0, ...frames).toFixed(1) },
  }
  console.log(JSON.stringify(out))
  writeFileSync(`${OUT}/profile-${name.split(' ')[0]}.cpuprofile`, JSON.stringify(profile))
  results.push(out)
}
const clear = () => page.evaluate(async () => { const { useQuarry } = await import('/src/store/useQuarry.ts'); useQuarry.setState({ drops: [], version: useQuarry.getState().version + 1 }) })
const until = async (n, ms) => { const t0 = Date.now(); while ((await left()) > n && Date.now() - t0 < ms) await page.waitForTimeout(100) }

const cube = []
for (let y = 0; y <= 6; y++) for (let z = -3; z <= 3; z++) for (let x = -3; x <= 3; x++) cube.push([x, y, z])
// The top corners can sit just past 7 gibsons from the body's middle: left where they are.
/** A jump of `dx` cells along x (one step of the walk's gibson: too far to count the cells between). */
const jump = (dx) => page.evaluate(async (dx) => {
  const c = (await import('/src/store/useCyberspace.ts')).useCyberspace
  const cur = c.getState().cursor
  const at = { ...cur, x: cur.x + BigInt(dx) }
  c.setState({ cursor: at, position: { ...c.getState().position, x: at.x } })
}, dx)
// The cloud is made 20 gibsons off and drawn first, outside the measure; then you jump into its middle and it flies in.
await seed(cube.map(([x, y, z]) => [x + 20, y, z]))
await page.waitForTimeout(2500)
await run('A blast round you (343)', async () => { await jump(20); await until(8, 20000); await page.waitForTimeout(500); return 343 })
await clear(); await page.waitForTimeout(500)

const far = []
for (let i = 0; i < 3000; i++) far.push([30 + (i % 20), Math.floor(i / 400), Math.floor(i / 20) % 20 - 10])
await jump(-20)
await seed([...cube.map(([x, y, z]) => [x + 20, y, z]), ...far])
await page.waitForTimeout(4000)
await run('D blast round you (343) with 3000 left over', async () => { await jump(20); await until(3008, 20000); await page.waitForTimeout(500); return 3343 })
await clear(); await page.waitForTimeout(500)

const line = []
for (let i = 0; i < 120; i++) line.push([10 + Math.floor(i / 6), 1 + (i % 3), (i % 6) - 3])
await seed(line)
await page.waitForTimeout(300)
await run('B leftovers walked through (120)', async () => {
  for (let step = 1; step <= 34 && (await left()) > 0; step++) {
    await page.evaluate(async () => {
      const c = (await import('/src/store/useCyberspace.ts')).useCyberspace
      const cur = c.getState().cursor
      const at = { ...cur, x: cur.x + 1n }
      c.setState({ cursor: at, position: { ...c.getState().position, x: at.x } })
    })
    await page.waitForTimeout(120)
  }
  await until(0, 8000)
  await page.waitForTimeout(500)
  return line.length
})
writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2))
await browser.close()
