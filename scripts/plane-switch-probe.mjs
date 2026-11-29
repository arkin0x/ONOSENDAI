/**
 * plane-switch-probe.mjs: the plane switched (P, the D-SPACE / I-SPACE
 * button) in every context the app offers one, offline, in one browser
 * (2026-11-29, "switching planes can cause crashes").
 *
 * Every context is set up through the app's own stores and actions, then the
 * plane is switched slowly (a frame or more between) and then fast (50 in a
 * row), and the page is checked for a thrown error, a crash note on screen,
 * a lost WebGL context, frames that stopped, heap growth and the renderer's
 * geometries, textures and programs. A context lost on a canvas no longer in
 * the page is R3F letting go of an unmounted Canvas (forceContextLoss), not
 * a loss: only a canvas still on screen counts. A page that stops answering
 * for 30 s has its main thread paused (CDP) and the stack printed: that is
 * how EARTH then I-SPACE was found stuck in StopField.
 *
 * LOCAL from the first frame, every relay the in-process one, and no request
 * leaves the machine: anything not on localhost is aborted.
 *
 * Usage: a fresh dev server (`npx vite --port 5297`), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright \
 *   node scripts/plane-switch-probe.mjs http://127.0.0.1:5297 <out dir> [ctx,ctx] [mint]
 * SEED=<events.json> fills the relay (scripts/smoke-seed); HEADERS=<dir> serves
 * the hyperspace line's header blobs from a local copy and adds the contexts
 * that need the line; HOW=none is the control (the same time, no switch);
 * `mint` starts as a first arrival and walks every tutorial step instead.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19, matchFilter } from 'nostr-tools'

const [base, out, only, mintArg] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mint = mintArg === 'mint'

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info', '--js-flags=--expose-gc'] })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const store = process.env.SEED ? JSON.parse(fs.readFileSync(process.env.SEED, 'utf8')) : []
console.log('seed events', store.length)
const subs = new Set()
let blocked = 0
// The hyperspace line's header blobs, from a local copy (HEADERS=<dir>): never fetched.
const HEADERS = process.env.HEADERS
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => {
  const u = r.request().url()
  const hit = HEADERS && u.match(/^https:\/\/raw\.githubusercontent\.com\/arkin0x\/nth\/headers-v1\/([\w.-]+)$/)
  if (hit && fs.existsSync(path.join(HEADERS, hit[1]))) return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(path.join(HEADERS, hit[1])) })
  blocked++; return r.abort()
})
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return }
  const mine = new Map()
  ws.onClose(() => { for (const s of mine.values()) subs.delete(s) })
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') {
      const [, id, ...filters] = m
      for (const f of filters) for (const ev of store.filter((e) => matchFilter(f, e)).slice(0, f.limit ?? 500)) ws.send(JSON.stringify(['EVENT', id, ev]))
      ws.send(JSON.stringify(['EOSE', id]))
      const s = { ws, id, filters }; mine.set(id, s); subs.add(s)
    } else if (m[0] === 'CLOSE') { const s = mine.get(m[1]); if (s) { subs.delete(s); mine.delete(m[1]) } }
    else if (m[0] === 'EVENT') {
      const ev = m[1]; store.push(ev)
      ws.send(JSON.stringify(['OK', ev.id, true, '']))
      for (const s of subs) if (s.filters.some((f) => matchFilter(f, ev))) s.ws.send(JSON.stringify(['EVENT', s.id, ev]))
    } else if (m[0] === 'AUTH') ws.send(JSON.stringify(['OK', m[1].id, true, '']))
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
  })
})
const page = await ctx.newPage()
const sk = generateSecretKey()
const pk = getPublicKey(sk)
await page.addInitScript(([pk, ns]) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    if (ns) { localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) }
  } catch {}
  window.__lost = []
  const orig = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (...a) {
    if (!this.__watched) { this.__watched = true; this.addEventListener('webglcontextlost', () => { if (this.isConnected) window.__lost.push(`${a[0]} ${this.width}x${this.height} at ${Math.round(performance.now())}`); else window.__unmounted = (window.__unmounted || 0) + 1 }) }
    return orig.apply(this, a)
  }
  window.__frames = 0
  const tick = () => { window.__frames++; requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
}, [pk, mint ? null : nip19.nsecEncode(sk)])
const errors = []
const IGNORE = /Failed to fetch|ERR_|net::|favicon|WebSocket|status of 4\d\d|Failed to load resource/
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message} @ ${(e.stack || '').split('\n').slice(1, 4).join(' | ')}`))
page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) errors.push(`console: ${m.text().slice(0, 600)}`) })
page.on('crash', () => errors.push('PAGE CRASHED'))
const cdp = await ctx.newCDPSession(page)

/** The main thread's stack, read by pausing it (CDP Debugger.pause works while JS is busy): where a frozen page is stuck. */
async function hangDump(why) {
  try {
    await cdp.send('Debugger.enable')
    const paused = new Promise((r) => cdp.once('Debugger.paused', r))
    await cdp.send('Debugger.pause')
    const p = await Promise.race([paused, sleep(10_000).then(() => null)])
    if (!p) { console.log(`HANG (${why}): could not pause`); return }
    const frames = p.callFrames.slice(0, 30).map((f) => `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}:${f.location.lineNumber + 1}`)
    console.log(`HANG (${why}) main thread at:\n     ${frames.join('\n     ')}`)
    fs.appendFileSync(path.join(out, 'hangs.txt'), `${why}\n${frames.join('\n')}\n\n`)
    await cdp.send('Debugger.resume')
    await cdp.send('Debugger.disable')
  } catch (e) { console.log(`HANG (${why}): ${e.message}`) }
}
/** page.evaluate, with the stack dumped when the page does not answer in 30 s. */
async function guarded(p, why) {
  let done = false
  const t = setTimeout(() => { if (!done) void hangDump(why) }, 30_000)
  try { return await p } finally { done = true; clearTimeout(t) }
}
const ev = (fn, arg) => guarded(page.evaluate(fn, arg), 'evaluate')
const S = (expr) => guarded(page.evaluate((expr) => (0, eval)(`(s) => ${expr}`)(window.__store.getState()), expr), 'S ' + expr)
/** Run `body` in the page with the app's modules: m(path) imports one. */
const run = (body) => guarded(page.evaluate(async (body) => { const m = (p) => import(p); return await (0, eval)(`(async (m) => { ${body} })`)(m) }, body), body.slice(0, 120))
const waitFor = async (fn, ms, every = 250) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true } catch {} await sleep(every) } return false }

async function heap() {
  try { await cdp.send('HeapProfiler.collectGarbage') } catch {}
  return ev(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1)
}
/** The main renderer's GPU objects: geometries, textures, programs. */
async function gpu() { return ev(() => { const g = window.__gl; return g ? [g.info.memory.geometries, g.info.memory.textures, g.info.programs?.length ?? -1] : null }).catch(() => null) }
async function framesIn(ms) { const a = await ev(() => window.__frames); await sleep(ms); return (await ev(() => window.__frames)) - a }
async function crashText() { return ev(() => [...document.querySelectorAll('.crash')].map((e) => e.innerText.slice(0, 600)).join(' || ')) }

/** Switch the plane: slow (a pause between) then 50 fast. `how`: 'store' | 'key' | 'button'. */
async function toggles(how = process.env.HOW || 'store') {
  // 'none': the control, the same time with no switch.
  if (how === 'none') { await sleep(6 * 450 + 2500 + 1000); return }
  const one = async () => {
    if (how === 'key') await page.keyboard.press('p')
    else await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().togglePlane()`)
  }
  for (let i = 0; i < 6; i++) { await one(); await sleep(450) }
  if (how === 'key') { for (let i = 0; i < 50; i++) await page.keyboard.press('p') }
  else await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; for (let i = 0; i < 50; i++) { cs.getState().togglePlane(); if (i % 5 === 4) await new Promise((r) => requestAnimationFrame(r)) }`)
  await sleep(2500)
}

const results = []
async function context(name, setup, { how = process.env.HOW || 'store', teardown = null, limitMs = 180_000 } = {}) {
  if (only && !only.split(',').includes(name)) return
  const before = errors.length
  const lostBefore = await ev(() => window.__lost.length).catch(() => 0)
  let note = ''
  let ok = true
  const h0 = await heap()
  const g0 = await gpu()
  try {
    const r = await Promise.race([(async () => {
      const s = setup ? await setup() : true
      if (s === false || typeof s === 'string') { note = `setup: ${s}`; return 'skip' }
      const p0 = await S('[s.plane, s.anchorPlane, s.headPlane, s.atHead()]')
      await toggles(how)
      const p1 = await S('[s.plane, s.anchorPlane, s.headPlane, s.atHead()]')
      note = `planes before ${JSON.stringify(p0)} after ${JSON.stringify(p1)}`
      return 'ran'
    })(), sleep(limitMs).then(() => { throw new Error(`timed out after ${limitMs / 1000} s`) })])
    if (r === 'skip') ok = null
  } catch (e) { ok = false; note += ` THREW ${e.message.split('\n')[0].slice(0, 300)}` }
  const fr = await framesIn(1000).catch(() => -1)
  const h1 = await heap().catch(() => -1)
  const g1 = await gpu()
  const crash = await crashText().catch(() => 'page gone')
  const lost = await ev((n) => window.__lost.slice(n), lostBefore).catch(() => ['?'])
  const errs = errors.slice(before)
  if (errs.length || crash || lost.length || fr < 2) ok = ok === null ? null : false
  try { await page.screenshot({ path: path.join(out, `${name}.png`) }) } catch {}
  if (teardown) { try { await teardown() } catch (e) { errs.push(`teardown: ${e.message.slice(0, 200)}`) } }
  const row = { name, ok, note, frames1s: fr, heapMB: [h0, h1], gpu: [g0, g1], crash, lost, errors: errs.slice(0, 6) }
  results.push(row)
  console.log(`${ok === null ? 'SKIP' : ok ? 'PASS' : 'FAIL'} ${name}: ${note} frames/s ${fr} heap ${h0}->${h1} MB gpu ${JSON.stringify(g0)}->${JSON.stringify(g1)}${crash ? ' CRASHNOTE ' + crash.slice(0, 300) : ''}${lost.length ? ' LOST ' + lost.join(',') : ''}${errs.length ? '\n   ' + errs.slice(0, 4).join('\n   ') : ''}`)
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
}

const home = async () => {
  await run(`
    const pm = await m('/src/store/padMode.ts'); const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace
    const t = (await m('/src/store/useTerrain.ts')).useTerrain
    if (t.getState().active) await t.getState().exit()
    if (cs.getState().walking) pm.leaveWalk()
    const s = cs.getState(); if (s.spectate) s.endSpectate(); if (s.focus) s.clearFocus(); if (s.exploreIndex !== null) s.explore(null)
    const e = await m('/src/hooks/useEscape.ts'); for (let i = 0; i < 8 && e.modalUp(); i++) { e.escapeTop(); await new Promise((r) => setTimeout(r, 120)) }
    const now = cs.getState(); if (now.plane !== now.headPlane) now.setPlane(now.headPlane)
  `)
  await sleep(600)
}

page.setDefaultNavigationTimeout(120_000)
await page.goto(base, { waitUntil: 'domcontentloaded' })
await page.evaluate(() => { Error.stackTraceLimit = 40 })
const booted = await waitFor(() => page.locator('.touchops__commit').count().then((n) => n > 0), 90_000)
console.log('booted', booted, 'live', await S('s.live').catch(() => '?'))
await sleep(4000)

const hop = async (key) => {
  const n0 = await S('s.events.length')
  await page.keyboard.press(key); await sleep(250)
  await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().commit()`)
  return waitFor(() => S(`s.events.length > ${n0} && s.proof.status !== 'computing'`), 90_000)
}

await context('boot-idle-key', null, { how: 'key' })
if (mint) {
  const steps = ['welcome', 'box', 'open', 'take', 'to-plot', 'plant', 'bud', 'inventory', 'to-course', 'walk', 'gravity', 'run', 'finish', 'workshop', 'choice', 'earth', 'earth-look', 'earth-pick', 'earth-board', 'earth-ride', 'agents', 'friend', 'build-place', 'straylight', 'straylight-identity', 'straylight-open', 'terrain-open', 'terrain-survey', 'terrain-mine', 'terrain-pick', 'terrain-place', 'terrain-build', 'terrain-done', 'done']
  console.log('tutorial active', await run(`return (await m('/src/store/useTutorial.ts')).useTutorial.getState().active`))
  for (const id of steps) {
    await context(`tutorial-${id}`, async () => {
      await run(`const t = (await m('/src/store/useTutorial.ts')).useTutorial.getState(); if (!t.active) t.start(); (await m('/src/store/useTutorial.ts')).useTutorial.getState().goTo(${JSON.stringify(id)})`)
      await sleep(2500)
    })
  }
  console.log('blocked requests:', blocked)
  await browser.close()
  process.exit(0)
}
// The owner's first ask: switching planes while viewing Earth.
const viewEarth = () => run(`(await m('/src/hud/HyperspacePanel.tsx')).viewEarth()`)
await context('earth-once', async () => {
  await viewEarth(); await sleep(3000)
  await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().togglePlane()`)
  await sleep(3000)
}, { teardown: home })
await context('earth-rapid', async () => { await viewEarth(); await sleep(3000) }, { teardown: home })
await context('earth-rapid-key', async () => { await viewEarth(); await sleep(3000) }, { how: 'key', teardown: home })
await context('earth-loading', async () => {
  // Toggled in the same task as EARTH, and every frame while it flies in.
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; (await m('/src/hud/HyperspacePanel.tsx')).viewEarth(); for (let i = 0; i < 40; i++) { cs.getState().togglePlane(); await new Promise((r) => requestAnimationFrame(r)) }`)
}, { teardown: home })
await context('earth-from-ispace', async () => {
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; cs.getState().setPlane(1)`)
  await sleep(1000)
  await viewEarth(); await sleep(200)
}, { teardown: home })
await context('hop-zoom0', async () => { await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.setState({ scaleExp: 0 })`) })
await context('hop-zoom10', async () => { await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.setState({ scaleExp: 10 })`) })
await context('hop-zoom52-earth', async () => { await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.setState({ scaleExp: 52 })`) })
await context('hop-zoom84-cube', async () => { await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.setState({ scaleExp: 84 })`) }, { teardown: () => run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.setState({ scaleExp: 0 })`) })
await context('after-hops', async () => { if (!await hop('d')) return 'first hop did not land'; if (!await hop('w')) return 'second hop did not land' })
await context('mid-proof', async () => {
  await page.keyboard.press('a'); await sleep(200)
  await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().commit()`)
  await sleep(150)
}, { teardown: async () => { await waitFor(() => S(`s.proof.status !== 'computing'`), 90_000) } })
await context('button-viewmenu', async () => {
  // The ViewMenu opens from the compass.
  const n = await page.locator('.viewmenu__op').count()
  if (n === 0) { await page.locator('.compass-3d--tappable').first().dispatchEvent('pointerdown').catch(() => {}); await sleep(200); await page.locator('.compass-3d--tappable').first().dispatchEvent('pointerup').catch(() => {}); await sleep(500) }
  return (await page.locator('.viewmenu__op').count()) > 0 || 'view menu did not open'
}, { how: 'store' })
await context('walk-fluid-gravity', async () => {
  await home()
  await run(`(await m('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true }); (await m('/src/store/padMode.ts')).enterWalk()`)
  await sleep(1500)
  if (!await S('s.walking')) return 'not walking'
  await run(`const w = (await m('/src/store/useWalk.ts')).useWalk.getState(); if (!w.gravity) w.setGravity(true)`)
  for (let i = 0; i < 4; i++) { await page.keyboard.down('w'); await sleep(250); await page.keyboard.up('w') }
}, { how: 'key' })
await context('walk-fluid-nogravity', async () => {
  await run(`const w = (await m('/src/store/useWalk.ts')).useWalk.getState(); w.setGravity(false)`)
  await page.keyboard.down('d'); await sleep(400); await page.keyboard.up('d')
})
await context('walk-step-gravity', async () => {
  await home()
  await run(`(await m('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: false }); (await m('/src/store/padMode.ts')).enterWalk()`)
  await sleep(1500)
  if (!await S('s.walking')) return 'not walking'
  await run(`const w = (await m('/src/store/useWalk.ts')).useWalk.getState(); w.setGravity(true)`)
  for (let i = 0; i < 4; i++) { await page.keyboard.press('w'); await sleep(120) }
})
await context('walk-step-backlog', async () => {
  // Steps queued and not yet proved, switching while they land.
  await run(`const w = (await m('/src/store/useWalk.ts')).useWalk.getState(); w.setGravity(false)`)
  for (const k of ['w', 'a', 'w', 'd', 'w', 'a', 'w', 'd']) { await page.keyboard.press(k); await sleep(60) }
}, { teardown: async () => { await waitFor(() => run(`return (await m('/src/store/useWalk.ts')).useWalk.getState().behind === 0`), 120_000, 500); await run(`(await m('/src/store/fluidSwitch.ts')).useFluidWalk.setState({ on: true })`) } })

const terrainIn = async () => {
  await home()
  const ok = await run(`return (await m('/src/store/padMode.ts')).enterTerrainMode()`)
  await waitFor(() => run(`const t = (await m('/src/store/useTerrain.ts')); return t.useTerrain.getState().active && !t.useTerrain.getState().loading`), 30_000)
  return ok
}
await context('terrain-unsurveyed', async () => { if (!await terrainIn()) return 'terrain did not open' })
await context('terrain-surveyed', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  const r = await run(`const t = await m('/src/store/useTerrain.ts'); const k = t.surveyTarget(); if (!k) return 'no survey target'; await t.useTerrain.getState().survey(k); return t.terrainSession?.world.slotByKey(k)?.surveyed ? true : 'not surveyed'`)
  if (r !== true) return r
  await sleep(1500)
})
await context('terrain-mining', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  // Mine a few blocks below the feet, switching right after each.
  await run(`
    const t = await m('/src/store/useTerrain.ts'); const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace
    const s = t.terrainSession; if (!s) return
    for (let i = 0; i < 4; i++) { t.useTerrain.getState().mine({ cell: [0, -1 - i, 0], normal: [0, 1, 0], distance: 1 }); cs.getState().togglePlane(); await new Promise((r) => requestAnimationFrame(r)); cs.getState().togglePlane() }
  `)
})
await context('terrain-survey-card', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  const k = await run(`const t = await m('/src/store/useTerrain.ts'); return t.cardChunkHere()`)
  if (!k) return 'no card chunk here'
  await run(`(await m('/src/terrain/surveyCard.ts')).openSurveyCard(${JSON.stringify(k)})`)
  await sleep(1200)
}, { teardown: () => run(`(await m('/src/terrain/surveyCard.ts')).closeSurveyCard()`) })
await context('terrain-survey-hold', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  await run(`(await m('/src/terrain/surveyHold.ts')).startSurveyHold(() => {})`)
  await sleep(300)
}, { teardown: () => run(`const h = await m('/src/terrain/surveyHold.ts'); h.useSurveyHold.setState({ since: null, key: null })`) })
await context('terrain-develop-hold', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  await run(`const h = await m('/src/terrain/surveyHold.ts'); h.startSurveyHold(() => {}, performance.now(), null, () => {}); h.switchSurveyHold('develop')`)
  await sleep(300)
}, { teardown: () => run(`const h = await m('/src/terrain/surveyHold.ts'); h.useSurveyHold.setState({ since: null, key: null })`) })
await context('terrain-smash-hold', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  await run(`const t = await m('/src/store/useTerrain.ts'); t.useTerrain.getState().gainCompiler(); t.useTerrain.getState().selectSlot(0); (await m('/src/terrain/smashHold.ts')).startSmashHold([0, -1, 2], 3000, false, () => true)`)
  await sleep(300)
}, { teardown: () => run(`(await m('/src/terrain/smashHold.ts')).cancelSmashHold()`) })
await context('terrain-quarry-fuse', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  const r = await run(`const t = await m('/src/store/useTerrain.ts'); t.useTerrain.getState().gainCharges(7); const q = (await m('/src/store/useQuarry.ts')).useQuarry; const ok = q.getState().arm([0, -1, 1]); return ok || 'quarry did not arm'`)
  if (r !== true) return r
  await sleep(300)
})
await context('terrain-prize-drops', async () => {
  if (!await terrainIn()) return 'terrain did not open'
  await sleep(4000) // the fuse above goes off; its drops orbit
  const n = await run(`const q = (await m('/src/store/useQuarry.ts')).useQuarry.getState(); return JSON.stringify(Object.keys(q).filter((k) => Array.isArray(q[k])).map((k) => [k, q[k].length]))`)
  console.log('   quarry arrays', n)
}, { teardown: home })

await context('view-viewat', async () => {
  await home()
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; const p = cs.getState().position; cs.getState().viewAt({ x: p.x + 1000n, y: p.y, z: p.z }, cs.getState().headPlane, 'PROBE')`)
  await sleep(1000)
  return (await S('s.atHead()')) === false || 'still at head'
})
await context('view-free-pad', async () => {
  await home()
  await run(`(await m('/src/store/padMode.ts')).switchMode('view')`)
  await sleep(800)
  await page.keyboard.press('d'); await page.keyboard.press('d')
})
await context('spectate', async () => {
  await home()
  const other = getPublicKey(generateSecretKey())
  await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().beginSpectate(${JSON.stringify(other)})`)
  await sleep(1500)
})
await context('explore-index', async () => {
  await home()
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; cs.getState().explore(0)`)
  await sleep(1000)
  return (await S('s.exploreIndex')) !== null || 'no explore index (no chain?)'
})
await context('earth-view', async () => {
  await home()
  await run(`(await m('/src/hud/HyperspacePanel.tsx')).viewEarth()`)
  await sleep(1500)
})
await context('workshop-open', async () => {
  await home()
  await run(`(await m('/src/store/useWorkshop.ts')).useWorkshop.getState().openWorkshop()`)
  await sleep(2500)
}, { teardown: home })
await context('scrubber-open', async () => {
  await home()
  await page.keyboard.press('l'); await sleep(1500)
}, { teardown: async () => { await page.keyboard.press('l'); await home() } })
await context('tv-mode', async () => {
  await home()
  const r = await run(`return (await m('/src/store/useTv.ts')).useTv.getState().start()`)
  await sleep(5000)
  return r !== false || 'tv did not start'
}, { teardown: async () => { await run(`const t = (await m('/src/store/useTv.ts')).useTv.getState(); t.stop?.()`); await sleep(1500) } })

await context('identity-switch', async () => {
  await home()
  const ns2 = nip19.nsecEncode(generateSecretKey())
  // The switch and the plane flips interleaved: the switch is not awaited.
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; const p = cs.getState().useLogin(${JSON.stringify(ns2)}); for (let i = 0; i < 20; i++) { cs.getState().togglePlane(); await new Promise((r) => setTimeout(r, 30)) } await p`)
  await sleep(2000)
})
await context('live-mode', async () => {
  await home()
  await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().setLive(true)`)
  await sleep(2000)
}, { teardown: () => run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().setLive(false)`) })
await context('live-walk-backlog', async () => {
  await home()
  await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().setLive(true); (await m('/src/store/padMode.ts')).enterWalk()`)
  await sleep(1200)
  await run(`(await m('/src/store/useWalk.ts')).useWalk.getState().setGravity(false)`)
  for (const k of ['w', 'a', 'w', 'd', 'w', 'a']) { await page.keyboard.down(k); await sleep(200); await page.keyboard.up(k) }
}, { teardown: async () => { await home(); await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().setLive(false)`) } })
await context('stress-500', async () => {
  await home()
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; for (let i = 0; i < 500; i++) cs.getState().togglePlane()`)
  await sleep(1500)
})

const ARKINOX = 'e8ed3798c6ffebffa08501ac39e271662bfd160f688f94c45d692d8767dd345a'
if (HEADERS) {
  const lineIn = () => waitFor(() => run(`return (await m('/src/store/useHyperspace.ts')).getStopIndex().size > 900000`), 300_000, 3000)
  await context('line-earth', async () => {
    await home()
    if (!await lineIn()) return 'the line never loaded'
    await run(`(await m('/src/hud/HyperspacePanel.tsx')).viewEarth()`)
    await sleep(4000)
  }, { teardown: home })
  await context('line-earth-loading', async () => {
    await home()
    await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; (await m('/src/hud/HyperspacePanel.tsx')).viewEarth(); for (let i = 0; i < 40; i++) { cs.getState().togglePlane(); await new Promise((r) => requestAnimationFrame(r)) }`)
  }, { teardown: home })
  await context('line-scrubber-block', async () => {
    await home()
    await run(`const h = (await m('/src/store/useHyperspace.ts')).useHyperspace.getState(); h.setScrubHeight(971270)`)
    await sleep(4000)
  }, { teardown: async () => { await run(`(await m('/src/store/useHyperspace.ts')).closeScrubber(); (await m('/src/store/useHyperspace.ts')).exitHyperspaceView()`); await home() } })
  await context('line-cyberspace-view', async () => {
    await home()
    await run(`(await m('/src/hud/HyperspacePanel.tsx')).viewCyberspace()`)
    await sleep(4000)
  }, { teardown: home })
}
await context('build-mode', async () => {
  await home()
  await run(`(await m('/src/store/useBuilder.ts')).useBuilder.getState().enter('build')`)
  await sleep(1500)
  return await run(`return (await m('/src/store/useBuilder.ts')).useBuilder.getState().active`) || 'build did not open'
}, { teardown: async () => { await run(`(await m('/src/store/useBuilder.ts')).useBuilder.getState().exit()`); await home() } })
await context('scan-mode', async () => {
  await home()
  await run(`(await m('/src/store/padMode.ts')).switchMode('view'); (await m('/src/store/useScan.ts')).useScan.getState().enter()`)
  await sleep(1500)
}, { teardown: async () => { await run(`(await m('/src/store/useScan.ts')).useScan.getState().exit()`); await home() } })
await context('nearby-open', async () => {
  await home()
  await run(`(await m('/src/store/useShards.ts')).useShards.getState().setNearbyOpen(true)`)
  await sleep(1500)
}, { teardown: home })
await context('blueprint-open', async () => {
  await home()
  await run(`(await m('/src/store/useBlueprintTool.ts')).useBlueprintTool.setState({ open: true })`)
  await sleep(1500)
}, { teardown: async () => { await run(`(await m('/src/store/useBlueprintTool.ts')).useBlueprintTool.setState({ open: false })`); await home() } })
await context('spectate-arkinox', async () => {
  await home()
  await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().beginSpectate(${JSON.stringify(ARKINOX)})`)
  await waitFor(() => S(`s.spectate && s.spectate.status !== 'loading'`), 60_000, 1000)
  await sleep(3000)
  console.log('   spectate status', await S('s.spectate && s.spectate.status'))
}, { teardown: home })
await context('view-arkinox-head', async () => {
  await home()
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; cs.getState().beginSpectate(${JSON.stringify(ARKINOX)})`)
  await waitFor(() => S(`s.spectate && s.spectate.status !== 'loading'`), 60_000, 1000)
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; cs.getState().driveHere('PROBE', true)`)
  await sleep(4000)
}, { teardown: home })
await context('view-arkinox-head-walk', async () => {
  // Walk into his place: VIEW HERE, then WALK from home is not there; spectate, viewHere, then walk at own head.
  await home()
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; cs.getState().beginSpectate(${JSON.stringify(ARKINOX)})`)
  await waitFor(() => S(`s.spectate && s.spectate.status !== 'loading'`), 60_000, 1000)
  await run(`const cs = (await m('/src/store/useCyberspace.ts')).useCyberspace; cs.getState().explore(0)`)
  await sleep(3000)
}, { teardown: home })
// Last: boarding leaves the chain on the line.
await context('board-transit', async () => {
  await home()
  const r = await run(`return await (await m('/src/store/useCyberspace.ts')).useCyberspace.getState().boardHyperspace()`)
  await sleep(1500)
  return (await S('s.transit !== null')) || `did not board: ${r}`
}, { teardown: async () => { await run(`(await m('/src/store/useCyberspace.ts')).useCyberspace.getState().cancelTransit()`); await home() } })
console.log('blocked requests:', blocked)
fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
await browser.close()
