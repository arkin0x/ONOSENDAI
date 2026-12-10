// phone-frames.mjs: frame stats of the main view in TERRAIN on a phone-sized, CPU-throttled headless Chromium.
// Network blocked (every non-localhost request aborted; sockets answered here with EOSE/OK, nothing leaves).
// Usage: node phone-frames.mjs <url> <out json> [label]   Env: CPU (4), STILL_S (10), TURN_S (6)
import { chromium } from 'playwright'
import { generateSecretKey, getPublicKey, nip19 } from 'nostr-tools'
import { writeFileSync } from 'node:fs'
const URL = process.argv[2], OUT = process.argv[3], LABEL = process.argv[4] ?? 'run'
const CPU = Number(process.env.CPU ?? 4), STILL_S = Number(process.env.STILL_S ?? 10), TURN_S = Number(process.env.TURN_S ?? 6)
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] })
const ctx = await browser.newContext({ viewport: { width: 368, height: 717 }, deviceScaleFactor: 2.625, isMobile: true, hasTouch: true })
let leaked = 0
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => { leaked++; r.abort() })
await ctx.routeWebSocket(/.*/, (ws) => { ws.onMessage((raw) => { let m; try { m = JSON.parse(String(raw)) } catch { return } if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]])); else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, true, ''])) }) })
const page = await ctx.newPage()
page.on('pageerror', (e) => console.log(`page error: ${e.message.slice(0, 200)}`))
const sk = generateSecretKey(); const pk = getPublicKey(sk); const ns = nip19.nsecEncode(sk)
await page.addInitScript(([pk, ns]) => {
  try { localStorage.setItem('onosendai:live', '0'); localStorage.setItem('onosendai:nsec', ns); localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns })) } catch {}
  // Every rAF callback timed, and every display frame's time.
  const raf = window.requestAnimationFrame.bind(window)
  const rec = { cb: 0, cbN: 0, cbMax: 0, frames: [], on: false }
  window.__rec = rec
  window.requestAnimationFrame = (f) => raf((t) => { if (!rec.on) return f(t); const a = performance.now(); try { f(t) } finally { const d = performance.now() - a; rec.cb += d; rec.cbN++; if (d > rec.cbMax) rec.cbMax = d } })
  let last = 0
  const tick = (t) => { if (rec.on && last) rec.frames.push(t - last); last = t; raf(tick) }
  raf(tick)
}, [pk, ns])
const sep = URL.includes('?') ? '&' : '?'
await page.goto(`${URL}${sep}diag=1`)
await page.waitForTimeout(9000)
await page.keyboard.press('Escape')
await page.getByRole('button', { name: 'LATER' }).click({ timeout: 2000 }).catch(() => {})
const entered = await page.evaluate(async () => { const pm = await import('/src/store/padMode.ts'); return pm.enterTerrainMode() })
await page.waitForTimeout(8000)
const cdp = await ctx.newCDPSession(page)
await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
await page.waitForTimeout(2000)
const gl = () => page.evaluate(() => {
  const out = []
  for (const c of document.querySelectorAll('canvas')) {
    const r = c.getBoundingClientRect()
    out.push({ w: c.width, h: c.height, css: [Math.round(r.width), Math.round(r.height)], vis: getComputedStyle(c).visibility, cls: c.parentElement?.className?.toString().slice(0, 40) })
  }
  return out
})
const window_ = async (name, seconds, act) => {
  await page.evaluate(() => { const r = window.__rec; r.cb = 0; r.cbN = 0; r.cbMax = 0; r.frames = []; r.on = true })
  const m0 = await cdp.send('Performance.getMetrics').catch(() => null)
  const t0 = Date.now()
  if (act) await act(seconds); else await page.waitForTimeout(seconds * 1000)
  const res = await page.evaluate(() => { const r = window.__rec; r.on = false; return { cb: r.cb, cbN: r.cbN, cbMax: r.cbMax, frames: r.frames } })
  const s = res.frames.slice().sort((a, b) => a - b)
  const q = (p) => s.length ? +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1) : null
  const wall = (Date.now() - t0) / 1000
  return { name, fps: +(s.length / wall).toFixed(1), p50: q(0.5), p95: q(0.95), max: q(1), over50: s.filter((x) => x > 50).length, rafCbMsPerFrame: +(res.cb / Math.max(1, s.length)).toFixed(1), rafCbMax: +res.cbMax.toFixed(1) }
}
await cdp.send('Performance.enable')
const results = { label: LABEL, entered, canvases: await gl() }
if (process.env.PROFILE) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start') }
results.still = await window_('still', STILL_S)
if (process.env.PROFILE) { const { profile } = await cdp.send('Profiler.stop'); writeFileSync(OUT.replace(/\.json$/, '') + '-still.cpuprofile', JSON.stringify(profile)) }
const box = { x: 184, y: 300 }
results.turn = await window_('turn', TURN_S, async (sec) => {
  const end = Date.now() + sec * 1000
  let dir = 1
  while (Date.now() < end) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] })
    for (let i = 1; i <= 12; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + dir * i * 8, y: box.y }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    dir = -dir
  }
})
await page.waitForTimeout(1500)
const rep = await page.evaluate(() => { try { return JSON.parse(window.__diag.report()) } catch (e) { return null } })
if (rep) {
  const ix = Object.fromEntries(rep.columns.map((k, i) => [k, i]))
  results.diagWindows = rep.fine.slice(-6).map((r) => ({ t: r[ix.t], frames: r[ix.frames], ftP50: r[ix.ftP50], draws: r[ix.draws], verts: r[ix.verts], meshes: r[ix.meshes], visible: r[ix.visibleMeshes], drawsPerFrame: r[ix.frames] ? Math.round(r[ix.draws] / r[ix.frames]) : null }))
  results.renderers = rep.renderers
  results.largest = rep.largest?.slice(0, 5)
  results.loafTop = rep.loafTop?.slice(0, 6)
}
results.canvasesEnd = await gl()
results.leakedRequests = leaked
writeFileSync(OUT, JSON.stringify(results, null, 1))
console.log(JSON.stringify({ label: LABEL, still: results.still, turn: results.turn, renderers: results.renderers, diag: results.diagWindows?.slice(-2) }, null, 0))
await browser.close()
