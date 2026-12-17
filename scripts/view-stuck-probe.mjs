/**
 * view-stuck-probe.mjs: RETURN TO AVATAR, V and Cyberspace TV from a view over your own history give the whole
 * interface back, in MAIN (owner, 2026-12-14: after looking at a prior event in his chain he had no mode bar and no VIEW
 * controls, GO could not be reached, and only a reload got out).
 *
 * On a phone (390x844, touch), in MAIN walking at the head of a chain of its own, one part each (real taps and keys):
 *   a  the chain-scrub round trip: the CHAIN chip's back one, VIEW HERE, back one under that VIEW, the chip closed, a tap
 *      of RETURN TO AVATAR;
 *   b  the same look over history, then V;
 *   c  MAIN looking back at a prior event, Cyberspace TV on and off.
 * Each must end in MAIN with its GO button on the row. Shots: <out>/stuck-<tag>-*.png.
 *
 * Never on the wire: LOCAL before anything (the run aborts otherwise), every origin but localhost refused, and every
 * WebSocket answered by an empty in-process relay that refuses EVENTs. A throwaway key, made here and never kept, signs.
 *
 * Usage: PLAYWRIGHT_BROWSERS_PATH=<browsers> node scripts/view-stuck-probe.mjs http://localhost:5422/ <out dir> <tag> [abc]
 * One part per run is steadiest (b, then c). Exits 1 when a part ends anywhere but MAIN.
 */
import { chromium } from 'playwright'
import fs from 'node:fs'
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { nip19 } from 'nostr-tools'

const [url, out, tag, parts = 'abc'] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const fails = []
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
try {
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await ctx.route((u) => !/^https?:\/\/(localhost|127\.0\.0\.1)/.test(u.toString()), (r) => r.abort())
await ctx.routeWebSocket(/.*/, (ws) => {
  if (/localhost|127\.0\.0\.1/.test(ws.url())) { ws.connectToServer(); return }
  ws.onMessage((raw) => {
    let m; try { m = JSON.parse(String(raw)) } catch { return }
    if (m[0] === 'REQ') ws.send(JSON.stringify(['EOSE', m[1]]))
    else if (m[0] === 'EVENT') ws.send(JSON.stringify(['OK', m[1].id, false, 'blocked: probe']))
    else if (m[0] === 'COUNT') ws.send(JSON.stringify(['COUNT', m[1], { count: 0 }]))
  })
})
const page = await ctx.newPage()
const sk = generateSecretKey()
await page.addInitScript(([pk, ns]) => {
  try {
    localStorage.setItem('onosendai:live', '0')
    localStorage.setItem('onosendai:tutorial', 'off')
    localStorage.setItem('onosendai:nsec', ns)
    localStorage.setItem('onosendai:signer', JSON.stringify({ kind: 'local', pubkey: pk, nsec: ns }))
  } catch {}
}, [getPublicKey(sk), nip19.nsecEncode(sk)])
page.on('pageerror', (e) => { if (!/Failed to fetch/.test(e.message)) console.log(`PAGEERROR: ${e.message}`) })
await page.goto(url, { waitUntil: 'load' })
await page.waitForFunction(() => !!window.__store && !!window.__walk, null, { timeout: 120_000 })
await page.waitForTimeout(3000)
if ((await page.evaluate(() => window.__store.getState().live)) !== false) { console.log('ABORT: not LOCAL'); process.exit(2) }
const settle = (ms = 900) => page.waitForTimeout(ms).then(() => page.evaluate(async () => { const f = () => new Promise((r) => requestAnimationFrame(r)); await f(); await f() }))
const gotIt = async () => { for (let i = 0; i < 3; i++) { const g = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((el) => /GOT IT/.test(el.textContent)); if (b) b.click(); return !!b }); if (!g) return; await page.waitForTimeout(400) } }
const vis = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden' })`
const state = () => page.evaluate(async (v) => {
  const t = (await import('/src/store/useTerrain.ts')).useTerrain.getState()
  const pm = await import('/src/store/padMode.ts')
  const tv = (await import('/src/store/useTv.ts')).useTv.getState()
  const s = window.__store.getState()
  return { mode: pm.currentPadMode(), terrain: t.active, walking: s.walking, xi: s.exploreIndex, focus: s.focus?.label ?? null, tv: tv.on, GO: eval(v.go), oldPad: eval(v.old), bar: eval(v.bar) }
}, { go: vis('.terraindock__btn--go'), old: vis('.touchpad__hub, .touchpad__key--earth, .touchpad__key--cube'), bar: vis('.hyperbar__end') })
const find = (re) => page.evaluate((src) => {
  const r = new RegExp(src)
  const b = [...document.querySelectorAll('button')].find((el) => { const x = el.getBoundingClientRect(); return x.width > 0 && x.height > 0 && getComputedStyle(el).visibility !== 'hidden' && r.test(`${el.getAttribute('aria-label') ?? ''} ${el.textContent}`) })
  if (!b) return null
  const x = b.getBoundingClientRect()
  return { x: x.left + x.width / 2, y: x.top + x.height / 2 }
}, re.source)
const tap = async (re) => { const at = await find(re); if (!at) { console.log(`   (no button ${re})`); return false } await page.touchscreen.tap(at.x, at.y); await settle(); return true }


const shot = async (name, mustBeMain = false) => {
  await settle(600)
  await page.screenshot({ path: `${out}/stuck-${tag}-${name}.png` })
  const st = await state()
  const ok = !mustBeMain || (st.mode === 'terrain' && st.GO && !st.oldPad && st.xi === null && st.focus === null)
  if (!ok) fails.push(name)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`, JSON.stringify(st))
}
const tryChipClose = async () => { if (await find(/^Hide chain explorer/)) await tap(/^Hide chain explorer/) }
const home = async () => {
  await page.evaluate(async () => { const hs = await import('/src/store/useHyperspace.ts'); hs.exitHyperspaceView(); window.__store.getState().clearFocus(); window.__store.getState().explore(null) })
  await tryChipClose()
  for (let i = 0; i < 40; i++) { const st = await state(); if (st.terrain && st.walking) return; await page.waitForTimeout(250) }
  await page.evaluate(async () => { (await import('/src/store/padMode.ts')).enterTerrainMode() })
  await settle(1500)
}

for (let i = 0; i < 120; i++) { const st = await state(); if (st.terrain && st.walking) break; await page.waitForTimeout(250) }
await gotIt()
for (let t = 0; t < 30; t++) { if ((await page.evaluate(() => window.__store.getState().events.length)) >= 4) break; await page.keyboard.down('w'); await page.waitForTimeout(400); await page.keyboard.up('w'); await page.waitForTimeout(1500) }
for (let i = 0; i < 600; i++) { const ok = await page.evaluate(() => { const w = window.__walk.getState(); return w.behind === 0 && w.open === null && w.running === null && !w.falling }); if (ok) break; await page.waitForTimeout(250) }
for (let quiet = 0, i = 0; quiet < 12 && i < 80; i++) { const up = await find(/GOT IT/); if (up) { quiet = 0; await gotIt() } else quiet++; await page.waitForTimeout(400) }

if (parts.includes('a')) {
// A: the chain-scrub round trip, RETURN TO AVATAR on the bar.
await shot('a1-main')
await tap(/^Show chain explorer/); await tap(/^Back one action/); await tap(/VIEW HERE/)
await tryChipClose()
await shot('a2-view-at-prior-event')
await tap(/^Show chain explorer/); await tap(/^Back one action/)
await shot('a3-stepped-back-under-view')
await tryChipClose()
await shot('a4-chip-closed')
await tap(/RETURN TO AVATAR/)
await settle(1500)
await shot('a5-after-return-to-avatar', true)

}
if (parts.includes('b')) {
// B: the same look over history, V pressed.
await home()
await tap(/^Show chain explorer/); await tap(/^Back one action/); await tap(/VIEW HERE/)
await tap(/^Back one action/)
await tryChipClose()
await page.keyboard.press('v')
await settle(1500)
await shot('b-after-v-key', true)

}
if (parts.includes('c')) {
// C: MAIN looking back at a prior event, TV on and off.
await home()
await tap(/^Show chain explorer/); await tap(/^Back one action/)
await page.evaluate(async () => (await import('/src/store/useTv.ts')).useTv.getState().start())
await settle(5000)
await page.evaluate(async () => (await import('/src/store/useTv.ts')).useTv.getState().stop())
await settle(2000)
await tryChipClose()
await settle(2000)
await shot('c-after-tv-from-history', true)
}
} finally { await browser.close() }
console.log(fails.length ? `\n${fails.length} FAILED: ${fails.join(', ')}` : '\nall ok')
process.exit(fails.length ? 1 : 0)
