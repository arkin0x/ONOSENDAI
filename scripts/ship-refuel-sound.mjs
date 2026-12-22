/**
 * ship-refuel-sound.mjs: the Sailfin's refuel sound over its engine, rendered offline and measured: how loud beside the
 * engine at rest, at 22 and with the afterburner held, and beside the afterburner's catch; its peaks, its ends, what a
 * phone's speaker keeps of it, two quick taps, and its spectrum over time as pictures. With an `old` voice file, also
 * that what the ship already sounded has not changed.
 *
 * It needs no server: the voice is bundled here and every request of the page is answered here. Nothing is played.
 *
 * Usage: node scripts/ship-refuel-sound.mjs [out dir] [an older shipVoice.ts]
 */
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const BASE = 'http://refuel.test/'
const OUT = process.argv[2] ?? '/tmp/ship-refuel-sound'
const OLD = process.argv[3]
const bundle = async (file) => (await build({ entryPoints: [file], bundle: true, write: false, format: 'esm', target: 'es2022', logLevel: 'error' })).outputFiles[0].text
mkdirSync(OUT, { recursive: true })
const RATE = 44100
const TAKES = {
  // As the ship has it.
  a: {},
  // Bigger metal, less steam.
  b: { pitch: 0.8, metal: 0.58, steam: 0.68, thin: 0.12 },
  // Lighter metal, a long hiss.
  c: { pitch: 1.12, metal: 0.46, steam: 0.92, thin: 0.23 },
}
const PAGE = '<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/entry.js"></script></body></html>'
let bad = 0, take = 'a'
// Only what the ship has must pass; of the other takes it is told.
const fail = (s) => { if (take === 'a') bad++; console.log(`  ${take === 'a' ? 'PROBLEM' : 'NOTE'}: ${s}`) }
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1240, height: 660 } })
const files = { '/': ['text/html', PAGE], '/entry.js': ['text/javascript', await bundle(new URL('ship-refuel-sound.entry.ts', import.meta.url).pathname)] }
if (OLD) files['/old.js'] = ['text/javascript', await bundle(resolve(OLD))]
await ctx.route('**/*', (r) => { const f = files[new URL(r.request().url()).pathname]; return f ? r.fulfill({ contentType: f[0], body: f[1] }) : r.abort() })
const page = await ctx.newPage()
page.setDefaultTimeout(120_000)
page.on('pageerror', (e) => { bad++; console.log(`page error: ${e.message}`) })
await page.goto(BASE)
await page.waitForFunction(() => window.__ready === true)
const floats = (s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
const render = async (ask) => (await page.evaluate((a) => window.__render(a), ask)).map(floats)

const db = (v) => 20 * Math.log10(v + 1e-9)
const mono = ([l, r]) => l.map((v, i) => (v + r[i]) / 2)
const rms = (x, from, to) => { let e = 0; const a = Math.max(0, Math.floor(from * RATE)), b = Math.min(x.length, Math.floor(to * RATE)); for (let i = a; i < b; i++) e += x[i] ** 2; return Math.sqrt(e / Math.max(1, b - a)) }
const loudest = (x, from, to, win = 0.05) => { let m = 0; for (let t = from; t + win <= to; t += win / 5) m = Math.max(m, rms(x, t, t + win)); return m }
const peak = (c, from, to) => { let m = 0; for (const x of c) for (let i = Math.floor(from * RATE); i < Math.min(x.length, to * RATE); i++) m = Math.max(m, Math.abs(x[i])); return m }
/** What is left above `hz`: two one-pole steps. Above 300 Hz is near enough to what a phone's speaker gives. */
const above = (hz, x) => { const k = Math.exp((-2 * Math.PI * hz) / RATE); let y = x; for (let n = 0; n < 2; n++) { const o = new Float32Array(y.length); let p = 0, q = 0; for (let i = 0; i < y.length; i++) { q = k * (q + y[i] - p); p = y[i]; o[i] = q } y = o } return y }
const phone = (x) => above(300, x)
const minus = (a, b) => a.map((c, i) => c.map((v, j) => v - b[i][j]))
function wav(path, chans, rate = RATE) {
  const n = chans[0].length, b = Buffer.alloc(44 + n * 4)
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 4, 40)
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, chans[c][i])) * 32767), 44 + i * 4 + c * 2)
  writeFileSync(path, b)
}

const PLACES = { rest: [[0, 0, false]], 'at 18': [[0, 18, false]], 'at 22': [[0, 22, false]], burning: [[0, 22, false], [1.5, 36, true]] }
// The kick: the afterburner catching at 22.
const kick = mono(await render({ seconds: 4, flight: PLACES.burning, taps: [] }))
const kickDb = db(loudest(kick, 1.45, 2.3)), kickPhone = db(loudest(phone(kick), 1.45, 2.3))
console.log(`afterburner's kick, loudest twentieth of a second: ${kickDb.toFixed(1)} dB (phone ${kickPhone.toFixed(1)})`)
const T = 3
for (const [name, refuel] of Object.entries(TAKES)) {
  take = name
  console.log(`TAKE ${name}`)
  for (const [place, flight] of Object.entries(PLACES)) {
    const bare = await render({ seconds: 6, flight, taps: [] })
    const engine = db(rms(mono(bare), 2.4, 3)), engineHigh = db(rms(phone(mono(bare)), 2.4, 3)), engineAir = db(rms(above(2000, mono(bare)), 2.4, 3))
    const rows = []
    for (const seed of [11, 22, 33]) {
      const full = await render({ seconds: 6, flight, taps: [[T, seed]], refuel })
      const alone = minus(full, bare), m = mono(alone), f = mono(full)
      let end = 0; for (let t = T; t < 6; t += 0.01) if (db(rms(m, t, t + 0.01)) > -62) end = t - T
      rows.push({ loud: db(loudest(f, T, T + 1.5)), phone: db(loudest(phone(f), T, T + 1.5)), teeth: db(loudest(m, T, T + 0.3, 0.02)), steam: db(rms(above(2000, m), T + 0.42, T + 0.6)), hum: db(loudest(minus([m], [phone(m)])[0], T + 0.6, T + 1)), tail: db(rms(m, T + 1.2, T + 1.3)), peak: peak(full, T, T + 2), end, start: Math.abs(m[Math.floor(T * RATE) + 2]), l: rms(alone[0], T + 0.5, T + 1), r: rms(alone[1], T + 0.5, T + 1) })
    }
    const list = (k, d = 1) => rows.map((r) => r[k].toFixed(d)).join(' ')
    console.log(`  ${place.padEnd(8)} engine ${engine.toFixed(1)} dB (phone ${engineHigh.toFixed(1)}, above 2 kHz ${engineAir.toFixed(1)}) | with it, loudest ${list('loud')} | phone ${list('phone')} | alone: teeth ${list('teeth')} steam above 2 kHz ${list('steam')} hum ${list('hum')} at 1.25 s ${list('tail')} | peak ${list('peak', 2)} | ends at ${list('end', 2)} s`)
    if (rows.some((r) => r.peak > 0.97)) fail('clipping')
    if (place !== 'burning' && rows.some((r) => r.loud > kickDb || r.phone > kickPhone)) fail('louder than the kick')
    if (place !== 'burning' && rows.some((r) => r.phone < engineHigh + 4)) fail('the lock is lost in the engine')
    if (place !== 'burning' && rows.some((r) => r.steam < engineAir + 2)) fail('the steam is lost in the engine')
    if (rows.some((r) => r.end > 1.5)) fail('goes on too long')
  }
  const over = await render({ seconds: 13, flight: [[0, 0, false], [6.6, 18, false]], taps: [[2, 101], [4.4, 102], [8.6, 103], [10.9, 104]], refuel })
  // Not the getting in: from a second and a half on, faded in and out.
  const cut = over.map((c) => c.slice(1.2 * RATE)), n = cut[0].length, fade = 0.15 * RATE
  for (const c of cut) for (let i = 0; i < fade; i++) { c[i] *= i / fade; c[n - 1 - i] *= i / fade }
  wav(`${OUT}/take-${name}.wav`, cut)
  // Its spectrum over time: alone over silence is the difference from the same flight without it.
  const bare = await render({ seconds: 5, flight: PLACES.rest, taps: [] }), full = await render({ seconds: 5, flight: PLACES.rest, taps: [[3, 11]], refuel })
  const pics = [['the refuel alone', mono(minus(full, bare))], ['over the engine at rest', mono(full)]].map(([title, x]) => [title, Array.from(x.slice(2.9 * RATE, 4.5 * RATE))])
  await page.evaluate(([pics, RATE, name]) => {
    document.body.innerHTML = '<canvas width=1240 height=660></canvas>'; document.body.style.margin = '0'
    const g = document.querySelector('canvas').getContext('2d'); g.fillStyle = '#0b0b10'; g.fillRect(0, 0, 1240, 660); g.font = '14px monospace'
    const N = 2048, lo = Math.log(40), hi = Math.log(16000)
    pics.forEach(([title, x], p) => {
      const X = 50 + p * 600, W = 560, H = 580
      const img = g.createImageData(W, H)
      for (let c = 0; c < W; c++) {
        const at = Math.floor((c / W) * (x.length - N)), re = new Float64Array(N), im = new Float64Array(N)
        for (let i = 0; i < N; i++) re[i] = x[at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
        for (let i = 1, j = 0; i < N; i++) { let b = N >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a } }
        for (let len = 2; len <= N; len <<= 1) for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) { const a = (-2 * Math.PI * k) / len, co = Math.cos(a), s = Math.sin(a), q = i + k + len / 2, tr = re[q] * co - im[q] * s, ti = re[q] * s + im[q] * co; re[q] = re[i + k] - tr; im[q] = im[i + k] - ti; re[i + k] += tr; im[i + k] += ti }
        for (let y = 0; y < H; y++) { const f = Math.exp(hi - (y / H) * (hi - lo)), k = Math.max(1, Math.round((f * N) / RATE)), d = 10 * Math.log10((re[k] ** 2 + im[k] ** 2) / (N * N / 16) + 1e-12), v = Math.max(0, Math.min(1, (d + 95) / 75)), o = (y * W + c) * 4; img.data[o] = 255 * Math.min(1, v * 1.7); img.data[o + 1] = 255 * v * v; img.data[o + 2] = 90 * (1 - v) + 160 * v ** 4; img.data[o + 3] = 255 }
      }
      g.putImageData(img, X, 40); g.fillStyle = '#fff'; g.fillText(`Take ${name.toUpperCase()}: ${title}`, X, 26)
      for (const f of [60, 125, 250, 500, 1000, 2000, 4000, 8000]) { const y = 40 + ((hi - Math.log(f)) / (hi - lo)) * H; g.fillRect(X - 5, y, 5, 1); if (!p) g.fillText(f >= 1000 ? `${f / 1000}k` : String(f), 6, y + 5) }
      for (let t = 0; t <= 1.5; t += 0.25) { const c = X + ((t + 0.1) * RATE - N / 2) / (x.length - N) * W; if (c >= X && c < X + W) { g.fillRect(c, 620, 1, 6); g.fillText(`${t}s`, c - 10, 642) } }
    })
  }, [pics, RATE, name])
  await page.screenshot({ path: `${OUT}/spectrum-${name}.png` })
}
take = 'a'
// Two quick taps: the first one's steam is gone soon after the second starts, with no jump where it is cut.
for (const gap of [0.62, 1.02]) {
  const flight = PLACES.rest, bare = await render({ seconds: 6, flight, taps: [] }), one = mono(minus(await render({ seconds: 6, flight, taps: [[T, 11]] }), bare)), two = mono(minus(await render({ seconds: 6, flight, taps: [[T, 11], [T + gap, 22]] }), bare)), second = mono(minus(await render({ seconds: 6, flight, taps: [[T + gap, 22]] }), bare))
  const left = two.map((v, i) => v - second[i])
  const at = T + gap
  console.log(`second tap after ${gap} s: the first alone there ${db(rms(one, at + 0.15, at + 0.25)).toFixed(1)} dB, once cut ${db(rms(left, at + 0.15, at + 0.25)).toFixed(1)} dB`)
}
const cost = await page.evaluate(() => window.__cost())
console.log(`making one: ${cost.map((v) => v.toFixed(1)).join(' ')} ms`)
if (OLD) {
  const ask = { seconds: 12, flight: [[0, 0, false], [2, 14, false], [4, 22, false], [6, 36, true], [8, 22, false], [10, 0, false]], taps: [] }
  const now = await render(ask), old = (await page.evaluate(([a, p]) => window.__renderOld(a, p), [ask, '/old.js'])).map(floats)
  const again = (await page.evaluate(([a, p]) => window.__renderOld(a, p), [ask, '/old.js'])).map(floats)
  const most = (a, b) => { let m = 0; a.forEach((c, i) => c.forEach((v, j) => { m = Math.max(m, Math.abs(v - b[i][j])) })); return m }
  // The browser adds a sum's parts in no fixed order, so the old voice differs from itself by the last bit too.
  console.log(`the ship without a refuel: largest difference from the voice as it was ${most(now, old).toExponential(1)}, of that voice from itself ${most(old, again).toExponential(1)}`)
  if (most(now, old) > 1e-5) fail('what the ship already sounded changed')
}
await browser.close()
console.log(bad ? `PROBLEMS: ${bad}` : 'ALL GOOD')
process.exit(bad ? 1 : 0)
