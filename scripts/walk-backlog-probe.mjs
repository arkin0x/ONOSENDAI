/**
 * walk-backlog-probe.mjs: where a fluid WALK's chain falls behind, step by
 * step, with a local key (2026-11-30).
 *
 * arkinox, 2026-11-30: with his ncryptsec on his laptop "my chain gets backed
 * up pretty easily. It NEVER gets backed up on my phone where I also have my
 * ncryptsec." This walks for real in a dev build and records, for every
 * step: how long its proof took in the worker and from asking to answer,
 * how long the signature took, and when it landed; and every 200 ms the
 * walk's queue (events ahead), the frames, and the main thread's busy share.
 *
 * Never on the wire: LOCAL before anything (the run aborts otherwise), every
 * origin but localhost refused, every WebSocket answered by an in-process
 * in-process relay (EOSE, OK) after RELAY_LAG ms. A throwaway key, made here
 * and never kept, sigs. Nothing can be published.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=<browsers> \
 *   node scripts/walk-backlog-probe.mjs http://localhost:5199/ <out dir>
 * Env:
 * | Name | Default | What |
 * |---|---|---|
 * | DEVICE | phone | phone (393x851, DPR 2.75, touch), laptop (1920x1080, DPR 2), or tiny (360x240, DPR 1: frames often enough under the software renderer for fluid WALK's step rate) |
 * | INPUT | keys | keys (W, W+D, D, ... held as walk-fps-probe does), stick (the pad's stick at STICK push), look (W held while the view turns LOOK_DEG a second, as a mouse drag turns it), rate (step WALK turns pressed at RATE a second, no frames involved: the most the chain is asked to keep up with) |
 * | RATE | 5 | turns a second for INPUT=rate |
 * | CHAIN | 0 | walk a chain this long first (turns pressed as fast as they land) |
 * | BUSY, BUSY_PERIOD | 0, 6.94 | keep the main thread BUSY % busy in slices of BUSY_PERIOD ms (a heavy scene's frames) |
 * | COMMIT_LAG | 0 | ms added before each save of the chain reaches the store's worker (a slow disk) |
 * | UA | chromium | safari: the page is told it is Safari on a Mac, so the chain is saved whole as on WebKit |
 * | STICK | 1 | the stick's push, 0 to 1 |
 * | LOOK_DEG | 60 | degrees a second the view turns for INPUT=look |
 * | WALK_S | 30 | seconds walked |
 * | CPU | 1 | Chromium's CPU throttling |
 * | RELAY_LAG | 0 | ms before the in-process relay answers anything |
 * | SCALE | 0 | the zoom (2^SCALE gibsons a step) |
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const [url, out] = process.argv.slice(2)
if (!url || !out) { console.log('usage: walk-backlog-probe.mjs <url> <out dir>'); process.exit(2) }
fs.mkdirSync(out, { recursive: true })
const DEVICE = process.env.DEVICE ?? 'phone'
const INPUT = process.env.INPUT ?? 'keys'
const WALK_S = Number(process.env.WALK_S ?? 30)
const CPU = Number(process.env.CPU ?? 1)
const RELAY_LAG = Number(process.env.RELAY_LAG ?? 0)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const t0 = Date.now()
const log = (...a) => console.log(String(Math.round((Date.now() - t0) / 1000)).padStart(4), ...a)

const devices = {
  phone: { viewport: { width: 393, height: 851 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true },
  laptop: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2 },
  // A small window, so the software renderer's frames come often enough for fluid WALK's own step rate to show.
  tiny: { viewport: { width: 360, height: 240 }, deviceScaleFactor: 1 },
}
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const shutdown = async (code) => { try { await browser.close() } catch {} process.exit(code) }
process.on('SIGTERM', () => void shutdown(143))
process.on('SIGINT', () => void shutdown(130))
// UA=safari: the page told it is Safari on a Mac (lib/chainStore.ts onWebKit), so the chain is kept whole as WebKit keeps it, not in rows.
const SAFARI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15'
const ctx = await browser.newContext({ ...devices[DEVICE], ...(process.env.UA === 'safari' ? { userAgent: SAFARI_UA } : {}) })
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/
const stats = { aborted: 0, reqs: 0, published: 0 }
await ctx.route((u) => !LOCAL.test(u.toString()), (r) => { stats.aborted++; return r.abort() })
await ctx.routeWebSocket(/.*/, (ws) => {
  if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage(async (raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (RELAY_LAG) await sleep(RELAY_LAG)
    if (m[0] === 'REQ') { stats.reqs++; ws.send(JSON.stringify(['EOSE', m[1]])) }
    else if (m[0] === 'EVENT') { stats.published++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
  })
})
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) errors.push(e.message.slice(0, 300)) })
const sk = generateSecretKey()
await page.addInitScript(([pk, ns, fluid, commitLag]) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    // UA=safari says Mac: let it past the Apple door (index.html preflight).
    localStorage.setItem('onosendai.appleTest', '1')
    localStorage.setItem('onosendai:tutorial', 'off')
    localStorage.setItem('onosendai:fluidWalk', fluid)
    localStorage.setItem('onosendai:nsec', ns)
    localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
  } catch {}
  // Every proof asked and answered, by its request id: when it was posted, when its answer came, and the worker's own time.
  window.__proofs = []
  const Native = window.Worker
  window.Worker = class extends Native {
    constructor(u, o) {
      super(u, o)
      if (/events\.worker/.test(String(u))) {
        // The chain store's worker: its calls counted by op and timed, and COMMIT_LAG ms added before each commit (a slow disk), in order.
        window.__db = window.__db ?? { ops: {}, ms: {}, asked: new Map() }
        const post = this.postMessage.bind(this)
        let last = 0
        this.postMessage = (req, ...rest) => {
          const op = req?.op ?? '?'
          window.__db.ops[op] = (window.__db.ops[op] ?? 0) + 1
          window.__db.asked.set(req?.call, { op, at: performance.now() })
          const due = Math.max(performance.now() + (op === 'commitChain' ? commitLag : 0), last)
          last = due
          if (due <= performance.now()) post(req, ...rest)
          else setTimeout(() => post(req, ...rest), due - performance.now())
        }
        this.addEventListener('message', (e) => {
          const a = window.__db.asked.get(e.data?.call)
          if (!a) return
          window.__db.asked.delete(e.data.call)
          ;(window.__db.ms[a.op] = window.__db.ms[a.op] ?? []).push(performance.now() - a.at)
        })
        return
      }
      if (!/proof/.test(String(u))) return
      const post = this.postMessage.bind(this)
      this.postMessage = (req, ...rest) => { window.__proofs.push({ id: req.id, asked: performance.now(), from: req.from, to: req.to }); post(req, ...rest) }
      this.addEventListener('message', (e) => {
        const d = e.data
        if (d?.type !== 'done' && d?.type !== 'error') return
        const p = window.__proofs.find((x) => x.id === d.id && x.done === undefined)
        if (p) { p.done = performance.now(); p.workerMs = d.elapsedMs; p.lca = d.lca; p.K = d.terrainK; p.ops = d.totalOps; p.type = d.type }
      })
    }
  }
}, [getPublicKey(sk), nip19.nsecEncode(sk), INPUT === 'rate' ? 'off' : 'on', Number(process.env.COMMIT_LAG ?? 0)])

await page.goto(url, { waitUntil: 'load' })
for (let i = 0; i < 120 && !(await page.evaluate(() => !!window.__store && !!window.__walk)); i++) await sleep(500)
await sleep(3000)
const live = await page.evaluate(() => window.__store?.getState().live)
if (live !== false) { log('ABORT: not LOCAL', live); await shutdown(2) }
const cal = await page.evaluate(async () => {
  const { useCalibration } = await import('/src/lib/calibration.ts')
  for (let i = 0; i < 60 && useCalibration.getState().status === 'pending'; i++) await new Promise((r) => setTimeout(r, 500))
  const c = useCalibration.getState()
  return { status: c.status, hop: c.hopHeight, ms: c.cantorMsByHeight, cores: navigator.hardwareConcurrency, dpr: devicePixelRatio, w: innerWidth, h: innerHeight }
})
log('calibration', JSON.stringify(cal))
await page.evaluate((s) => { window.__store.setState({ scaleExp: s }) }, Number(process.env.SCALE ?? 0))
await page.evaluate(() => window.__walk.getState().enter())
await sleep(1500)
if (!(await page.evaluate(() => window.__store.getState().walking))) { log('ABORT: not in WALK'); await shutdown(2) }
// The first step makes the spawn and a hop; then wait until they have landed.
const settled = () => page.evaluate(() => { const w = window.__walk.getState(), s = window.__store.getState(); return { ready: s.events.length >= 2 && w.behind === 0 && w.open === null && w.running === null, events: s.events.length } })
let at = await settled()
for (let tries = 0; tries < 20 && at.events === 0; tries++) {
  await page.keyboard.down('w'); await sleep(400); await page.keyboard.up('w'); await sleep(1500)
  at = await settled()
}
for (let i = 0; i < 400 && !at.ready; i++) { await sleep(250); at = await settled() }
if (!at.ready) { log('ABORT: first step never landed', JSON.stringify(at)); await shutdown(2) }
log('on a chain of', at.events)

// CHAIN=<n>: a played-in chain first, n events, by turns pressed as fast as they land (no frames involved).
const presser = (rate, ms) => page.evaluate(([r, m]) => new Promise((resolve) => {
  const names = ['away', 'right', 'away', 'left']
  let i = 0
  const end = performance.now() + m
  const t = setInterval(() => {
    if (performance.now() >= end) { clearInterval(t); resolve(i); return }
    if (!window.__store.getState().walking) window.__walk.getState().enter()
    window.__walk.getState().press(names[i++ % names.length])
  }, 1000 / r)
}), [rate, ms])
const CHAIN = Number(process.env.CHAIN ?? 0)
if (CHAIN > 0) {
  await page.evaluate(async () => { const { useFluidWalk } = await import('/src/store/fluidSwitch.ts'); useFluidWalk.getState().set(false) })
  for (let round = 0; round < 400; round++) {
    const n = await page.evaluate(() => window.__store.getState().events.length)
    if (n >= CHAIN) break
    await presser(20, 3000)
    for (let i = 0; i < 200; i++) { const s = await settled(); if (s.ready) break; await sleep(100) }
    if (round % 10 === 0) log('chain', n)
  }
  if (INPUT !== 'rate') await page.evaluate(async () => { const { useFluidWalk } = await import('/src/store/fluidSwitch.ts'); useFluidWalk.getState().set(true) })
  log('played-in chain of', await page.evaluate(() => window.__store.getState().events.length))
}

// Signatures timed; the walk's state, the frames and the landings recorded in the page.
await page.evaluate(() => {
  const S = window.__store, W = window.__walk
  const sign = S.getState().signEvent
  window.__sigs = []
  S.setState({ signEvent: async (t) => { const a = performance.now(); const e = await sign(t); window.__sigs.push({ at: a, ms: performance.now() - a }); return e } })
  const rec = { on: true, frames: [], states: [], lands: [] }
  window.__rec = rec
  let last = performance.now()
  const tick = (t) => { rec.frames.push(t - last); last = t; if (rec.on) requestAnimationFrame(tick) }
  requestAnimationFrame((t) => { last = t; requestAnimationFrame(tick) })
  let n = S.getState().events.length
  S.subscribe((s) => { if (s.events.length !== n) { for (let i = n; i < s.events.length; i++) rec.lands.push(performance.now()); n = s.events.length } })
  const sample = () => {
    if (!rec.on) return
    const w = W.getState()
    rec.states.push({ t: performance.now(), behind: w.behind, queue: w.queue.length, handed: w.handed, open: w.open !== null, events: S.getState().events.length, walking: S.getState().walking })
    setTimeout(sample, 200)
  }
  sample()
})
// BUSY=<0..95>: the main thread kept that busy, in slices of a 144 Hz frame (BUSY_PERIOD ms), as a heavy scene's frames keep it.
const BUSY = Number(process.env.BUSY ?? 0)
if (BUSY > 0) await page.evaluate(([pct, period]) => {
  const work = period * pct / 100
  const ch = new MessageChannel()
  let next = performance.now()
  ch.port1.onmessage = () => {
    if (!window.__rec.on) return
    const now = performance.now()
    if (now >= next) { const end = now + work; let x = 0; while (performance.now() < end) x += Math.sqrt(x + 1); next = end + (period - work) }
    setTimeout(() => ch.port2.postMessage(0), Math.max(0, next - performance.now()))
  }
  ch.port2.postMessage(0)
}, [BUSY, Number(process.env.BUSY_PERIOD ?? 6.94)])
const cdp = await ctx.newCDPSession(page)
await cdp.send('Performance.enable')
if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
const m0 = await metrics()
const startedAt = await page.evaluate(async () => {
  if (window.__db) { window.__db.ops = {}; window.__db.ms = {} }
  // The app's own per-stage timing (lib/walkLaneStats.ts), as ?diag=1 reads it.
  try { window.__lanes = (await import('/src/lib/walkLaneStats.ts')).countLanes(); window.__lanes.take() } catch { window.__lanes = null }
  return performance.now()
})

const end = Date.now() + WALK_S * 1000
const reenter = async () => { if (!(await page.evaluate(() => window.__store.getState().walking))) { await page.evaluate(() => window.__walk.getState().enter()); log('re-entered WALK') } }
if (INPUT === 'keys') {
  const PATTERN = [['w'], ['w', 'd'], ['d'], ['w'], ['w', 'a'], ['a'], ['s'], ['s', 'd'], ['w']]
  let k = 0
  while (Date.now() < end) {
    const keys = PATTERN[k++ % PATTERN.length]
    for (const key of keys) await page.keyboard.down(key)
    await sleep(Math.min(Number(process.env.HOLD ?? 1200), Math.max(0, end - Date.now())))
    for (const key of keys) await page.keyboard.up(key)
    await reenter()
    await sleep(150)
  }
} else if (INPUT === 'stick') {
  const push = Number(process.env.STICK ?? 1)
  // The same pattern through the pad's stick: up, up-right, right, ...
  const PATTERN = [[1, 0], [0.707, 0.707], [0, 1], [1, 0], [0.707, -0.707], [0, -1], [-1, 0], [-0.707, 0.707], [1, 0]]
  let k = 0
  while (Date.now() < end) {
    const [f, s] = PATTERN[k++ % PATTERN.length]
    await page.evaluate(async ([f, s, m]) => {
      const { stickHold } = await import('/src/store/walkHold.ts')
      stickHold({ fwd: f * m, strafe: s * m, mag: m }, { fwd: Math.sign(Math.round(f)), strafe: Math.sign(Math.round(s)) })
    }, [f, s, push])
    await sleep(Math.min(Number(process.env.HOLD ?? 1200), Math.max(0, end - Date.now())))
    await page.evaluate(async () => { const { stickHold } = await import('/src/store/walkHold.ts'); stickHold({ fwd: 0, strafe: 0, mag: 0 }, null) })
    await reenter()
    await sleep(150)
  }
} else if (INPUT === 'rate') {
  // Turns pressed at RATE a second, each one a segment of its own: the most segments the chain is asked to keep up with.
  await presser(Number(process.env.RATE ?? 5), WALK_S * 1000)
} else if (INPUT === 'look') {
  // W held while the view turns LOOK_DEG a second, a drag's pixels fed as the scene's own drags are.
  const deg = Number(process.env.LOOK_DEG ?? 60)
  await page.evaluate(async (d) => {
    const { walkLookBy, WALK_LOOK_DEG_PER_WIDTH } = await import('/src/lib/walkLook.ts')
    const pxPerSec = (d / WALK_LOOK_DEG_PER_WIDTH) * innerWidth
    window.__lookTimer = setInterval(() => walkLookBy(pxPerSec / 20, 0), 50)
  }, deg)
  while (Date.now() < end) {
    await page.keyboard.down('w')
    await sleep(Math.min(5000, Math.max(0, end - Date.now())))
    await page.keyboard.up('w')
    await reenter()
    await sleep(150)
  }
  await page.evaluate(() => clearInterval(window.__lookTimer))
}
const walkedTo = await page.evaluate(() => performance.now())
const stages = await page.evaluate(() => window.__lanes ? Object.fromEntries([...window.__lanes.take()].map(([k, v]) => [k, { n: v.n, mean: +(v.ms / v.n).toFixed(1), max: +v.max.toFixed(1) }])) : null)
const m1 = await metrics()
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
// Wait until it has all landed (or 60 s), to see how long the backlog takes to drain.
for (let i = 0; i < 240; i++) {
  const s = await page.evaluate(() => { const w = window.__walk.getState(); return w.behind === 0 && w.open === null && w.running === null })
  if (s) break
  await sleep(250)
}
const drainedAt = await page.evaluate(() => performance.now())
const rec = await page.evaluate(() => { window.__rec.on = false; return { ...window.__rec, proofs: window.__proofs, sigs: window.__sigs, db: window.__db ? { ops: window.__db.ops, ms: Object.fromEntries(Object.entries(window.__db.ms).map(([k, v]) => [k, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(1)])) } : null } })
const proofs = rec.proofs.filter((p) => p.asked >= startedAt && p.done !== undefined)
const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : null }
const sum = (arr) => arr.reduce((a, b) => a + b, 0)
const walkSec = (walkedTo - startedAt) / 1000
const frames = rec.frames.filter((x) => x > 0)
const states = rec.states.filter((s) => s.t >= startedAt && s.t <= walkedTo)
const sigs = rec.sigs.filter((s) => s.at >= startedAt)
const landsWalking = rec.lands.filter((t) => t >= startedAt && t <= walkedTo).length
const proofBusy = sum(proofs.filter((p) => p.done <= walkedTo).map((p) => p.workerMs ?? 0)) / (walkedTo - startedAt)
const summary = {
  device: DEVICE, input: INPUT, stick: INPUT === 'stick' ? Number(process.env.STICK ?? 1) : undefined, lookDeg: INPUT === 'look' ? Number(process.env.LOOK_DEG ?? 60) : undefined,
  cpu: CPU, relayLag: RELAY_LAG, busy: BUSY, rate: INPUT === 'rate' ? Number(process.env.RATE ?? 5) : undefined, chain: CHAIN, walkS: +walkSec.toFixed(1), calibration: cal,
  steps: proofs.length, stepsPerSec: +(proofs.filter((p) => p.asked <= walkedTo).length / walkSec).toFixed(2),
  landedWhileWalking: landsWalking, landedPerSec: +(landsWalking / walkSec).toFixed(2),
  proofWorkerMs: { p50: q(proofs.map((p) => p.workerMs), 0.5), p90: q(proofs.map((p) => p.workerMs), 0.9), max: q(proofs.map((p) => p.workerMs), 1) },
  proofRoundTripMs: { p50: q(proofs.map((p) => p.done - p.asked), 0.5), p90: q(proofs.map((p) => p.done - p.asked), 0.9), max: q(proofs.map((p) => p.done - p.asked), 1) },
  lcaMax: { p50: q(proofs.map((p) => Math.max(p.lca?.x ?? 0, p.lca?.y ?? 0, p.lca?.z ?? 0)), 0.5), max: q(proofs.map((p) => Math.max(p.lca?.x ?? 0, p.lca?.y ?? 0, p.lca?.z ?? 0)), 1) },
  terrainK: { p50: q(proofs.map((p) => p.K ?? 0), 0.5), max: q(proofs.map((p) => p.K ?? 0), 1) },
  proofWorkerBusyPct: +(proofBusy * 100).toFixed(1),
  signMs: { p50: q(sigs.map((s) => s.ms), 0.5), max: q(sigs.map((s) => s.ms), 1), n: sigs.length },
  ahead: { max: Math.max(0, ...states.map((s) => s.behind + (s.open ? 1 : 0))), last: states.length ? states.at(-1).behind + (states.at(-1).open ? 1 : 0) : 0, series: states.filter((_, i) => i % 5 === 0).map((s) => s.behind + (s.open ? 1 : 0)).join(' ') },
  drainS: +((drainedAt - walkedTo) / 1000).toFixed(1),
  fps: +(frames.length / (sum(frames) / 1000)).toFixed(1), frameP50: q(frames, 0.5), frameP95: q(frames, 0.95),
  mainBusyPct: +((m1.TaskDuration - m0.TaskDuration) / walkSec * 100).toFixed(1),
  scriptPct: +((m1.ScriptDuration - m0.ScriptDuration) / walkSec * 100).toFixed(1),
  stages, ua: process.env.UA ?? 'chromium', commitLag: Number(process.env.COMMIT_LAG ?? 0), storeCalls: rec.db?.ops, storeCallsPerLanding: rec.db && landsWalking ? +(Object.values(rec.db.ops).reduce((a, b) => a + b, 0) / landsWalking).toFixed(2) : null, storeMeanMs: rec.db?.ms,
  network: stats, errors: errors.slice(0, 5),
}
fs.writeFileSync(path.join(out, `summary-${DEVICE}-${INPUT}.json`), JSON.stringify(summary, null, 1))
fs.writeFileSync(path.join(out, `steps-${DEVICE}-${INPUT}.json`), JSON.stringify({ proofs: proofs.map((p) => ({ asked: +(p.asked - startedAt).toFixed(0), rt: +(p.done - p.asked).toFixed(1), worker: +(p.workerMs ?? 0).toFixed(1), lca: p.lca, K: p.K, ops: p.ops })), states }, null, 0))
log('summary', JSON.stringify(summary))
if (stats.published > 0 && live !== false) log('WARNING: something was published')
await shutdown(0)
