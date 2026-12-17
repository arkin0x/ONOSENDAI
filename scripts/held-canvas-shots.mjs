/**
 * held-canvas-shots.mjs: every held thing (the Compiler, the Quarry Charge, the swarm pod's launch panel, a beacon
 * flare, the Genesis shard, a shard of your own) shot idle, in use and on a change of slot, and the page's WebGL
 * contexts, their memory and the frame time measured, so the one shared held canvas (scene/heldStage.tsx) can be
 * checked against the canvas each had before (owner, 2026-12-16: "put all held items into a single shared context").
 *
 * For each screen: TERRAIN in LOCAL mode on a fixed throwaway key (the same spawn each run), every held thing made
 * yours, each chosen in turn on the real clock (as a hand would), then ?diag=1's contexts and memory, and the frame time
 * with the Quarry Charge in hand (it draws every frame: its hub ring turns) and with a block in hand (no held canvas
 * draws). Then the page clock is held (Playwright's clock: rAF and performance.now step only when told) and the CSS
 * motion paused at its start, and each thing is shot: idle; in use (the Compiler's swing at nothing on a stepped
 * clock, the Charge's dip, the remote's lid, arming, blink and salvo, the Genesis shard with the look turned); and the
 * first frame after each change of slot. Every shot twice: the whole screen, and the held layer alone (every other
 * layer filtered out, transparent ground), which scripts/held-canvas-diff.mjs compares pixel for pixel.
 *
 * Math.random is seeded (and seeded again before each swing), so the Compiler's sparks fly the same way each run.
 * Nothing reaches a relay: every other host is refused, every socket answered here, nothing is ever sent on.
 *
 * Usage: start the dev server (npx vite --port 5391), then
 *   node scripts/held-canvas-shots.mjs [http://localhost:5391/] [out dir] [tag]
 * ONLY=1440x900|390x844|884x925 for one screen; SKIP_MEASURE=1 skips the contexts and frame times, MEASURE_ONLY=1 the shots.
 *
 * Compare shots taken with SKIP_MEASURE=1: holding the clock after the measured pass makes performance.now jump, so
 * what eases on a canvas's clock (a halo's share) is caught at a different point from run to run. The Quarry Charge's
 * halos flow, so even two runs of the same code differ by about 800 of its pixels.
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { getPublicKey, nip19 } from 'nostr-tools'

const URL = (process.argv[2] ?? 'http://localhost:5391/').replace(/\/?$/, '/') + '?swarm=1&diag=1'
const OUT = process.argv[3] ?? '/tmp/held-canvas-shots'
const TAG = process.argv[4] ?? 'now'
mkdirSync(OUT, { recursive: true })
// A fixed throwaway key, so each run spawns at the same place and the world behind (and the Genesis gold's sky) is the same.
const SK = Uint8Array.from(Buffer.from('7f3c1d0b9a8e6f5d4c3b2a1908f7e6d5c4b3a29180f7e6d5c4b3a29180f7e6d5', 'hex'))
const PK = getPublicKey(SK); const NS = nip19.nsecEncode(SK)
const SIZES = [
  { name: '1440x900', w: 1440, h: 900, touch: false },
  { name: '390x844', w: 390, h: 844, touch: true },
  { name: '884x925', w: 884, h: 925, touch: true },
].filter((s) => !process.env.ONLY || s.name === process.env.ONLY)
const HELD = '.terrain-held, .terrain-compiler'
const ISOLATE = `html, body, body *:not(:is(${HELD}) *) { background: transparent !important; box-shadow: none !important; }
body *:not(:has(:is(${HELD}))):not(:is(${HELD})):not(:is(${HELD}) *) { filter: opacity(0) !important; }`

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const results = {}
for (const size of SIZES) {
  const ctx = await browser.newContext(size.touch ? { viewport: { width: size.w, height: size.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 } : { viewport: { width: size.w, height: size.h } })
  await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
  await ctx.routeWebSocket(/.*/, (ws) => { if (/^wss?:\/\/(localhost|127\.0\.0\.1)/.test(ws.url())) { ws.connectToServer(); return } ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe'])) }) })
  const page = await ctx.newPage()
  if (size.touch) await (await ctx.newCDPSession(page)).send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }, { name: 'any-hover', value: 'none' }, { name: 'any-pointer', value: 'coarse' }] })
  page.on('pageerror', (e) => console.log(`${size.name} page error: ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error' && /held|WebGL|shader|R3F|three/i.test(m.text())) console.log(`${size.name} console: ${m.text().slice(0, 300)}`) })
  await page.addInitScript(([pk, ns]) => {
    try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
    // mulberry32, seeded: the same sparks each run.
    let s = 1
    Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
    window.__reseed = (n) => { s = n }
  }, [PK, NS])
  await page.goto(URL)
  await page.waitForTimeout(9000)
  for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
  await page.evaluate(async () => {
    const tu = (await import('/src/store/useTutorial.ts')).useTutorial
    if (tu.getState().active) tu.getState().end('skipped')
    const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
    nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
  })
  await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
  const entered = await page.evaluate(async () => {
    await (await import('/src/store/padMode.ts')).enterTerrainMode()
    const t = await import('/src/store/useTerrain.ts')
    if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
    return t.useTerrain.getState().active
  })
  if (!entered) { console.log(`${size.name}: TERRAIN did not open`); await ctx.close(); continue }
  await page.waitForTimeout(4000)
  // Everything held made yours, one slot each: a block, the Compiler, the Charge, the pod, a Glowcore flare, a Genesis
  // shard and a candle stand of your own make.
  const slots = await page.evaluate(async () => {
    const t = await import('/src/store/useTerrain.ts')
    const db = await import('/src/lib/terrain/terrainDb.ts')
    const hs = await import('/src/lib/terrain/hotbarSlots.ts')
    const fi = await import('/src/lib/flare/flareItem.ts')
    const { useWorkshop } = await import('/src/store/useWorkshop.ts')
    let inv = db.withCharges(db.withCompiler(t.useTerrain.getState().inventory, 'made'), 3)
    if (!inv.hotbar.some(db.isPod)) inv = db.withMissiles(db.withPod(inv, 'granted'), 24)
    t.useTerrain.setState({ inventory: inv })
    if (!t.useTerrain.getState().inventory.hotbar.includes(fi.flareSlotOf(42))) t.useTerrain.getState().gainFlare(42)
    inv = t.useTerrain.getState().inventory
    const free = () => inv.hotbar.findIndex((id, i) => !id && !(inv.held ?? [])[i])
    let at = free()
    inv = { ...inv, hotbar: inv.hotbar.map((id, i) => (i === at ? 197 : id)), counts: { ...inv.counts, 197: 5, 5: 9 } }
    const F = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
    const v = [], f = []
    for (const { at: o, size, c } of [{ at: [-3, 0, -3], size: [6, 1, 6], c: [0.55, 0.45, 0.35] }, { at: [-1, 1, -1], size: [2, 26, 2], c: [0.9, 0.85, 0.7] }, { at: [-1, 27, -1], size: [2, 3, 2], c: [1, 0.6, 0.15] }]) {
      const base = v.length
      for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) v.push({ p: [o[0] + x * size[0], o[1] + y * size[1], o[2] + z * size[2]], c })
      for (const tri of F) f.push(tri.map((k) => k + base))
    }
    const made = useWorkshop.getState().addShard({ unit: 0, extent: 64, mode: 'solid', vertices: v, faces: f, up: false, spin: 0 }, 'Candle Stand')
    if (made) await made.saved
    at = free()
    inv = hs.withHeld(inv, { kind: 'shard', id: made.id, name: 'Candle Stand' }, at)
    if (!inv.hotbar.includes(5)) { const b = free(); inv = { ...inv, hotbar: inv.hotbar.map((id, i) => (i === b ? 5 : id)) } }
    t.useTerrain.setState({ inventory: { ...inv, slot: inv.hotbar.indexOf(5) } })
    inv = t.useTerrain.getState().inventory
    return {
      block: inv.hotbar.indexOf(5), compiler: inv.hotbar.indexOf(db.COMPILER_ID), charge: inv.hotbar.indexOf(db.QUARRY_ID), pod: inv.hotbar.findIndex(db.isPod),
      flare: inv.hotbar.indexOf(fi.flareSlotOf(42)), genesis: inv.hotbar.indexOf(197), shard: (inv.held ?? []).findIndex((h) => h?.kind === 'shard'),
    }
  })
  console.log(`${size.name}: slots ${JSON.stringify(slots)}`)
  if (!size.touch && await page.locator('section.panel').first().isVisible().catch(() => false)) { await page.keyboard.press('m'); await page.waitForTimeout(800) }
  await page.getByRole('button', { name: 'Hide panels' }).click({ timeout: 1500, force: true }).catch(() => {})
  await page.mouse.move(size.w / 2, size.h / 2)
  const choose = (slot) => page.evaluate(async (n) => { (await import('/src/store/useTerrain.ts')).useTerrain.getState().selectSlot(n) }, slot)
  const ITEMS = ['compiler', 'charge', 'pod', 'flare', 'genesis', 'shard']
  const out = { slots }

  if (!process.env.SKIP_MEASURE) {
    // As a hand would: each held thing in turn, on the real clock, then the block.
    for (const item of ITEMS) { await choose(slots[item]); await page.waitForTimeout(2500) }
    await choose(slots.block); await page.waitForTimeout(2500)
    const reading = () => page.evaluate(() => {
      const r = JSON.parse(window.__diag.report())
      const row = r.fine.at(-1); const col = (k) => row[r.columns.indexOf(k)]
      const canvases = [...document.querySelectorAll('canvas')].map((c) => ({ w: c.width, h: c.height, cls: c.closest('[class]')?.className?.toString().split(' ')[0] ?? '', gl: !!c.__diagGl }))
      return {
        contextsMade: r.contexts.made, contextsLetGo: r.contexts.letGo, peakCtxHeld: r.peak.ctxHeld,
        ctxHeld: col('ctxHeld'), ctxInDom: col('ctxInDom'), ctxLost: col('ctxLost'),
        glCanvasMB: +(col('glCanvasB') / 1048576).toFixed(2), glMB: +((col('glBufferB') + col('glTextureB') + col('glRbB') + col('glCanvasB')) / 1048576).toFixed(2),
        peakGlMB: +(r.peak.glBytes / 1048576).toFixed(2), heapMB: +(col('heapUsed') / 1048576).toFixed(1),
        renderers: r.renderers.filter((x) => !x.gone).map((x) => `${x.w}x${x.h}@${x.pr}`),
        canvasesInDom: canvases.filter((c) => c.gl).map((c) => `${c.cls}:${c.w}x${c.h}`),
      }
    })
    await page.waitForTimeout(2500)
    out.afterCycle = await reading()
    console.log(`${size.name}: after one pass over every held thing ${JSON.stringify(out.afterCycle)}`)
    // Frame time: rAF deltas over 4 s.
    const frames = () => page.evaluate(() => new Promise((done) => {
      const d = []; let last = performance.now(); const end = last + 4000
      const tick = (now) => { d.push(now - last); last = now; if (now < end) requestAnimationFrame(tick); else { d.sort((a, b) => a - b); done({ n: d.length, p50: +d[Math.floor(d.length / 2)].toFixed(1), p95: +d[Math.floor(d.length * 0.95)].toFixed(1) }) } }
      requestAnimationFrame(tick)
    }))
    await choose(slots.charge); await page.waitForTimeout(1500)
    out.framesCharge = await frames()
    await choose(slots.block); await page.waitForTimeout(1500)
    out.framesBlock = await frames()
    console.log(`${size.name}: frames, Charge in hand ${JSON.stringify(out.framesCharge)}, a block ${JSON.stringify(out.framesBlock)}`)
  }
  if (process.env.MEASURE_ONLY) { results[size.name] = out; await ctx.close(); continue }

  // From here the page clock is held: rAF and performance.now move only when stepped.
  await page.clock.install()
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000)
  const frame = async (n = 1) => { for (let i = 0; i < n; i++) await page.clock.runFor(17); await page.waitForTimeout(400) }
  const still = (ms = 0) => page.evaluate((ms) => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = ms } }, ms)
  // Each shot's held canvases as laid out: the drawing buffer, its CSS size, where it is, and its box's own size.
  out.geometry = {}
  const geometry = () => page.evaluate(() => [...document.querySelectorAll('.terrain-held canvas, .terrain-compiler canvas')].filter((c) => getComputedStyle(c).visibility !== 'hidden').map((c) => {
    const r = c.getBoundingClientRect(), box = c.closest('.terrain-held-charge__view, .terrain-compiler__sway, .terrain-held-pod__sway'), cs = getComputedStyle(box)
    return { buf: `${c.width}x${c.height}`, css: `${c.style.width} ${c.style.height}`, at: `${r.left.toFixed(3)},${r.top.toFixed(3)} ${r.width.toFixed(3)}x${r.height.toFixed(3)}`, box: `${cs.width} ${cs.height}`, held: box.closest('[class*="terrain-held--"], .terrain-compiler')?.className.split(' ').find((k) => k.startsWith('terrain-held--') && k !== 'terrain-held--charge') ?? 'compiler' }
  }))
  const shot = async (name) => {
    out.geometry[name] = await geometry()
    // The halos' flow (scene/glowHalos.ts): a shared uniform, set from the clock of the canvas drawn last.
    out.geometry[name].push(await page.evaluate(async () => { const f = (await import('/src/scene/glowHalos.ts')).haloFlow; return { flow: [...f.a.value.toArray(), ...f.b.value.toArray()].map((x) => x.toFixed(5)).join(',') } }))
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-${name}.png`, timeout: 180_000 })
    const tag = await page.addStyleTag({ content: ISOLATE })
    await page.waitForTimeout(150)
    await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-${name}-held.png`, omitBackground: true, timeout: 180_000 })
    await tag.evaluate((el) => el.remove())
    await page.waitForTimeout(100)
  }
  // The world behind held still too: no walking, the same look.
  for (const item of process.env.SWITCHBACK_ONLY ? [] : ITEMS) {
    // Settled: a canvas made now (one let go of while hidden) compiles its shaders in real time, so frames and waits.
    await choose(slots[item]); for (let i = 0; i < 8; i++) await frame(1)
    await still(0); await frame(1)
    await shot(`${item}-idle`)
    if (item === 'compiler') {
      // F at nothing, on a stepped clock (window.__hammerAt, a dev build's): the downswing and the sparks.
      const S = await page.evaluate(async () => {
        window.__reseed(7)
        const h = await import('/src/terrain/smashHold.ts')
        const S = performance.now(); window.__hammerAt = S; h.useSmashHold.setState({ swingAt: S }); return S
      })
      let t = 0
      for (const at of [200, 420]) {
        while (t < at) { t = Math.min(at, t + 16); await page.evaluate((v) => { window.__hammerAt = v }, S + t); await page.clock.runFor(16) }
        await page.waitForTimeout(400)
        await shot(`compiler-swing-${at}`)
      }
      await page.evaluate(async () => { window.__hammerAt = null; (await import('/src/terrain/smashHold.ts')).useSmashHold.setState({ swingAt: null }) })
      await page.clock.runFor(3000); await frame(2)
    }
    if (item === 'charge') {
      // One placed: the dip, shot at its lowest (40% of 220 ms).
      await page.evaluate(async () => { const t = await import('/src/store/useTerrain.ts'); const inv = t.useTerrain.getState().inventory; t.useTerrain.setState({ inventory: { ...inv, charges: inv.charges - 1 } }) })
      await frame(2); await still(88); await frame(1)
      await shot('charge-dip')
      await still(0)
    }
    if (item === 'pod') {
      // LAUNCH held: the lid open, armed (the toggle and the light), the blink, then the salvo.
      await page.evaluate(() => window.__swarm.holdLaunch())
      let t = 0
      for (const [at, name] of [[160, 'lid'], [1150, 'armed'], [2150, 'blink'], [3150, 'salvo']]) {
        while (t < at) { const step = Math.min(50, at - t); t += step; await page.clock.runFor(step) }
        await page.waitForTimeout(400)
        await shot(`pod-${name}`)
      }
      await page.evaluate(() => window.__swarm.releaseLaunch())
      await page.clock.runFor(1500); await frame(2)
    }
    if (item === 'genesis') {
      // The look turned: the gold's sky turns with it.
      await page.evaluate(async (w) => { (await import('/src/lib/walkLook.ts')).walkLookBy(w * 40 / 360, 0) }, size.w)
      for (let i = 0; i < 8; i++) await frame(1)
      await shot('genesis-turned')
      await page.evaluate(async (w) => { (await import('/src/lib/walkLook.ts')).walkLookBy(-w * 40 / 360, 0) }, size.w)
      for (let i = 0; i < 8; i++) await frame(1)
    }
  }
  // Changes of slot: the first frame after each (no rAF yet, then one), every held thing kept by now.
  for (const [from, to] of process.env.SWITCHBACK_ONLY ? [] : [['compiler', 'charge'], ['charge', 'pod'], ['pod', 'flare'], ['flare', 'genesis'], ['genesis', 'shard'], ['shard', 'compiler'], ['compiler', 'block'], ['block', 'pod']]) {
    await choose(slots[from]); await frame(3); await still(0)
    await choose(slots[to]); await page.waitForTimeout(300); await still(0)
    await shot(`switch-${from}-to-${to}-0`)
    await frame(1); await still(0)
    await shot(`switch-${from}-to-${to}-1`)
  }
  // Put down mid-launch and chosen again (review of #1321): LAUNCH held until the stick is up with its lid open, the
  // block chosen (the hold lets go), 2 s on, the pod chosen again: the first frame after (no rAF yet), then one more.
  // SWITCHBACK_ONLY=1 shoots only this.
  await choose(slots.pod); for (let i = 0; i < 8; i++) await frame(1); await still(0)
  await page.evaluate(() => window.__swarm.holdLaunch())
  for (let t = 0; t < 1500; t += 50) await page.clock.runFor(50)
  await page.waitForTimeout(400)
  await shot('switchback-pod-held')
  await choose(slots.block); await page.waitForTimeout(300)
  for (let t = 0; t < 2000; t += 50) await page.clock.runFor(50)
  await page.waitForTimeout(400); await still(0)
  await choose(slots.pod); await page.waitForTimeout(300); await still(0)
  await shot('switchback-pod-0')
  await frame(1); await still(0)
  await shot('switchback-pod-1')
  await frame(30); await still(0)
  await shot('switchback-pod-settled')
  results[size.name] = out
  await ctx.close()
}
writeFileSync(`${OUT}/${TAG}-results-${SIZES.map((s) => s.name).join("_")}.json`, JSON.stringify(results, null, 2))
await browser.close()
console.log(`done: ${OUT}`)
