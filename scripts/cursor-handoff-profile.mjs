/**
 * cursor-handoff-profile.mjs: frame timing of the handoff between the yellow cursor and MAIN's reticle
 * (hooks/cursorHandoff.ts; owner, 2026-12-11: "the animation from cursor to reticle seems choppy for some reason").
 *
 * In headless Chromium, MAIN open with its scene drawing, the capture stood in for (as scripts/reticle-invert-shots.mjs
 * does), it frees and captures the mouse RUNS times each and reads, over each handoff:
 *   - the main thread's frames: how far apart they came (the scene draws in them; software WebGL here, so slow);
 *   - each write the page made to the drawn triangle's style (a MutationObserver), and how far apart: a triangle moved
 *     from script moves only as often as the main thread has a frame;
 *   - from a Chromium trace: the compositor's frames in the handoff's window, and every animation Chromium started,
 *     with whether it ran on the compositor (compositeFailed 0) or fell back to the main thread, and why.
 * It prints one JSON summary. Nothing reaches a relay, nothing is placed or published.
 *
 * Usage: start the dev server (npx vite --port 5383), then
 *   PLAYWRIGHT_BROWSERS_PATH=/data/claude/ms-playwright node scripts/cursor-handoff-profile.mjs [http://localhost:5383/] [label]
 */
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'

const URL = process.argv[2] ?? 'http://localhost:5383/'
const LABEL = process.argv[3] ?? 'run'
const RUNS = Number(process.env.RUNS ?? 6)
const WINDOW_MS = 260

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
await ctx.route((u) => !/^(https?:\/\/(localhost|127\.0\.0\.1)|data:|blob:)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.error(`page error: ${e.message}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => { try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })); localStorage.setItem('onosendai:menu-open', 'closed') } catch {} }, [pk, ns])
await page.goto(URL)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.evaluate(async () => {
  const tu = (await import('/src/store/useTutorial.ts')).useTutorial
  if (tu.getState().active) tu.getState().end('skipped')
  const nc = (await import('/src/newcomer/useNewcomer.ts')).useNewcomer
  nc.setState({ record: { ...nc.getState().record, stage: 'graduated', choice: undefined } })
})
await page.waitForTimeout(800)
await page.evaluate(async () => {
  await (await import('/src/store/padMode.ts')).enterTerrainMode()
  const t = await import('/src/store/useTerrain.ts')
  if (!t.useTerrain.getState().active) await t.useTerrain.getState().enter()
  await t.syncTerrain()
})
await page.waitForTimeout(6000)
await page.evaluate(async () => {
  const wc = (await import('/src/store/whatChanged.ts')).useWhatChanged
  if (wc.getState().open) wc.getState().dismiss()
  for (const b of document.querySelectorAll('button')) if (/^\s*(LATER|GOT IT|OK)\s*$/.test(b.textContent ?? '')) b.click()
  ;(await import('/src/hooks/useMenuOpen.ts')).setMenuOpen(false)
})
await page.waitForTimeout(1500)
// The capture stood in for: headless Chromium's own moves unreliably.
await page.evaluate(() => {
  try { document.exitPointerLock() } catch {}
  let held = null
  Object.defineProperty(Document.prototype, 'pointerLockElement', { configurable: true, get: () => held })
  Element.prototype.requestPointerLock = function () { held = this; document.dispatchEvent(new Event('pointerlockchange')) }
  Document.prototype.exitPointerLock = function () { if (!held) return; held = null; document.dispatchEvent(new Event('pointerlockchange')) }
})
await page.mouse.move(570, 530)
await page.waitForTimeout(300)

/** One handoff, read in the page: main-thread frames and writes to the drawn triangle's style, over WINDOW_MS. */
const once = (kind) => page.evaluate(({ kind, windowMs }) => new Promise((done) => {
  const frames = []
  const writes = []
  const t0 = performance.now()
  const ghost = () => document.querySelector('.cursor-ghost')
  let seen = null
  const mo = new MutationObserver(() => { writes.push(performance.now() - t0) })
  const watch = () => { const g = ghost(); if (g && g !== seen) { seen = g; mo.observe(g, { attributes: true, attributeFilter: ['style'] }) } }
  watch()
  const step = (t) => { frames.push(t - t0); watch(); if (performance.now() - t0 < windowMs) requestAnimationFrame(step); else { mo.disconnect(); done({ kind, frames, writes }) } }
  if (kind === 'capture') document.querySelector('canvas[data-scene="main"]').requestPointerLock()
  else document.exitPointerLock()
  watch()
  requestAnimationFrame(step)
}), { kind, windowMs: WINDOW_MS })

const gaps = (ts) => ts.slice(1).map((t, i) => t - ts[i])
const stats = (xs) => {
  if (!xs.length) return { n: 0 }
  const s = [...xs].sort((a, b) => a - b)
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]
  return { n: xs.length, median: +q(0.5).toFixed(1), p90: +q(0.9).toFixed(1), max: +s[s.length - 1].toFixed(1) }
}

await browser.startTracing(page, { categories: ['blink.animations', 'devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'cc', 'viz', 'benchmark'] })
const marks = []
const runs = []
for (let i = 0; i < RUNS; i++) {
  for (const kind of ['free', 'capture']) {
    const start = await page.evaluate(() => performance.timeOrigin + performance.now())
    runs.push(await once(kind))
    marks.push({ kind, start })
    await page.waitForTimeout(500)
  }
}
const trace = JSON.parse((await browser.stopTracing()).toString())
await browser.close()

const ev = trace.traceEvents ?? trace
// Compositor frames: viz's swaps (one per frame shown), in the trace's clock (microseconds).
const swaps = ev.filter((e) => e.name === 'Display::DrawAndSwap' || e.name === 'DrawFrame').map((e) => e.ts / 1000).sort((a, b) => a - b)
const mainFrames = ev.filter((e) => e.name === 'BeginMainThreadFrame').map((e) => e.ts / 1000).sort((a, b) => a - b)
// Animations Chromium started, and whether each ran on the compositor.
if (process.env.NAMES) console.error(JSON.stringify([...new Set(ev.filter((e) => /nimat/.test(e.name)).map((e) => `${e.cat}|${e.name}|${e.ph}|${JSON.stringify(e.args?.data ?? {}).slice(0, 120)}`))].slice(0, 40), null, 1))
const anims = ev.filter((e) => e.name === 'Animation' && e.args?.data)
  .map((e) => ({ name: e.args.data.name ?? '', state: e.args.data.state ?? '', compositeFailed: e.args.data.compositeFailed, unsupported: e.args.data.unsupportedProperties }))
  .filter((a) => a.compositeFailed !== undefined)
const failed = anims.filter((a) => a.compositeFailed !== 0)

// Compositor frames inside each handoff's window: the trace clock is not the page's, so each window is anchored at the
// main-thread frame nearest its start, then its compositor frames counted.
const pageFrames = runs.flatMap((r) => r.frames)
const out = {
  label: LABEL,
  runs: RUNS,
  mainThreadFrameGapMs: stats(runs.flatMap((r) => gaps(r.frames))),
  ghostStyleWritesPerHandoff: stats(runs.filter((r) => r.kind === 'free').map((r) => r.writes.length)),
  ghostWriteGapMs: stats(runs.filter((r) => r.kind === 'free').flatMap((r) => gaps(r.writes))),
  compositorFrameGapMs: stats(gaps(swaps).filter((g) => g < 500)),
  mainFramesInTrace: mainFrames.length,
  compositorFramesInTrace: swaps.length,
  animations: { total: anims.length, onCompositor: anims.length - failed.length, failed: failed.slice(0, 6) },
  pageFrameCount: pageFrames.length,
}
console.log(JSON.stringify(out, null, 1))
