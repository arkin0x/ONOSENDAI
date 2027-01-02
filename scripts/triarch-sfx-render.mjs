/**
 * triarch-sfx-render.mjs: TRIARCH's sounds (public/audio/triarch): its engine's five loops, the sounds of getting in
 * and out and of the overboost catching and letting go, and the PRISM laser's seven files. Made only from recordings,
 * every one Creative Commons 0 (public/audio/triarch/CREDITS.md): each is cut, played faster or slower to tune it,
 * filtered, evened and mixed. Nothing is synthesised and nothing is from Mixkit.
 *
 * Usage: node scripts/triarch-sfx-render.mjs <sources dir> <out dir>      FFMPEG=/path/to/ffmpeg (default: ffmpeg on the PATH)
 * The sources dir holds freesound/fs-<id>.<ext>, each the original file from Freesound's API. It writes <out>/wav/*.wav
 * and <out>/mp3/*.mp3; the mp3 files are what the app ships. Nothing is random: a run makes the same files.
 *
 * Everything is tuned to A: the engine's cores hum on A with a crystal bowl held on A3, the pods' whine is on E6 at the
 * loop's own speed (the app plays it so the throttle's steps stand on A5, C sharp 6, E6 and A6), and the laser's five
 * bowls slide onto A4 under a glass on A5. How the app plays them: src/lib/ships/sound/triarchSound.ts and prismSound.ts.
 * How they measure once it does: scripts/triarch-sound.mjs.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SR = 48000
const SRC = process.argv[2]
const OUT = process.argv[3]
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
if (!SRC || !OUT) { console.error('usage: node scripts/triarch-sfx-render.mjs <sources dir> <out dir>'); process.exit(2) }

// ---- sources and blocks (after scripts/brawler-gun-sfx-render.mjs) ---------------------------------------------------
const decoded = new Map()
function rec(n) {
  if (!decoded.has(n)) {
    const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', join(SRC, n), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 29 })
    decoded.set(n, new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice())
  }
  return decoded.get(n)
}
const buffer = (len) => new Float32Array(Math.round(len * SR))
function peakOf(b) { let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return p }
function rate(buf, r) {
  const n = Math.floor((buf.length - 1) / r), out = new Float32Array(n)
  for (let i = 0; i < n; i++) { const p = i * r, k = Math.floor(p), f = p - k; out[i] = buf[k] * (1 - f) + buf[k + 1] * f }
  return out
}
/** Played at a speed that changes with time `r(t)` (t in output seconds), for `len` seconds. */
function varRate(buf, r, len, start = 0) {
  const out = buffer(len); let p = start * SR
  for (let i = 0; i < out.length; i++) {
    const k = Math.floor(p), f = p - k
    if (k + 1 >= buf.length) break
    out[i] = buf[k] * (1 - f) + buf[k + 1] * f
    p += r(i / SR)
  }
  return out
}
function mix(out, src, at, gain = 1) {
  const a = Math.round(at * SR)
  for (let i = 0; i < src.length && a + i < out.length; i++) {
    if (a + i < 0) continue
    out[a + i] += src[i] * (typeof gain === 'function' ? gain((a + i) / SR) : gain)
  }
  return out
}
function env(points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1]
    for (let i = 1; i < points.length; i++) {
      const [t1, v1] = points[i]
      if (t <= t1) { const [t0, v0] = points[i - 1]; return v0 + (v1 - v0) * (t - t0) / Math.max(1e-9, t1 - t0) }
    }
    return points[points.length - 1][1]
  }
}
function scale(buf, gain) { for (let i = 0; i < buf.length; i++) buf[i] *= typeof gain === 'function' ? gain(i / SR) : gain; return buf }
function biquad(buf, type, f, q = 0.707, db = 0) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0, b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0, lastF = -1
  const A = Math.pow(10, db / 40)
  for (let i = 0; i < buf.length; i++) {
    const fc = Math.min(SR * 0.45, Math.max(10, typeof f === 'function' ? f(i / SR) : f))
    if (fc !== lastF) {
      lastF = fc
      const w = 2 * Math.PI * fc / SR, cs = Math.cos(w), sn = Math.sin(w), al = sn / (2 * q)
      let a0
      if (type === 'lp') { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al }
      else if (type === 'hp') { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = b0; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al }
      else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * cs; a2 = 1 - al }
      else if (type === 'peak') { b0 = 1 + al * A; b1 = -2 * cs; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * cs; a2 = 1 - al / A }
      else if (type === 'highshelf') {
        const sq = 2 * Math.sqrt(A) * al
        b0 = A * ((A + 1) + (A - 1) * cs + sq); b1 = -2 * A * ((A - 1) + (A + 1) * cs); b2 = A * ((A + 1) + (A - 1) * cs - sq)
        a0 = (A + 1) - (A - 1) * cs + sq; a1 = 2 * ((A - 1) - (A + 1) * cs); a2 = (A + 1) - (A - 1) * cs - sq
      } else { // lowshelf
        const sq = 2 * Math.sqrt(A) * al
        b0 = A * ((A + 1) - (A - 1) * cs + sq); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - sq)
        a0 = (A + 1) + (A - 1) * cs + sq; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - sq
      }
      b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0
    }
    const x = buf[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y; buf[i] = y
  }
  return buf
}
function saturate(buf, drive) { const k = Math.tanh(drive); for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(drive * buf[i]) / k; return buf }
/** A segment made loopable: the `x` seconds after `len` crossfaded (equal power) over its start. */
function loopify(seg, len, x) {
  const L = Math.round(len * SR), X = Math.round(x * SR), out = seg.slice(0, L)
  for (let i = 0; i < X; i++) { const a = i / X; out[i] = seg[i] * Math.sin(a * Math.PI / 2) + seg[L + i] * Math.cos(a * Math.PI / 2) }
  return out
}
function normPeak(buf, p = 1) { const k = p / (peakOf(buf) || 1); return scale(buf, k) }


// ---- more blocks ----------------------------------------------------------------------------------------------------
function rmsOf(b, a = 0, z = b.length) { let s = 0; for (let i = a; i < z; i++) s += b[i] * b[i]; return Math.sqrt(s / Math.max(1, z - a)) }
function normRms(buf, r = 0.1) { return scale(buf, r / (rmsOf(buf) || 1)) }
/** Soft limiter: clean under `knee` of the ceiling, tanh above, never over `ceil`. */
function limit(buf, ceil = 0.89, knee = 0.6) {
  const k = ceil * knee, span = ceil - k
  for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > k) buf[i] = Math.sign(buf[i]) * (k + span * Math.tanh((a - k) / span)) }
  return buf
}
function bands(buf) {
  const edges = [[30, 80], [80, 250], [250, 800], [800, 2000], [2000, 4000], [4000, 8000], [8000, 16000]]
  return edges.map(([lo, hi]) => { const c = buf.slice(); biquad(c, 'hp', lo, 0.707); biquad(c, 'hp', lo, 0.707); biquad(c, 'lp', hi, 0.707); biquad(c, 'lp', hi, 0.707); return (20 * Math.log10(rmsOf(c) + 1e-9)).toFixed(1) }).join(' ')
}
function report(name, buf) { console.log(name.padEnd(18), (buf.length / SR).toFixed(3) + ' s', 'peak', (20 * Math.log10(peakOf(buf))).toFixed(1), 'rms', (20 * Math.log10(rmsOf(buf))).toFixed(1), '| bands 30-80 80-250 250-800 800-2k 2-4k 4-8k 8-16k:', bands(buf)) }
function writeWav(name, buf) {
  const b = Buffer.alloc(44 + buf.length * 2)
  b.write('RIFF', 0); b.writeUInt32LE(36 + buf.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
  b.writeUInt32LE(SR, 24); b.writeUInt32LE(SR * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(buf.length * 2, 40)
  for (let i = 0; i < buf.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, buf[i])) * 32767), 44 + 2 * i)
  writeFileSync(join(OUT, name), b); report(name, buf)
}
const N = 65536

// ---- measuring a recording's note ------------------------------------------------------------------------------------
function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]] } }
  for (let len = 2; len <= n; len <<= 1) { const ang = -2 * Math.PI / len; for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) { const c = Math.cos(ang * k), s = Math.sin(ang * k), a = i + k, d = a + len / 2; const xr = re[d] * c - im[d] * s, xi = re[d] * s + im[d] * c; re[d] = re[a] - xr; im[d] = im[a] - xi; re[a] += xr; im[a] += xi } } }
/** The strongest note between `lo` and `hi` Hz in the stretch `from` to `to` s, to a fraction of a hertz. */
function f0(b, lo, hi, from = 0, to = b.length / SR) {
  const a = Math.round(from * SR), z = Math.min(b.length, Math.round(to * SR)), mag = new Float64Array(N / 2)
  for (let at = a; at + N <= z || at === a; at += N / 2) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N && at + i < b.length; i++) re[i] = b[at + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N)); fft(re, im); for (let i = 0; i < N / 2; i++) mag[i] += Math.hypot(re[i], im[i]) }
  let bi = 0; for (let i = Math.ceil(lo * N / SR); i < hi * N / SR; i++) if (mag[i] > mag[bi]) bi = i
  const y0 = Math.log(mag[bi - 1]), y1 = Math.log(mag[bi]), y2 = Math.log(mag[bi + 1]), d = 0.5 * (y0 - y2) / (y0 - 2 * y1 + y2)
  return (bi + d) * SR / N
}

// ---- the files --------------------------------------------------------------------------------------------------------
mkdirSync(join(OUT, 'wav'), { recursive: true }); mkdirSync(join(OUT, 'mp3'), { recursive: true })
const names = readdirSync(join(SRC, 'freesound'))
const F = (id) => rec('freesound/' + names.find((n) => n.startsWith(`fs-${id}.`)))
const sec = (b, a, z) => b.slice(Math.round(a * SR), Math.min(b.length, Math.round(z * SR)))
const db = (d) => Math.pow(10, d / 20)
/** Played faster or slower so a note at `from` Hz sounds at `to`. */
const tune = (b, from, to) => rate(b, to / from)
const A = 440, NOTE = (semis) => A * Math.pow(2, semis / 12)
const fadeEnds = (b, i = 0.005, o = 0.05) => { const fi = Math.round(i * SR), fo = Math.round(o * SR); for (let k = 0; k < fi && k < b.length; k++) b[k] *= k / fi; for (let k = 0; k < fo && k < b.length; k++) b[b.length - 1 - k] *= (k / fo) ** 1.5; return b }
/** The level evened out: divided by its own slow envelope (a ringing bowl held, a roar that sags made steady). `keep` leaves that share of the movement in. */
function flatten(b, win = 0.25, keep = 0) {
  const w = Math.round(win * SR), sq = new Float64Array(b.length + 1), out = new Float32Array(b.length)
  for (let i = 0; i < b.length; i++) sq[i + 1] = sq[i] + b[i] * b[i]
  const all = Math.sqrt(sq[b.length] / b.length)
  for (let i = 0; i < b.length; i++) { const a = Math.max(0, i - w), z = Math.min(b.length, i + w); const e = Math.sqrt((sq[z] - sq[a]) / (z - a)); out[i] = b[i] * Math.pow(all / Math.max(e, all * 0.02), 1 - keep) }
  return out
}
/** flatten() on a loop, run round it so the seam is evened as the rest is. */
const loopFlatten = (b, win, keep) => { const three = new Float32Array(b.length * 3); three.set(b); three.set(b, b.length); three.set(b, b.length * 2); return flatten(three, win, keep).slice(b.length, b.length * 2) }
/** A loop of a steady NOTE: joined where its waves line up (within a `period`), crossfaded straight, then made exactly `len` long. */
function tonalLoop(b, start, len, xf, period) {
  const s = Math.round(start * SR), X = Math.round(xf * SR), P = Math.ceil(period * SR), N0 = Math.round(len * SR)
  if (s + N0 + P + X >= b.length) throw new Error(`tonalLoop: ${((s + N0 + P + X) / SR).toFixed(2)} s needed, ${(b.length / SR).toFixed(2)} s there`)
  let best = -Infinity, bd = 0
  for (let d = -P; d <= P; d++) { let c = 0; for (let i = 0; i < X; i += 2) c += b[s + i] * b[s + N0 + d + i]; if (c > best) { best = c; bd = d } }
  const N = N0 + bd, raw = b.slice(s, s + N)
  for (let i = 0; i < X; i++) { const a = i / X; raw[i] = b[s + i] * a + b[s + N + i] * (1 - a) }
  const out = new Float32Array(N0)
  for (let i = 0; i < N0; i++) { const p = i * N / N0, k = Math.floor(p), f = p - k; out[i] = raw[k % N] * (1 - f) + raw[(k + 1) % N] * f }
  return out
}
/** A loop of a steady NOISE: the stretch after it crossfaded (equal power) over its start. */
const noiseLoop = (b, start, len, xf) => { const g = sec(b, start, start + len + xf + 0.01); if (g.length < Math.round((len + xf) * SR)) throw new Error('noiseLoop: too short'); return loopify(g, len, xf) }
const sum = (len, ...parts) => { const o = buffer(len); for (const [b, g] of parts) for (let i = 0; i < o.length; i++) o[i] += b[i % b.length] * g; return o }
/** A filter on a loop, run round it twice so its state at the seam is the loop's own. */
const loopFilter = (b, ...args) => { const two = new Float32Array(b.length * 2); two.set(b); two.set(b, b.length); biquad(two, ...args); return two.slice(b.length) }
/** The loop as its file: a second of its end, the loop, a second of its start, so the app loops well inside the file (PAD to PAD + len). */
const PAD = 1
const padded = (loop) => { const p = Math.round(PAD * SR), o = new Float32Array(loop.length + 2 * p); for (let i = 0; i < o.length; i++) o[i] = loop[(((i - p) % loop.length) + loop.length) % loop.length]; return o }
const seam = (loop) => { let step = 0, mean = 0; for (let i = 1; i < loop.length; i++) mean += Math.abs(loop[i] - loop[i - 1]); mean /= loop.length; step = Math.abs(loop[0] - loop[loop.length - 1]); return (step / mean).toFixed(2) }
const done = []
function put(name, buf, kbps, loop = null) {
  if (loop) console.log(`  ${name}: seam step ${seam(loop)} x the mean step`)
  writeWav(`wav/${name}.wav`, buf)
  execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', join(OUT, 'wav', `${name}.wav`), '-ac', '1', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, join(OUT, 'mp3', `${name}.mp3`)])
  done.push(name)
}
const loopOut = (name, loop, rms, kbps) => { normRms(loop, rms); if (peakOf(loop) > 0.89) limit(loop, 0.89, 0.7); put(name, padded(loop), kbps, loop) }

// ---- the engine ---------------------------------------------------------------------------------------------------
{ // engine-core: the deep drone. A 40 m ship's engines heard from a cabin, a ferry below deck, an engine room's stairs.
  const L = 8
  const ship = biquad(tune(sec(F(274490), 3, 56), 126, 110), 'hp', 24)
  const ferry = sec(F(398851), 4, 58), room = sec(F(74915), 4, 56)
  const core = sum(L, [noiseLoop(ship, 2, L, 2), 1], [noiseLoop(ship, 24, L, 2), 0.7], [noiseLoop(ferry, 6, L, 2), 0.9], [noiseLoop(room, 10, L, 2), 0.3])
  // What a phone's speaker keeps: the drone's own overtones, brought out (the drone driven, and only what that adds above 200 Hz kept).
  const over = loopFilter(loopFilter(saturate(normRms(core.slice(), 0.25), 5), 'hp', 210), 'lp', 1500)
  const all = sum(L, [normRms(core, 0.2), 1], [normRms(over, 0.2), 0.7])
  loopOut('engine-core', loopFilter(loopFilter(all, 'hp', 26), 'lp', 4200), 0.16, 96)
}
{ // engine-turbine: the pods' whine. An F-16's turbine at idle (one clean line near 8.6 kHz), played far slower so the line sits on E6; an engine room's turbine line beside it; a jet's breath over both.
  const L = 6, E6 = NOTE(19)
  const f16 = sec(F(322178), 21, 57), hz = f0(f16, 7000, 10000, 2, 30)
  const line = biquad(biquad(f16.slice(), 'bp', hz, 5), 'bp', hz, 5)
  const at = (to, from, len = L) => tonalLoop(tune(sec(line, from, from + (len + 2.5) * to / hz + 0.5), hz, to), 0.2, len, 1, 1 / to)
  const er = sec(F(675727), 0.5, 24), ehz = f0(er, 1200, 1350)
  const eline = tonalLoop(tune(biquad(biquad(er.slice(), 'bp', ehz, 9), 'bp', ehz, 9), ehz, E6), 1, L, 1, 1 / E6)
  const breath = noiseLoop(biquad(biquad(sec(F(205581), 5, 30), 'hp', 2600), 'lp', 9000), 3, L, 1.5)
  console.log(`  turbine line ${hz.toFixed(0)} Hz, engine room line ${ehz.toFixed(0)} Hz`)
  const all = sum(L, [normRms(at(E6, 0), 0.2), 1], [normRms(at(E6 * 2, 12), 0.2), 0.36], [normRms(at(E6 / 2, 20), 0.2), 0.4], [normRms(eline, 0.2), 0.5], [normRms(breath, 0.2), 0.16])
  loopOut('engine-turbine', loopFlatten(loopFilter(all, 'hp', 260), 0.25, 0.5), 0.14, 96)
}
{ // engine-cores: the two Singularity cores. A transformer's hum on A, a substation's overtones, a large crystal bowl held on A3 (its own overtone is the C sharp above), a singing wine glass on that C sharp.
  const L = 8
  const tr = sec(F(155834), 6, 60), thz = f0(tr, 90, 110)
  const hum = tonalLoop(tune(tr, thz, 110), 2, L, 1.5, 1 / 110)
  const sub = F(395223), shz = f0(sub, 90, 110), subT = tune(sub, shz, 110)
  const over = tonalLoop(subT, 0.2, 4, 0.8, 1 / 110)
  const bowl = sec(F(194434), 2.5, 34), bhz = f0(bowl, 200, 260)
  const held = tonalLoop(flatten(tune(bowl, bhz, 220), 0.4), 1, L, 2, 1 / 220)
  const glass = sec(F(447778), 2, 19), ghz = f0(glass, 550, 700)
  const sing = tonalLoop(flatten(tune(glass, ghz, NOTE(4)), 0.5, 0.5), 1, L, 2, 1 / NOTE(4))
  console.log(`  transformer ${thz.toFixed(2)} Hz, substation ${shz.toFixed(2)}, bowl ${bhz.toFixed(2)}, glass ${ghz.toFixed(2)}`)
  const all = sum(L, [normRms(hum, 0.2), 0.8], [normRms(over, 0.2), 0.5], [normRms(held, 0.2), 0.85], [normRms(sing, 0.2), 0.3])
  loopOut('engine-cores', loopFlatten(loopFilter(all, 'hp', 60), 0.6, 0.45), 0.14, 80)
}
{ // engine-air: the air over the hull. The hiss at a cruise ship's funnel, and the steady air inside a jet.
  const L = 6
  const funnel = biquad(sec(F(338041), 8, 60), 'hp', 350), cabin = biquad(sec(F(437922), 5, 60), 'hp', 220)
  const all = sum(L, [normRms(noiseLoop(funnel, 4, L, 1.5), 0.2), 1], [normRms(noiseLoop(funnel, 25, L, 1.5), 0.2), 0.7], [normRms(noiseLoop(cabin, 10, L, 1.5), 0.2), 0.8])
  loopOut('engine-air', loopFilter(all, 'lp', 9000), 0.14, 96)
}
{ // engine-boost: the overboost's roar and shimmer. An F-4 in full afterburner and two rocket launches; over them a rubbed crystal bowl on A6 and another on C sharp 7.
  const L = 6
  const f4 = flatten(sec(F(104883), 8, 30), 0.5), rocket = flatten(F(182794), 0.5)
  const roar = sum(L, [normRms(noiseLoop(f4, 3, L, 1.5), 0.2), 1], [normRms(noiseLoop(f4, 12, L, 1.5), 0.2), 0.7], [normRms(noiseLoop(rocket, 7.7, 3, 0.8), 0.2), 0.6], [normRms(noiseLoop(rocket, 1, 3, 0.8), 0.2), 0.45])
  const a = sec(F(150452), 1.6, 6), ahz = f0(a, 1500, 2000), c = sec(F(150457), 1.6, 6), chz = f0(c, 1500, 2000)
  const ring = (b, hz, to) => { const l = tonalLoop(flatten(tune(biquad(b.slice(), 'hp', 700), hz, to), 0.3, 0.4), 0.2, 2, 0.5, 1 / to); const three = new Float32Array(l.length * 3); three.set(l); three.set(l, l.length); three.set(l, l.length * 2); return three }
  console.log(`  rubbed bowls ${ahz.toFixed(1)} and ${chz.toFixed(1)} Hz`)
  const grit = loopFilter(loopFilter(saturate(normRms(roar, 0.3), 2.2), 'lp', 7500), 'lowshelf', 140, 0.707, 6)
  const all = sum(L, [normRms(grit, 0.2), 1], [normRms(ring(a, ahz, NOTE(24)), 0.2), 0.2], [normRms(ring(c, chz, NOTE(28)), 0.2), 0.13])
  loopOut('engine-boost', loopFilter(all, 'hp', 38), 0.16, 96)
}

// ---- the moments ---------------------------------------------------------------------------------------------------
const bowlHit = (id, lo, hi, to, len) => { const b = F(id), hz = f0(b, lo, hi, 0, 2); return fadeEnds(sec(tune(b, hz, to), 0, len), 0.001, len * 0.5) }
const clunk = () => fadeEnds(sec(F(262509), 7.2, 7.75), 0.002, 0.2)
const whine = (() => { const f16 = sec(F(322178), 21, 57), hz = f0(f16, 7000, 10000, 2, 30); return { buf: biquad(biquad(f16.slice(), 'bp', hz, 4), 'bp', hz, 4), hz } })()
/** The turbine's line gliding from one note to another over `len` s: the recording played at a changing speed. */
const glide = (from, to, len) => varRate(whine.buf, (t) => (from * Math.pow(to / from, Math.min(1, t / len))) / whine.hz, len, 2)
{ // boost-in: the overboost catching. A rocket's ignition, a contactor's thunk played low, a crystal bowl struck on A5.
  const len = 1.9, o = buffer(len)
  const ign = sec(F(182794), 0.44, 0.44 + len)
  mix(o, scale(normPeak(ign, 1), env([[0, 1], [0.35, 0.85], [1.1, 0.35], [len, 0]])), 0, 0.8)
  mix(o, biquad(rate(normPeak(clunk(), 1), 0.5), 'lp', 320), 0, 0.9)
  mix(o, normPeak(bowlHit(150453, 1000, 2000, NOTE(12), 1.8), 1), 0.02, 0.22)
  mix(o, normPeak(bowlHit(150454, 1000, 2000, NOTE(19), 1.8), 1), 0.05, 0.12)
  put('boost-in', fadeEnds(limit(normPeak(o, 0.86), 0.89, 0.75), 0.002, 0.3), 96)
}
{ // boost-out: the overboost letting go. The rocket's roar falling in pitch and closing, a hatch's hiss played low.
  const len = 2.1, o = buffer(len)
  const roar = varRate(sec(F(182794), 1.2, 6), (t) => 1 - 0.5 * Math.min(1, t / 1.6), len)
  mix(o, scale(biquad(normRms(roar, 0.2), 'lp', (t) => 3200 * Math.pow(0.08, Math.min(1, t / 1.7))), env([[0, 0], [0.03, 1], [0.5, 0.6], [len, 0]])), 0, 1)
  mix(o, scale(normRms(rate(F(402500), 0.45), 0.2), env([[0, 0], [0.05, 0.5], [1.2, 0.15], [len, 0]])), 0.02, 1)
  mix(o, normPeak(glide(NOTE(28), NOTE(12), 1.4), 1), 0, (t) => 0.1 * Math.max(0, 1 - t / 1.4))
  put('boost-out', fadeEnds(normPeak(o, 0.6), 0.002, 0.4), 96)
}
{ // seat-in: the hatch seals, a contactor closes, the cores spin up from far below their note, and the ship's two notes rise: A, then C sharp.
  const len = 3.6, o = buffer(len)
  mix(o, scale(normPeak(rate(F(402500), 0.7), 1), env([[0, 1], [1.5, 0.7], [2.6, 0]])), 0, 0.22)
  mix(o, biquad(normPeak(clunk(), 1), 'lp', 2400), 0.06, 0.5)
  mix(o, biquad(rate(normPeak(clunk(), 1), 0.5), 'lp', 300), 0.06, 0.6)
  const up = glide(NOTE(-24), NOTE(7), 2.0)
  mix(o, normPeak(up, 1), 0.15, (t) => 0.2 * Math.min(1, (t - 0.15) / 0.5) * Math.max(0, Math.min(1, (2.45 - t) / 0.5)))
  const hum = tune(sec(F(262509), 0.8, 3.4), f0(sec(F(262509), 0.8, 3.4), 100, 140), 110)
  mix(o, normRms(hum, 0.2), 0.2, (t) => 0.5 * Math.min(1, (t - 0.2) / 1.2) * Math.max(0, Math.min(1, (2.6 - t) / 0.6)))
  mix(o, normPeak(bowlHit(194434, 200, 260, 220, 1.7), 1), 1.85, 0.3)
  mix(o, normPeak(bowlHit(150453, 1000, 2000, NOTE(12), 1.6), 1), 1.9, 0.42)
  mix(o, normPeak(bowlHit(150454, 1000, 2000, NOTE(16), 1.5), 1), 2.12, 0.4)
  put('seat-in', fadeEnds(normPeak(o, 0.8), 0.002, 0.4), 96)
}
{ // seat-out: the two notes fall, C sharp then A, the cores spin down, the hatch breathes out.
  const len = 2.8, o = buffer(len)
  mix(o, normPeak(bowlHit(150454, 1000, 2000, NOTE(16), 1.5), 1), 0, 0.4)
  mix(o, normPeak(bowlHit(150453, 1000, 2000, NOTE(12), 1.8), 1), 0.2, 0.42)
  mix(o, normPeak(bowlHit(194434, 200, 260, 220, 2.2), 1), 0.2, 0.3)
  mix(o, normPeak(glide(NOTE(7), NOTE(-26), 2.0), 1), 0.1, (t) => 0.2 * Math.min(1, (t - 0.1) / 0.1) * Math.max(0, 1 - (t - 0.1) / 2.0))
  mix(o, scale(normPeak(rate(F(402500), 0.55), 1), env([[0, 0], [0.1, 1], [1.2, 0.5], [2.4, 0]])), 0.35, 0.16)
  put('seat-out', fadeEnds(normPeak(o, 0.8), 0.002, 0.5), 96)
}

// ---- the PRISM laser ------------------------------------------------------------------------------------------------
{ // prism-bowl-a: a large crystal bowl struck, on A3. The app plays it at three speeds: the red, yellow and green rays' notes.
  const b = F(194434), hz = f0(b, 200, 260, 0.4, 6), at = Math.max(0, 0.382 - 0.004)
  const hit = sec(tune(biquad(sec(b, at, at + 9), 'hp', 90), hz, 220), 0, 8)
  put('prism-bowl-a', fadeEnds(normPeak(hit, 0.8), 0.002, 2.5), 80)
}
{ // prism-bowl-b: a singing bowl struck with a soft mallet, on E5: the blue and violet rays' notes.
  const b = F(415141), hz = f0(b, 450, 600, 0.2, 6), at = Math.max(0, 0.127 - 0.004)
  const hit = sec(tune(biquad(biquad(sec(b, at, at + 9), 'hp', 330), 'hp', 330), hz, NOTE(7)), 0, 6)
  put('prism-bowl-b', fadeEnds(normPeak(hit, 0.8), 0.002, 2), 80)
}
{ // prism-chimes: wind chimes, played a little fast so their strongest note is an A.
  const c = sec(F(437337), 44.12, 49.8), hz = f0(c, 1500, 1700)
  const ch = sec(tune(biquad(c, 'hp', 900), hz, NOTE(24)), 0, 4.6)
  put('prism-chimes', fadeEnds(normPeak(ch, 0.8), 0.03, 1.4), 96)
}
{ // prism-glass: the locked beam: a wet finger round a wine glass, on A5, and the same glass an octave under it.
  const L = 4, g = sec(F(447778), 1.6, 19), hz = f0(g, 550, 700)
  const top = tonalLoop(flatten(tune(g, hz, NOTE(12)), 0.3, 0.2), 0.5, L, 1, 1 / NOTE(12))
  const low = tonalLoop(flatten(tune(sec(g, 6, 17), hz, A), 0.3, 0.2), 0.5, L, 1, 1 / A)
  const g2 = sec(F(447799), 0.9, 4.3), hz2 = f0(g2, 800, 950)
  const second = tonalLoop(flatten(tune(g2, hz2, NOTE(12) * 1.0012), 0.3, 0.2), 0.2, 2, 0.6, 1 / NOTE(12))
  loopOut('prism-glass', loopFlatten(sum(L, [normRms(top, 0.2), 1], [normRms(low, 0.2), 0.4], [normRms(second, 0.2), 0.3]), 0.15, 0.35), 0.16, 80)
}
{ // prism-hum: the low hum under the beam: the transformer on A, a substation's overtones, a 20 kV arc's buzz.
  const L = 4
  const tr = sec(F(155834), 62, 110), thz = f0(tr, 90, 110)
  const hum = tonalLoop(tune(tr, thz, 110), 2, L, 1, 1 / 110)
  const sub = F(395223), shz = f0(sub, 90, 110)
  const over = tonalLoop(tune(sub, shz, 110), 0.3, L, 0.8, 1 / 110)
  const arc = sec(F(210878), 0.3, 5.4), bz = noiseLoop(biquad(tune(arc, f0(arc, 100, 140), 110), 'lp', 1600), 0.2, L, 0.8)
  loopOut('prism-hum', sum(L, [normRms(hum, 0.2), 1], [normRms(over, 0.2), 0.6], [normRms(bz, 0.2), 0.3]), 0.16, 64)
}
{ // prism-arc: the crackle where the beam lands: an arc welder on steel, and the 20 kV arc's own spit.
  const L = 3
  const weld = flatten(biquad(sec(F(256915), 0.7, 9), 'hp', 1300), 0.12, 0.5), hv = biquad(sec(F(210878), 0.3, 5.4), 'hp', 500)
  loopOut('prism-arc', sum(L, [normRms(noiseLoop(weld, 0.1, L, 0.5), 0.2), 1], [normRms(noiseLoop(weld, 4, L, 0.5), 0.2), 0.6], [normRms(noiseLoop(hv, 0.5, L, 0.5), 0.2), 0.35]), 0.14, 96)
}
{ // prism-release: the fans opening again: a wine glass tapped, on A5, and one wind chime tube two octaves over the unison.
  const len = 1.9, o = buffer(len)
  const tap = sec(F(566925), 11.95, 14.6), thz = f0(tap, 500, 700, 0.1, 1.5)
  mix(o, normPeak(biquad(tune(tap, thz, NOTE(12)), 'lp', 7000), 1), 0, 0.8)
  const tube = F(398494), uhz = f0(tube, 1300, 1550, 0, 2)
  mix(o, normPeak(tune(tube, uhz, NOTE(24)), 1), 0.07, 0.3)
  console.log(`  tapped glass ${thz.toFixed(1)} Hz, chime tube ${uhz.toFixed(1)} Hz`)
  put('prism-release', fadeEnds(normPeak(o, 0.6), 0.001, 0.8), 96)
}
console.log('made', done.length, 'files')
