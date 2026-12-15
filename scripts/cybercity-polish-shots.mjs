/**
 * cybercity-polish-shots.mjs: before and after shots of two owner fixes (arkinox, 2026-12-14), offline:
 *   - Fluid WALK back on: the paused tag beside the CHAIN chip, then GRAVITY ON's toast and fluid coming back on by
 *     itself (the owner's phone: the old "Fluid back on" tag laid over the toast);
 *   - hyperjump blocks at a small scale: gold cubes not selected (polished gold after), close, one mirroring the black
 *     sun (the view turned to look along -Z), a normal play angle with the sun behind the camera, and one selected
 *     (yellow).
 *
 * Offline on purpose: every request and socket that is not localhost is refused, so nothing reaches a relay and no
 * EVENT can leave. The blocks are put in the hyperspace index by hand, in ideaspace, round a place at 2^ZOOM.
 *
 * Usage: start the dev server (npx vite --port 5413 --strictPort), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/cybercity-polish-shots.mjs http://localhost:5413/ <out dir>
 * Env: TAG=before|after (shot names), SIZES=412x915,1440x900, ONLY=gold for the blocks alone.
 */
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const [BASE = 'http://localhost:5413/', OUT = 'cybercity-polish'] = process.argv.slice(2)
const TAG = process.env.TAG ?? 'after'
const ZOOM = Number(process.env.ZOOM ?? 4)
const SIZES = [
  { name: '412x915', viewport: { width: 412, height: 915 }, touch: true },
  { name: '1440x900', viewport: { width: 1440, height: 900 }, touch: false },
].filter((s) => !process.env.SIZES || process.env.SIZES.split(',').map((n) => n.replace(/t$/, '')).includes(s.name))

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const settle = (page, ms = 600) => page.waitForTimeout(ms)
/** Run `fn` in the page without holding its promise across the frame work (a long evaluate's promise can be lost), then wait for it. */
async function step(page, fn) {
  await page.evaluate((src) => { window.__probeStep = null; (0, eval)(`(${src})`)().then(() => { window.__probeStep = 'ok' }, (e) => { window.__probeStep = `error ${e}` }) }, fn.toString())
  await page.waitForFunction(() => window.__probeStep !== null, null, { timeout: 120_000, polling: 250 })
  const r = await page.evaluate(() => window.__probeStep)
  if (r !== 'ok') console.log(`step: ${r}`)
}
const local = (url) => { try { const h = new URL(url).hostname; return h === 'localhost' || h === '127.0.0.1' } catch { return false } }

async function run(size) {
  console.log(`--- ${size.name}`)
  const ctx = await browser.newContext({ viewport: size.viewport, deviceScaleFactor: size.touch ? 2 : 1, isMobile: size.touch, hasTouch: size.touch, serviceWorkers: 'block' })
  await ctx.route(/.*/, (route) => (local(route.request().url()) ? route.continue() : route.abort()))
  await ctx.routeWebSocket(/.*/, (ws) => {
    if (!local(ws.url())) { ws.close(); return }
    const server = ws.connectToServer()
    ws.onMessage((m) => server.send(m))
    server.onMessage((m) => ws.send(m))
  })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => console.log(`PAGEERROR ${String(e).slice(0, 160)}`))
  const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
  await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:tutorial', 'off'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch { /* private mode */ } }, [pk, ns])
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120_000 })
  await page.waitForFunction(() => !!window.__store && !!window.__hyper && !!window.__scene, null, { timeout: 180_000 })
  await settle(page, 8000)
  for (let i = 0; i < 4; i++) {
    const got = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT|LATER|CLOSE|SKIP/.test(el.textContent ?? '') && el.closest('.modal, .toast, .tutorial-toast, .confirm')); if (b) b.click(); return !!b })
    if (!got) break
    await settle(page, 500)
  }

  // 1. Blocks: six ports round a place in ideaspace at 2^ZOOM, none selected, then one selected.
  // Blocks put in the index by hand: [right, up, toward the camera] in cells from the place looked at.
  const addStops = (offs, first) => page.evaluate(async ([zoom, offs, first]) => {
    const src = await (await fetch('/src/lib/space.ts')).text()
    const dep = src.match(/from\s+["']([^"']*cyberspace-core[^"']*)["']/)[1]
    const { xyzToCoord } = await import(dep)
    const ci = await import('/src/lib/hyperspace/compactIndex.ts')
    const base = { x: (1n << 84n) + (12345n << 20n), y: (1n << 84n) + (777n << 20n), z: (1n << 84n) + (4242n << 20n) }
    const cell = 1n << BigInt(zoom)
    const { right, up, out } = window.__store.getState().axes()
    const stops = offs.map(([r, u, o], i) => {
      const at = { ...base }
      at[right.axis] += BigInt(right.dir) * BigInt(r) * cell
      at[up.axis] += BigInt(up.dir) * BigInt(u) * cell
      at[out.axis] += BigInt(out.dir) * BigInt(o) * cell
      const c = xyzToCoord(at.x, at.y, at.z, 1)
      return { height: first + i, kind: 'port', merkleRoot: c.toString(16).padStart(64, '0'), blockHash: null, coordExact: c, coordApprox: c }
    })
    const index = (await import('/src/store/useHyperspace.ts')).getStopIndex()
    ci.appendStops(index, stops)
    ci.mergeAll(index)
    window.__hyper.store.setState((s) => ({ indexVersion: s.indexVersion + 1, scrubHeight: null, viewOwned: false, viewedStop: null, destination: null }))
    const s = window.__store.getState()
    if (first === 900000) s.focusOn({ ...base }, 1, '', zoom, true, false, { view: true })
  }, [ZOOM, offs, first])
  // One block where the view looks, to measure how far off the camera stands, in cells.
  await addStops([[0, 0, 0]], 900000)
  await settle(page, 5000)
  const D = await page.evaluate(() => {
    let d = null
    window.__scene.traverse((o) => { if (o.isMesh && o.userData?.height === 900000) d = window.__camera.position.distanceTo(o.getWorldPosition(o.position.clone())) })
    return d
  })
  console.log(`${size.name}: camera ${D?.toFixed(1)} cells off`)
  const k = (f) => Math.round(f * (D ?? 10))
  await addStops([[k(0.06), k(-0.05), k(0.75)], [k(-0.12), k(0.05), k(0.6)], [k(0.15), k(0.08), k(0.5)], [k(-0.2), k(-0.12), k(0.4)], [k(0.02), k(0.16), k(0.3)], [k(0.3), k(-0.08), k(0.2)]], 900001)
  await settle(page, 6000)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-gold.png` })
  // Close: one block about three cells from the camera, a little to the side and below, a third of the frame.
  await addStops([[-1, -1, Math.round((D ?? 26) - 4.6)]], 900010)
  await settle(page, 4000)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-gold-close.png` })
  // The black sun in the gold: the view turned to look along -Z, the sun behind the camera, a block close in front
  // whose face toward the camera mirrors it.
  await step(page, async () => { const s = window.__store.getState(); s.rotate('right'); window.__store.getState().rotate('right') })
  await settle(page, 4000)
  // A normal play angle: a few blocks spread in front, the sun somewhere behind the camera.
  await addStops([[k(0.1), k(-0.06), k(0.55)], [k(-0.16), k(0.04), k(0.45)], [k(0.2), k(0.1), k(0.35)], [k(-0.06), k(-0.14), k(0.6)], [k(0.02), k(0.12), k(0.25)], [1, -1, k(0.72)]], 900030)
  await settle(page, 4000)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-gold-sun-play.png` })
  await addStops([[0, 0, Math.round((D ?? 26) - 4.6)]], 900020)
  await settle(page, 4000)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-gold-sun-close.png` })
  await step(page, async () => (await import('/src/hud/HyperspacePanel.tsx')).selectStopInScene(900002))
  await settle(page, 2500)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-gold-one-selected.png` })
  await step(page, async () => { const t = (await import('/src/store/useToast.ts')).useToast; t.getState().dismiss() })

  if (process.env.ONLY === 'gold') { await ctx.close(); return }
  // 2. Fluid WALK: paused, then GRAVITY ON's toast and fluid back on by itself, as on the owner's phone.
  await step(page, async () => {
    const { useCyberspace } = await import('/src/store/useCyberspace.ts')
    const { useFluidWalk } = await import('/src/store/fluidSwitch.ts')
    const { useWalk } = await import('/src/store/useWalk.ts')
    const { useLayers } = await import('/src/store/useLayers.ts')
    useLayers.setState({ walkLimits: true })
    useFluidWalk.setState({ on: true, paused: false, resumedAt: 0 })
    useCyberspace.getState().clearFocus(true)
    useWalk.getState().enter()
    // The walk's own count past FLUID_PAUSE_AT: the walk pauses fluid by itself.
    useWalk.setState({ behind: 22, open: null, queue: [], running: null })
  })
  await settle(page, 1200)
  console.log(`${size.name}: paused: ${JSON.stringify(await page.evaluate(async () => ({ fluid: (await import('/src/store/fluidSwitch.ts')).useFluidWalk.getState(), walking: window.__store.getState().walking, note: document.querySelector('.fluidnote')?.textContent ?? null })))}`)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-fluid-paused.png` })
  await step(page, async () => {
    const { useToast, BRIEF_TOAST_MS } = await import('/src/store/useToast.ts')
    const { useWalk } = await import('/src/store/useWalk.ts')
    useToast.getState().show({ label: 'GRAVITY', meta: 'ON', mark: 'walk', ms: BRIEF_TOAST_MS })
    // Back under FLUID_RESUME_AT: fluid comes back on by itself.
    useWalk.setState({ behind: 10 })
    // Held for the photograph only: software rendering takes seconds a frame, longer than the brief words last.
    await new Promise((r) => setTimeout(r, 50))
    const { useFluidWalk } = await import('/src/store/fluidSwitch.ts')
    const f = useFluidWalk.getState()
    if (f.resumedAt > 0) useFluidWalk.setState({ resumedAt: performance.now() + 120_000 })
    const t = useToast.getState().toast
    if (t) useToast.setState({ toast: { ...t, ms: 120_000 } })
  })
  await settle(page, 700)
  await page.screenshot({ path: `${OUT}/${TAG}-${size.name}-fluid-back-on.png` })
  const words = await page.evaluate(async () => ({ fluid: (await import('/src/store/fluidSwitch.ts')).useFluidWalk.getState(), now: performance.now(), toastState: (await import('/src/store/useToast.ts')).useToast.getState().toast, behind: (await import('/src/store/useWalk.ts')).useWalk.getState().behind, note: document.querySelector('.fluidnote')?.textContent ?? null, toast: document.querySelector('.hyperbar--toast')?.textContent ?? null }))
  console.log(`${size.name}: fluid back on: ${JSON.stringify(words)}`)
  await ctx.close()
}

for (const size of SIZES) await run(size)
await browser.close()
