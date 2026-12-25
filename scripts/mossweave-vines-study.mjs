/**
 * mossweave-vines-study.mjs: STUDY pictures and cost numbers for Mossweave's vines (terrain/mossVines.ts), in a page
 * opened as a player opens it, in LOCAL with a throwaway key; every socket is answered here and every other host is
 * blocked, so nothing reaches a relay.
 *
 *   MODE=shots W=412 node scripts/mossweave-vines-study.mjs http://localhost:5377 <out dir>
 *   MODE=perf N=50 node scripts/mossweave-vines-study.mjs http://localhost:5377 <out dir>
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.argv[2] ?? 'http://localhost:5377'
const OUT = process.argv[3] ?? 'mossweave-vines-study'
const MODE = process.env.MODE ?? 'shots'
mkdirSync(OUT, { recursive: true })
const SIZES = [{ w: 1440, h: 900, touch: false }, { w: 412, h: 915, touch: true }].filter((s) => Number(process.env.W ?? 412) === s.w)
const LOCAL = /^(https?|wss?):\/\/(localhost|127\.0\.0\.1)(:\d+)?\//
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
let sent = 0
for (const size of SIZES) {
  const s = `${size.w}x${size.h}`
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !LOCAL.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (LOCAL.test(ws.url())) { ws.connectToServer(); return }
    ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') { sent++; ws.send(JSON.stringify(['OK', m[1].id, true, ''])) } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(120_000)
  page.on('pageerror', (e) => console.log(`${s} page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|GLSL|program/i.test(m.text())) console.log(`${s} console: ${m.text().slice(0, 900)}`) })
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* none */ } }, [pk, ns])
  if (MODE === 'demo') {
    // What the owner sees on opening the preview link, before any input. A new key is a newcomer, whose tour keeps the blocks off: the tour is ended here, and nothing else is touched.
    await page.goto(`${BASE}/?mosswalls=1&materials=1&mossdemo=1${process.env.VINES ? `&vines=${process.env.VINES}` : ''}`)
    await page.waitForTimeout(12000)
    await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
    await page.waitForTimeout(Number(process.env.WAIT ?? 45000))
    await page.screenshot({ path: `${OUT}/demo-on-opening${process.env.VINES ? `-${process.env.VINES}` : ''}-${s}.png` })
    console.log(s, 'demo', JSON.stringify(await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const d = await import('/src/lib/materials/mossDemo.ts'); const ss = t.terrainSession; return { session: !!ss, stands: ss ? d.demoStands(ss.world, t.offsetOf(ss, t.headNow())) : null, vines: (await import('/src/terrain/mossVines.ts')).vineCount() } })))
    await ctx.close(); continue
  }
  await page.goto(`${BASE}/?mosswalls=1&vines=e`)
  await page.waitForTimeout(12000)
  await page.evaluate(async () => { const tu = (await import('/src/store/useTutorial.ts')).useTutorial; if (tu.getState().active) tu.getState().end('skipped') })
  for (let i = 0; i < 30; i++) {
    await page.evaluate(async (again) => { if (again) await (await import('/src/store/useTerrain.ts')).useTerrain.getState().enter().catch(() => undefined); else (await import('/src/store/padMode.ts')).enterTerrainMode() }, i > 0)
    await page.waitForTimeout(4000)
    if (await page.evaluate(async () => (await import('/src/store/useTerrain.ts')).terrainSession !== null)) break
    console.log(`${s} waiting for the terrain (${i + 1})`)
  }
  await page.waitForTimeout(3000)
  await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const w = t.terrainSession.world
    for (const slot of w.slots) { const b = new Uint8Array(32768); w.setBlocks(slot.key, b.slice(), b); slot.surveyed = true; slot.generated = b.slice(); slot.own = b.slice(); t.terrainSession.surveyedKeys.add(slot.key) }
    t.terrainSession.version++
  })
  await page.waitForTimeout(4000)
  await page.evaluate(async () => { const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState(); t.carry(71, 900); t.carry(1, 1500); (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }) })
  const place = (blocks) => page.evaluate(async (blocks) => {
    const t = await import('/src/store/useTerrain.ts')
    const [hx, hy, hz] = t.offsetOf(t.terrainSession, t.headNow())
    const st = () => t.useTerrain.getState()
    globalThis.__head = [hx, hy, hz]
    let n = 0
    for (const [x, y, z, id] of blocks) {
      if (!st().inventory.hotbar.includes(id)) st().assignSlot(id, 8)
      st().selectSlot(st().inventory.hotbar.indexOf(id))
      if (st().place(null, { cell: [hx + x, hy + y, hz + z], eye: null })) n++
    }
    const inv = st().inventory; st().selectSlot(Math.max(0, inv.hotbar.indexOf(1000)))
    return n
  }, blocks)
  const drag = async (dx, dy) => { await page.evaluate(async ([dx, dy]) => (await import('/src/lib/walkLook.ts')).walkLookBy(dx, dy), [dx, dy]); await page.waitForTimeout(1500) }
  const look = (right, down) => drag((right * size.w) / 360, (down * size.w) / 360)
  const quiet = () => page.evaluate(async () => (await import('/src/store/blueprintUnlock.ts')).useBlueprintUnlock.setState({ queue: [] }))
  const vines = (v) => page.evaluate(async (v) => (await import('/src/terrain/mossVines.ts')).setVineVariant(v), v)
  const clock = (t) => page.evaluate(async (t) => (await import('/src/terrain/mossVines.ts')).holdVineClock(t), t)
  const count = () => page.evaluate(async () => (await import('/src/terrain/mossVines.ts')).vineCount())
  const shot = async (name, clip) => { await page.screenshot({ path: `${OUT}/${name}-${s}.png`, ...(clip ? { clip } : {}) }); console.log(`${s} ${name}`) }
  const scene = []
  const floor = (x0, x1, z0, z1) => { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) scene.push([x, -1, z, 1]) }

  if (MODE === 'piece') {
    floor(-5, 5, -3, 6)
    // One piece placed alone on the rock: the low pad, and its own vines.
    scene.push([0, 0, size.touch ? 2 : 3, 71])
    console.log(s, 'placed', await place(scene), 'of', scene.length)
    await page.waitForTimeout(6000)
    await quiet()
    await page.getByText('LATER', { exact: true }).first().click({ timeout: 3000 }).catch(() => {})
    await clock(2.0)
    await look(0, size.touch ? 22 : 14)
    await vines('off'); await page.waitForTimeout(1200); await shot('piece-before-plain-pad')
    await vines('c'); await page.waitForTimeout(1200); await shot('piece-after-vines')
    await look(0, -(size.touch ? 22 : 14))
    await page.keyboard.press('KeyI'); await page.waitForTimeout(2500); await shot('bag')
    await page.keyboard.press('Escape'); await page.waitForTimeout(800)
    const bar = await page.locator('.hotbar, [class*=hotbar]').first().boundingBox().catch(() => null)
    console.log(s, 'hotbar', JSON.stringify(bar))
    if (bar) await shot('hotbar', { x: Math.max(0, bar.x - 8), y: Math.max(0, bar.y - 8), width: Math.min(size.w, bar.width + 16), height: bar.height + 16 })
  } else if (MODE === 'shots') {
    floor(-6, 6, -10, 6)
    // The column: Mossweave two high, alone on the rock, close ahead.
    for (let y = 0; y <= 1; y++) scene.push([0, y, size.touch ? 2 : 4, 71])
    // The wall, behind you: seven wide and three high, its top row against the sky.
    for (let y = 0; y <= 2; y++) for (let x = -3; x <= 3; x++) scene.push([x, y, Number(process.env.WALLZ ?? (size.touch ? -5 : -8)), 71])
    console.log(s, 'placed', await place(scene), 'of', scene.length)
    await page.waitForTimeout(6000)
    await quiet()
    await page.getByText('LATER', { exact: true }).first().click({ timeout: 3000 }).catch(() => {})
    await clock(2.0)
    if (process.env.DUMP) { const f = await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); return { head: t.offsetOf(t.terrainSession, t.headNow()).map(Number), faces: (await import('/src/terrain/mossVines.ts')).vineFacesNow() } }); console.log(JSON.stringify(f.head)); for (const a of f.faces) for (let i = 0; i < a.length; i += 5) console.log(a.slice(i, i + 5).join(' ')) }
    const only = process.env.V ? process.env.V.split(',') : ['a', 'b', 'c', 'd', 'e', 'off']
    if (!process.env.SKIP_COLUMN) {
      await look(0, Number(process.env.DOWN ?? 6))
      for (const v of only) { await vines(v); await page.waitForTimeout(1200); await shot(`column-${v}`); console.log(s, v, JSON.stringify(await count())) }
      if (process.env.STRIP) {
        await vines(process.env.STRIP)
        const cw = Math.min(size.w, 420), ch = 560
        for (let i = 0; i < 6; i++) { await clock((i * 7.85) / 6); await page.waitForTimeout(900); await shot(`sway-${process.env.STRIP}-${i}`, { x: Math.round(size.w / 2 - cw / 2), y: Math.round(size.h * 0.5 - ch * 0.62), width: cw, height: ch }) }
        await clock(2.0)
      }
      await look(0, -Number(process.env.DOWN ?? 6))
    }
    await look(180, Number(process.env.WDOWN ?? 0))
    for (const v of only) { await vines(v); await page.waitForTimeout(1200); await shot(`wall-${v}`) }
  } else {
    const N = Number(process.env.N ?? 50)
    floor(-14, 14, -2, 10)
    if (N === 50) { for (let y = 0; y < 5; y++) for (let x = -5; x < 5; x++) scene.push([x, y, 4, 71]) }
    else { for (let y = 0; y < 20; y++) for (let x = -12; x <= 12; x++) scene.push([x, y, Number(process.env.WIDEZ ?? 6), 71]) }
    console.log(s, 'placed', await place(scene), 'of', scene.length)
    await page.waitForTimeout(8000)
    await quiet()
    console.log(s, 'head cell', JSON.stringify(await page.evaluate(() => globalThis.__head)))
    if (N !== 50) await look(0, Number(process.env.WLOOK ?? -20))
    await clock(null)
    const cdp = await ctx.newCDPSession(page)
    if (!process.env.WIDE) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.RATE ?? 4) })
    // The renderer, found through the vines' own mesh, and its draws counted over whole frames.
    await page.evaluate(() => { window.__m = { calls: 0, tris: 0, ms: 0 } })
    // Each frame's drawing timed on its own (every render call, then the card made to finish), so other jobs on the machine blur it less; the lowest tenth is the steadiest number.
    const measure = (ms) => page.evaluate(async (ms) => {
      const gl = window.__vineGl
      if (gl && !gl.__counted) { const o = gl.render.bind(gl), c = gl.getContext(); gl.render = (...a) => { const t = performance.now(); o(...a); c.finish(); window.__m.ms += performance.now() - t; window.__m.calls += gl.info.render.calls; window.__m.tris += gl.info.render.triangles }; gl.__counted = true }
      window.__m = { calls: 0, tris: 0, ms: 0 }
      const d = [], draw = []; let last = performance.now(); const t0 = last
      await new Promise((done) => { const f = (t) => { d.push(t - last); last = t; draw.push(window.__m.ms); window.__m.ms = 0; if (t - t0 < ms) requestAnimationFrame(f); else done() }; requestAnimationFrame(f) })
      d.shift(); draw.shift(); d.sort((a, b) => a - b); draw.sort((a, b) => a - b)
      const n = d.length || 1
      return { frames: d.length, median: d[Math.floor(n / 2)], low: d[Math.floor(n * 0.1)], draw: draw[Math.floor(n / 2)], drawLow: draw[Math.floor(n * 0.1)], calls: window.__m.calls / (n + 1), tris: window.__m.tris / (n + 1), found: !!gl }
    }, ms)
    const rows = []
    if (process.env.WIDE) { await clock(2.0); for (const v of process.env.WIDE.split(',')) { await vines(v); await page.waitForTimeout(1500); await shot(`${process.env.NAME ?? `wide-${N}`}-${v}`); console.log(s, v, JSON.stringify(await count())) } }
    const MS = Number(process.env.MS ?? 8000)
    // Each variant twice, off between them, so a drift of the machine shows.
    for (const v of (process.env.WIDE ? [] : ['off', 'b', 'd', 'e', 'off', 'b', 'd', 'e', 'off', 'c', 'a'])) {
      await vines(v); await page.waitForTimeout(1500)
      const r = await measure(MS), c = await count()
      rows.push({ v, rate: Number(process.env.RATE ?? 4), ...c, ...r })
      console.log(s, N, v, JSON.stringify({ ...c, ...r }))
    }
    if (rows.length) writeFileSync(`${OUT}/perf-${N}-${s}.json`, JSON.stringify(rows, null, 1))
  }
  await ctx.close()
}
await browser.close()
console.log(sent === 0 ? 'nothing was sent to a relay' : `SENT ${sent}`)
