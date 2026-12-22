/**
 * new-pictures-probe.mjs: how long the page is held when block kinds and blueprints arrive for the first time, on a
 * phone's screen with the processor slowed four times. An empty bag is handed every natural kind at one moment, which
 * also earns every blueprint of the game; with SCENE=eight, and the materials switched on, the game's own blueprints
 * are held already and one of each ingredient earns the eight materials' at one moment. It prints how long each picture
 * takes, the longest task before and after the pickup, and what ran in every task over 100 ms. Opens TERRAIN with a
 * throwaway key in LOCAL mode; every socket is answered here and every other host is blocked.
 *
 * Usage: start the dev server (npx vite --port 5462), then
 *   node scripts/new-pictures-probe.mjs [http://localhost:5462/] [out dir]     (SCENE=eight, W=1440, SLOW=1)
 * SHOT=1 also takes a picture 700 ms in, which holds the page itself: not for the numbers.
 */
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5462/', OUT = process.argv[3] ?? '/tmp/new-pictures'
const EIGHT = process.env.SCENE === 'eight', WIDE = process.env.W === '1440', SLOW = Number(process.env.SLOW ?? 4)
mkdirSync(OUT, { recursive: true })
const sk = new Uint8Array(32).fill(11), pk = getPublicKey(sk), ns = nip19.nsecEncode(sk)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext(WIDE ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
// The materials on for everyone, as the live app will have them (the preview's switch hands them all out at once).
if (EIGHT) await ctx.route('**/src/lib/materials/released.ts*', async (route) => {
  const res = await route.fetch(), body = await res.text(), on = body.replace(/(MATERIALS_RELEASED\s*=\s*)false/, '$1true')
  if (!/MATERIALS_RELEASED\s*=\s*true/.test(on)) { console.log('the materials could not be switched on'); process.exit(1) }
  await route.fulfill({ response: res, body: on })
})
const page = await ctx.newPage()
page.setDefaultTimeout(120_000)
page.on('pageerror', (e) => console.log(`page error: ${e.message}`))
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ }
  // Every picture read back from a canvas: how long the call held the page, and (toBlob) how long until it came.
  window.__reads = []
  window.__long = []
  const { toDataURL, toBlob } = HTMLCanvasElement.prototype
  HTMLCanvasElement.prototype.toDataURL = function (...a) { const t = performance.now(); try { return toDataURL.apply(this, a) } finally { window.__reads.push({ at: t, how: 'toDataURL', px: this.width, held: performance.now() - t }) } }
  HTMLCanvasElement.prototype.toBlob = function (cb, ...a) { const t = performance.now(), row = { at: t, how: 'toBlob', px: this.width, held: 0 }; window.__reads.push(row); toBlob.call(this, (b) => { row.came = performance.now() - t; cb(b) }, ...a); row.held = performance.now() - t }
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ at: e.startTime, ms: e.duration }) }).observe({ entryTypes: ['longtask'] }) } catch { /* none */ }
}, [pk, ns])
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
const cards = () => page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.map((c) => ({ id: c.cardId ?? c.rowKey.split('/').pop(), views: Object.keys(JSON.stringify(c.record).match(/data:image/g) ?? {}).length })))
if (EIGHT) await page.evaluate(async () => {
  const g = await import('/src/lib/blueprint/gameBlueprint.ts'), me = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState().identity.pubkey
  for (const gift of g.GAME_GIFTS) await g.grantGiftReward(gift, me, async () => ({ iso: 'data:image/png;base64,iVBORw0KGgo=' }))
  ;(await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] })
})
await page.waitForTimeout(4000)
const had = (await cards()).length
const cdp = await ctx.newCDPSession(page)
await cdp.send('Performance.enable')
await cdp.send('Profiler.enable')
await cdp.send('Profiler.setSamplingInterval', { interval: 1000 })
if (SLOW > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW })
await page.waitForTimeout(2000)
const clock = () => page.evaluate(() => performance.now())
const quiet = await clock()
await page.waitForTimeout(6000)

const traced = [], mains = new Set()
cdp.on('Tracing.dataCollected', ({ value }) => { for (const e of value) if (e.ph === 'X' && e.dur > 20_000) traced.push(e); else if (e.name === 'thread_name' && e.args?.name === 'CrRendererMain') mains.add(`${e.pid}:${e.tid}`) })
await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'blink', 'cc', 'gpu', 'toplevel', 'v8', 'viz'] } })
await cdp.send('Profiler.start')
const start = await page.evaluate(async (eight) => {
  const { useTerrain } = await import('/src/store/useTerrain.ts')
  const { KINDS } = await import('/src/lib/terrain/blocks.ts')
  // Natural kinds only: the made ones (ids 64 to 70) are compiled, never found.
  const ids = eight ? [1, 40, 2, 41, 7, 42, 14, 8, 6, 10] : KINDS.map((k) => k.id).filter((id) => id < 64 || id >= 192)
  await new Promise((r) => setTimeout(r, 0))
  const t0 = performance.now()
  for (const id of ids) useTerrain.getState().carry(id, eight ? 1 : 64)
  return { t0, kinds: ids.length }
}, EIGHT)
await page.waitForTimeout(700)
if (process.env.SHOT) await page.screenshot({ path: `${OUT}/picked-up.png`, timeout: 180_000 })
// A card comes first and its pictures after: both count as something new.
const all = (cs) => cs.reduce((n, c) => n + 1 + c.views, 0)
let got = await cards(), last = await clock()
let came = got.length > had ? last : 0
for (let i = 0, same = 0; i < 80 && same < 8; i++) {
  await page.waitForTimeout(500)
  const now = await cards()
  if (now.length > got.length) came = await clock()
  if (all(now) > all(got)) { same = 0; last = await clock() } else if (now.length > had) same++
  got = now
}
const { profile } = await cdp.send('Profiler.stop')
await new Promise((done) => { cdp.once('Tracing.tracingComplete', done); void cdp.send('Tracing.end') })
await page.screenshot({ path: `${OUT}/blueprints-in.png`, timeout: 180_000 })
const nav = (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'NavigationStart').value * 1e6
const { long, reads } = await page.evaluate(() => ({ long: window.__long, reads: window.__reads }))
const r = (n) => Math.round(n), most = (a) => r(Math.max(0, ...a))

// What ran in a task: the app's own functions with the most time in them, or, where no script ran, the browser's work.
const by = new Map(profile.nodes.map((n) => [n.id, n])), up = new Map()
for (const n of profile.nodes) for (const c of n.children ?? []) up.set(c, n.id)
const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').slice(-1)[0].split('?')[0]}`.trim()
const within = (from, to) => {
  const total = new Map()
  let t = profile.startTime
  profile.samples.forEach((id, i) => {
    t += profile.timeDeltas[i]
    const ms = (t - nav) / 1000
    if (ms < from || ms > to) return
    const d = (profile.timeDeltas[i + 1] ?? 0) / 1000, seen = new Set()
    for (let n = id; n !== undefined; n = up.get(n)) { const w = name(by.get(n)); if (!/chunk-|react|^\(root\)/.test(w)) seen.add(w) }
    for (const w of seen) total.set(w, (total.get(w) ?? 0) + d)
  })
  const browserWork = new Map()
  for (const e of traced.filter((e) => mains.has(`${e.pid}:${e.tid}`))) { const at = (e.ts - nav) / 1000, ms = e.dur / 1000; if (at < to && at + ms > from && ms <= to - from + 5) browserWork.set(e.name, Math.max(browserWork.get(e.name) ?? 0, ms)) }
  const top = (m, n) => [...m].filter(([, ms]) => ms > 20).sort((x, y) => y[1] - x[1]).slice(0, n).map(([w, ms]) => `${w} ${Math.round(ms)}`).join(', ')
  return `script: ${top(total, 7) || 'none'}\n      browser: ${top(browserWork, 8) || 'none'}`
}
const before = long.filter((e) => e.at >= quiet && e.at < start.t0 - 5), after = long.filter((e) => e.at >= start.t0 - 5)
console.log(`standing still, 6 s before: longest task ${most(before.map((e) => e.ms))} ms`)
console.log(`${start.kinds} kinds picked up at once; ${got.length - had} blueprints earned, the last ${((came - start.t0) / 1000).toFixed(1)} s after, the last picture ${((last - start.t0) / 1000).toFixed(1)} s after`)
console.log(`longest task from then on: ${most(after.map((e) => e.ms))} ms; ${after.filter((e) => e.ms > 100).length} over 100 ms, ${r(after.reduce((a, e) => a + e.ms, 0))} ms in tasks over 50 ms`)
for (const e of after.filter((e) => e.ms > 100)) console.log(`  ${r(e.at - start.t0)} ms: held ${r(e.ms)} ms\n      ${within(e.at, e.at + e.ms)}`)
const drawn = reads.filter((x) => x.at >= start.t0 - 5), groups = new Map()
for (const x of drawn) { const k = `${x.how} ${x.px} px`; groups.set(k, [...(groups.get(k) ?? []), x]) }
for (const [k, xs] of groups) console.log(`${k}: ${xs.length} pictures, ${r(xs.reduce((a, x) => a + x.held, 0) / xs.length)} ms each, longest ${most(xs.map((x) => x.held))} ms${xs[0].came ? `, came after ${r(xs.reduce((a, x) => a + (x.came ?? 0), 0) / xs.length)} ms` : ''}`)
console.log(`cards: ${got.slice(-15).map((c) => `${c.id} ${c.views}`).join(', ')}`)

// The prizes' pictures as the cards keep them, and the bag.
const kept = await page.evaluate(async () => (await import('/src/store/useBlueprints.ts')).useBlueprints.getState().cards.map((c) => ({ id: c.rowKey.split('/').pop().replace(/\W/g, '-'), views: JSON.parse(c.record.content).prize.views ?? {} })))
await page.evaluate((kept) => {
  const el = document.createElement('div')
  el.id = 'kept'
  el.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#223;color:#fff;font:10px sans-serif;display:grid;grid-template-columns:repeat(5,80px)'
  for (const c of kept) { const n = document.createElement('span'); n.textContent = c.id; el.append(n); for (const v of ['iso', 'z', 'y', 'x']) { const i = new Image(80, 80); if (c.views[v]) i.src = c.views[v]; el.append(i) } }
  document.body.append(el)
}, kept)
await page.waitForTimeout(500)
await page.locator('#kept').screenshot({ path: `${OUT}/prizes.png`, timeout: 180_000 })
await page.evaluate(() => document.getElementById('kept').remove())
if (SLOW > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
await page.evaluate(async () => { (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }); (await import('/src/store/useTerrain.ts')).useTerrain.getState().setSheet(true) })
await page.waitForTimeout(1500)
await page.screenshot({ path: `${OUT}/bag.png`, timeout: 180_000 })
await page.locator('.terrain-sheet__tab', { hasText: 'BLUEPRINTS' }).first().click({ force: true }).catch(() => {})
await page.waitForTimeout(1500)
await page.screenshot({ path: `${OUT}/blueprints.png`, timeout: 180_000 })
await browser.close()
if (got.length === had) { console.log('no blueprint came'); process.exit(1) }
console.log('done')
