/**
 * ship-voice-demo.mjs: the Skiff's and the Sailfin's voices over the same 40 second flight (get in, idle, the three
 * steps up, strafe left and right, burn, let go, brake, get out), each rendered offline to <out>/voice-<ship>.wav, and
 * measured part by part on the two channels summed, as a phone's one speaker plays them: loudness, where the sound's
 * weight sits (its centroid), and how much of it is above 300 Hz, which is all a phone speaker gives.
 *
 * Nothing is fetched but this machine's dev server, no socket is opened, nothing is played.
 *
 * Usage: start the dev server, then node scripts/ship-voice-demo.mjs [http://localhost:5311/] [out dir]
 */
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = (process.argv[2] ?? 'http://localhost:5311/').replace(/\/?$/, '/')
const OUT = process.argv[3] ?? '/tmp/ship-voice-demo'
mkdirSync(OUT, { recursive: true })
const PAGE = '<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/scripts/ship-voice-demo.entry.ts"></script></body></html>'
let bad = 0
const browser = await chromium.launch()
const ctx = await browser.newContext()
await ctx.route((u) => !u.toString().startsWith(BASE), (r) => r.abort())
await ctx.route(`${BASE}__ship-voice**`, (r) => r.fulfill({ contentType: 'text/html', body: PAGE }))
const page = await ctx.newPage()
page.setDefaultTimeout(180_000)
page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
await page.goto(`${BASE}__ship-voice`)
await page.waitForFunction(() => window.__ready === true)
const got = {}
for (const ship of ['skiff', 'sailfin']) {
  const r = await page.evaluate((s) => window.__render(s), ship)
  writeFileSync(`${OUT}/voice-${ship}.wav`, Buffer.from(r.wav, 'base64'))
  got[ship] = r
  console.log(`${ship}: ${r.nodes} nodes, peak ${r.peak}`)
  for (const [part, m] of Object.entries(r.parts)) console.log(`  ${part.padEnd(7)} ${String(m.db).padStart(6)} dB  centroid ${String(m.centroid).padStart(5)} Hz  ${String(m.over300).padStart(3)}% above 300 Hz`)
  if (!(r.peak > 0.02 && r.peak < 0.99)) { bad++; console.log(`${ship}: PROBLEM: silent or clipping (peak ${r.peak})`) }
}
// Two different ships: side by side, part by part.
for (const part of Object.keys(got.skiff.parts)) {
  const a = got.skiff.parts[part], b = got.sailfin.parts[part]
  console.log(`COMPARE ${part.padEnd(7)} loudness ${(b.db - a.db).toFixed(1)} dB, centroid ${a.centroid} -> ${b.centroid} Hz (${(b.centroid / Math.max(1, a.centroid)).toFixed(2)} times)`)
  if (Math.abs(b.db - a.db) > 6) { bad++; console.log(`  PROBLEM: the Sailfin is more than 6 dB off the Skiff here`) }
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
