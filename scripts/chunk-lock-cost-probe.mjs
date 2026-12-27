/**
 * chunk-lock-cost-probe.mjs: what CHUNK LOCK (STAY IN THIS CHUNK, terrain/chunkStay.ts) costs a frame with many chunks
 * surveyed round you (owner, 2026-12-27: "if I have a lot of chunks surveyed nearby, turning on chunk lock totally
 * tanks performance"). For each count in COUNTS: that many chunks marked surveyed, the nearest first, in the ground
 * layer under you (and the one you stand in); then frames standing and walking with the lock off, and the same with
 * it on, at a phone's 412x915 (VIEW=WxH for another). Also a still of each, so the look can be compared before and after a change.
 *
 * LOCAL only, as far-cost-probe.mjs: a throwaway identity, every non-localhost request refused, every socket
 * answered here, so nothing reaches a relay.
 *
 * This machine draws in SOFTWARE: the draw calls are exact, the milliseconds are this machine's, never a phone's.
 *
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/chunk-lock-cost-probe.mjs http://localhost:5437/ <out dir>
 *   COUNTS=50,200,500 (the default); PROFILE=1 writes a CPU profile of the lock-on frames per count.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5437/'
const OUT = process.argv[3] ?? 'chunk-lock-cost'
const COUNTS = (process.env.COUNTS ?? '50,200,500').split(',').map(Number)
const PROFILE = process.env.PROFILE === '1'
const MS = Number(process.env.MS ?? 6000)
/** The view: a phone's 412x915 by default; a smaller one draws faster on this software renderer, so the page's own work shows in the frame time. */
const [VW, VH] = (process.env.VIEW ?? '412x915').split('x').map(Number)
mkdirSync(OUT, { recursive: true })
let bad = 0

async function open(browser, LABEL) {
  const ctx = await browser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1, isMobile: true, hasTouch: true })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  let sent = 0
  const socks = new Set()
  await ctx.routeWebSocket(/.*/, (ws) => {
    // Only the dev server's own socket (hot reload) goes through; every other, a local relay included, is answered here.
    if (new globalThis.URL(ws.url()).port === new globalThis.URL(URL).port) { ws.connectToServer(); return }
    socks.add(ws.url())
    ws.onMessage((raw) => {
      let m
      try { m = JSON.parse(String(raw)) } catch { return }
      if (!Array.isArray(m)) return
      if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
      else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
      else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1]?.id, true, ''])) }
    })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${LABEL} page error: ${e.message}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  await page.goto(URL)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  await page.evaluate(async () => {
    const { coordPlace } = await import('/src/lib/coordRoute.ts')
    const { BLOCK_101_ROOT } = await import('/src/demo/script.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace
    const { position, plane } = coordPlace(BLOCK_101_ROOT)
    const p = { x: (position.x & ~31n) + 16n, y: (position.y & ~31n) + 6n, z: (position.z & ~31n) + 16n }
    cs.setState({ position: p, cursor: { ...p }, anchor: { ...p }, scaleExp: 0, plane, anchorPlane: plane, headPlane: plane })
  })
  await page.evaluate(async () => (await import('/src/store/padMode.ts')).enterTerrainMode())
  for (let i = 0; i < 40 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  return { ctx, page, sent: () => sent, socks }
}

/** `n` chunks marked surveyed: the one you stand in, and the nearest n - 1 in the layer under you. */
async function lay(page, n) {
  return page.evaluate(async (n) => {
    const t = await import('/src/store/useTerrain.ts')
    const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
    const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
    const s = t.terrainSession
    if (!s) return { error: 'no field' }
    const at = t.headNow()
    const c = chunkOf(at.x, at.y, at.z, cs.plane)
    const cells = []
    for (let dz = -15; dz <= 15; dz++) for (let dx = -15; dx <= 15; dx++) cells.push([dx, dz])
    cells.sort((a, b) => Math.max(Math.abs(a[0]), Math.abs(a[1])) - Math.max(Math.abs(b[0]), Math.abs(b[1])) || (a[0] * a[0] + a[1] * a[1]) - (b[0] * b[0] + b[1] * b[1]))
    const keys = [chunkKey(c)]
    for (const [dx, dz] of cells.slice(0, n - 1)) keys.push(chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n, z: c.z + 32n * BigInt(dz), plane: cs.plane }))
    for (const key of keys) { s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }) }
    s.version++
    await t.syncTerrain()
    return { chunks: keys.length }
  }, n)
}

const stats = (page) => page.evaluate(async () => {
  const t = await import('/src/store/useTerrain.ts')
  const s = t.terrainSession
  let blocks = 0
  if (s) for (const sl of s.world.chunks.values()) if (sl.blocks) blocks++
  return { building: s?.building.size ?? 0, blocks }
})

async function settle(page, want) {
  let s = await stats(page)
  let same = 0
  for (let i = 0; i < 150; i++) {
    await page.waitForTimeout(2000)
    const was = s.blocks
    s = await stats(page)
    same = s.building === 0 && s.blocks === was && s.blocks >= Math.min(want, 1) ? same + 1 : 0
    if (same >= 4) return s
  }
  console.log('NOT settled in 5 min'); bad++
  return s
}

/** `ms` of frames, the view kept awake so every one is drawn: the gaps between drawn frames, and what each drew. */
async function frames(page, ms) {
  return page.evaluate(async (ms) => {
    const gl = window.__gl
    if (!gl) return { error: 'no renderer on window' }
    const auto = gl.info.autoReset
    gl.info.autoReset = false
    const gaps = [], calls = []
    let last = NaN, frame = gl.info.render.frame
    const t0 = performance.now()
    await new Promise((done) => {
      const tick = (t) => {
        window.dispatchEvent(new Event('pointermove'))
        if (gl.info.render.frame !== frame) {
          if (!Number.isNaN(last)) { gaps.push(t - last); calls.push(gl.info.render.calls) }
          last = t
          gl.info.reset()
          frame = gl.info.render.frame
        }
        if (t - t0 < ms) requestAnimationFrame(tick); else done()
      }
      requestAnimationFrame(tick)
    })
    gl.info.autoReset = auto
    const mid = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN }
    const top = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length * 0.95)] : NaN }
    return { n: gaps.length, ms: Math.round(mid(gaps) * 10) / 10, p95: Math.round(top(gaps) * 10) / 10, calls: mid(calls), ratio: gl.getPixelRatio() }
  }, ms)
}

/** The page's own work in a CPU profile: every sample but idle and the GPU's wait (program), ms. */
function busyOf(profile) {
  const by = new Map(profile.nodes.map((n) => [n.id, n.callFrame.functionName]))
  let busy = 0
  profile.samples.forEach((id, i) => { const f = by.get(id); if (f !== '(idle)' && f !== '(program)') busy += profile.timeDeltas[i] ?? 0 })
  return busy / 1000
}

/** `ms` of frames as frames() measures them, with the page's own work per frame from a CPU profile (kept at `keep`). */
async function measured(page, ms, keep = null, during = null) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  await cdp.send('Profiler.start')
  const run = during ? during() : null
  const f = await frames(page, ms)
  await run
  const { profile } = await cdp.send('Profiler.stop')
  await cdp.detach()
  if (keep) writeFileSync(keep, JSON.stringify(profile))
  return { ...f, busy: Math.round((busyOf(profile) / Math.max(1, f.n)) * 10) / 10 }
}

/** Walk forward half of `ms`, and back the other half, measured; the walk ends about where it began (lock on: pressed on the edge). */
async function walk(page, ms, keep = null) {
  return measured(page, ms, keep, async () => {
    await page.keyboard.down('w')
    await page.waitForTimeout(ms / 2)
    await page.keyboard.up('w')
    await page.keyboard.down('s')
    await page.waitForTimeout(ms / 2 - 100)
    await page.keyboard.up('s')
  })
}

const avg = (a, b) => ({ n: a.n + b.n, ms: Math.round(((a.ms + b.ms) / 2) * 10) / 10, p95: Math.max(a.p95, b.p95), calls: Math.max(a.calls, b.calls), busy: Math.round(((a.busy + b.busy) / 2) * 10) / 10 })

/**
 * What WALK's walls cost a step, in this page with its own field: the walls WALK walks among here (wallItemsAt, the
 * lock's wall in them while it is on), and ROUNDS of what a step asks of them (a step each way along x, held or not,
 * and the body's way ahead, as fluid WALK asks it), timed in the page. The frame times above move with this
 * machine's load; this does not, and it is the work a phone's slower processor does each step.
 */
const ROUNDS = Number(process.env.ROUNDS ?? 60)
const stepCost = (page) => page.evaluate(async (rounds) => {
  const w = await import('/src/store/walkWalls.ts')
  const { walkStep } = await import('/src/store/walkStep.ts')
  const t = await import('/src/store/useTerrain.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const at = t.headNow()
  const down = { axis: 'y', dir: -1 }
  const items = w.wallItemsAt(cs.plane, at)
  const round = () => {
    walkStep(at, 'x', 1, 1n, items, true, down)
    w.faceDistance(at, 'x', 1, w.bodyWalls(items))
    walkStep(at, 'x', -1, 1n, items, true, down)
    w.faceDistance(at, 'z', 1, w.bodyWalls(items))
  }
  round(); round()
  const t0 = performance.now()
  for (let r = 0; r < rounds; r++) round()
  return { us: Math.round(((performance.now() - t0) * 1000) / rounds), walls: items.length, stay: items.some((x) => x.feet === true) }
}, ROUNDS)

/** stepCost three times, the middle one. */
async function stepCostMid(page) {
  const a = []
  for (let i = 0; i < 3; i++) a.push(await stepCost(page))
  a.sort((x, y) => x.us - y.us)
  return a[1]
}

/** The renderer's programs by name, so a walk that compiles new ones says which. */
const programs = (page) => page.evaluate(() => (window.__gl?.info.programs ?? []).map((p) => `${p.name}#${p.id}`))

const lock = (page, on) => page.evaluate(async (on) => {
  const c = await import('/src/terrain/chunkStay.ts')
  if (on) return c.stayIn(c.chunkHere())
  c.leaveStay()
  return c.stayKey() === null
}, on)

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const rows = []
try {
  for (const n of COUNTS) {
    const LABEL = `n${n}`
    const { ctx, page, sent, socks } = await open(browser, LABEL)
    const laid = await lay(page, n)
    const s = await settle(page, n)
    await page.evaluate(async () => { const ti = (await import('/src/terrain/terrainInput.ts')).terrainInput; ti.pitch = -0.35; ti.yaw = 0.6 })
    // The resolution governor steps down on slow frames: let it finish first.
    await frames(page, 15_000)
    // A walk each way with the lock on and off first, measured by nothing: what comes into view on a walk (the lock's
    // glow wall among it) has its shaders compiled once for the page, which would land on whichever walk came first.
    const had = new Set(await programs(page))
    for (const on of [true, false]) {
      await lock(page, on)
      await page.keyboard.down('w'); await page.waitForTimeout(MS / 2); await page.keyboard.up('w')
      await page.keyboard.down('s'); await page.waitForTimeout(MS / 2); await page.keyboard.up('s')
    }
    const fresh = (await programs(page)).filter((p) => !had.has(p))
    if (fresh.length) console.log(`${LABEL}: programs compiled on the first walks (not measured): ${fresh.join(', ')}`)
    const keep = (what) => (PROFILE ? `${OUT}/${LABEL}-${what}.cpuprofile` : null)
    // Off and on twice each, alternating, so a slow moment of this machine lands on both sides alike.
    const offStill1 = await measured(page, MS, keep('off-still'))
    await page.screenshot({ path: `${OUT}/${LABEL}-off.png` })
    if (!(await lock(page, true))) { console.log(`${LABEL}: PROBLEM: the lock did not go on`); bad++ }
    await frames(page, 3000)
    const onStill1 = await measured(page, MS, keep('on-still'))
    await page.screenshot({ path: `${OUT}/${LABEL}-on.png` })
    await lock(page, false)
    await frames(page, 2000)
    const offStill2 = await measured(page, MS)
    await lock(page, true)
    await frames(page, 2000)
    const onStill2 = await measured(page, MS)
    await lock(page, false)
    const offStill = avg(offStill1, offStill2), onStill = avg(onStill1, onStill2)
    const offStep = await stepCostMid(page)
    await lock(page, true)
    const onStep = await stepCostMid(page)
    await lock(page, false)
    if (offStep.stay || !onStep.stay) { console.log(`${LABEL}: PROBLEM: the lock's wall was not where it should be in the step test`); bad++ }
    const offWalk = await walk(page, MS, keep('off-walk'))
    await lock(page, true)
    const onWalk = await walk(page, MS, keep('on-walk'))
    // Walk up to the chunk's edge, so the still shows the lock wall.
    await page.keyboard.down('w')
    await page.waitForTimeout(7000)
    await page.keyboard.up('w')
    await frames(page, 1500)
    await page.screenshot({ path: `${OUT}/${LABEL}-on-edge.png` })
    if (!(await lock(page, true))) { console.log(`${LABEL}: PROBLEM: the lock let go during the walk`); bad++ }
    await lock(page, false)
    const row = { n: laid.chunks, generated: s.blocks, offStill, onStill, offWalk, onWalk, offStep, onStep, sent: sent(), sockets: [...socks] }
    rows.push(row)
    console.log(`${LABEL}: ${JSON.stringify(row)}`)
    if (sent() !== 0) console.log(`${LABEL}: events answered at the socket (none reached a relay): ${sent()}`)
    await ctx.close()
  }
  console.log('\nframe ms (page work ms a frame), draw calls')
  console.log('| surveyed | still, lock off | still, lock on | walking, lock off | walking, lock on |')
  console.log('|---|---|---|---|---|')
  const cell = (m) => `${m.ms} (${m.busy}), ${m.calls} draws`
  for (const r of rows) console.log(`| ${r.n} | ${cell(r.offStill)} | ${cell(r.onStill)} | ${cell(r.offWalk)} | ${cell(r.onWalk)} |`)
  console.log('\nWALK\'s walls, one round of a step\'s questions (microseconds)')
  console.log('| surveyed | chunks with blocks | walls | lock off | lock on |')
  console.log('|---|---|---|---|---|')
  for (const r of rows) console.log(`| ${r.n} | ${r.generated} | ${r.offStep.walls} | ${r.offStep.us} | ${r.onStep.us} |`)
  writeFileSync(`${OUT}/rows.json`, JSON.stringify(rows, null, 2))
  console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
} finally {
  await browser.close()
}
process.exit(bad ? 1 : 0)
