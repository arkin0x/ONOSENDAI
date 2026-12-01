/**
 * chain-mem-probe.mjs: a long chain's catch-up, memory, reload and walk, in headless Chromium (2026-11-30).
 * LOCAL before anything; every origin but localhost refused; every WebSocket answered in-process.
 * The chain is served by the in-process canonical relay from a synthetic jsonl (throwaway key). Nothing is published.
 * Usage: node chain-mem-probe.mjs <url> <chain.jsonl> <out.json> [phases: catchup,reload,walk]
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import readline from 'node:readline'
import { nip19 } from 'nostr-tools'
import { hexToBytes } from '@noble/hashes/utils.js'

const [url, chainFile, outFile] = process.argv.slice(2)
const WALK_STEPS = Number(process.env.WALK_STEPS ?? 30)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4), ...a)
const key = JSON.parse(fs.readFileSync(chainFile + '.key.json', 'utf8'))
const nsec = nip19.nsecEncode(hexToBytes(key.sk))

// The chain, kept as raw lines with what a filter reads.
const evs = []
for await (const line of readline.createInterface({ input: fs.createReadStream(chainFile) })) {
  if (!line) continue
  const e = JSON.parse(line)
  const tags = {}
  for (const t of e.tags) if (t[0].length === 1) (tags[t[0]] ??= new Set()).add(t[1])
  evs.push({ id: e.id, kind: e.kind, pubkey: e.pubkey, created_at: e.created_at, tags, line })
}
evs.sort((a, b) => b.created_at - a.created_at || (a.id < b.id ? -1 : 1))
log('chain', evs.length)
const published = []
const matches = (f, e) => {
  if (f.ids && !f.ids.some((p) => e.id.startsWith(p))) return false
  if (f.authors && !f.authors.includes(e.pubkey)) return false
  if (f.kinds && !f.kinds.includes(e.kind)) return false
  if (f.since !== undefined && e.created_at < f.since) return false
  if (f.until !== undefined && e.created_at > f.until) return false
  for (const k of Object.keys(f)) if (k[0] === '#') { const s = e.tags[k.slice(1)]; if (!s || !f[k].some((v) => s.has(v))) return false }
  return true
}
const answer = (filters) => {
  const out = new Map()
  for (const f of filters) {
    let n = 0
    const lim = f.limit ?? 5000
    for (const e of evs) { if (n >= lim) break; if (matches(f, e)) { out.set(e.id, e.line); n++ } }
  }
  return [...out.values()]
}

// USER_DIR: a browser profile kept between runs, so one build can catch up and another load what it saved (MODE).
const USER_DIR = process.env.USER_DIR
const MODE = process.env.MODE ?? 'all'
const launchArgs = { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--js-flags=--expose-gc'] }
const view = { viewport: { width: 393, height: 851 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }
const browser = USER_DIR ? null : await chromium.launch(launchArgs)
const ctx = USER_DIR ? await chromium.launchPersistentContext(USER_DIR, { ...launchArgs, ...view }) : await browser.newContext(view)
const shutdown = async (code) => { try { await (browser ?? ctx).close() } catch {} process.exit(code) }
process.on('SIGTERM', () => void shutdown(143))
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/
await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
let served = 0
await ctx.routeWebSocket(/.*/, (ws) => {
  if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
  const canonical = /relay\.onosendai\.tech/.test(ws.url())
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') {
      if (canonical) for (const l of answer(m.slice(2))) { ws.send(`["EVENT",${JSON.stringify(m[1])},${l}]`); served++ }
      ws.send(JSON.stringify(['EOSE', m[1]]))
    } else if (m[0] === 'EVENT') { published.push(m[1].id); ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: canonical ? answer(m.slice(2).map((f) => ({ ...f, limit: 1e9 }))).length : 0 }]))
  })
})
const page = ctx.pages()[0] ?? await ctx.newPage()
const errors = []
page.on('crash', () => log('PAGE CRASHED'))
page.on('framenavigated', (f) => { if (f === page.mainFrame()) log('navigated', f.url().slice(0, 80)) })
page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)))
page.on('console', (m) => { const t = m.text(); if ((process.env.VERBOSE && (m.type() === 'error' || m.type() === 'warning') && !/GL Driver|Failed to load resource|WebGL/.test(t)) || /\[chain\]|\[events\]|QuotaExceeded|out of memory/i.test(t)) log('console:', t.slice(0, 240)) })
await page.addInitScript(([pk, ns, force]) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    localStorage.setItem('onosendai:tutorial', 'off')
    localStorage.setItem('onosendai:fluidWalk', 'off')
    // FORCE_COMPACT: compaction forced on for this browser, as ?compact=1 does on a preview (lib/chainStore.ts compactionForced).
    if (force) localStorage.setItem('onosendai:chain-compact-force', '1')
    localStorage.setItem('onosendai:nsec', ns)
    localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
  } catch {}
  // The chip's words as they change, from the first paint on.
  window.__chip = []
  const look = () => {
    const w = [...document.querySelectorAll('.explorer .explorer__toggle')].map((el) => el.textContent.trim()).join(' | ')
    const last = window.__chip[window.__chip.length - 1]
    if (!last || last.w !== w) window.__chip.push({ t: performance.now(), w })
  }
  setInterval(look, 50)
  // The event worker's calls, timed by op from post to answer (a slow disk, or a call queued behind a long one).
  window.__db = { ops: {}, asked: new Map() }
  const Native = window.Worker
  window.Worker = class extends Native {
    constructor(u, o) {
      super(u, o)
      if (!/events\.worker/.test(String(u))) return
      const post = this.postMessage.bind(this)
      this.postMessage = (req, ...rest) => { window.__db.asked.set(req?.call, { op: req?.op ?? '?', at: performance.now() }); post(req, ...rest) }
      this.addEventListener('message', (e) => {
        const a = window.__db.asked.get(e.data?.call)
        if (!a) return
        window.__db.asked.delete(e.data.call)
        ;(window.__db.ops[a.op] = window.__db.ops[a.op] ?? []).push([Math.round(a.at), Math.round(performance.now() - a.at)])
      })
    }
  }
}, [key.pk, nsec, !!process.env.FORCE_COMPACT])
const cdp = await ctx.newCDPSession(page)
await cdp.send('Performance.enable')
const heap = async (gc = true) => { if (gc) { await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.collectGarbage') } const h = await cdp.send('Runtime.getHeapUsage'); return Math.round(h.usedSize / 1048576) }
const storage = () => page.evaluate(async () => { const e = await navigator.storage.estimate(); return { usageMB: Math.round(e.usage / 1048576), idbMB: e.usageDetails?.indexedDB ? Math.round(e.usageDetails.indexedDB / 1048576) : null } })
const state = () => page.evaluate(() => { const s = window.__store?.getState(); return s ? { events: s.events.length, catchUp: s.chainCatchUp ? `${s.chainCatchUp.got}/${s.chainCatchUp.total}${s.chainCatchUp.stuck ? ' stuck' : ''}` : null, sync: s.chainSync?.status ?? null, me: s.identity.pubkey.slice(0, 8), live: s.live, self: s.selfCheck?.status === 'unknown' ? JSON.stringify(s.selfCheck.cause) : s.selfCheck?.status } : null })
const dbOps = () => page.evaluate(() => { const o = {}; for (const [k, v] of Object.entries(window.__db?.ops ?? {})) o[k] = { n: v.length, maxMs: Math.max(...v.map((x) => x[1])), firstAt: v[0][0], medianMs: v.map((x) => x[1]).sort((a, b) => a - b)[Math.floor(v.length / 2)] }; return o }).catch(() => null)
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
const result = { url, chain: evs.length, errors }

// MODE=reload: a load of what an earlier run saved, measured twice (the first may move the rows to the compact form).
const measureLoad = async (label, how) => {
  const navAt = Date.now()
  await how()
  let chainAtMs = null
  let st = null
  for (let i = 0; i < 1800; i++) {
    st = await page.evaluate(() => { const s = window.__store?.getState(); return s ? { events: s.events.length, sync: s.chainSync?.status ?? null, catchUp: !!s.chainCatchUp } : null }).catch(() => null)
    if (st && st.events >= evs.length && chainAtMs === null) chainAtMs = Date.now() - navAt
    if (chainAtMs !== null && st.sync === 'done' && !st.catchUp) break
    await sleep(100)
  }
  const chip = await page.evaluate(() => window.__chip.map((c) => ({ t: Math.round(c.t), w: c.w })))
  const out = { chainInHandMs: chainAtMs, settledMs: Date.now() - navAt, chip, firstChipMs: chip.find((c) => c.w)?.t ?? null, marks: await page.evaluate(() => performance.getEntriesByType('mark').filter((m) => /onosendai/.test(m.name)).map((m) => `${Math.round(m.startTime)} ${m.name.replace('onosendai:', '')}`)), db: await dbOps() }
  await sleep(8000)
  out.heapMB = await heap()
  out.storage = await storage()
  log(label, JSON.stringify(out))
  return out
}
if (MODE === 'reload') {
  const result = { url, chain: evs.length, errors }
  result.load1 = await measureLoad('load1', () => page.goto(url, { waitUntil: 'commit' }))
  // WATCH_COMPACT: how long until the chain in hand is compact (an mp tag of 64 characters is the placeholder), from load1's start.
  if (process.env.WATCH_COMPACT) {
    const t = Date.now()
    const compact = () => page.evaluate(() => (window.__store?.getState().events ?? []).filter((e) => e.tags.some((x) => x[0] === 'mp' && x[1].length === 64)).length).catch(() => -1)
    let first = null
    let n = 0
    for (let i = 0; i < 300; i++) {
      n = await compact()
      if (n > 0 && first === null) first = Date.now() - t
      if (n >= evs.length - 65) break
      await sleep(2000)
    }
    result.compaction = { firstCompactAfterLoad1Ms: first, allCompactAfterLoad1Ms: n >= evs.length - 65 ? Date.now() - t : null, compactInHand: n, heapMB: await heap(), storage: await storage(), db: await dbOps() }
    log('compaction', JSON.stringify(result.compaction))
  }
  await sleep(15000)
  // PROFILE: the second load, from rows the first left settled.
  if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start') }
  result.load2 = await measureLoad('load2', () => page.reload({ waitUntil: 'commit' }))
  if (process.env.PROFILE) {
    const { profile } = await cdp.send('Profiler.stop')
    fs.writeFileSync(outFile.replace(/\.json$/, '-load2.cpuprofile'), JSON.stringify(profile))
  }
  result.walk = await walk('after load2')
  fs.writeFileSync(outFile, JSON.stringify(result, null, 1))
  log('done', outFile, 'errors', errors.length)
  await shutdown(0)
}

// 1. First load: catch-up from the relay.
await page.goto(url, { waitUntil: 'load' })
for (let i = 0; i < 120 && !(await page.evaluate(() => !!window.__store)); i++) await sleep(500)
let st = await state()
if (st.live !== false || st.me !== key.pk.slice(0, 8)) { log('ABORT', JSON.stringify(st)); await shutdown(2) }
let peak = 0
const cu0 = Date.now()
for (let i = 0; i < (Number(process.env.CATCHUP_S) || 900); i++) {
  st = await state().catch((e) => ({ err: String(e).slice(0, 80) }))
  const h = await heap(false).catch(() => -1); peak = Math.max(peak, h)
  if (i % 10 === 0 || !st || st.err) log('catchup', JSON.stringify(st), 'heap', h)
  if (!st || st.err) { await sleep(1000); continue }
  if (st.events >= evs.length && !st.catchUp && st.sync === 'done') break
  await sleep(1000)
}
result.catchup = { s: Math.round((Date.now() - cu0) / 1000), state: st, peakHeapMB: peak, served }
await sleep(8000)
result.catchup.heapMB = await heap()
result.catchup.storage = await storage()
if (MODE === 'catchup') {
  // Until the chain's first commit has answered (or two minutes), so the kept profile holds the rows.
  const t = Date.now()
  for (let i = 0; i < 240 && !(await page.evaluate(() => !!window.__db?.ops?.commitChain?.length).catch(() => false)); i++) await sleep(500)
  result.catchup.firstCommitWaitMs = Date.now() - t
  result.catchup.db = await dbOps()
  await sleep(5000)
  fs.writeFileSync(outFile, JSON.stringify(result, null, 1)); log('done', outFile); await shutdown(0) }
result.catchup.committed = await page.evaluate(async () => { const m = await import('/src/lib/chainStore.ts'); const s = window.__store.getState(); return { ...m.committedHead(s.identity.pubkey), inHand: s.events.length, head: s.prevEventId } }).catch((e) => String(e))
log('after catchup', JSON.stringify(result.catchup))

// 2. A walk on the full chain: steps pressed and timed until they land.
async function walk(label) {
  await page.evaluate(() => window.__walk.getState().enter())
  await sleep(1500)
  await page.evaluate(() => { if (window.__db) window.__db.ops = {} })
  const m0 = await metrics()
  if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start') }
  const r = await page.evaluate(async (n) => {
    const S = window.__store, W = window.__walk
    const names = ['away', 'right', 'away', 'left']
    const lands = []
    for (let i = 0; i < n; i++) {
      const before = S.getState().events.length
      const a = performance.now()
      if (!S.getState().walking) W.getState().enter()
      W.getState().press(names[i % names.length])
      for (let k = 0; k < 400 && S.getState().events.length === before; k++) await new Promise((r) => setTimeout(r, 25))
      lands.push(S.getState().events.length > before ? performance.now() - a : -1)
    }
    return lands
  }, WALK_STEPS)
  const m1 = await metrics()
  let top = null
  if (process.env.PROFILE) {
    const { profile } = await cdp.send('Profiler.stop')
    const self = new Map()
    const dt = (profile.endTime - profile.startTime) / profile.samples.length / 1000
    const byId = new Map(profile.nodes.map((n) => [n.id, n]))
    const counts = new Map()
    for (const id of profile.samples) counts.set(id, (counts.get(id) ?? 0) + 1)
    for (const [id, c] of counts) { const n = byId.get(id); const k = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + c * dt) }
    top = [...self].filter(([k]) => !/^\((idle|program|garbage collector)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, ms]) => `${Math.round(ms)}ms ${k}`)
    const gc = [...self].find(([k]) => k.startsWith('(garbage collector)'))
    if (gc) top.unshift(`GC ${Math.round(gc[1])}ms`)
    fs.writeFileSync(outFile.replace(/\.json$/, `-profile-${label.replace(/\W+/g, '-')}.cpuprofile`), JSON.stringify(profile))
  }
  const ok = r.filter((x) => x >= 0).sort((a, b) => a - b)
  const out = { steps: r.length, landed: ok.length, medianMs: Math.round(ok[Math.floor(ok.length / 2)] ?? -1), p90Ms: Math.round(ok[Math.floor(ok.length * 0.9)] ?? -1), taskMsPerStep: Math.round(((m1.TaskDuration - m0.TaskDuration) * 1000) / Math.max(1, r.length)), heapMB: await heap(), db: await dbOps(), top }
  log('walk', label, JSON.stringify(out))
  return out
}
result.walk1 = await walk('after catchup')

// 3. Reload: how long until the chip shows, and until the chain is in hand.
await sleep(3000)
const navAt = Date.now()
await page.reload({ waitUntil: 'commit' })
let chainAtMs = null
for (let i = 0; i < 1800; i++) {
  st = await page.evaluate(() => { const s = window.__store?.getState(); return s ? { events: s.events.length, sync: s.chainSync?.status ?? null, catchUp: !!s.chainCatchUp } : null }).catch(() => null)
  if (st && st.events >= evs.length && chainAtMs === null) chainAtMs = Date.now() - navAt
  if (chainAtMs !== null && st.sync === 'done' && !st.catchUp) break
  await sleep(100)
}
const chip = await page.evaluate(() => window.__chip.map((c) => ({ t: Math.round(c.t), w: c.w })))
result.reload = { chainInHandMs: chainAtMs, settledMs: Date.now() - navAt, chip, firstChipMs: chip.find((c) => c.w)?.t ?? null, marks: await page.evaluate(() => performance.getEntriesByType('mark').filter((m) => /onosendai/.test(m.name)).map((m) => `${Math.round(m.startTime)} ${m.name.replace('onosendai:', '')}`)), db: await dbOps() }
await sleep(8000)
result.reload.heapMB = await heap()
result.reload.storage = await storage()
log('reload', JSON.stringify(result.reload))
result.walk2 = await walk('after reload')
result.published = published.length
fs.writeFileSync(outFile, JSON.stringify(result, null, 1))
log('done', outFile, 'errors', errors.length)
await shutdown(0)
