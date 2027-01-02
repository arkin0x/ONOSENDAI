/**
 * triarch-sound.mjs: TRIARCH's engine and PRISM laser, rendered offline exactly as the app builds them, on the files
 * the app ships (public/audio/triarch), and measured: each throttle step's loudness and what a phone's speaker keeps
 * of it, its loudness beside the Brawler's and the Sailfin's engines (the same flight in each), its peaks, and the
 * laser beside the chain gun. Writes every render as a WAV for listening and for spectrograms.
 *
 * It needs no server: the page's requests are answered here. Nothing is played.
 *
 * Usage: node scripts/triarch-sound.mjs [out dir]      (FFMPEG=/path/to/ffmpeg when it is not on the PATH)
 */
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'http://triarch.test/'
const OUT = process.argv[2] ?? '/tmp/triarch-sound'
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const RATE = 48000
mkdirSync(OUT, { recursive: true })
const PAGE = '<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/entry.js"></script></body></html>'
const entry = (await build({ entryPoints: [new URL('triarch-sound.entry.ts', import.meta.url).pathname], bundle: true, write: false, format: 'esm', target: 'es2022', logLevel: 'error', define: { 'import.meta.env': '{}' } })).outputFiles[0].text
const browser = await chromium.launch()
const ctx = await browser.newContext()
await ctx.route('**/*', (r) => {
  const path = new URL(r.request().url()).pathname
  if (path === '/') return r.fulfill({ contentType: 'text/html', body: PAGE })
  if (path === '/entry.js') return r.fulfill({ contentType: 'text/javascript', body: entry })
  const file = new URL(`../public${path}`, import.meta.url).pathname
  return path.startsWith('/audio/') && existsSync(file) ? r.fulfill({ contentType: 'audio/mpeg', body: readFileSync(file) }) : r.abort()
})
const page = await ctx.newPage()
page.setDefaultTimeout(300_000)
let bad = 0
page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
await page.goto(BASE)
await page.waitForFunction(() => window.__ready === true)
const floats = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }

function wav(name, chans, from = 0) {
  const a = Math.round(from * RATE), n = chans[0].length - a, b = Buffer.alloc(44 + n * 4)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, chans[c][a + i])) * 32767), 44 + i * 4 + c * 2)
  const path = join(OUT, name)
  writeFileSync(path, b)
  return path
}
/** Integrated loudness (LUFS) and true peak (dBTP) by ffmpeg's EBU R128 meter; `filter` first when given. */
function loud(path, filter = '') {
  let err = ''
  try { execFileSync(FFMPEG, ['-hide_banner', '-nostats', '-i', path, '-af', `${filter ? filter + ',' : ''}ebur128=peak=true`, '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] }) } catch (e) { err = String(e.stderr) }
  if (!err) err = execFileSync('sh', ['-c', `"${FFMPEG}" -hide_banner -nostats -i "${path}" -af "${filter ? filter + ',' : ''}ebur128=peak=true" -f null - 2>&1`]).toString()
  const tail = err.slice(err.lastIndexOf('Summary:'))
  return { i: Number(/I:\s+(-?[\d.]+) LUFS/.exec(tail)?.[1]), peak: Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(tail)?.[1]) }
}
/** What a phone's speaker gives: nothing to speak of under 300 Hz. */
const PHONE = 'highpass=f=300,highpass=f=300'
const peakOf = (chans) => { let m = 0; for (const x of chans) for (const v of x) m = Math.max(m, Math.abs(v)); return 20 * Math.log10(m + 1e-9) }
const render = async (ask) => (await page.evaluate((a) => window.__render(a), ask)).map(floats)

const SHIPS = {
  sailfin: { steps: [0, 14, 18, 22], top: 36, accel: 60, decel: 72, ease: 0.5 },
  brawler: { steps: [0, 7, 8, 12, 16], top: 24, accel: 16, decel: 14, ease: 0.9 },
  triarch: { steps: [0, 32, 64, 96, 128], top: 192, accel: 24, decel: 40, ease: 1.2 },
}
const of = (ship) => { const { steps: _s, ...k } = SHIPS[ship]; return { ship, ...k } }
const PRE = 6
const rows = []

// 1. Each of TRIARCH's steps, held: loudness, and what a phone keeps.
console.log('TRIARCH, each step held 8 s (after the seat has settled):')
let prev = null
for (const [name, speed, burn] of [['idle', 0, false], ['32', 32, false], ['64', 64, false], ['96', 96, false], ['128', 128, false], ['overboost-192', 192, true]]) {
  const c = await render({ ...of('triarch'), seconds: PRE + 8, flight: [[0, speed, burn]], from: speed })
  const p = wav(`triarch-engine-${name}.wav`, c, PRE), l = loud(p), ph = loud(p, PHONE)
  console.log(`  ${name.padEnd(14)} ${l.i.toFixed(1)} LUFS, phone ${ph.i.toFixed(1)} (${(ph.i - l.i).toFixed(1)}), peak ${peakOf(c).toFixed(1)} dBFS${prev !== null ? `, ${(l.i - prev).toFixed(1)} LU over the step before` : ''}`)
  if (prev !== null && !(l.i > prev + 0.4)) { bad++; console.log('  PROBLEM: this step is not louder than the one before') }
  if (ph.i - l.i < -9) { bad++; console.log('  PROBLEM: a phone loses more than 9 LU of it') }
  if (peakOf(c) > -1) { bad++; console.log('  PROBLEM: it peaks over -1 dBFS') }
  prev = l.i
  rows.push([name, l.i, ph.i])
}

// 2. The same flight in each ship: rest 4 s, its top step 8 s, its afterburner 4 s.
console.log('the same flight in each ship (rest, top step, afterburner), after the seat has settled:')
const same = {}
for (const ship of ['brawler', 'sailfin', 'triarch']) {
  const k = SHIPS[ship], top = k.steps[k.steps.length - 1]
  const c = await render({ ...of(ship), seconds: PRE + 16, flight: [[0, 0, false], [PRE + 4, top, false], [PRE + 12, top, true]] })
  const p = wav(`same-flight-${ship}.wav`, c, PRE)
  same[ship] = loud(p)
  const parts = [['rest', 0, 4], ['top step', 8, 12], ['afterburner', 14, 16]].map(([n, a, z]) => { const q = wav(`tmp-${ship}.wav`, c.map((x) => x.slice(Math.round((PRE + a) * RATE), Math.round((PRE + z) * RATE)))); return `${n} ${loud(q).i.toFixed(1)}` })
  console.log(`  ${ship.padEnd(8)} ${same[ship].i.toFixed(1)} LUFS whole, phone ${loud(p, PHONE).i.toFixed(1)}, peak ${peakOf(c).toFixed(1)} dBFS | ${parts.join(', ')}`)
}
const mid = (same.brawler.i + same.sailfin.i) / 2
console.log(`  TRIARCH is ${(same.triarch.i - same.brawler.i).toFixed(1)} LU from the Brawler, ${(same.triarch.i - same.sailfin.i).toFixed(1)} from the Sailfin, ${(same.triarch.i - mid).toFixed(1)} from between them`)
for (const other of ['brawler', 'sailfin']) if (Math.abs(same.triarch.i - same[other].i) > 1) { bad++; console.log(`  PROBLEM: more than 1 LU from the ${other}`) }

// 3. The whole ride: in, rest, every step, the overboost, back down, out.
{
  const c = await render({ ...of('triarch'), seconds: 52, flight: [[0, 0, false], [4, 32, false], [8, 64, false], [12, 96, false], [16, 128, false], [24, 128, true], [32, 128, false], [37, 64, false], [41, 0, false]], exitAt: 47 })
  wav('triarch-engine-sweep.wav', c)
  console.log(`the whole ride: peak ${peakOf(c).toFixed(1)} dBFS`)
  if (peakOf(c) > -1) { bad++; console.log('  PROBLEM: it peaks over -1 dBFS') }
  const d = await render({ ...of('triarch'), seconds: 14, flight: [[0, 64, false], [3, 64, false, 1, 0], [5, 64, false, -1, 0], [7, 64, false, 0, 1], [9, 64, false, 0, -1], [11, 64, false]], from: 64 })
  wav('triarch-engine-thrusters.wav', d)
}

// 4. The laser, beside the chain gun.
{
  const g = (await page.evaluate(() => window.__gun(6))).map(floats), gp = wav('gun-held.wav', g), gl = loud(gp)
  const prism = async (ask) => (await page.evaluate((a) => window.__prism(a), ask)).map(floats)
  const tap = await prism({ seconds: 4, holds: [[0.3, 0.42]], hits: [] }), tl = loud(wav('prism-tap.wav', tap))
  const taps = await prism({ seconds: 6, holds: [[0.3, 0.42], [0.9, 1.02], [1.5, 1.62], [2.1, 2.22]], hits: [] })
  wav('prism-taps.wav', taps)
  const hold = await prism({ seconds: 9, holds: [[0.5, 6]], hits: [[3.5, 4.6], [5, 6]] }), hp = wav('prism-hold.wav', hold), hl = loud(hp)
  const locked = loud(wav('tmp-locked.wav', hold.map((x) => x.slice(Math.round(3.8 * RATE), Math.round(5.8 * RATE)))))
  console.log(`the chain gun held ${gl.i.toFixed(1)} LUFS (peak ${peakOf(g).toFixed(1)}); a laser tap ${tl.i.toFixed(1)} (peak ${peakOf(tap).toFixed(1)}); a hold ${hl.i.toFixed(1)} whole, ${locked.i.toFixed(1)} locked (peak ${peakOf(hold).toFixed(1)}), phone ${loud(hp, PHONE).i.toFixed(1)}`)
  for (const [n, c] of [['tap', tap], ['taps', taps], ['hold', hold]]) if (peakOf(c) > -1) { bad++; console.log(`  PROBLEM: the laser's ${n} peaks over -1 dBFS`) }
  if (locked.i > gl.i) { bad++; console.log('  PROBLEM: the locked beam is louder than the chain gun') }
}
// 5. Every loop closes without a click: the step at the seam is smaller than the biggest step inside the loop, and the
// file's spare second each side is the loop carried round.
console.log('the loops, as the browser decodes them:')
for (const l of await page.evaluate(() => window.__seams())) {
  console.log(`  ${l.name.padEnd(20)} ${l.s.toFixed(2)} s, seam step ${l.step.toFixed(2)} x the loop's biggest step, alike before ${l.before.toFixed(3)} after ${l.after.toFixed(3)}`)
  if (l.step > 1) { bad++; console.log('  PROBLEM: a step at the seam bigger than the loop\'s own') }
  if (l.before < 0.9 || l.after < 0.9) { bad++; console.log('  PROBLEM: the file is not the loop carried round') }
}
await browser.close()
console.log(bad ? `${bad} PROBLEM(S)` : 'all within bounds')
process.exit(bad ? 1 : 0)
