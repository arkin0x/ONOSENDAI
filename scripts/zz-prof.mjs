/**
 * salvage-pile-probe.mjs: ten of the largest smashes in a row with Salvage III, on a phone's screen with the processor
 * slowed four times (review of #1413): how long each strike holds the page, what floats after them, how the frames run
 * over the pile, and what picking it all up costs. Every block must be in the bag or in the air at the end. Opens
 * TERRAIN with a throwaway key in LOCAL mode; every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5461), then
 *   node scripts/salvage-pile-probe.mjs [http://localhost:5461/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5461/'
const OUT = process.argv[3] ?? '/tmp/salvage-pile'
const SMASHES = Number(process.env.SMASHES ?? 10)
/** Pick up right after the last smash, for how soon it is in the bag. */
const PICK_NOW = !!process.env.PICK_NOW
mkdirSync(OUT, { recursive: true })
const sk = new Uint8Array(32).fill(9), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  ;(await import('/src/store/padMode.ts')).enterTerrainMode()
  ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
})
for (let i = 0; i < 60; i++) {
  if (await page.evaluate(async () => { const s = (await import('/src/store/useTerrain.ts')).terrainSession; return !!s && s.kept === 'ready' && s.world.slots.length > 0 })) break
  await page.waitForTimeout(1000)
}
// Your own open ground all round, and Salvage III on the Compiler.
await page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const s = t.terrainSession
  for (const slot of s.world.slots) { const b = new Uint8Array(32768); s.world.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.own = b.slice() }
  const T = t.useTerrain.getState
  T().gainCompiler()
  for (const tier of [1, 2, 3]) { T().gainSalvage(tier, `probe-${tier}`); T().fitSalvage('compiler') }
})
await page.waitForTimeout(3000)
const cdp = await ctx.newCDPSession(page)
await cdp.send('Performance.enable')
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
const script = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'ScriptDuration').value * 1000

/** One smash of a build of its own, 16 by 16 by 16, compiling nothing, and what floats once its answer is in. */
const smash = () => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const { strike } = await import('/src/lib/blueprint/smashRun.ts')
  const { useQuarry } = await import('/src/store/useQuarry.ts')
  const s = t.terrainSession
  const [hx, hy, hz] = t.offsetOf(s, t.headNow())
  const cell = (x, y, z) => [hx - 8 + x, hy - 3 + y, hz + 9 + z]
  for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) for (let z = 0; z < 16; z++) {
    const c = cell(x, y, z), id = [1, 9, 3, 5][(x + 2 * y + 3 * z) % 4]
    s.world.setCs(c[0], c[1], c[2], id)
    const at = s.world.locate(c[0], c[1], c[2])
    at.slot.own[at.cell] = id
  }
  await new Promise((r) => setTimeout(r, 1000))
  const long = []
  const seen = new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration) })
  seen.observe({ entryTypes: ['longtask'] })
  const t0 = performance.now()
  const p = strike(cell(8, 8, 0), false)
  const first = performance.now() - t0
  await p
  await new Promise((r) => setTimeout(r, 500))
  seen.disconnect()
  const ds = useQuarry.getState().drops
  return { strike: Math.round(first), longest: Math.round(Math.max(0, ...long)), floating: ds.length, blocks: ds.reduce((n, d) => n + (d.n ?? 1), 0) }
})
const held = () => page.evaluate(async () => Object.values((await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts).reduce((a, b) => a + b, 0))
const had = await held()
const t0 = Date.now()
for (let i = 1; i <= SMASHES; i++) console.log(`smash ${i}: ${JSON.stringify(await smash())}`)
console.log(`${SMASHES} smashes in ${Math.round((Date.now() - t0) / 1000)} s`)

// The frames over the pile.
const js0 = await script()
const frames = await page.evaluate((ms) => new Promise((done) => {
  const out = []; let last = performance.now(); const end = last + ms
  const tick = (now) => { out.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else done(out) }
  requestAnimationFrame(tick)
}), PICK_NOW ? 200 : 8000)
const js = await script() - js0
frames.sort((a, b) => a - b)
console.log(`frames over the pile: ${frames.length} in ${PICK_NOW ? 0.2 : 8} s, middle ${Math.round(frames[frames.length >> 1])} ms, longest ${Math.round(frames[frames.length - 1])} ms, ${(js / frames.length).toFixed(1)} ms of script a frame`)
await page.screenshot({ path: `${OUT}/pile.png`, timeout: 180_000 })

const prof = await ctx.newCDPSession(page); await prof.send('Profiler.enable'); await prof.send('Profiler.setSamplingInterval', { interval: 1000 }); await prof.send('Profiler.start')
// All of it picked up at once: until storage says it is in the bag, it is still seen floating.
await page.evaluate(async () => {
  const { useQuarry } = await import('/src/store/useQuarry.ts')
  const long = []
  new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(e.duration) }).observe({ entryTypes: ['longtask'] })
  const t0 = performance.now()
  useQuarry.getState().collectDrops([...useQuarry.getState().drops])
  window.__pick = { t0, call: Math.round(performance.now() - t0), long }
})
const blocks = had + SMASHES * 3072
/** What the player has and sees now, and how long since the pickup. */
const now = () => page.evaluate(async () => {
  const q = (await import('/src/store/useQuarry.ts')).useQuarry.getState()
  const counts = Object.values((await import('/src/store/useTerrain.ts')).useTerrain.getState().inventory.counts).reduce((a, b) => a + b, 0)
  return { ms: Math.round(performance.now() - window.__pick.t0), bag: counts, seen: [...q.drops, ...(q.landing ?? [])].reduce((n, d) => n + (d.n ?? 1), 0) }
})
await page.waitForTimeout(1500)
const waiting = await now()
console.log(`waiting: ${JSON.stringify(waiting)}`)
await page.screenshot({ path: `${OUT}/pile-waiting.png`, timeout: 180_000 })
let state = await now()
while (state.bag < blocks && state.ms < 200_000) { await page.waitForTimeout(250); state = await now() }
await page.waitForTimeout(3000)
{
  const { profile } = await prof.send('Profiler.stop')
  const by = new Map(profile.nodes.map((n) => [n.id, n])), dt = new Map()
  profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) ?? 0) + (profile.timeDeltas[i + 1] ?? 0) / 1000))
  const total = (n) => { let t = dt.get(n.id) ?? 0; for (const c of n.children ?? []) t += total(by.get(c)); n.total = t; return t }
  total(profile.nodes[0])
  const at = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-2).join('/').split('?')[0]}:${n.callFrame.lineNumber + 1}`
  const print = (n, d) => { if (n.total < 150 || d > 40) return; console.log(`${' '.repeat(d)}${Math.round(n.total)} ${at(n)}`); for (const c of (n.children ?? []).map((c) => by.get(c)).sort((x, y) => y.total - x.total)) print(c, d + 1) }
  print(profile.nodes[0], 0)
  const self = new Map(); for (const n of profile.nodes) self.set(at(n), (self.get(at(n)) ?? 0) + (dt.get(n.id) ?? 0))
  console.log('self:'); for (const [k, v] of [...self].sort((x, y) => y[1] - x[1]).slice(0, 25)) console.log(`  ${Math.round(v)} ${k}`)
}
await page.waitForTimeout(1500)
state = { inBag: state.ms, ...(await now()) }
await page.screenshot({ path: `${OUT}/pile-done.png`, timeout: 180_000 })
const pick = { ...(await page.evaluate(() => ({ call: window.__pick.call, longest: Math.round(Math.max(0, ...window.__pick.long)) }))), inBag: state.inBag, left: state.seen }
const bag = await held() - had
console.log(`picked up: ${JSON.stringify(pick)}, ${bag} blocks in the bag of ${SMASHES * 3072}`)
await browser.close()
if (waiting.bag + waiting.seen < blocks) { console.log('blocks neither seen nor in the bag while waiting'); process.exit(1) }
if (bag !== SMASHES * 3072 || pick.left) { console.log('blocks lost or made'); process.exit(1) }
console.log('every block accounted for')
