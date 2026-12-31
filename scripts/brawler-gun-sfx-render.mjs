/**
 * render.mjs: Brawler chaingun sound previews, v2 (owner 2026-12-28: "like a real rotary cannon", A-10 GAU-8 BRRRT).
 * Real recordings (public domain / CC0 military audio, Mixkit) layered with synthesis. Sources and licences: public/audio/brawler/CREDITS.md.
 *
 * Usage: node scripts/brawler-gun-sfx-render.mjs <sources dir> [out dir]      FFMPEG=/path/to/ffmpeg (default: ffmpeg on the PATH)
 * The sources dir holds fs-205582.ogg, fs-163119.ogg, dvids-151088-186s-194s.flac and mixkit/<n>.mp3.
 * Seeded: a run makes the same files.
 */
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SR = 48000
const SRC = process.argv[2]
const OUT = process.argv[3] ?? '.'
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
if (!SRC) { console.error('usage: node render.mjs <sources dir> [out dir]'); process.exit(2) }

// ---- sources and blocks (after scripts/well-sfx-render.mjs) ----------------------------------------------------------
const decoded = new Map()
function rec(n) {
  if (!decoded.has(n)) {
    const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', join(SRC, typeof n === "number" ? `mixkit/${n}.mp3` : n), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 })
    decoded.set(n, new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice())
  }
  return decoded.get(n)
}
const buffer = (len) => new Float32Array(Math.round(len * SR))
function peakOf(b) { let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return p }
/** Time (s) of the first sample over `thr` of the peak. */
function onset(buf, thr = 0.2) { const p = peakOf(buf) * thr; for (let i = 0; i < buf.length; i++) if (Math.abs(buf[i]) > p) return i / SR; return 0 }
function cut(buf, from, to, fadeIn = 0.002, fadeOut = 0.01) {
  const a = Math.max(0, Math.round(from * SR)), b = Math.min(buf.length, Math.round(to * SR))
  const out = buf.slice(a, b)
  const fi = Math.round(fadeIn * SR), fo = Math.round(fadeOut * SR)
  for (let i = 0; i < fi && i < out.length; i++) out[i] *= i / fi
  for (let i = 0; i < fo && i < out.length; i++) out[out.length - 1 - i] *= i / fo
  return out
}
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
function noise(seed) {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1
  }
}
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
function reverb(buf, { size = 0.6, damp = 0.5, wet = 0.2, dry = 1, tail = 0.6, spread = 1 } = {}) {
  const n = buf.length + Math.round(tail * SR), out = new Float32Array(n)
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((d) => ({ d: Math.round(d * spread), b: new Float32Array(Math.round(d * spread)), i: 0, z: 0 }))
  const alls = [556, 441, 341, 225].map((d) => ({ d: Math.round(d * spread), b: new Float32Array(Math.round(d * spread)), i: 0 }))
  const fb = 0.7 + 0.28 * size
  for (let s = 0; s < n; s++) {
    const x = (s < buf.length ? buf[s] : 0) * 0.015
    let y = 0
    for (const c of combs) { const o = c.b[c.i]; c.z = o * (1 - damp) + c.z * damp; c.b[c.i] = x + c.z * fb; c.i = (c.i + 1) % c.d; y += o }
    for (const a of alls) { const o = a.b[a.i]; a.b[a.i] = y + o * 0.5; a.i = (a.i + 1) % a.d; y = o - y }
    out[s] = y * wet + (s < buf.length ? buf[s] : 0) * dry
  }
  return out
}
function comb(buf, { ms = 6, depth = 1.5, lfo = 1 / 3, fb = 0.6, mixAmt = 0.5 } = {}) {
  const max = Math.ceil((ms + depth + 2) * SR / 1000), line = new Float32Array(max), out = new Float32Array(buf.length)
  let w = 0
  for (let i = 0; i < buf.length; i++) {
    const d = (ms + depth * Math.sin(2 * Math.PI * lfo * i / SR)) * SR / 1000
    let r = w - d; while (r < 0) r += max
    const k = Math.floor(r), f = r - k
    const o = line[k % max] * (1 - f) + line[(k + 1) % max] * f
    line[w] = buf[i] + o * fb; w = (w + 1) % max
    out[i] = buf[i] * (1 - mixAmt) + o * mixAmt
  }
  return out
}
function thump(len, { hi = 150, lo = 46, decay = 0.04, amp = 1, drive = 2.4 }) {
  const out = buffer(len); let ph = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR, fr = lo + (hi - lo) * Math.exp(-t / 0.018)
    ph += 2 * Math.PI * fr / SR
    out[i] = amp * Math.sin(ph) * Math.exp(-t / decay) * Math.min(1, t / 0.0015)
  }
  return saturate(out, drive)
}
/** A struck metal part: inharmonic partials, each a detuned pair (a shimmer), ringing `decay` s (higher ones shorter). */
function ring(len, { f0, ratios = [1, 1.63, 2.41, 3.12, 6.9], gains = [1, 0.7, 0.45, 0.3, 0.12], decay = 0.08, amp = 1, seed = 5 }) {
  const out = buffer(len), rnd = noise(seed)
  ratios.forEach((r, j) => {
    const f = f0 * r, d = decay / Math.sqrt(r), ph = rnd() * Math.PI
    for (let i = 0; i < out.length; i++) {
      const t = i / SR
      out[i] += amp * gains[j] * Math.exp(-t / d) * (Math.sin(2 * Math.PI * f * t + ph) + 0.6 * Math.sin(2 * Math.PI * f * 1.007 * t)) * Math.min(1, t / 0.0008)
    }
  })
  return out
}
/** A buffer `len` of noise. */
function noiseBuf(len, seed) { const r = noise(seed), out = buffer(len); for (let i = 0; i < out.length; i++) out[i] = r(); return out }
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
function tile(buf, n) { const o = new Float32Array(buf.length * n); for (let k = 0; k < n; k++) o.set(buf, k * buf.length); return o }
/** Feed-forward compressor (peak follower). thr in dB. */
function compress(buf, { thr = -12, ratio = 4, att = 0.003, rel = 0.08, makeup = 0 } = {}) {
  const ca = Math.exp(-1 / (att * SR)), cr = Math.exp(-1 / (rel * SR)), mk = Math.pow(10, makeup / 20)
  let e = 0
  for (let i = 0; i < buf.length; i++) {
    const a = Math.abs(buf[i]); e = a > e ? ca * e + (1 - ca) * a : cr * e + (1 - cr) * a
    const db = 20 * Math.log10(e + 1e-9), over = db - thr
    buf[i] *= (over > 0 ? Math.pow(10, -over * (1 - 1 / ratio) / 20) : 1) * mk
  }
  return buf
}
/** Soft limiter: clean under `knee` of the ceiling, tanh above, never over `ceil`. */
function limit(buf, ceil = 0.89, knee = 0.6) {
  const k = ceil * knee, span = ceil - k
  for (let i = 0; i < buf.length; i++) { const a = Math.abs(buf[i]); if (a > k) buf[i] = Math.sign(buf[i]) * (k + span * Math.tanh((a - k) / span)) }
  return buf
}
/**
 * A steady recording stretched to any length and made to loop: chunks of `src` from seeded places, each joined to the
 * last with an equal-power crossfade at the best-matching offset (within one firing period), the end joined to the start.
 */
function weave(src, len, seed, { chunk = [0.28, 0.6], xf = 0.03, period = 1 / 65 } = {}) {
  const N = Math.round(len * SR), X = Math.round(xf * SR), P = Math.round(period * SR), rnd = noise(seed)
  const u = () => (rnd() + 1) / 2
  const gen = new Float32Array(N + X)
  const corr = (a, b) => { let s = 0; for (let i = 0; i < X; i += 2) s += src[a + i] * src[b + i]; return s }
  let w = 0, p = Math.floor(u() * (src.length - SR)), first = p
  const maxStart = src.length - Math.round(chunk[1] * SR) - X - P - 2
  while (w < N + X) {
    let L = Math.round((chunk[0] + (chunk[1] - chunk[0]) * u()) * SR)
    if (p + L + X + P >= src.length) L = Math.max(X * 2, src.length - p - X - P - 1)
    const end = Math.min(N + X, w + L)
    for (let i = w; i < end; i++) gen[i] = src[p + (i - w)]
    const tailAt = p + (end - w)   // where the source would carry on
    w = end
    if (w >= N + X) break
    // next chunk: best of a few seeded candidates, each slid within one period
    let best = -Infinity, bp = 0
    for (let c = 0; c < 6; c++) {
      const base = Math.floor(u() * maxStart)
      for (let d = 0; d < P; d += 3) { const s = corr(tailAt - X, base + d); if (s > best) { best = s; bp = base + d } }
    }
    // crossfade the last X samples already written into the new chunk
    for (let i = 0; i < X; i++) { const a = i / X; gen[w - X + i] = gen[w - X + i] * Math.cos(a * Math.PI / 2) + src[bp + i] * Math.sin(a * Math.PI / 2) }
    p = bp + X
  }
  const out = gen.slice(0, N)
  for (let i = 0; i < X; i++) { const a = i / X; out[i] = gen[i] * Math.sin(a * Math.PI / 2) + gen[N + i] * Math.cos(a * Math.PI / 2) }
  return out
}
/** Start and end (s) of the loudest sustained stretch. */
function burstBounds(buf, thrDb = 8) {
  const w = Math.round(0.02 * SR), e = []
  for (let i = 0; i + w <= buf.length; i += w) e.push(20 * Math.log10(rmsOf(buf, i, i + w) + 1e-9))
  const mx = Math.max(...e); let a = e.findIndex((v) => v > mx - thrDb), z = e.length - 1
  while (e[z] < mx - thrDb) z--
  return [a * 0.02, (z + 1) * 0.02]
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

// ---- the gun --------------------------------------------------------------------------------------------------------
const LOOP = 3.0
const SHOTS = 196                 // in one loop: 65.3 a second (the GAU-8 fires about 65), a multiple of the 7 barrels
const RATE = SHOTS / LOOP
const BARRELS = 7
const WHINE = 940                 // barrel drive whine at full speed, Hz
// each barrel hits a little differently, so the roar growls at the barrel cluster's turn rate (9.3 a second)
const BARREL_GAIN = [1, 0.86, 0.95, 0.8, 0.98, 0.84, 0.92]

/** The drive at speed s(t) (0 to 1), level lev(t): saturated saw grumble locked to half the firing rate, sub, gear whine. */
function motor(len, s, lev, { seed = 21 } = {}) {
  const grumble = buffer(len), whine = buffer(len), sub = buffer(len), rnd = noise(seed)
  let p1 = 0, p2 = 0, p3 = 0, p4 = 0, p5 = 0, jit = 0
  for (let i = 0; i < grumble.length; i++) {
    const t = i / SR, v = s(t), l = lev(t)
    jit = jit * 0.999 + 0.001 * rnd()
    const fm = (9 + (RATE / 2 - 9) * v) * (1 + 0.5 * jit)
    p1 += fm / SR; p3 += 2 * Math.PI * fm / SR
    grumble[i] = l * ((2 * (p1 - Math.floor(p1)) - 1) + 0.6 * (2 * ((p1 * 1.011) % 1) - 1))
    sub[i] = l * Math.sin(p3)
    const fw = 90 + (WHINE - 90) * v
    p2 += 2 * Math.PI * fw / SR; p4 += 2 * Math.PI * fw * 1.006 / SR; p5 += 2 * Math.PI * fw * 0.5 / SR
    whine[i] = l * Math.sqrt(v) * (Math.sin(p2) + 0.7 * Math.sin(p4) + 0.3 * Math.sin(2 * p2) + 0.5 * Math.sin(p5)) * (0.72 + 0.28 * Math.sin(2 * Math.PI * p1 * 2 / BARRELS))
  }
  saturate(grumble, 3)
  biquad(grumble, 'lp', (t) => 180 + 700 * s(t), 1.3); biquad(grumble, 'hp', 32)
  biquad(whine, 'bp', (t) => 90 + (WHINE - 90) * s(t), 1.6)
  const out = buffer(len)
  mix(out, grumble, 0, 0.55); mix(out, sub, 0, 0.3); mix(out, whine, 0, 0.2)
  return out
}
/** The barrel drive's whine on its own (electric and gear): a detuned pair, its octave and a fifth, following the speed. */
function whineLayer(len, s, seed = 27) {
  const out = buffer(len), rnd = noise(seed); let a = 0, b = 0, c = 0, j = 0
  for (let i = 0; i < out.length; i++) {
    const v = s(i / SR); j = j * 0.9995 + 0.0005 * rnd()
    const f = (90 + (WHINE - 90) * v) * (1 + 0.8 * j)
    a += 2 * Math.PI * f / SR; b += 2 * Math.PI * f * 1.007 / SR; c += 2 * Math.PI * f * 1.5 / SR
    out[i] = Math.sqrt(v) * (Math.sin(a) + 0.8 * Math.sin(b) + 0.35 * Math.sin(2 * a + 0.3 * Math.sin(c)) + 0.25 * Math.sin(c))
  }
  return normRms(saturate(out, 1.4), 0.2)
}
function clickGrain(k, rnd, bright = 1) {
  const u = () => (rnd() + 1) / 2
  const pick = k % 3
  let g
  if (pick === 0) { const b = rec(1674); g = rate(cut(b, 0, 0.05, 0.0005, 0.02), 0.7 + 0.2 * u()) }
  else if (pick === 1) { const b = rec(2642), at = 1 + 5 * u(); g = cut(b, at, at + 0.035, 0.001, 0.02) }
  else { const b = rec(1665), o = onset(b, 0.5); g = rate(cut(b, o - 0.002, o + 0.04, 0.0005, 0.02), 0.65 + 0.15 * u()) }
  biquad(g, 'hp', 300); biquad(g, 'peak', 3000, 0.9, -8); biquad(g, 'lp', 3500 + 3500 * bright)
  return normPeak(g, 1)
}
const GRAINS = Array.from({ length: 21 }, (_, k) => clickGrain(k, noise(900 + k), 0.7))
/** Barrel and feed clicks at RATE * s(t); they merge into a buzz at speed. */
function clatter(len, s, lev, seed = 33) {
  const out = buffer(len), rnd = noise(seed)
  let ph = 0.6, k = 0
  for (let i = 0; i < out.length; i++) {
    ph += RATE * Math.max(0, s(i / SR)) / SR
    if (ph >= 1) { ph -= 1; const t = i / SR; mix(out, GRAINS[Math.floor(((rnd() + 1) / 2) * 21) % 21], t + 0.001 * rnd(), lev(t) * BARREL_GAIN[k++ % BARRELS] * (0.85 + 0.15 * rnd())) }
  }
  return out
}

// ---- the recorded cannons -------------------------------------------------------------------------------------------
/** The A-10's GAU-8 itself (CC0 Freesound 205582, from a US government video): the steady 2 s of its last burst. */
function a10Steady() {
  const all = rec('fs-205582.ogg'), seg = all.slice(Math.round(78.9 * SR), Math.round(82.3 * SR))
  const [a, z] = burstBounds(seg)
  console.log('A-10 burst in file at', (78.9 + a).toFixed(2), 'to', (78.9 + z).toFixed(2), 's')
  return rate(seg.slice(Math.round((a + 0.12) * SR), Math.round((z - 0.06) * SR)), RATE / 63.9)   // 63.9 a second in the recording
}
/** A Phalanx CIWS (M61 Vulcan, the GAU-8's little brother; CC0 Freesound 163119), slowed from 79.5 to our rate: deeper, heavier. */
function phalanxSteady() { const all = rec('fs-163119.ogg'); return rate(all.slice(Math.round(0.24 * SR), Math.round(1.40 * SR)), RATE / 79.5) }
function phalanxTail() { const all = rec('fs-163119.ogg'); return rate(all.slice(Math.round(1.93 * SR)), RATE / 79.5) }

// ---- 2. fire loop ---------------------------------------------------------------------------------------------------
/** Synth, one pass of the loop: sub punches, tear, energy. Strictly periodic over LOOP. */
function synthShots(variant) {
  const sub = buffer(LOOP), tear = buffer(LOOP), zap = buffer(LOOP), rnd = noise(77)
  const dt = 1 / RATE
  const mk = (len, fn) => { const b = buffer(len); for (let i = 0; i < b.length; i++) b[i] = fn(i / SR); return b }
  // wrap-around mixing so shots near the end ring into the start
  const wmix = (out, src, at, g) => { let a = Math.round(at * SR); for (let i = 0; i < src.length; i++) { out[((a + i) % out.length + out.length) % out.length] += src[i] * g } }
  for (let k = 0; k < SHOTS; k++) {
    const t = k * dt + 0.0006 * rnd(), g = BARREL_GAIN[k % BARRELS] * (0.92 + 0.08 * rnd()), u = (rnd() + 1) / 2
    // sub punch: a short falling thump, long enough to overlap its neighbours into one heavy tone
    wmix(sub, thump(0.05, { hi: 190 + 30 * u, lo: 58, decay: 0.014, amp: 1, drive: 2.2 }), t, g)
    // tear: a 5 ms burst of band noise per round (the "rip")
    { const n = noiseBuf(0.02, 2000 + k); scale(n, (x) => Math.exp(-x / 0.0035) * Math.min(1, x / 0.0003)); wmix(tear, n, t + 0.0004, g) }
    // energy: a falling zap, locked to the round
    { let ph = 0; const f0 = variant === 'B' ? 2400 : 1500
      const z = mk(0.014, (x) => { const f = 170 + f0 * Math.exp(-x / 0.0035); ph += 2 * Math.PI * f / SR; return Math.sin(ph) * Math.exp(-x / 0.005) })
      wmix(zap, z, t + 0.0008, g) }
  }
  return { sub, tear, zap }
}
function fireLoop(variant) {
  const B = variant === 'B'
  // recorded layers, woven to the loop length
  const a10 = weave(a10Steady(), LOOP, 11, { period: 1 / RATE })
  const phx = weave(phalanxSteady(), LOOP, 12, { period: 1 / RATE })
  const { sub, tear, zap } = synthShots(variant)
  const T3 = (b) => tile(b, 3)
  const mid = (b) => b.slice(Math.round(LOOP * SR), Math.round(2 * LOOP * SR))
  // everything is processed as three loops end to end and the middle one kept, so filters, rooms and compressors wrap
  const A = T3(a10); biquad(A, 'hp', 45); biquad(A, 'lowshelf', 140, 0.7, 3); biquad(A, 'peak', 420, 1.0, 2); biquad(A, 'lp', 5200)
  const Px = T3(phx); biquad(Px, 'hp', 50); biquad(Px, 'peak', 3000, 0.7, -5); biquad(Px, 'highshelf', 6500, 0.7, -2); biquad(Px, 'lp', 10000)
  const S = T3(sub); biquad(S, 'lp', 260, 0.8); biquad(S, 'hp', 38)
  // the fundamental itself: a sine at the firing rate with a little of the octave under it (the grumble you feel)
  const F = buffer(LOOP * 3); for (let i = 0; i < F.length; i++) { const t = i / SR; F[i] = Math.sin(2 * Math.PI * RATE * t) + 0.45 * Math.sin(Math.PI * RATE * t + 0.7) }
  saturate(F, 1.6); normRms(F, 0.2)
  const Tr = T3(tear); biquad(Tr, 'bp', 900, 0.7); biquad(Tr, 'peak', 1400, 1.2, 4); saturate(Tr, 4); biquad(Tr, 'lp', 2600); biquad(Tr, 'hp', 350)
  const Z = T3(zap); saturate(Z, 2.5); biquad(Z, 'peak', 3000, 0.8, -8); biquad(Z, 'lp', B ? 5000 : 3200); biquad(Z, 'hp', 200)
  normRms(A, 0.2); normRms(Px, 0.2); normRms(S, 0.2); normRms(Tr, 0.2); normRms(Z, 0.2)
  // the roar bus: the real cannons, glued
  const roar = buffer(LOOP * 3)
  mix(roar, A, 0, 1.0); mix(roar, Px, 0, B ? 0.7 : 0.85)
  // each round punched into the recordings: a gate locked to the synth rounds, so the roar keeps a hard 65-a-second edge
  for (let i = 0; i < roar.length; i++) { const ph = (i / SR * RATE) % 1, k = Math.floor(i / SR * RATE) % BARRELS; roar[i] *= (0.5 + 0.5 * Math.exp(-ph / 0.3)) * (0.85 + 0.15 * BARREL_GAIN[k]) * 1.35 }
  // grit: a parallel copy, band-limited and driven hard (the gritty mid tear), under the clean one
  const grit = roar.slice(); biquad(grit, 'hp', 180); biquad(grit, 'lp', 1800); saturate(scale(grit, 6), 1.5); biquad(grit, 'lp', 2400); biquad(grit, 'peak', 3000, 0.8, -6); normRms(grit, 0.2)
  const bus = buffer(LOOP * 3)
  mix(bus, roar, 0, 1.0); mix(bus, grit, 0, 0.45); mix(bus, S, 0, 1.5); mix(bus, F, 0, 0.8); mix(bus, Tr, 0, 0.68); mix(bus, Z, 0, B ? 0.3 : 0.14)
  // the barrel cluster turning: the whole roar breathes at 9.3 a second (one turn of 7 barrels), plus a slow uneven wobble
  { let w = 0; const rnd = noise(5)
    for (let i = 0; i < bus.length; i++) { const t = i / SR; bus[i] *= 1 + 0.07 * Math.sin(2 * Math.PI * (RATE / BARRELS) * t) + 0.04 * Math.sin(2 * Math.PI * (2 / LOOP) * t + 1) } }
  // mechanical: feed rattle (a real spinning rattle and the click grains at the firing rate) and the drive under it
  const rat = cut(rec(2642), 1.0, 1.0 + LOOP + 0.4, 0, 0); biquad(rat, 'hp', 700); biquad(rat, 'peak', 3000, 0.9, -8); biquad(rat, 'lp', 5500)
  const rattle = T3(loopify(normRms(rat, 0.2), LOOP, 0.35))
  const clk = T3(loopify(clatter(LOOP + 0.4, () => 1, () => 1, 35), LOOP, 0.35)); normRms(clk, 0.2)
  const mot = T3(loopify(motor(LOOP + 0.4, () => 1, () => 1), LOOP, 0.35)); normRms(mot, 0.2)
  const mm = cut(rec(2646), 2.0, 2.0 + LOOP + 0.4, 0, 0); biquad(mm, 'hp', 120); biquad(mm, 'peak', 3000, 0.8, -8); biquad(mm, 'lp', 5000)
  const machine = T3(loopify(normRms(mm, 0.2), LOOP, 0.35))
  mix(bus, rattle, 0, 0.16); mix(bus, clk, 0, 0.2); mix(bus, mot, 0, 0.3); mix(bus, machine, 0, 0.12)
  // energy edge: a slow resonant comb over the lot (its sweep repeats once a loop), and for B a plasma hum on the 2nd harmonic
  let fx = comb(bus, { ms: B ? 3.4 : 4.2, depth: B ? 1.4 : 0.9, lfo: 1 / LOOP, fb: B ? 0.62 : 0.4, mixAmt: B ? 0.3 : 0.14 })
  if (B) {
    const hum = buffer(LOOP * 3); let p = 0
    for (let i = 0; i < hum.length; i++) { const t = i / SR; p += 2 * RATE / SR; const s1 = 2 * (p % 1) - 1, s2 = 2 * ((p * 1.5) % 1) - 1; hum[i] = (s1 + 0.6 * s2) * (0.6 + 0.4 * Math.sin(2 * Math.PI * RATE * t)) }
    biquad(hum, 'bp', (t) => 700 + 450 * Math.sin(2 * Math.PI * t / LOOP), 3); saturate(hum, 2); biquad(hum, 'lp', 2500); normRms(hum, 0.2)
    mix(fx, hum, 0, 0.22)
  }
  // glue, then space: a tight room and a low slap off something big
  compress(fx, { thr: -16, ratio: 3, att: 0.004, rel: 0.09 })
  const room = reverb(fx, { size: 0.5, damp: 0.55, wet: 0.14, tail: 0, spread: 1.25 })
  { const slap = room.slice(); biquad(slap, 'lp', 900); biquad(slap, 'hp', 70); const d = Math.round(0.118 * SR), d2 = Math.round(0.231 * SR)
    for (let i = room.length - 1; i >= d2; i--) room[i] += 0.2 * slap[i - d] + 0.11 * slap[i - d2] }
  // master: weight low, no 2 to 4 kHz glare, a little air kept
  biquad(room, 'hp', 32); biquad(room, 'lowshelf', 110, 0.7, 2.5); biquad(room, 'peak', 230, 1.0, 1.5)
  biquad(room, 'peak', 1300, 0.9, 3.5); biquad(room, 'peak', 2900, 0.8, -4); biquad(room, 'highshelf', 5000, 0.7, 3)
  compress(room, { thr: -10, ratio: 4, att: 0.002, rel: 0.06 })
  const out = mid(room)
  return limit(scale(out, 0.93 / peakOf(out) * 1.55), 0.89, 0.55)
}

// ---- 1. spin-up, 2.0 s ----------------------------------------------------------------------------------------------
const spinCurve = (t) => { const x = Math.min(1, Math.max(0, t / 1.9)); return 0.03 + 0.97 * (1 - Math.pow(1 - x, 2.2)) }
function spinUp() {
  const T = 2.0, s = spinCurve
  const out = buffer(T)
  mix(out, normRms(motor(T, s, env([[0, 0.3], [0.3, 0.7], [1.9, 1]])), 0.2), 0, 0.9)
  mix(out, whineLayer(T, s), 0, env([[0, 0.1], [0.4, 0.3], [1.9, 0.5]]))
  // a real electric machine, wound up with the barrels
  const m = varRate(rec(2646), (t) => 0.3 + 0.75 * s(t), T, 1.2)
  biquad(m, 'hp', 90); biquad(m, 'peak', 3000, 0.8, -8); biquad(m, 'lp', (t) => 1000 + 2200 * s(t)); biquad(m, 'lp', (t) => 1000 + 2200 * s(t))
  mix(out, normRms(m, 0.2), 0, env([[0, 0], [0.12, 0.3], [1.9, 0.62]]))
  // grumble: the tank engine, slowed
  const g = varRate(rec(2753), (t) => 0.45 + 0.45 * s(t), T, 3)
  biquad(g, 'lp', 480, 0.9); biquad(g, 'lowshelf', 100, 0.7, 5)
  mix(out, normRms(g, 0.2), 0, env([[0, 0.3], [0.5, 0.6], [1.9, 0.95]]))
  // hydraulics: pressure coming on at the start (the bus door's valve, slowed), then a servo whine climbing
  { const b = rec(2709); const c = rate(cut(b, 0, 1.3, 0.002, 0.3), 0.6); biquad(c, 'peak', 3000, 0.8, -8); biquad(c, 'lp', 4500); biquad(c, 'hp', 150); mix(out, normPeak(c), 0.0, 0.42) }
  { const hy = buffer(T); let p = 0, p2 = 0
    for (let i = 0; i < hy.length; i++) { const t = i / SR, f = 240 + 1300 * Math.pow(s(t), 1.4); p += 2 * Math.PI * f / SR; p2 += 2 * Math.PI * f * 1.498 / SR; hy[i] = Math.sin(p + 0.4 * Math.sin(p2)) + 0.4 * Math.sin(p2) }
    biquad(hy, 'lp', 1900); mix(out, normPeak(hy), 0, env([[0, 0], [0.25, 0.08], [1.6, 0.2], [2, 0.17]])) }
  // tension: the plasma power-up pitched down, swelling under it (the sci-fi part)
  const pu = varRate(rec(1679), (t) => 0.42 + 0.32 * s(t), T, 0)
  biquad(pu, 'lp', 1500); biquad(pu, 'lp', 1500); biquad(pu, 'hp', 120)
  mix(out, normRms(pu, 0.2), 0, env([[0, 0], [0.4, 0.1], [1.7, 0.42], [2, 0.36]]))
  // air
  const a = noiseBuf(T, 41); biquad(a, 'bp', (t) => 300 + 1300 * s(t), 1.3); biquad(a, 'bp', (t) => 300 + 1300 * s(t), 1.3)
  mix(out, normRms(a, 0.2), 0, env([[0, 0], [1.8, 0.2], [2, 0.18]]))
  // the clatter: single clacks that speed up until they blur into the firing rate's buzz
  mix(out, clatter(T, s, env([[0, 0.5], [0.8, 0.42], [1.4, 0.3], [1.95, 0.24]])), 0)
  // engage: a heavy clack and thump at the start
  { const b = rec(1665), o = onset(b, 0.3); const c = rate(cut(b, o - 0.002, o + 0.2, 0.0005, 0.05), 0.58); biquad(c, 'peak', 3000, 0.9, -7); mix(out, normPeak(c), 0.004, 0.75) }
  mix(out, thump(0.3, { hi: 110, lo: 38, decay: 0.09, amp: 0.8 }), 0.005)
  // feed engages: the gear lock, deeper, with a thump (the belt taking up before the first round)
  { const b = rec(2858), o = onset(b, 0.3); const c = rate(cut(b, o - 0.002, o + 0.25, 0.0005, 0.06), 0.66); biquad(c, 'peak', 3000, 0.9, -7); biquad(c, 'lp', 6000); mix(out, normPeak(c), 1.52, 0.6) }
  mix(out, thump(0.2, { hi: 130, lo: 42, decay: 0.06, amp: 0.7 }), 1.52)
  // the swell into the first round
  { const sw = noiseBuf(0.5, 43); biquad(sw, 'lp', 220); biquad(sw, 'lp', 220); scale(sw, (t) => Math.pow(t / 0.5, 3)); mix(out, normPeak(sw), 1.5, 0.5) }
  biquad(out, 'peak', 2900, 0.7, -3); biquad(out, 'hp', 32)
  compress(out, { thr: -14, ratio: 3, att: 0.005, rel: 0.12 })
  const r = reverb(out, { size: 0.55, damp: 0.55, wet: 0.16, tail: 0, spread: 1.25 }).slice(0, Math.round(T * SR))
  return scale(r, (t) => Math.min(1, t / 0.003))
}

// ---- 3. spin-down, 1.5 s --------------------------------------------------------------------------------------------
function spinDown() {
  const T = 1.5
  const s = (t) => Math.exp(-t / 0.36)
  const lev = (t) => Math.exp(-t / 0.5) * Math.min(1, (T - t) / 0.12)
  const out = buffer(T)
  mix(out, normRms(motor(T, s, () => 1, { seed: 22 }), 0.2), 0, (t) => 0.9 * lev(t))
  mix(out, whineLayer(T, s, 28), 0, (t) => 0.5 * lev(t))
  const m = varRate(rec(2646), (t) => 0.25 + 0.8 * s(t), T, 2.0); biquad(m, 'hp', 90); biquad(m, 'peak', 3000, 0.8, -8); biquad(m, 'lp', (t) => 1000 + 2200 * s(t))
  mix(out, normRms(m, 0.2), 0, (t) => 0.6 * lev(t))
  const sd = varRate(rec(2737), (t) => 1.5 - 0.6 * (t / T), T, 4.6); biquad(sd, 'lp', 1300); biquad(sd, 'hp', 60)
  mix(out, normRms(sd, 0.2), 0, (t) => 0.7 * Math.min(1, t / 0.05) * Math.exp(-t / 0.55) * Math.min(1, (T - t) / 0.1))
  // let go: the release clack, then pressure venting (a real steam swoosh and a band of hiss falling)
  { const b = rec(1659), o = onset(b, 0.3); const c = rate(cut(b, o - 0.002, o + 0.15, 0.0005, 0.04), 0.72); biquad(c, 'peak', 3000, 0.9, -7); mix(out, normPeak(c), 0.012, 0.6) }
  { const st = rate(rec(1458), 0.8); biquad(st, 'hp', 500); biquad(st, 'peak', 3000, 0.7, -7); biquad(st, 'lp', 7500); mix(out, normPeak(st), 0.05, (t) => 0.32 * Math.min(1, (T - t) / 0.2)) }
  { const n = noiseBuf(1.1, 61); biquad(n, 'bp', (t) => 5200 - 2600 * t, 0.8); biquad(n, 'hp', 1500); scale(n, (t) => Math.min(1, t / 0.02) * Math.exp(-t / 0.3)); mix(out, normPeak(n), 0.03, 0.1) }
  // the barrel clicks slowing from a buzz to single clacks, then the last settle
  mix(out, clatter(T, (t) => (t < 0.02 ? 0 : Math.max(0, s(t) - 0.012)), (t) => 0.3 + 0.25 * Math.min(1, t / 0.8), 34), 0, (t) => Math.min(1, (T - t) / 0.05))
  { const c = rate(cut(rec(1674), 0, 0.12, 0.0005, 0.04), 0.5); biquad(c, 'peak', 3000, 0.9, -7); mix(out, normPeak(c), 1.22, 0.4) }
  // hot metal ticking
  { const rnd = noise(71); for (const at of [0.62, 0.86, 1.05, 1.33]) { const r = ring(0.05, { f0: 1700 + 500 * rnd(), decay: 0.012, seed: 80 + Math.round(at * 100) }); biquad(r, 'lp', 5000); mix(out, normPeak(r), at + 0.01 * rnd(), 0.07) } }
  biquad(out, 'peak', 2900, 0.7, -3); biquad(out, 'hp', 32)
  const r = reverb(out, { size: 0.6, damp: 0.5, wet: 0.2, tail: 0, spread: 1.25 }).slice(0, out.length)
  return scale(r, (t) => Math.min(1, t / 0.002) * Math.min(1, (T - t) / 0.08))
}

// ---- 4. tail: the thunder that comes back after you let go ---------------------------------------------------------------
function tail(loop) {
  const T = 4.6, out = buffer(T)
  // the last of the burst, cut dead, becomes the source of every echo
  const last = cut(loop, LOOP - 0.9, LOOP, 0.05, 0.004)
  // near: the real cannon's own ring-out (Phalanx recording, after its burst stops), slowed with the burst
  { const p = phalanxTail(); biquad(p, 'hp', 50); biquad(p, 'peak', 3000, 0.7, -6); biquad(p, 'lp', 6000); scale(p, (t) => Math.min(1, t / 0.004)); mix(out, normRms(p, 0.1), 0.0, (t) => 0.9 * Math.exp(-t / 1.3)) }
  // the report rolling back off far ground: darker and later each time
  const echoes = [[0.34, 0.6, 2200], [0.79, 0.45, 1300], [1.37, 0.32, 800], [2.1, 0.22, 500]]
  for (const [at, g, lp] of echoes) { const e = last.slice(); biquad(e, 'lp', lp); biquad(e, 'lp', lp); biquad(e, 'hp', 45); mix(out, normRms(e, 0.2), at, g) }
  // the GAU-8's own growl heard from the ground (DVIDS 151088): the low drone that arrives after the rounds
  { const k = rec('dvids-151088-186s-194s.flac'); const gk = cut(k, 3.12, 4.22, 0.08, 0.25); biquad(gk, 'lp', 1100); biquad(gk, 'lp', 1100); biquad(gk, 'hp', 60); mix(out, normRms(gk, 0.2), 0.42, 0.34) }
  // real thunder and a distant blast under it (Mixkit)
  { const th = cut(rec(1296), 0.3, 0.3 + T, 0.25, 1.5); biquad(th, 'lp', 700); biquad(th, 'hp', 35); mix(out, normRms(th, 0.2), 0.2, (t) => 0.5 * Math.exp(-(t - 0.2) / 1.6)) }
  { const ex = rec(1690).slice(); biquad(ex, 'lp', 500); biquad(ex, 'hp', 35); mix(out, normRms(ex, 0.2), 0.36, 0.55) }
  biquad(out, 'lowshelf', 120, 0.7, 3); biquad(out, 'peak', 2900, 0.7, -4)
  const r = reverb(out, { size: 0.93, damp: 0.62, wet: 0.5, tail: 0, spread: 1.9 })
  compress(r, { thr: -16, ratio: 3, att: 0.01, rel: 0.25 })
  return scale(r.slice(0, out.length), (t) => Math.min(1, t / 0.004) * Math.min(1, Math.pow((T - t) / 1.6, 1.5)))
}

// ---- 5. hits on blocks ----------------------------------------------------------------------------------------------
function ricochet(len, { f0, f1, tau = 0.09, vib = 34, seed = 1, bend = 0 }) {
  const out = buffer(len), rnd = noise(seed); let p = 0, w = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR; w = w * 0.995 + 0.005 * rnd()
    const f = (f1 + (f0 - f1) * Math.exp(-t / tau) + bend * Math.sin(Math.PI * Math.min(1, t / 0.08))) * (1 + 0.035 * Math.sin(2 * Math.PI * vib * t) + 0.5 * w)
    p += 2 * Math.PI * f / SR
    out[i] = (Math.sin(p) + 0.35 * Math.sin(2.02 * p) + 0.12 * Math.sin(3.01 * p)) * Math.min(1, t / 0.006) * Math.exp(-t / (len / 3.2)) * (0.75 + 0.25 * Math.sin(2 * Math.PI * vib * 0.5 * t))
  }
  biquad(out, 'peak', 3000, 0.8, -6); biquad(out, 'lp', 4200)
  return out
}
function sparks(len, seed, dens = 900) {
  const out = buffer(len), rnd = noise(seed)
  for (let i = 0; i < out.length; i++) { const t = i / SR; if ((rnd() + 1) / 2 < dens * Math.exp(-t / 0.07) / SR) { const a = 0.4 + 0.6 * Math.abs(rnd()); for (let j = 0; j < 90 && i + j < out.length; j++) out[i + j] += a * rnd() * Math.exp(-j / 18) } }
  biquad(out, 'hp', 4800); biquad(out, 'lp', 11000)
  return out
}
function hit(k) {
  const T = 0.62, out = buffer(T), rnd = noise(400 + k), u = () => (rnd() + 1) / 2
  // the slug landing: a hard low punch and a crack
  mix(out, thump(0.25, { hi: [210, 180, 240][k], lo: [52, 46, 60][k], decay: [0.05, 0.06, 0.04][k], amp: 1, drive: 3 }), 0, 0.5)
  { const n = noiseBuf(0.03, 410 + k); scale(n, (t) => Math.exp(-t / 0.004)); biquad(n, 'bp', 1300, 0.6); biquad(n, 'lp', 2600); mix(out, normPeak(n), 0, 0.7) }
  // struck metal and stone (Mixkit): clank, pitched down for weight
  { const src = [2980, 2177, 2183][k], b = rec(src), o = onset(b, 0.3); const c = rate(cut(b, o - 0.001, o + 0.3, 0.0003, 0.12), [0.62, 0.55, 0.5][k]); biquad(c, 'peak', 3000, 0.8, -8); biquad(c, 'lp', 5200); biquad(c, 'hp', 140); scale(c, (t) => Math.exp(-t / 0.11)); mix(out, normPeak(c), 0.001, 0.8) }
  // chunky debris: real falling stone, slowed, bursting out and scattering
  { const src = [403, 404, 400][k], b = rec(src); const at = [1.2, 0.25, 0.9][k]; const c = rate(cut(b, at, at + 0.5, 0.002, 0.1), 0.72); biquad(c, 'hp', 220); biquad(c, 'peak', 3000, 0.8, -7); biquad(c, 'lp', 6000)
    mix(out, normPeak(c), 0.012, (t) => 0.8 * Math.exp(-(t - 0.012) / 0.16)) }
  { const d = noiseBuf(0.3, 420 + k); biquad(d, 'bp', 600, 0.8); scale(d, (t) => Math.exp(-t / 0.05) * (0.5 + 0.5 * Math.abs(Math.sin(2 * Math.PI * (23 + 9 * k) * t)))); mix(out, normPeak(d), 0.004, 0.4) }
  // sparks
  mix(out, normPeak(sparks(0.3, 430 + k, [700, 1100, 1500][k])), 0.003, [0.16, 0.2, 0.24][k])
  // ricochet whine: none on 1 (a dead-on hit), a falling whine on 2, a "pyeew" up and away on 3
  if (k === 1) mix(out, normPeak(ricochet(0.42, { f0: 2300, f1: 820, tau: 0.11, vib: 31, seed: 7 })), 0.02, 0.3)
  if (k === 2) mix(out, normPeak(ricochet(0.5, { f0: 1250, f1: 1900, tau: 0.2, vib: 41, seed: 9, bend: 500 })), 0.018, 0.26)
  biquad(out, 'peak', 2900, 0.7, -3)
  compress(out, { thr: -12, ratio: 3, att: 0.001, rel: 0.1 })
  const r = reverb(out, { size: 0.5, damp: 0.5, wet: 0.2, tail: 0, spread: 1.3 }).slice(0, out.length)
  scale(r, (t) => Math.min(1, (T - t) / 0.12))
  return scale(r, 0.5 / peakOf(r))   // about -6 dBFS: they sit under the fire
}

// ---- render ---------------------------------------------------------------------------------------------------------
const loops = { A: fireLoop('A'), B: fireLoop('B') }
const PREFERRED = 'A'
// one shared level for the spin sounds, set against the loop (about 9 dB under the roar, so the first round hits)
const up = spinUp(), down = spinDown()
const spinGain = 0.42 / Math.max(peakOf(up), peakOf(down))
limit(scale(up, spinGain), 0.89, 0.6); limit(scale(down, spinGain), 0.89, 0.6)
const tails = { A: tail(loops.A), B: tail(loops.B) }
for (const v of 'AB') scale(tails[v], 0.4 / peakOf(tails[v]))

function buzz(l) { const lag = Math.round(SR / RATE); let s = 0, a = 0, b = 0; for (let i = 0; i + lag < l.length; i++) { s += l[i] * l[i + lag]; a += l[i] * l[i]; b += l[i + lag] * l[i + lag] } return (s / Math.sqrt(a * b)).toFixed(2) }
function seam(name, l) {
  console.log(name, 'round-to-round likeness (how hard the 65 Hz buzz is):', buzz(l))
  let inside = 0; for (let i = 1; i < l.length; i++) inside = Math.max(inside, Math.abs(l[i] - l[i - 1]))
  console.log(name, 'seam step', Math.abs(l[0] - l[l.length - 1]).toFixed(4), 'largest step inside', inside.toFixed(4))
}
function demo(v) {
  const l = loops[v], X = 0.05, fireAt = 2.0 - X, fireLen = 3.0, rel = fireAt + fireLen, O = 0.04
  const out = buffer(rel + 4.7)
  mix(out, up, 0, (t) => (t < fireAt ? 1 : Math.cos(Math.min(1, (t - fireAt) / X) * Math.PI / 2)))
  const fire = buffer(fireLen + O); for (let i = 0; i < fire.length; i++) fire[i] = l[i % l.length]
  mix(out, fire, fireAt, (t) => Math.sin(Math.min(1, (t - fireAt) / X) * Math.PI / 2) * (t < rel ? 1 : Math.cos(Math.min(1, (t - rel) / O) * Math.PI / 2)))
  mix(out, down, rel, (t) => Math.sin(Math.min(1, (t - rel) / O) * Math.PI / 2))
  mix(out, tails[v], rel)
  return limit(out, 0.93, 0.8)
}
writeWav('spin-up.wav', up)
for (const v of 'AB') { writeWav(`fire-loop-${v}.wav`, loops[v]); writeWav(`fire-loop-${v}-x3.wav`, tile(loops[v], 3)); seam(`loop ${v}`, loops[v]); writeWav(`tail-${v}.wav`, tails[v]); writeWav(`demo-${v}.wav`, demo(v)) }
writeWav('fire-loop.wav', loops[PREFERRED]); writeWav('fire-loop-x3.wav', tile(loops[PREFERRED], 3))
writeWav('tail.wav', tails[PREFERRED]); writeWav('demo.wav', demo(PREFERRED))
writeWav('spin-down.wav', down)
for (let k = 0; k < 3; k++) writeWav(`hit-tick-${k + 1}.wav`, hit(k))
// references, for the critique
report('ref: A-10 burst', a10Steady()); report('ref: Phalanx burst', phalanxSteady())
