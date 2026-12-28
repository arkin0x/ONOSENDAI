/**
 * well-sfx-render.mjs: makes the gravity well sounds (public/audio/wells/*.mp3; lib/sfxFiles.ts WELL_FILES), owner
 * 2026-12-28: "these sfx sound very basic... can we jazz it up a bit?"
 *
 *   well-enter       a well's pull takes you: a low rumble that throbs (an LFO in the sub) and rises as it takes you,
 *                    a cinematic woosh and air on top;
 *   well-enter-wild  a wild well's: the same rumble, lurching, under a jungle twisted out of shape (insects through a
 *                    phaser, chitters scattered as grains through a comb filter, distant calls pitched down, one wail
 *                    swelling in out of a reverse reverb);
 *   well-land        two feet landing on a placed well's core, left then right, with weight, the soles grinding on the
 *                    metal as the weight settles, then the core rings like a struck plate for about 2.5 s (inharmonic
 *                    partials, each a detuned pair, so it shimmers);
 *   well-land-wild   two feet landing on a wild well's core: it cracks, dirt crumbles and trickles away, and a flame
 *                    whooshes up; under it a deep bell tolls out of tune, the dark mirror of the placed core's ring.
 *
 * Layered from Mixkit recordings (public/audio/wells/CREDITS.md, under the Mixkit Sound Effects Free License, so the
 * files are excluded from the repository's licence: NOTICE.md) and synthesis made here (the sub, the saw body that
 * lets a phone speaker hear the sub through its harmonics, the plate's partials, the air). The recordings themselves are
 * not in the repository: give the folder they were downloaded to, each named by its Mixkit number (`753.mp3`), from
 * https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3.
 *
 * Each is rendered at 44.1 kHz mono, faded out (no click), normalised to a peak of -1 dBFS and encoded with ffmpeg as
 * MP3 (LAME VBR quality 6), as the other recordings are; the peak is measured again after encoding and the gain trimmed
 * until the decoded file peaks at -1 dBFS or under. The noise and the grains are seeded, so a run makes the same files.
 *
 * Usage: node scripts/well-sfx-render.mjs <recordings dir> [out dir]   (default public/audio/wells)
 *   FFMPEG=/path/to/ffmpeg to name the encoder (default: ffmpeg on the PATH). --wav keeps the WAV renders too.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SR = 44100
const ARGS = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const SRC = ARGS[0]
const OUT = ARGS[1] ?? 'public/audio/wells'
const KEEP_WAV = process.argv.includes('--wav')
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const PEAK_DB = -1
if (!SRC) { console.error('usage: node scripts/well-sfx-render.mjs <recordings dir> [out dir]'); process.exit(2) }

// ---- Sources ---------------------------------------------------------------------------------------------------------

const decoded = new Map()
/** A Mixkit recording by its number, mono 44.1 kHz floats. */
function rec(n) {
  if (!decoded.has(n)) {
    const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', join(SRC, `${n}.mp3`), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 })
    decoded.set(n, new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice())
  }
  return decoded.get(n)
}

/** `from` to `to` seconds of `buf`, with short fades so a cut never clicks. */
function cut(buf, from, to, fadeIn = 0.003, fadeOut = 0.01) {
  const a = Math.round(from * SR), b = Math.min(buf.length, Math.round(to * SR))
  const out = buf.slice(a, b)
  const fi = Math.round(fadeIn * SR), fo = Math.round(fadeOut * SR)
  for (let i = 0; i < fi && i < out.length; i++) out[i] *= i / fi
  for (let i = 0; i < fo && i < out.length; i++) out[out.length - 1 - i] *= i / fo
  return out
}

/** Played at `r` times speed: r under 1 is lower and longer (a tape slowed). */
function rate(buf, r) {
  const n = Math.floor((buf.length - 1) / r)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const p = i * r, k = Math.floor(p), f = p - k
    out[i] = buf[k] * (1 - f) + buf[k + 1] * f
  }
  return out
}

const reverse = (buf) => buf.slice().reverse()

// ---- Building blocks --------------------------------------------------------------------------------------------------

const buffer = (len) => new Float32Array(Math.round(len * SR))

/** Adds `src` into `out` at `at` seconds, times `gain` (a number, or a function of the time in `out`). */
function mix(out, src, at, gain = 1) {
  const a = Math.round(at * SR)
  for (let i = 0; i < src.length && a + i < out.length; i++) {
    if (a + i < 0) continue
    out[a + i] += src[i] * (typeof gain === 'function' ? gain((a + i) / SR) : gain)
  }
  return out
}

/** A piecewise linear envelope through [time, level] points, held at the ends. */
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

function scale(buf, gain) {
  for (let i = 0; i < buf.length; i++) buf[i] *= typeof gain === 'function' ? gain(i / SR) : gain
  return buf
}

/** A seeded noise source (mulberry32), -1 to 1. */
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

/** An RBJ biquad over `buf`, in place: type lp, hp, bp, peak (gain dB), lowshelf (gain dB). `f` may be a function of time. */
function biquad(buf, type, f, q = 0.707, db = 0) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0, lastF = -1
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
      else { // lowshelf
        const sq = 2 * Math.sqrt(A) * al
        b0 = A * ((A + 1) - (A - 1) * cs + sq); b1 = 2 * A * ((A - 1) - (A + 1) * cs); b2 = A * ((A + 1) - (A - 1) * cs - sq)
        a0 = (A + 1) + (A - 1) * cs + sq; a1 = -2 * ((A - 1) + (A + 1) * cs); a2 = (A + 1) + (A - 1) * cs - sq
      }
      b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0
    }
    const x = buf[i]
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1; x1 = x; y2 = y1; y1 = y
    buf[i] = y
  }
  return buf
}

/** Soft saturation: harmonics over a low tone, so a small speaker that cannot play the tone still hears its pitch. */
function saturate(buf, drive) {
  const k = Math.tanh(drive)
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(drive * buf[i]) / k
  return buf
}

/**
 * A Freeverb-style room: eight damped combs into four allpasses. `size` 0 to 1 (feedback), `damp` 0 to 1, `wet` and
 * `dry` levels, `tail` seconds added for the room to ring out.
 */
function reverb(buf, { size = 0.82, damp = 0.35, wet = 0.3, dry = 1, tail = 1.2, spread = 1 } = {}) {
  const n = buf.length + Math.round(tail * SR)
  const out = new Float32Array(n)
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map((d) => ({ d: Math.round(d * spread), b: new Float32Array(Math.round(d * spread)), i: 0, z: 0 }))
  const alls = [556, 441, 341, 225].map((d) => ({ d: Math.round(d * spread), b: new Float32Array(Math.round(d * spread)), i: 0 }))
  const fb = 0.7 + 0.28 * size
  for (let s = 0; s < n; s++) {
    const x = (s < buf.length ? buf[s] : 0) * 0.015
    let y = 0
    for (const c of combs) {
      const o = c.b[c.i]
      c.z = o * (1 - damp) + c.z * damp
      c.b[c.i] = x + c.z * fb
      c.i = (c.i + 1) % c.d
      y += o
    }
    for (const a of alls) {
      const o = a.b[a.i]
      a.b[a.i] = y + o * 0.5
      a.i = (a.i + 1) % a.d
      y = o - y
    }
    out[s] = y * wet + (s < buf.length ? buf[s] : 0) * dry
  }
  return out
}

/** A swell that grows into the sound: its reverb, played backwards, ending where the sound begins (and the sound after). */
function reverseReverb(buf, { wet = 0.9, tail = 0.9 } = {}) {
  const swell = reverse(reverb(reverse(buf), { size: 0.9, damp: 0.25, wet, dry: 0, tail }))
  return { swell, lead: swell.length - buf.length }
}

/** A phaser: `stages` swept first-order allpasses with feedback, mixed with the dry signal. */
function phaser(buf, { stages = 6, lfo = 0.35, lo = 300, hi = 3200, fb = 0.55, mixAmt = 0.6, phase = 0 } = {}) {
  const st = new Float32Array(stages * 2)
  let last = 0
  const out = new Float32Array(buf.length)
  for (let i = 0; i < buf.length; i++) {
    const m = 0.5 - 0.5 * Math.cos(2 * Math.PI * lfo * i / SR + phase)
    const fc = lo * Math.pow(hi / lo, m)
    const t = Math.tan(Math.PI * fc / SR)
    const a = (1 - t) / (1 + t)
    let y = buf[i] + fb * last
    for (let k = 0; k < stages; k++) {
      const x1 = st[2 * k], y1 = st[2 * k + 1]
      const o = -a * y + x1 + a * y1
      st[2 * k] = y; st[2 * k + 1] = o
      y = o
    }
    last = y
    out[i] = buf[i] * (1 - mixAmt) + y * mixAmt
  }
  return out
}

/** A comb filter with a swept delay and feedback: it twists what goes through it into something metallic. */
function comb(buf, { ms = 6, depth = 2.5, lfo = 0.3, fb = 0.7, mixAmt = 0.7 } = {}) {
  const max = Math.ceil((ms + depth + 2) * SR / 1000)
  const line = new Float32Array(max)
  let w = 0
  const out = new Float32Array(buf.length)
  for (let i = 0; i < buf.length; i++) {
    const d = (ms + depth * Math.sin(2 * Math.PI * lfo * i / SR)) * SR / 1000
    let r = w - d
    while (r < 0) r += max
    const k = Math.floor(r), f = r - k
    const o = line[k % max] * (1 - f) + line[(k + 1) % max] * f
    line[w] = buf[i] + o * fb
    w = (w + 1) % max
    out[i] = buf[i] * (1 - mixAmt) + o * mixAmt
  }
  return out
}

/**
 * Grains of `src` scattered over `len` seconds: each from a random place in [from, to] seconds of the source, `ms`
 * long (a [lo, hi] range), at a speed in [rlo, rhi], with a Hann window, `density(t)` of them a second.
 */
function granular(src, len, { from, to, ms = [25, 70], speed = [0.5, 0.9], density = () => 20, seed = 7 }) {
  const out = buffer(len)
  const rnd = noise(seed)
  const u = () => (rnd() + 1) / 2
  let t = 0
  while (t < len) {
    const d = Math.max(0.5, density(t))
    t += (0.4 + 1.2 * u()) / d
    if (t >= len) break
    const gl = (ms[0] + (ms[1] - ms[0]) * u()) / 1000
    const r = speed[0] + (speed[1] - speed[0]) * u()
    const at = from + (to - from - gl * r) * u()
    const g = rate(src.subarray(Math.round(at * SR), Math.round((at + gl * r) * SR) + 2), r)
    for (let i = 0; i < g.length; i++) g[i] *= 0.5 - 0.5 * Math.cos(2 * Math.PI * i / g.length)
    mix(out, g, t, 0.6 + 0.4 * u())
  }
  return out
}

/**
 * The rumble every well has: a sub at `f(t)` Hz whose level throbs with `lfo(t)` (0 to 1), its second and third
 * harmonics, a sawtooth an octave up through a lowpass that opens with `open(t)` (the harmonics a phone speaker can
 * play, so the sub reads on one), all saturated, and filtered brown noise throbbing with it.
 */
function rumble(len, { f, lfo, open, level, seed = 3, grit = 0.35 }) {
  const sub = buffer(len), body = buffer(len), brown = buffer(len)
  let ph = 0, ph2 = 0, b = 0
  const rnd = noise(seed)
  for (let i = 0; i < sub.length; i++) {
    const t = i / SR
    const fr = f(t)
    ph += 2 * Math.PI * fr / SR
    ph2 += 2 * fr / SR
    const l = level(t) * (0.35 + 0.65 * lfo(t))
    sub[i] = l * (Math.sin(ph) + 0.4 * Math.sin(2 * ph + 0.3) + 0.22 * Math.sin(3 * ph + 0.9))
    body[i] = l * (2 * (ph2 - Math.floor(ph2)) - 1)
    b = (b + 0.02 * rnd()) / 1.02
    brown[i] = b * l
  }
  saturate(sub, 2.2)
  biquad(body, 'lp', open, 2.2)
  biquad(body, 'hp', 70)
  biquad(brown, 'lp', 220, 0.8)
  const out = buffer(len)
  mix(out, sub, 0, 0.42)
  mix(out, body, 0, 0.9)
  mix(out, brown, 0, grit * 9)
  return out
}

/** Air: noise through a bandpass that sweeps with `f(t)`, shaped by `level(t)`. */
function air(len, { f, level, q = 1.2, seed = 11 }) {
  const rnd = noise(seed)
  const out = buffer(len)
  for (let i = 0; i < out.length; i++) out[i] = rnd()
  biquad(out, 'bp', f, q)
  biquad(out, 'bp', f, q)
  return scale(out, level)
}

/** A body thump under a footfall: a sine dropping from `hi` to `lo` Hz, saturated so it carries on a phone. */
function thump(len, { hi = 120, lo = 48, decay = 0.13, amp = 1 }) {
  const out = buffer(len)
  let ph = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / SR
    const fr = lo + (hi - lo) * Math.exp(-t / 0.035)
    ph += 2 * Math.PI * fr / SR
    out[i] = amp * Math.sin(ph) * Math.exp(-t / decay) * Math.min(1, t / 0.002)
  }
  return saturate(out, 2.2)
}

/** Two feet coming down, left then right `gap` seconds later, with weight: the mud fall's two hits, slowed and warmed. */
function feet({ gap = 0.09, slow = 0.8, bright = 3800, body = 1 }) {
  const fall = rec(753)
  const left = rate(cut(fall, 0.025, 0.3, 0.001, 0.05), slow)
  const right = rate(cut(fall, 0.385, 0.64, 0.001, 0.05), slow * 1.04)
  for (const f of [left, right]) { biquad(f, 'lp', bright, 0.7); biquad(f, 'peak', 110, 1, 5); biquad(f, 'hp', 40) }
  // The left foot gets out of the way of the right, so the two are heard as two.
  scale(left, (t) => (t < 0.012 ? 1 : Math.exp(-(t - 0.012) / 0.03)))
  const out = buffer(0.6)
  mix(out, left, 0, 1)
  mix(out, right, gap, 0.85)
  mix(out, thump(0.4, { hi: 130, lo: 52, decay: 0.05, amp: 0.55 * body }), 0.004)
  mix(out, thump(0.4, { hi: 118, lo: 50, decay: 0.12, amp: 0.48 * body }), gap + 0.004)
  // The scuff of a sole on hard ground, for definition: a sliver of the stone steps, bright.
  const scuff = cut(rec(1270), 0.18, 0.26, 0.001, 0.03)
  biquad(scuff, 'hp', 1500)
  mix(out, scuff, 0.002, 0.25)
  mix(out, scuff, gap + 0.002, 0.2)
  return out
}

/** A struck metal plate: inharmonic modes, each a pair a little apart so the ring shimmers, the high ones dying first. */
function plate(len, { f0 = 168, seed = 21, strikes = [[0, 1]], t0 = 3.4 }) {
  const ratios = [1, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.6, 4.06, 4.154, 4.836, 5.4, 6.27, 7.13, 8.42, 9.87, 11.6, 13.9]
  const rnd = noise(seed)
  const out = buffer(len)
  for (let k = 0; k < ratios.length; k++) {
    const f = f0 * ratios[k]
    const amp = (0.9 / Math.sqrt(k + 1)) * (0.7 + 0.3 * Math.abs(rnd()))
    const t60 = t0 / Math.pow(1 + k * 0.22, 0.85)
    const beat = 0.35 + 1.1 * Math.abs(rnd())
    const p0 = Math.PI * rnd(), p1 = Math.PI * rnd()
    for (const [at, s] of strikes) {
      const a = Math.round(at * SR)
      for (let i = a; i < out.length; i++) {
        const t = (i - a) / SR
        const e = Math.exp(-6.9 * t / t60) * Math.min(1, t / 0.0015)
        if (t > 0.01 && e < 1e-5) break
        out[i] += s * amp * e * (Math.sin(2 * Math.PI * f * t + p0) + 0.8 * Math.sin(2 * Math.PI * (f + beat) * t + p1)) * 0.5
      }
    }
  }
  return out
}

/**
 * The soles grinding on the metal as the weight settles, `len` seconds (owner, 2026-12-28: "a longer scuff sound for
 * the feet landing"): a metal door's slide, slowed and narrowed, juddering, dying away under the start of the ring.
 */
function grind(len = 0.65) {
  const g = rate(cut(rec(200), 0.15, 0.15 + len * 0.86, 0.004, 0.08), 0.86)
  biquad(g, 'hp', 380); biquad(g, 'lp', 4200); biquad(g, 'peak', 1700, 1.2, 3)
  return scale(g, (t) => Math.min(1, t / 0.02) * Math.exp(-Math.max(0, t - 0.07) / 0.25) * (1 + 0.35 * Math.sin(2 * Math.PI * 11 * t)))
}

/**
 * A deep bell out of tune with itself (owner, 2026-12-28: "a deeper detuned bell sound under this that is a foil to the
 * well land sound"): a church bell's partials (hum, prime, minor third, fifth, nominal and up), each pulled a little
 * sour and doubled a few hertz apart so it beats, with a long toll. Lower than the placed well's ring: its dark mirror.
 */
function sourBell(len, { f0 = 131, t0 = 4.2, seed = 33, at = 0 } = {}) {
  // [ratio to the prime, level, share of t0 it rings for]: hum, prime, minor third, fifth, nominal, and the partials over
  // them, the 200 Hz to 2 kHz a phone or a laptop can play ringing longest, so the toll reads on any speaker.
  const parts = [[0.5, 0.55, 1], [1, 0.8, 0.95], [1.19, 0.75, 0.9], [1.51, 0.6, 0.85], [2.02, 1, 0.9], [2.48, 0.55, 0.75],
    [2.69, 0.5, 0.7], [3.03, 0.45, 0.62], [4.07, 0.4, 0.5], [5.04, 0.3, 0.4], [6.11, 0.22, 0.32], [8.2, 0.14, 0.22], [10.9, 0.08, 0.15]]
  const rnd = noise(seed)
  const out = buffer(len)
  const a = Math.round(at * SR)
  for (const [ratio, amp, life] of parts) {
    const f = f0 * ratio * (1 + 0.02 * rnd())
    const beat = 1.1 + 2.4 * Math.abs(rnd())
    const t60 = t0 * life
    const p0 = Math.PI * rnd(), p1 = Math.PI * rnd()
    for (let i = a; i < out.length; i++) {
      const t = (i - a) / SR
      const e = Math.exp(-6.9 * t / t60) * Math.min(1, t / 0.002)
      out[i] += amp * e * (Math.sin(2 * Math.PI * f * t + p0) + 0.9 * Math.sin(2 * Math.PI * (f - beat) * t + p1)) * 0.5
    }
  }
  // The strike: a short clank of bright noise where the clapper meets the bronze.
  const rn = noise(seed + 1)
  const hit = buffer(0.08)
  for (let i = 0; i < hit.length; i++) hit[i] = rn() * Math.exp(-i / SR / 0.012)
  biquad(hit, 'bp', 1900, 1.5)
  mix(out, hit, at, 2.2)
  return saturate(out, 1.3)
}

function fadeOut(buf, tail = 0.12) {
  const n = Math.round(tail * SR)
  for (let i = 0; i < n && i < buf.length; i++) buf[buf.length - 1 - i] *= (i / n) * (i / n)
  return buf
}

/** How loud the wild landing's bell sits under the rest. */
const BELL = Number(process.env.WELL_BELL ?? 0.5)

// ---- The four sounds --------------------------------------------------------------------------------------------------

function wellEnter() {
  const len = 2.7
  const out = buffer(len)
  const swell = env([[0, 0], [0.12, 0.25], [0.9, 0.85], [1.5, 1], [2.05, 0.7], [2.7, 0]])
  // The throb quickens as the pull takes you: 2.6 Hz to 5 Hz.
  let lp = 0, last = 0
  const lfo = (t) => {
    const r = 2.6 + 2.4 * Math.min(1, t / 1.6)
    if (t > last) { lp += 2 * Math.PI * r * (t - last); last = t }
    return 0.5 + 0.5 * Math.sin(lp)
  }
  mix(out, rumble(len, { f: (t) => 33 * Math.pow(48 / 33, Math.min(1, t / 1.7)), lfo, open: (t) => 160 + 520 * Math.min(1, t / 1.6), level: swell }), 0)
  // A cinematic woosh through a tunnel, its low end left to the rumble.
  const woosh = rate(cut(rec(1486), 0, 3.0, 0.01, 0.4), 0.92)
  biquad(woosh, 'hp', 260)
  mix(out, woosh, 0.05, env([[0, 0.6], [1.2, 1.3], [2.4, 0.9], [2.7, 0]]))
  // Air on top, rising.
  mix(out, air(len, { f: (t) => 1600 * Math.pow(3.2, Math.min(1, t / 1.8)), level: env([[0, 0], [0.5, 0.12], [1.5, 0.3], [2.2, 0.15], [2.7, 0]]), seed: 41 }), 0)
  const room = reverb(out, { size: 0.86, damp: 0.4, wet: 0.35, tail: 0 })
  return fadeOut(room.subarray(0, Math.round(len * SR)).slice(), 0.25)
}

function wellEnterWild() {
  const len = 2.9
  const out = buffer(len)
  const swell = env([[0, 0], [0.15, 0.3], [1.0, 0.85], [1.6, 1], [2.25, 0.7], [2.9, 0]])
  // Lurching: two throbs at odd rates beating against each other.
  const lfo = (t) => Math.max(0, Math.min(1, 0.5 + 0.32 * Math.sin(2 * Math.PI * 2.3 * t) + 0.28 * Math.sin(2 * Math.PI * 3.7 * t + 1.1) + 0.12 * Math.sin(2 * Math.PI * 0.9 * t)))
  mix(out, rumble(len, { f: (t) => 30 * Math.pow(44 / 30, Math.min(1, t / 1.9)) * (1 + 0.025 * Math.sin(2 * Math.PI * 0.7 * t)), lfo, open: (t) => 140 + 420 * Math.min(1, t / 1.7) * (0.75 + 0.25 * lfo(t)), level: swell, seed: 5, grit: 0.45 }), 0, 0.92)

  const jungle = buffer(len + 0.4)
  // The night forest's insects, slowed, through a phaser, as a bed.
  const bed = phaser(rate(cut(rec(2414), 18, 21, 0.05, 0.3), 0.72), { lfo: 0.45, lo: 380, hi: 4200, fb: 0.6, mixAmt: 0.65 })
  biquad(bed, 'hp', 300); biquad(bed, 'lp', 6500)
  mix(jungle, bed, 0, env([[0, 0], [0.6, 0.9], [2.2, 1], [2.9, 0]]))
  // Chitters: grains of an insect swarm, slowed, through a swept comb.
  const chit = comb(granular(rec(322), len, { from: 0.6, to: 4.5, ms: [22, 60], speed: [0.45, 0.8], density: (t) => 8 + 34 * Math.sin(Math.PI * Math.min(1, t / 2.6)), seed: 9 }), { ms: 5.5, depth: 2, lfo: 0.4, fb: 0.72, mixAmt: 0.6 })
  biquad(chit, 'hp', 500)
  mix(jungle, chit, 0, env([[0, 0.2], [1.2, 0.7], [2.3, 0.5], [2.9, 0]]))
  // A distant ape, pitched far down, muffled by distance.
  const ape = rate(cut(rec(2419), 0, 1.15, 0.005, 0.15), 0.6)
  biquad(ape, 'lp', 1700); biquad(ape, 'hp', 160)
  mix(jungle, reverb(ape, { size: 0.9, damp: 0.5, wet: 0.9, dry: 0.25, tail: 0.6 }), 0.3, 0.55)
  // A bird's screech, slowed to a wail, swelling in out of its own reverse reverb.
  const wail = phaser(rate(cut(rec(2436), 0.15, 0.8, 0.004, 0.08), 0.52), { lfo: 0.9, lo: 500, hi: 3500, fb: 0.5, mixAmt: 0.5 })
  biquad(wail, 'lp', 3800); biquad(wail, 'hp', 200)
  const { swell: pre, lead } = reverseReverb(wail, { wet: 1, tail: 0.85 })
  const hit = 1.45
  mix(jungle, pre, hit - lead / SR, 0.55)
  mix(jungle, reverb(wail, { size: 0.88, damp: 0.4, wet: 0.6, dry: 0.7, tail: 0.5 }), hit, 0.5)
  // A monkey's screech far off, late, twisted.
  const monkey = comb(rate(cut(rec(105), 0.15, 0.6, 0.004, 0.08), 0.68), { ms: 3.2, depth: 1.2, lfo: 1.3, fb: 0.6, mixAmt: 0.5 })
  biquad(monkey, 'lp', 2600)
  mix(jungle, reverb(monkey, { size: 0.9, damp: 0.5, wet: 1, dry: 0.15, tail: 0.5 }), 2.0, 0.35)
  mix(out, jungle, 0, 1.1)

  mix(out, air(len, { f: (t) => 1400 * Math.pow(2.6, Math.min(1, t / 2)), level: env([[0, 0], [1.4, 0.18], [2.9, 0]]), seed: 43 }), 0)
  const room = reverb(out, { size: 0.86, damp: 0.42, wet: 0.3, tail: 0 })
  return fadeOut(room.subarray(0, Math.round(len * SR)).slice(), 0.3)
}

function wellLand() {
  const len = 3.0
  const gap = 0.09
  const out = buffer(len)
  mix(out, feet({ gap }), 0)
  // The soles grind on the core as the weight settles, a slide under each foot.
  mix(out, grind(0.65), 0.012, 0.95)
  mix(out, grind(0.45), gap + 0.01, 0.6)
  // The core rings, struck by both feet.
  const ring = plate(len, { f0: 220, t0: 4, strikes: [[0.003, 1], [gap + 0.003, 0.7]] })
  biquad(ring, 'hp', 150)
  mix(out, ring, 0, 0.4)
  // The plate's first clatter, for the metal of the contact.
  const clang = cut(rec(3158), 0.14, 0.32, 0.001, 0.08)
  biquad(clang, 'hp', 1800)
  mix(out, clang, 0, 0.22)
  const room = reverb(out, { size: 0.8, damp: 0.3, wet: 0.22, tail: 0 })
  return fadeOut(room.subarray(0, Math.round(len * SR)).slice(), 0.4)
}

function wellLandWild() {
  const len = 3.5
  const gap = 0.088
  const out = buffer(len)
  mix(out, feet({ gap, slow: 0.78, bright: 3200 }), 0)
  // The crust cracks under them: the gravel's first snap and a few sharp splinters.
  const crack = rate(cut(rec(1273), 0, 0.5, 0.0005, 0.15), 0.9)
  biquad(crack, 'hp', 220)
  mix(out, crack, 0.01, 0.8)
  const gravel = cut(rec(756), 0.06, 0.7, 0.001, 0.2)
  biquad(gravel, 'hp', 180)
  mix(out, gravel, gap, 0.38)
  // Dirt crumbles and trickles away.
  const dust = rate(cut(rec(404), 0.05, 2.1, 0.01, 0.4), 0.88)
  biquad(dust, 'hp', 160)
  mix(out, dust, 0.12, 1.8)
  const dirt = cut(rec(402), 1.0, 3.2, 0.2, 0.6)
  biquad(dirt, 'hp', 200); biquad(dirt, 'lp', 7000)
  mix(out, dirt, 0.45, env([[0, 1.3], [1.6, 1.3], [2.8, 0.6]]))
  // A flame whooshes up out of the cracks.
  const flame = rate(cut(rec(1345), 0.32, 2.3, 0.02, 0.5), 0.9)
  biquad(flame, 'hp', 90); biquad(flame, 'lp', 8000)
  mix(out, flame, 0.06, 1.0)
  // Under it all, the dark mirror of the placed core's ring: a deep bell, sour, tolling long.
  const toll = sourBell(len, { f0: 131, t0: 7, at: 0.004 })
  biquad(toll, 'hp', 50)
  mix(out, toll, 0, BELL)
  const room = reverb(out, { size: 0.78, damp: 0.4, wet: 0.2, tail: 0 })
  return fadeOut(room.subarray(0, Math.round(len * SR)).slice(), 0.35)
}

// ---- Out --------------------------------------------------------------------------------------------------------------

function wav(samples, gain) {
  const data = Buffer.alloc(44 + samples.length * 2)
  data.write('RIFF', 0); data.writeUInt32LE(36 + samples.length * 2, 4); data.write('WAVEfmt ', 8)
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(SR, 24)
  data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36)
  data.writeUInt32LE(samples.length * 2, 40)
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i] * gain)) * 32767), 44 + i * 2)
  return data
}

function decodedPeak(mp3) {
  const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', mp3, '-f', 'f32le', '-'], { maxBuffer: 1 << 28 })
  const f = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  let p = 0
  for (const v of f) p = Math.max(p, Math.abs(v))
  return p
}

const tmp = mkdtempSync(join(tmpdir(), 'well-sfx-'))
const SOUNDS = { 'well-enter': wellEnter, 'well-enter-wild': wellEnterWild, 'well-land': wellLand, 'well-land-wild': wellLandWild }
const target = Math.pow(10, PEAK_DB / 20)
for (const [name, make] of Object.entries(SOUNDS)) {
  const s = make()
  let peak = 0
  for (const v of s) { if (!Number.isFinite(v)) throw new Error(`${name}: not a number`); peak = Math.max(peak, Math.abs(v)) }
  let gain = target / peak
  const mp3 = join(OUT, `${name}.mp3`)
  for (let pass = 0; pass < 4; pass++) {
    const w = join(tmp, `${name}.wav`)
    writeFileSync(w, wav(s, gain))
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', w, '-ac', '1', '-ar', String(SR), '-codec:a', 'libmp3lame', '-q:a', '6', mp3])
    const p = decodedPeak(mp3)
    if (p <= target * 1.0005) break
    gain *= target / p
  }
  if (KEEP_WAV) writeFileSync(join(OUT, `${name}.wav`), wav(s, gain))
  console.log(`${name}.mp3  ${(s.length / SR).toFixed(2)} s  ${(statSync(mp3).size / 1024).toFixed(1)} KB`)
}
