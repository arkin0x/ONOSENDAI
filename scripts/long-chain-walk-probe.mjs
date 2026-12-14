/**
 * long-chain-walk-probe.mjs: what a long chain costs a fluid WALK, at boot,
 * per step and in memory (2026-12-14). arkinox: a long-chain identity walked
 * choppy on his phone where a fresh one was "so much faster".
 *
 * A throwaway identity whose synthetic chain (a jsonl, as
 * /data/projects/chain-diet/tools/gen.ts writes one, with <chain>.key.json
 * beside it) is served by an in-process canonical relay. Every origin but
 * localhost is refused and every WebSocket is answered in-process; an EVENT
 * is answered OK here and never leaves. Nothing can be published.
 *
 * MODE=seed: load in a kept profile (USER_DIR), wait for the catch-up and its
 * first commit, so the rows hold the chain.
 * MODE=measure: load the kept profile, time the boot, then walk WALK_S seconds
 * (fluid WALK, keys held in a pattern) under CPU throttling and report
 * main-thread ms per landed step, long tasks, heap and GC.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=<browsers> USER_DIR=<profile> MODE=seed|measure \
 *   node scripts/long-chain-walk-probe.mjs <url> <chain.jsonl> <out dir>
 * Env: WALK_S (20), WARM_S (8: walked first, not measured), CPU (4), SETTLE_S (10), PROFILE_BOOT (unset).
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'
import { nip19 } from 'nostr-tools'
import { hexToBytes } from '@noble/hashes/utils.js'

const [url, chainFile, out] = process.argv.slice(2)
if (!url || !chainFile || !out) { console.log('usage: long-chain-walk-probe.mjs <url> <chain.jsonl> <out dir>'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })
const MODE = process.env.MODE ?? 'measure'
const WALK_S = Number(process.env.WALK_S ?? 20)
const CPU = Number(process.env.CPU ?? 4)
const USER_DIR = process.env.USER_DIR
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4), ...a)
const key = JSON.parse(fs.readFileSync(chainFile + '.key.json', 'utf8'))
const nsec = nip19.nsecEncode(hexToBytes(key.sk))

const evs = []
if (fs.statSync(chainFile).size > 0) {
  for await (const line of readline.createInterface({ input: fs.createReadStream(chainFile) })) {
    if (!line) continue
    const e = JSON.parse(line)
    const tags = {}
    for (const t of e.tags) if (t[0].length === 1) (tags[t[0]] ??= new Set()).add(t[1])
    evs.push({ id: e.id, kind: e.kind, pubkey: e.pubkey, created_at: e.created_at, tags, line })
  }
}
evs.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
const seeded = evs.length
log('chain', seeded)
const matches = (f, e) => {
  if (f.ids && !f.ids.some((p) => e.id.startsWith(p))) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.since !== undefined && e.created_at < f.since) return false
  if (f.until !== undefined && e.created_at > f.until) return false
  for (const k of Object.keys(f)) if (k[0] === '#') { const s = e.tags[k.slice(1)]; if (!s || !f[k].some((v) => s.has(v))) return false }
  return true
}
// A relay's cap per filter, as the canonical relay's (500): a long chain comes back in pages.
const answer = (filters, cap = 500) => {
  const found = new Map()
  for (const f of filters) {
    let n = 0
    const lim = Math.min(f.limit ?? cap, cap)
    for (const e of evs) { if (n >= lim) break; if (matches(f, e)) { found.set(e.id, e.line); n++ } }
  }
  return [...found.values()]
}
// What the page publishes joins the in-process relay's copy, so its head confirms see it.
const ids = new Set(evs.map((e) => e.id))
const addPublished = (ev) => {
  if (!ev || ev.pubkey !== key.pk || ev.kind !== 3333 || ids.has(ev.id)) return
  ids.add(ev.id)
  const tags = {}
  for (const t of ev.tags) if (t[0].length === 1) (tags[t[0]] ??= new Set()).add(t[1])
  evs.unshift({ id: ev.id, kind: ev.kind, pubkey: ev.pubkey, created_at: ev.created_at, tags, line: JSON.stringify(ev) })
}

const launchArgs = { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] }
const view = { viewport: { width: 360, height: 240 }, deviceScaleFactor: 1 }
const browser = USER_DIR ? null : await chromium.launch(launchArgs)
const ctx = USER_DIR ? await chromium.launchPersistentContext(USER_DIR, { ...launchArgs, ...view }) : await browser.newContext(view)
const shutdown = async (code) => { try { await (browser ?? ctx).close() } catch {} process.exit(code) }
process.on('SIGTERM', () => void shutdown(143))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/
await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
const stats = { served: 0, published: 0, reqs: 0 }
await ctx.routeWebSocket(/.*/, (ws) => {
  if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
  const canonical = /relay\.onosendai\.tech/.test(ws.url())
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') {
      stats.reqs++
      if (canonical) for (const l of answer(m.slice(2))) { ws.send(`["EVENT",${JSON.stringify(m[1])},${l}]`); stats.served++ }
      ws.send(JSON.stringify(['EOSE', m[1]]))
    } else if (m[0] === 'EVENT') { stats.published++; if (canonical) addPublished(m[1]); ws.send(JSON.stringify(['OK', m[1]?.id, true, ''])) }
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: canonical ? answer(m.slice(2).map((f) => ({ ...f, limit: 1e9 })), 1e9).length : 0 }]))
  })
})
const page = ctx.pages()[0] ?? await ctx.newPage()
const errors = []
page.on('crash', () => log('PAGE CRASHED'))
page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) errors.push(e.message.slice(0, 300)) })
page.on('console', (m) => { const t = m.text(); if (process.env.DIAG ? !/\[vite\]|Download the React/.test(t) : /\[chain\]|QuotaExceeded|out of memory/i.test(t)) log('console:', m.type(), t.slice(0, 300)) })
if (process.env.DIAG) await page.addInitScript(() => { window.__diag = true })
await page.addInitScript(([pk, ns]) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    localStorage.setItem('onosendai:tutorial', 'off')
    localStorage.setItem('onosendai:fluidWalk', 'on')
    localStorage.setItem('onosendai:nsec', ns)
    localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
  } catch {}
  window.__long = { n: 0, ms: 0, max: 0, list: [] }
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { const L = window.__long; L.n++; L.ms += e.duration; L.max = Math.max(L.max, e.duration); L.list.push([Math.round(e.startTime), Math.round(e.duration)]) } }).observe({ type: 'longtask', buffered: true })
  } catch {}
}, [key.pk, nsec])
const cdp = await ctx.newCDPSession(page)
await cdp.send('Performance.enable')
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
const heapMB = async (gc) => { if (gc) { await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.collectGarbage') } const h = await cdp.send('Runtime.getHeapUsage'); return Math.round(h.usedSize / 1048576) }
// A probe past 2 GB of heap is stopped: the machine is shared, and a page that large has already failed.
const HEAP_STOP_MB = Number(process.env.HEAP_STOP_MB ?? 2048)
const heapGuard = setInterval(() => { heapMB(false).then((h) => { if (h > HEAP_STOP_MB) { log('ABORT heap', h, 'MB over', HEAP_STOP_MB); process.exit(3) } }).catch(() => {}) }, 5000)
heapGuard.unref()
const state = () => page.evaluate(() => { const s = window.__store?.getState(); return s ? { events: s.events.length, sync: s.chainSync?.status ?? null, catchUp: !!s.chainCatchUp, me: s.identity.pubkey.slice(0, 8), live: s.live, ...(window.__diag ? { load: s.chainLoad?.phase ?? null, held: s.held, check: s.selfCheck?.status ?? null } : {}) } : null }).catch(() => null)

const navAt = Date.now()
if (MODE === 'measure' && process.env.PROFILE_BOOT) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start') }
await page.goto(url, { waitUntil: 'commit' })
let st = null
let inHandMs = null
let peak = 0
for (let i = 0; i < (MODE === 'seed' ? 18000 : 3000); i++) {
  st = await state()
  if (i % 20 === 0) { const h = await heapMB(false).catch(() => -1); peak = Math.max(peak, h); if (i % 100 === 0) log('wait', JSON.stringify(st), 'heap', h) }
  if (st && seeded > 0 && st.events >= seeded && inHandMs === null) inHandMs = Date.now() - navAt
  if (st && seeded > 0 && st.events >= seeded && st.sync === 'done' && !st.catchUp) break
  if (seeded === 0 && st && i > 50) break
  await sleep(100)
}
if (!st || st.live !== false || st.me !== key.pk.slice(0, 8)) { log('ABORT', JSON.stringify(st)); await shutdown(2) }
const settledMs = Date.now() - navAt
const marks = await page.evaluate(() => Object.fromEntries(performance.getEntriesByType('mark').filter((m) => /onosendai:chain/.test(m.name)).map((m) => [m.name.replace('onosendai:', ''), Math.round(m.startTime)])))
const bootLong = await page.evaluate(() => ({ n: window.__long.n, ms: Math.round(window.__long.ms), max: Math.round(window.__long.max) }))
if (MODE === 'measure' && process.env.PROFILE_BOOT) { const { profile } = await cdp.send('Profiler.stop'); fs.writeFileSync(path.join(out, 'boot.cpuprofile'), JSON.stringify(profile)) }
log('settled', JSON.stringify({ st, inHandMs, settledMs, marks, bootLong, peak }))
if (MODE === 'seed') {
  for (let i = 0; i < 1200 && !(await page.evaluate(async () => { const m = await import('/src/lib/chainStore.ts'); const s = window.__store.getState(); return m.committedHead(s.identity.pubkey).length >= s.events.length }).catch(() => false)); i++) await sleep(500)
  // Until the chain is kept compact as a long-lived one is (lib/slimEvent.ts: an mp of 64 characters is the placeholder), or 10 minutes.
  const compact = () => page.evaluate(() => (window.__store?.getState().events ?? []).filter((e) => e.tags.some((x) => x[0] === 'mp' && x[1].length === 64)).length).catch(() => -1)
  let c = 0, same = 0
  for (let i = 0; i < 300 && same < 10 && seeded > 100; i++) { await sleep(2000); const n = await compact(); same = n === c && n > 0 ? same + 1 : 0; c = n; if (i % 15 === 0) log('compact', n) }
  await sleep(5000)
  log('seeded', JSON.stringify({ ...(await state()), compact: c }))
  await shutdown(0)
}
await sleep(Number(process.env.SETTLE_S ?? 10) * 1000)
const heapIdle = await heapMB(true)

await page.evaluate(() => window.__walk.getState().enter())
await sleep(1500)
if (!(await page.evaluate(() => window.__store.getState().walking))) { log('ABORT: not in WALK'); await shutdown(2) }
// WARM_S: walked first and not measured, so what a load leaves to its first seconds (one pass each) is not counted as a step's.
const PATTERN = [['w'], ['w', 'd'], ['d'], ['w'], ['w', 'a'], ['a'], ['s'], ['s', 'd'], ['w']]
const walkFor = async (ms) => {
  const until = Date.now() + ms
  let k = 0
  while (Date.now() < until) {
    const keys = PATTERN[k++ % PATTERN.length]
    for (const kk of keys) await page.keyboard.down(kk)
    await sleep(Math.min(1200, Math.max(0, until - Date.now())))
    for (const kk of keys) await page.keyboard.up(kk)
    if (!(await page.evaluate(() => window.__store.getState().walking))) await page.evaluate(() => window.__walk.getState().enter())
    await sleep(150)
  }
}
await walkFor(Number(process.env.WARM_S ?? 8) * 1000)
const startN = (await state()).events
await page.evaluate(() => {
  const S = window.__store
  const rec = { on: true, frames: [], lands: [] }
  window.__rec = rec
  let last = performance.now()
  const tick = (t) => { rec.frames.push(t - last); last = t; if (rec.on) requestAnimationFrame(tick) }
  requestAnimationFrame((t) => { last = t; requestAnimationFrame(tick) })
  let n = S.getState().events.length
  S.subscribe((s) => { if (s.events.length !== n) { for (let i = n; i < s.events.length; i++) rec.lands.push(performance.now()); n = s.events.length } })
  window.__long = { n: 0, ms: 0, max: 0, list: [] }
})
if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
const m0 = await metrics()
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start')
const startedAt = await page.evaluate(() => performance.now())
await walkFor(WALK_S * 1000)
const walkedTo = await page.evaluate(() => performance.now())
const m1 = await metrics()
const { profile } = await cdp.send('Profiler.stop')
fs.writeFileSync(path.join(out, 'walk.cpuprofile'), JSON.stringify(profile))
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
const heapWalk = await heapMB(false)
const rec = await page.evaluate(() => { window.__rec.on = false; return { frames: window.__rec.frames, lands: window.__rec.lands, long: window.__long } })
const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : null }
const walkSec = (walkedTo - startedAt) / 1000
const landed = rec.lands.filter((t) => t >= startedAt && t <= walkedTo).length
let gcMs = 0
{ const byId = new Map(profile.nodes.map((n) => [n.id, n])); for (let i = 0; i < profile.samples.length; i++) { const n = byId.get(profile.samples[i]); if (n.callFrame.functionName === '(garbage collector)') gcMs += (profile.timeDeltas[i] ?? 0) / 1000 } }
const frames = rec.frames.filter((x) => x > 0)
const taskMs = (m1.TaskDuration - m0.TaskDuration) * 1000
const summary = {
  chain: seeded, cpu: CPU, walkS: +walkSec.toFixed(1),
  boot: { inHandMs, settledMs, marks, longTasks: bootLong, peakHeapMB: peak },
  heapIdleMB: heapIdle, heapAfterWalkMB: heapWalk,
  landed, landedPerSec: +(landed / walkSec).toFixed(2),
  mainBusyPct: +(taskMs / (walkSec * 10)).toFixed(1),
  mainMsPerStep: landed ? Math.round(taskMs / landed) : null,
  scriptMsPerStep: landed ? Math.round((m1.ScriptDuration - m0.ScriptDuration) * 1000 / landed) : null,
  gcMs: Math.round(gcMs), gcPct: +(gcMs / (walkSec * 10)).toFixed(1),
  longTasks: { n: rec.long.n, totalMs: Math.round(rec.long.ms), max: Math.round(rec.long.max), top: [...rec.long.list].sort((a, b) => b[1] - a[1]).slice(0, 5).map((x) => x[1]) },
  fps: +(frames.length / (frames.reduce((a, b) => a + b, 0) / 1000)).toFixed(1), frameP50: q(frames, 0.5), frameP95: q(frames, 0.95),
  startEvents: startN, network: stats, errors: errors.slice(0, 5),
}
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1))
log('summary', JSON.stringify(summary))
await shutdown(0)
