/**
 * ship-first-seat.mjs: what the page does in the frames after you first sit down in a ship, and the second time: every
 * WebGL call that takes over a millisecond (shaders built and linked, textures sent, the first draw of each program),
 * the time of each frame, and where the processor's own time goes, by function (Chrome's profiler).
 *
 * Software drawing: a shader's build and first draw are this machine's, not a phone's. The order and the kinds hold.
 * LOCAL only: a throwaway identity, every other host refused, every socket answered here.
 *
 * Three's development check of every shader (its logs read back, each read a wait for all that is still being drawn) is
 * off, as it is in built code: with it on, it is most of the wait, and it is not there for a player. LOGS=1 leaves it on.
 * AHEAD=0: with nothing made ready ahead (lib/ships/look/ahead.ts), as before.
 *
 * TILES=0: a block's little picture (lib/terrain/tiles.ts tileUrl) is not read back from the graphics card, which stands
 * still until all that is being drawn is done, so what is left is the ship's own.
 *
 * SHIP=sailfin: into the Sailfin; the Skiff when left out.
 *
 * GPU=mesa: a full browser window on Mesa's OpenGL (under Xvfb), for KHR_parallel_shader_compile, which the usual
 * software drawing (SwiftShader) does not have. The run says which it got, and fails when asked for it and it is not there.
 * TOUCH=1: a finger comes down in the middle of the work ahead and stays: no shader may be handed over after it.
 *
 *   node scripts/ship-first-seat.mjs http://localhost:5400/ <out dir>
 */
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5400/'
const OUT = process.argv[3] ?? 'ship-first-seat'
const SHIP = process.env.SHIP ?? 'skiff'
mkdirSync(OUT, { recursive: true })
let bad = 0

/** In the page before anything else: times every WebGL call, and says which program a slow draw was drawing with. */
function timing() {
  const P = WebGL2RenderingContext.prototype, T = window.__calls = { on: false, list: [], total: {} }
  const src = new WeakMap(), made = new WeakMap(), drawn = new WeakSet(), cur = new WeakMap()
  const label = (p) => (made.get(p) ?? []).map((s) => { const t = src.get(s) ?? ''; return `${(/#define SHADER_NAME (\S+)/.exec(t) ?? [])[1] ?? '?'}:${t.length}` }).join(' + ')
  for (const name of Object.getOwnPropertyNames(P)) {
    const d = Object.getOwnPropertyDescriptor(P, name)
    if (typeof d?.value !== 'function') continue
    const real = d.value
    P[name] = function (...a) {
      if (name === 'shaderSource') src.set(a[0], String(a[1]))
      if (name === 'attachShader') made.set(a[0], [...(made.get(a[0]) ?? []), a[1]])
      if (name === 'useProgram') cur.set(this, a[0])
      const t0 = performance.now(), r = real.apply(this, a), ms = performance.now() - t0
      const isDraw = name.startsWith('draw') && name !== 'drawBuffers', p = isDraw ? cur.get(this) : name.includes('rogram') ? a[0] : null
      const first = isDraw && p && !drawn.has(p); if (first) drawn.add(p)
      if (T.on) {
        const k = T.total[name] ??= { n: 0, ms: 0 }; k.n++; k.ms += ms
        if (ms > 1 || first || name === 'linkProgram') T.list.push({ at: Math.round(t0 - T.t0), name: first ? `${name} FIRST` : name, ms: Math.round(ms * 10) / 10, arg: name === 'getProgramParameter' ? a[1] : undefined, of: p ? label(p) : name === 'compileShader' ? `${(/#define SHADER_NAME (\S+)/.exec(src.get(a[0]) ?? '') ?? [])[1] ?? '?'}:${(src.get(a[0]) ?? '').length}` : a.filter((x) => typeof x === 'number').slice(0, 6).join(',') })
      }
      return r
    }
  }
}

async function open(browser, given = null) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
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
  await page.addInitScript(timing)
  if (process.env.TILES === '0') await page.addInitScript(() => { const real = HTMLCanvasElement.prototype.toDataURL; HTMLCanvasElement.prototype.toDataURL = function (...a) { return this.width === 16 && this.height === 16 ? 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' : real.apply(this, a) } })
  const sk = given ?? generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {} }, [pk, ns])
  // The resolution stays where a phone starts: the governor hears nothing, from its first frame.
  await page.route(/\/src\/scene\/renderBudget\.ts/, async (route) => { const res = await route.fetch(); await route.fulfill({ response: res, body: `${await res.text()}\n;DprGovernor.prototype.frame = () => null;` }) })
  if (process.env.LOGS !== '1') await page.route(/\/src\/lib\/keepPrograms\.ts/, async (route) => { const res = await route.fetch(), was = await res.text(), body = was.replace(/checkShaderErrors = [^;\n]+/, 'checkShaderErrors = false'); if (body === was) { bad++; console.log('PROBLEM the log check was not found') } await route.fulfill({ response: res, body }) })
  if (process.env.AHEAD === '0') await page.route(/\/src\/lib\/ships\/look\/ahead\.ts/, async (route) => { const res = await route.fetch(), was = await res.text(), body = was.replace('asked.has(kind)', 'true'); if (body === was) { bad++; console.log('PROBLEM the ahead work was not found') } await route.fulfill({ response: res, body }) })
  await page.goto(`${URL}?ship=1`)
  await page.waitForTimeout(12000)
  await page.keyboard.press('Escape')
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 1500 }).catch(() => {})
  return { ctx, page }
}

const go = async (page, noFall) => {
  await page.evaluate(async (noFall) => { (await import('/src/store/padMode.ts')).enterTerrainMode(noFall ? { noFall: true } : undefined) }, noFall)
  for (let i = 0; i < 60 && !(await page.evaluate(async () => !!(await import('/src/store/useTerrain.ts')).terrainSession)); i++) await page.waitForTimeout(1000)
  if (noFall) await page.evaluate(async () => (await import('/src/store/useWalk.ts')).useWalk.getState().setGravity(false))
}

/** Surveyed ground: 'open' as a lone surveyor's (a third of the chunks out to 14, all within 2), 'town' every chunk out to 10. `down`: how many chunks below you. */
const lay = (page, town, down = 1) => page.evaluate(async ([town, down]) => {
  const t = await import('/src/store/useTerrain.ts')
  const { chunkKey, chunkOf } = await import('/src/lib/terrain/coords.ts')
  const cs = (await import('/src/store/useCyberspace.ts')).useCyberspace.getState()
  const s = t.terrainSession, at = t.headNow(), c = chunkOf(at.x, at.y, at.z, cs.plane), R = town ? 10 : 14
  let n = 0
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const near = Math.abs(dx) <= 2 && Math.abs(dz) <= 2
    if (!town && !near && ((dx + 17) * 73 + (dz + 19) * 151) % 97 % 3 !== 0) continue
    const key = chunkKey({ x: c.x + 32n * BigInt(dx), y: c.y - 32n * BigInt(down), z: c.z + 32n * BigInt(dz), plane: cs.plane })
    s.surveyedKeys.add(key); s.revisions.set(key, { revision: 5, surveyed: 1 }); n++
  }
  s.version++
  await t.syncTerrain()
  return n
}, [town, down])

const stats = (page) => page.evaluate(async () => {
  const [f, b, t] = await Promise.all([import('/src/terrain/farTerrain.ts'), import('/src/store/farBuild.ts'), import('/src/store/useTerrain.ts')])
  return { reach: f.farReach(), copies: f.farStats.chunks, quads: f.farStats.quads, missing: f.farStats.missing, waiting: b.farBuildStats.waiting, building: t.terrainSession?.building.size ?? 0 }
})
async function settle(page) {
  let s
  for (let i = 0; i < 100; i++) { await page.waitForTimeout(2000); s = await stats(page); if (i > 3 && s.building === 0 && (s.reach === 0 || (s.waiting === 0 && s.missing === 0))) return s }
  console.log(`NOT settled ${JSON.stringify(s)}`); return s
}
/** Press the ship's slot and watch `ms` of frames. */
const press = (page, ms) => page.evaluate(async ([ms, id]) => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain
  const { pressSlot } = await import('/src/terrain/Hotbar.tsx')
  const { useShip } = await import('/src/store/useShip.ts')
  const i = t.getState().inventory.hotbar.indexOf((await import('/src/lib/ships/shipDef.ts')).shipKind(id).itemId), T = window.__calls
  const watch = async (span, act) => {
    T.list = []; T.total = {}; T.t0 = performance.now(); T.on = true
    const frames = []; let last = T.t0
    let acted = 0
    if (act) { act(); acted = performance.now() - T.t0 }
    while (last - T.t0 < span) { await new Promise((r) => requestAnimationFrame(r)); const n = performance.now(); frames.push([Math.round(last - T.t0), Math.round(n - last)]); last = n }
    T.on = false
    return { acted: Math.round(acted), frames, calls: T.list, total: Object.entries(T.total).map(([k, v]) => [k, v.n, Math.round(v.ms)]).sort((a, b) => b[2] - a[2]).slice(0, 8) }
  }
  const before = await watch(4000, null)
  const during = await watch(ms, () => pressSlot(i))
  return { seated: useShip.getState().seated?.id ?? null, before, during }
}, [ms, SHIP])

/** The processor's time by function while `f` runs: self time, over 8 ms. */
async function profiled(page, f) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start')
  const got = await f()
  const { profile } = await cdp.send('Profiler.stop'); await cdp.detach()
  const by = new Map(profile.nodes.map((n) => [n.id, n])), parent = new Map()
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  const self = new Map(), incl = new Map()
  const nameOf = (n) => `${n.callFrame.functionName || '(anonymous)'} ${n.callFrame.url.replace(/^.*?\/(src|node_modules)\//, '$1/').replace(/\?.*$/, '').slice(-70)}:${n.callFrame.lineNumber + 1}`
  profile.samples.forEach((id, i) => {
    const ms = profile.timeDeltas[i] / 1000, seen = new Set()
    self.set(nameOf(by.get(id)), (self.get(nameOf(by.get(id))) ?? 0) + ms)
    for (let k = id; k !== undefined; k = parent.get(k)) { const n = nameOf(by.get(k)); if (!seen.has(n)) { seen.add(n); incl.set(n, (incl.get(n) ?? 0) + ms) } }
  })
  const top = (m, n) => [...m].filter(([, ms]) => ms > 8).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, ms]) => `${ms.toFixed(0).padStart(6)} ms  ${k}`)
  return { got, self: top(self, 25), incl: top(incl, 70) }
}

const say = (name, { got, self, incl }) => {
  console.log(`\n=== ${name}: seated ${got.seated}`)
  console.log(`longest frames before ${JSON.stringify(got.before.frames.map((f) => f[1]).sort((a, b) => b - a).slice(0, 4))}, after the press ${JSON.stringify([...got.during.frames].sort((a, b) => b[1] - a[1]).slice(0, 5))} [when, ms]; the press itself ${got.during.acted} ms`)
  console.log(`calls before ${JSON.stringify(got.before.total)}\ncalls after ${JSON.stringify(got.during.total)}`)
  for (const c of got.during.calls.filter((c) => c.ms > 4 || c.name === 'linkProgram' || c.name.endsWith('FIRST')).slice(0, 90)) console.log(`  +${String(c.at).padStart(5)} ${String(c.ms).padStart(7)} ms ${c.name}  ${c.of}`)
  console.log(`SELF\n${self.join('\n')}\nWITH WHAT IT CALLS\n${incl.join('\n')}`)
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify(got))
}

const MESA = process.env.GPU === 'mesa'
const xvfb = MESA ? spawn('Xvfb', [':87', '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], { stdio: 'ignore' }) : null
xvfb?.on('error', (e) => { bad++; console.log(`PROBLEM no Xvfb: ${e.message}`) })
if (MESA) await new Promise((r) => setTimeout(r, 3000))
const browser = await (MESA
  ? chromium.launch({ headless: false, env: { ...process.env, DISPLAY: ':87', LIBGL_ALWAYS_SOFTWARE: '1' }, args: ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist'] })
  : chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }))
try {
  const { page } = await open(browser)
  const gpu = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), d = gl?.getExtension('WEBGL_debug_renderer_info'); return { parallel: !!gl?.getExtension('KHR_parallel_shader_compile'), renderer: gl && d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : null } })
  console.log(`GPU ${JSON.stringify(gpu)}`)
  if (MESA && !gpu.parallel) { bad++; console.log('PROBLEM no KHR_parallel_shader_compile here') }
  // The frames while nobody touches anything, from here to the press: what the ship made ready ahead (lib/ships/look/ahead.ts) takes.
  await page.evaluate(() => {
    const T = window.__calls; T.list = []; T.total = {}; T.t0 = performance.now(); T.on = true
    const W = window.__wait = { frames: [], on: true }; let last = T.t0
    const f = () => { const n = performance.now(); W.frames.push([Math.round(last - T.t0), Math.round(n - last)]); last = n; if (W.on) requestAnimationFrame(f) }
    requestAnimationFrame(f)
  })
  await go(page, true)
  console.log(`laid ${await lay(page, false)} chunks`); await settle(page)
  if (process.env.TOUCH === '1') {
    // Once the first of the ship's own shaders is under way.
    const n0 = await page.evaluate(() => window.__calls.list.filter((c) => c.name === 'linkProgram').length)
    for (let i = 0; i < 300 && await page.evaluate((n) => window.__calls.list.filter((c) => c.name === 'linkProgram').length <= n, n0); i++) await page.waitForTimeout(100)
    const at = await page.evaluate(() => { window.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9 })); return Math.round(performance.now() - window.__calls.t0) })
    await page.waitForTimeout(15000)
    const after = await page.evaluate((at) => window.__calls.list.filter((c) => c.name === 'linkProgram' && c.at > at).map((c) => c.of), at)
    console.log(`TOUCHED at ${at} ms; shaders handed over after it: ${JSON.stringify(after)}`)
    if (after.length) { bad++; console.log('PROBLEM the work went on under a finger') }
    await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9 })))
  }
  await page.waitForTimeout(Number(process.env.IDLE ?? 40000))
  const wait = await page.evaluate(() => { window.__wait.on = false; const T = window.__calls; T.on = false; return { frames: window.__wait.frames, links: T.list.filter((c) => c.name === 'linkProgram' || c.ms > 20) } })
  console.log(`while waiting: longest frames ${JSON.stringify([...wait.frames].sort((a, b) => b[1] - a[1]).slice(0, 12))} [when, ms]`)
  for (const c of wait.links.slice(0, 120)) console.log(`  +${String(c.at).padStart(6)} ${String(c.ms).padStart(7)} ms ${c.name}${c.arg ? ` ${c.arg === 0x91B1 ? 'COMPLETION_STATUS' : c.arg === 0x8B82 ? 'LINK_STATUS' : c.arg}` : ''}  ${c.of}`)
  say('first', await profiled(page, () => press(page, 9000)))
  await page.screenshot({ path: `${OUT}/seated.png` })
  // Out again, and in: what is left is not first-time work.
  await press(page, 6000)
  say('second', await profiled(page, () => press(page, 9000)))
} finally { await browser.close(); xvfb?.kill() }
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
