/**
 * orbit-sfx-render.mjs: makes the parking orbit's sounds (public/audio/orbit/*.mp3), owner 2026-12-31: "There should be
 * a sound when you are near the orbit like a soft slow beeping, and as you get closer the beeping gets faster, and when
 * you are successfully in the orbit docked the beeping should stop and give you a success noise."
 *
 *   orbit-beep  ONE soft beep, a docking guidance ping on a C6 (1046.5 Hz). The game plays it again and again, from
 *               once every 1.6 s or so far out to about five a second at the capture line, so it is short (the body is
 *               gone in 0.2 s, silence by 0.4 s), has a soft attack, and carries a lower octave for a phone speaker;
 *   orbit-lock  the ship locks into its orbit: a clamp closes with a soft thunk, a chime climbs E5, G5 to the beep's
 *               own C6 (the beeping resolves), and rings out under wind chimes and a breath of air (1.7 s);
 *   orbit-bed   the bed that plays while the ship is docked and its engine is silent, owner 2026-12-31: "a soft
 *               brown-noise bed so it feels like the orbit is carrying you". A loop: 24 s that repeat exactly, with
 *               half a second of the same sound before and after, so the game loops it from 0.5 s to 24.5 s
 *               (BED_LOOP_START, BED_LOOP_END) and an MP3 decoder's padding never lands in the loop.
 *
 * Layered from Mixkit recordings (public/audio/orbit/CREDITS.md, under the Mixkit Sound Effects Free License, so the
 * files are excluded from the repository's license: NOTICE.md) and synthesis made here (the sine bodies, the chime's
 * shimmering partials, the thump under the clamp, the air). The recordings themselves are not in the repository: give
 * the folder they were downloaded to, each named by its Mixkit number (`2544.mp3`), from
 * https://assets.mixkit.co/active_storage/sfx/<n>/<n>-preview.mp3. This one needs 2544, 2866, 2853, 2854, 3109, 2014.
 * The bed is layered from three CC0 recordings from Freesound instead, used from their ORIGINAL files (never the
 * preview OGGs), each named `fs<id>.wav` in the same folder: fs680662.wav, fs861757.wav, fs866070.wav.
 *
 * Each is rendered at 44.1 kHz mono, faded out (no click), normalized to a peak of -1 dBFS and encoded with ffmpeg as
 * MP3 (LAME VBR quality 6), as the other recordings are; the peak is measured again after encoding and the gain trimmed
 * until the decoded file peaks at -1 dBFS or under (the bed: -3 dBFS, quality 2, and no fade, it loops). The noise is seeded, so
 * a run makes the same files. The helpers are those of scripts/well-sfx-render.mjs.
 *
 * Usage: node scripts/orbit-sfx-render.mjs <recordings dir> [out dir]   (default public/audio/orbit)
 *   FFMPEG=/path/to/ffmpeg to name the encoder (default: ffmpeg on the PATH). --wav keeps the WAV renders too.
 *   --only=orbit-bed (or another name) renders that one alone, so only its recordings are needed.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SR = 44100
const ARGS = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const SRC = ARGS[0]
const OUT = ARGS[1] ?? 'public/audio/orbit'
const KEEP_WAV = process.argv.includes('--wav')
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice(7)
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const PEAK_DB = -1
if (!SRC) { console.error('usage: node scripts/orbit-sfx-render.mjs <recordings dir> [out dir]'); process.exit(2) }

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

/** A Freesound recording by its id, from its original file (`fs<id>.wav`), mono 44.1 kHz floats. */
function orig(id) {
  const key = `fs${id}`
  if (!decoded.has(key)) {
    const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', join(SRC, `${key}.wav`), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 })
    decoded.set(key, new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4).slice())
  }
  return decoded.get(key)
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

/** Seconds into `buf` where it first passes `level`: the cuts start from the hit, not from a guessed time. */
function onset(buf, level = 0.02) {
  for (let i = 0; i < buf.length; i++) if (Math.abs(buf[i]) >= level) return i / SR
  return 0
}

function fadeOut(buf, tail = 0.12) {
  const n = Math.round(tail * SR)
  for (let i = 0; i < n && i < buf.length; i++) buf[buf.length - 1 - i] *= (i / n) * (i / n)
  return buf
}

/** A raised cosine rise over the first `ms` milliseconds: an attack with no click. */
function fadeIn(buf, ms) {
  const n = Math.round(ms * SR / 1000)
  for (let i = 0; i < n && i < buf.length; i++) buf[i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / n)
  return buf
}

/** Takes the mean out, so nothing sits off zero. */
function center(buf) {
  let m = 0
  for (const v of buf) m += v
  m /= buf.length
  for (let i = 0; i < buf.length; i++) buf[i] -= m
  return buf
}

/** Sine partials, each [frequency, level, decay time in seconds], ringing down from the start. */
function partials(len, list) {
  const out = buffer(len)
  for (const [f, level, tau] of list) {
    for (let i = 0; i < out.length; i++) {
      const t = i / SR
      out[i] += level * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / tau)
    }
  }
  return out
}

// The notes: the beep is a C6, and the lock's chime climbs E5, G5 to that same C6, so the beeping resolves when you dock.
const E5 = 659.26, G5 = 783.99, C6 = 1046.5

/** The recorded tone (Mixkit 2866, its second note, a C6 with a strong octave), from its start, `len` seconds long. */
function tone(len) {
  const r = rec(2866)
  // Its second note starts at the loudest 10 ms step after the first.
  let at = 0.12, best = 0
  for (let t = 0.08; t < 0.18; t += 0.002) {
    let a = 0, b = 0
    for (let i = 0; i < 441; i++) { a += r[Math.round(t * SR) - 441 + i] ** 2; b += r[Math.round(t * SR) + i] ** 2 }
    if (b / (a + 1e-9) > best) { best = b / (a + 1e-9); at = t }
  }
  return cut(r, at + 0.004, at + 0.004 + len, 0.006, 0.03)
}

// ---- The two sounds ---------------------------------------------------------------------------------------------------

/**
 * One beep, to be played again and again, slowly far out and fast at the capture line: a small pinged metal button for
 * the attack, the recorded tone under it for the note, a soft sine and its lower octave for body, a short room.
 */
function orbitBeep() {
  const len = 0.4
  const out = buffer(len)
  // The ping: a metal button's radio ping, slowed so that its ring lands on the C6.
  const src = rec(2544)
  const hit = onset(src, 0.03)
  const ping = rate(cut(src, hit - 0.002, hit + 0.2, 0.002, 0.06), C6 / 1242)
  biquad(ping, 'hp', 500); biquad(ping, 'lp', 4200)
  mix(out, ping, 0.002, 0.8)
  // The note: the recorded tone, its bright octave turned down, ringing off quickly.
  const note = tone(0.2)
  biquad(note, 'lp', 1500, 0.8)
  scale(note, (t) => Math.exp(-t / 0.06))
  mix(out, note, 0.003, 0.7)
  // The body: a sine on the note and one an octave under it, so a phone speaker has something to hold.
  const body = fadeIn(partials(0.34, [[C6, 0.22, 0.07], [C6 / 2, 0.12, 0.055], [C6 * 2, 0.03, 0.03]]), 7)
  mix(out, body, 0.003)
  biquad(out, 'hp', 300)
  const room = reverb(out, { size: 0.35, damp: 0.55, wet: 0.1, tail: 0, spread: 0.6 })
  return fadeOut(center(room.subarray(0, Math.round(len * SR)).slice()), 0.14)
}

/** One chime note at `f`: the recorded tone tuned to it, a bell's strike over it, and sine partials in uneven pairs, a little apart, so it shimmers. */
function chime(f, len, tau) {
  const out = buffer(len)
  const note = rate(tone(0.3), f / C6)
  biquad(note, 'lp', f * 2.6, 0.8)
  scale(note, (t) => Math.exp(-t / (tau * 0.35)))
  mix(out, note, 0, 0.6)
  // The bell (Mixkit 3109 rings on a G6): tuned so that ring is a fifth or an octave of the note, only its top kept.
  const bell = rec(3109)
  const hit = onset(bell, 0.03)
  const ratio = f === G5 ? 1 : f === E5 ? (E5 * 2) / 1566 : (C6 * 2) / 1566
  const strike = rate(cut(bell, hit - 0.002, hit + 0.9, 0.002, 0.3), ratio)
  biquad(strike, 'hp', 1200); biquad(strike, 'lp', 7000)
  scale(strike, (t) => Math.exp(-t / (tau * 0.6)))
  mix(out, strike, 0, 0.7)
  const ring = fadeIn(partials(len, [
    [f, 0.18, tau], [f * 1.0016, 0.07, tau],
    [f * 2, 0.05, tau * 0.55], [f * 2 * 1.0012, 0.025, tau * 0.55],
    [f * 3, 0.025, tau * 0.3],
  ]), 5)
  mix(out, ring, 0)
  return out
}

/**
 * The ship locks into its orbit: a clamp closes (a safe's lock and a quick lock, slowed and warmed, a low thump under
 * them), then a chime climbs three notes to the beep's own C6 and rings out under wind chimes and a breath of air.
 */
function orbitLock() {
  const len = 1.7
  const out = buffer(len)
  // The clamp.
  const safe = rec(2853)
  const latch = rate(cut(safe, Math.max(0, onset(safe, 0.03) - 0.002), 0.2, 0.002, 0.08), 0.68)
  biquad(latch, 'lp', 2600); biquad(latch, 'hp', 90)
  mix(out, latch, 0.004, 0.9)
  const quick = rec(2854)
  const click = rate(cut(quick, Math.max(0, onset(quick, 0.03) - 0.002), 0.16, 0.002, 0.05), 0.8)
  biquad(click, 'lp', 3000); biquad(click, 'hp', 250)
  mix(out, click, 0.03, 0.22)
  const thump = buffer(0.3)
  let ph = 0
  for (let i = 0; i < thump.length; i++) {
    const t = i / SR
    ph += 2 * Math.PI * (58 + 70 * Math.exp(-t / 0.03)) / SR
    thump[i] = Math.sin(ph) * Math.exp(-t / 0.07)
  }
  saturate(fadeIn(thump, 4), 1.8) // harmonics, so a phone hears the thump
  mix(out, thump, 0.03, 0.42)
  // The chime: E5, G5, then C6 held.
  mix(out, chime(E5, 0.9, 0.32), 0.17, 0.62)
  mix(out, chime(G5, 0.9, 0.36), 0.32, 0.7)
  mix(out, chime(C6, 1.2, 0.5), 0.47, 0.85)
  // Wind chimes ringing out (they ring on G6 and C7; their F6 is notched out, it would rub against the E).
  const chimes = cut(rec(2014), 0.6, 2.0, 0.25, 0.4)
  biquad(chimes, 'peak', 1397, 12, -20); biquad(chimes, 'hp', 1100)
  mix(out, chimes, 0.5, 1.0)
  // Air: a breath that opens with the last note and fades.
  const rn = noise(0x0b17)
  const air = buffer(1.2)
  for (let i = 0; i < air.length; i++) air[i] = rn()
  biquad(air, 'bp', (t) => 4200 + 2600 * t, 0.9); biquad(air, 'hp', 2500)
  scale(air, env([[0, 0], [0.22, 1], [0.5, 0.5], [1.2, 0]]))
  mix(out, air, 0.4, 0.05)
  biquad(out, 'hp', 45)
  const room = reverb(out, { size: 0.78, damp: 0.3, wet: 0.24, tail: 0 })
  return fadeOut(center(room.subarray(0, Math.round(len * SR)).slice()), 0.45)
}

// ---- The bed ----------------------------------------------------------------------------------------------------------

/** The bed's loop, seconds, and where it sits in the file: the game loops orbit-bed.mp3 from BED_LOOP_START to BED_LOOP_END. */
const BED_LOOP = 24, BED_LEAD = 0.5
const BED_LOOP_START = BED_LEAD, BED_LOOP_END = BED_LEAD + BED_LOOP

/**
 * Evens a recording out: divided by its own loudness (a running RMS over `win` seconds) to the power `amount`, so
 * 0 leaves it alone and 1 holds it dead level. Gusts and waves stay, but none of them leaps out of a quiet bed.
 */
function level(buf, win = 1.5, amount = 0.6) {
  const n = Math.round(win * SR)
  const sq = new Float64Array(buf.length + 1)
  for (let i = 0; i < buf.length; i++) sq[i + 1] = sq[i] + buf[i] * buf[i]
  const mean = Math.sqrt(sq[buf.length] / buf.length)
  for (let i = 0; i < buf.length; i++) {
    const a = Math.max(0, i - (n >> 1)), b = Math.min(buf.length, i + (n >> 1))
    const rms = Math.sqrt((sq[b] - sq[a]) / (b - a)) + 1e-9
    buf[i] *= Math.pow(mean / rms, amount)
  }
  return buf
}

/**
 * `len` seconds of `buf` from `from`, made to loop: the `xf` seconds after its end are crossfaded (equal power, they
 * are noise) into its head, so its last sample flows into its first.
 */
function looped(buf, from, len, xf = 3) {
  const a = Math.round(from * SR), n = Math.round(len * SR), x = Math.round(xf * SR)
  if (a + n + x > buf.length) throw new Error('looped: the recording is too short')
  const out = buf.slice(a, a + n)
  for (let i = 0; i < x; i++) {
    const p = (i + 0.5) / x
    out[i] = out[i] * Math.sin(p * Math.PI / 2) + buf[a + n + i] * Math.cos(p * Math.PI / 2)
  }
  return out
}

/** `buf` to an RMS of `to`, so the layers are mixed by how loud they are and not by how they were recorded. */
function rmsTo(buf, to = 0.1) {
  let s = 0
  for (const v of buf) s += v * v
  return scale(buf, to / (Math.sqrt(s / buf.length) + 1e-12))
}

/**
 * The bed under a docked ship: brown, warm and deep, breathing slowly. Three recordings, each cut to the same 24 s
 * loop: the air inside an airliner cabin for the steady warm body (its engine whine notched and filtered off), a
 * strong warm wind, played 2.5 times faster so its deep buffeting comes up to where a phone can play it, and under
 * that as it was recorded for the depth, and distant surf, low-passed, for the air and for movement that is not ours.
 * A little seeded brown noise fills in under them. The sum breathes: its level and its brightness swell on a 12 s
 * period and, a little, on an 8 s one, and both divide the 24 s, so the loop comes round exactly.
 *
 * The loop is laid three times end to end and filtered as one piece, so the filters are settled across the join, and
 * the file is the middle copy with half a second of its neighbors on each side: it loops from BED_LOOP_START to
 * BED_LOOP_END, the same sound flows on outside those points, and a decoder's padding or delay cannot reach the loop.
 */
function orbitBed() {
  const L = BED_LOOP
  // The body: the cabin's air, steady and warm. Its whines (587 Hz, 1128 Hz and partials) are notched out: no hum.
  const cabin = looped(orig(680662), 30, L)
  for (const f of [587, 1128, 1692, 2820]) biquad(cabin, 'peak', f, 14, -24)
  // The wind: 25 to 100 Hz buffeting as recorded; 2.5 times faster it is 60 to 250 Hz, and a third of the length.
  const wind = orig(861757)
  const fast = looped(level(rate(wind.slice(), 2.5), 1.2, 0.7), 1, L, 2.5)
  const deep = looped(level(wind.slice(), 1.5, 0.75), 36, L)
  // The surf: two or three distant waves, evened out so none of them breaks over the bed.
  const surf = looped(level(orig(866070).slice(), 2.5, 0.7), 12, L, 4)
  // A supporting layer of our own: brown noise (white noise through a leaky integrator).
  const rn = noise(0x0b3d)
  const brown = buffer(L + 3)
  let z = 0
  for (let i = 0; i < brown.length; i++) { z = z * 0.998 + rn() * 0.05; brown[i] = z }
  const glue = looped(brown, 0, L)

  const one = buffer(L)
  mix(one, rmsTo(cabin), 0, 1.0)
  mix(one, rmsTo(biquad(biquad(fast, 'hp', 70), 'lp', 320)), 0, 0.9)
  mix(one, rmsTo(biquad(biquad(deep, 'hp', 32), 'lp', 90)), 0, 0.55)
  mix(one, rmsTo(biquad(biquad(surf, 'hp', 160), 'lp', 1500)), 0, 0.42)
  mix(one, rmsTo(biquad(glue, 'lp', 400)), 0, 0.3)

  // Three times end to end, then everything that has a memory, with settings that repeat every L seconds.
  const n = one.length
  const all = new Float32Array(n * 3)
  for (let k = 0; k < 3; k++) all.set(one, k * n)
  const swell = (t) => 0.22 * Math.sin(2 * Math.PI * t / 12 - Math.PI / 2) + 0.08 * Math.sin(2 * Math.PI * t / 8 + 1.1)
  biquad(all, 'hp', 30); biquad(all, 'hp', 30) // nothing subsonic
  biquad(all, 'lowshelf', 120, 0.707, 2) // brown: the low end leads
  biquad(all, 'lp', (t) => 700 * (1 + 0.9 * swell(t)), 0.6) // brighter as it swells
  biquad(all, 'lp', 2600, 0.6) // and a soft top, so some air stays
  scale(all, (t) => 1 + swell(t))
  rmsTo(all, 0.2)
  saturate(all, 1.6) // takes the top off the rare peak, so the bed can sit louder under its ceiling
  const a = n - Math.round(BED_LEAD * SR)
  const out = center(all.slice(a, a + n + 2 * Math.round(BED_LEAD * SR)))
  // Only the file's own ends are faded (20 ms), far outside the loop.
  fadeIn(out, 20)
  const fo = Math.round(0.02 * SR)
  for (let i = 0; i < fo; i++) out[out.length - 1 - i] *= 0.5 - 0.5 * Math.cos(Math.PI * i / fo)
  return out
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

const tmp = mkdtempSync(join(tmpdir(), 'orbit-sfx-'))
const SOUNDS = { 'orbit-beep': orbitBeep, 'orbit-lock': orbitLock, 'orbit-bed': orbitBed }
/** The bed peaks lower: it is a long quiet loop, not a one-shot. */
const PEAKS = { 'orbit-bed': -3 }
/**
 * And it is encoded finer (LAME VBR quality 2, not 6): at 6 the encoder's own noise differs enough between the two
 * ends of the loop to leave a small step where they meet (up to -38 dBFS, measured); at 2 the join is no rougher
 * than the sound itself.
 */
const QUALITY = { 'orbit-bed': '2' }
if (ONLY && !SOUNDS[ONLY]) { console.error(`--only: no sound named ${ONLY}`); process.exit(2) }
for (const [name, make] of Object.entries(SOUNDS)) {
  if (ONLY && name !== ONLY) continue
  const target = Math.pow(10, (PEAKS[name] ?? PEAK_DB) / 20)
  const s = make()
  let peak = 0
  for (const v of s) { if (!Number.isFinite(v)) throw new Error(`${name}: not a number`); peak = Math.max(peak, Math.abs(v)) }
  let gain = target / peak
  const mp3 = join(OUT, `${name}.mp3`)
  let p = 0
  for (let pass = 0; pass < 4; pass++) {
    const w = join(tmp, `${name}.wav`)
    writeFileSync(w, wav(s, gain))
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', w, '-ac', '1', '-ar', String(SR), '-codec:a', 'libmp3lame', '-q:a', QUALITY[name] ?? '6', mp3])
    p = decodedPeak(mp3)
    if (p <= target * 1.0005) break
    gain *= target / p
  }
  if (KEEP_WAV) writeFileSync(join(OUT, `${name}.wav`), wav(s, gain))
  const loop = name === 'orbit-bed' ? `  loop ${BED_LOOP_START} s to ${BED_LOOP_END} s` : ''
  console.log(`${name}.mp3  ${(s.length / SR).toFixed(2)} s  ${(statSync(mp3).size / 1024).toFixed(1)} KB  peak ${(20 * Math.log10(p)).toFixed(2)} dBFS${loop}`)
}
