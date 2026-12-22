/**
 * rare-sfx-render.mjs: makes the rare-block mining sounds
 * (public/audio/blocks/rare-*.mp3; lib/sfxFiles.ts RARE_FILES), synthesised
 * here from nothing but sines, seeded noise and a few filters, so they are
 * our own and dedicated CC0 (public/audio/blocks/CREDITS.md).
 *
 * One sound per tier of the rare band (DECK-0009 ground revision 4, the
 * owner's doubling curve of 2026-12-06), escalating with rarity: Glowcore
 * (about 1 hour of surveying) to Genesis shard (about 128). Each opens with
 * its own glass strike, pitched where the mine clink sits (about 1.1 kHz),
 * so it replaces the mine sound rather than piling on it, then rings out in
 * A major pentatonic (the clink's C sharp is its third). Every file is under
 * 1.5 s.
 *
 * Each is rendered at 44.1 kHz mono, faded in and out (no click), normalised
 * to a peak of -1 dBFS and encoded with ffmpeg as MP3 (LAME VBR quality 6),
 * the same as the other block sounds; the peak is measured again after
 * encoding and the gain trimmed until the decoded file peaks at -1 dBFS.
 * The noise is seeded, so a run makes the same files every time.
 *
 * Usage: node scripts/rare-sfx-render.mjs [out dir]   (default public/audio/blocks)
 *   FFMPEG=/path/to/ffmpeg to name the encoder (default: ffmpeg on the PATH).
 *   --wav also keeps the WAV renders beside the MP3s.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const SR = 44100
const OUT = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'public/audio/blocks'
const KEEP_WAV = process.argv.includes('--wav')
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const PEAK_DB = -1

// A major pentatonic, by name: the clink (about 1.1 kHz) is C#6.
const NOTE = { A2: 110, A3: 220, E4: 329.63, A4: 440, Cs5: 554.37, E5: 659.26, Fs5: 739.99, A5: 880, B5: 987.77, Cs6: 1108.73, E6: 1318.51, Fs6: 1479.98, A6: 1760, B6: 1975.53, Cs7: 2217.46, E7: 2637.02, Fs7: 2959.96, A7: 3520 }

/** A seeded noise source (mulberry32), -1 to 1. */
function noise(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1
  }
}

/** A sound being made: `len` seconds of silence to add into. */
const buffer = (len) => new Float32Array(Math.round(len * SR))

/**
 * A partial: a sine at `f` Hz from `t0`, `amp` loud, rising over `attack`
 * seconds and dying by e every `decay` seconds; `vib` [rate Hz, depth cents]
 * bends it slowly, `detune` in cents.
 */
function partial(buf, t0, f, amp, decay, { attack = 0.002, vib = null, detune = 0, phase = 0 } = {}) {
  const i0 = Math.round(t0 * SR)
  const n = Math.min(buf.length - i0, Math.round(decay * 7 * SR))
  const f0 = f * 2 ** (detune / 1200)
  let ph = phase
  for (let i = 0; i < n; i++) {
    const t = i / SR
    const env = (t < attack ? t / attack : 1) * Math.exp(-(t - Math.min(t, attack)) / decay)
    const fi = vib ? f0 * 2 ** ((vib[1] * Math.sin(2 * Math.PI * vib[0] * t)) / 1200) : f0
    ph += (2 * Math.PI * fi) / SR
    buf[i0 + i] += amp * env * Math.sin(ph)
  }
}

/** A glass bell: partials at the given ratios of `f`, the higher dying faster. */
function bell(buf, t0, f, amp, decay, ratios = [[1, 1], [2.0, 0.35], [2.76, 0.3], [4.07, 0.12], [5.4, 0.08]], opts = {}) {
  for (const [r, a] of ratios) if (f * r < 15000) partial(buf, t0, f * r, amp * a, decay / Math.sqrt(r), opts)
}

/** A crystal ping: a round sine with a quiet twelfth, quick to speak, `decay` long. */
function ping(buf, t0, f, amp, decay, opts = {}) {
  partial(buf, t0, f, amp, decay, opts)
  partial(buf, t0, f * 3, amp * 0.12, decay * 0.35, opts)
}

/** A chorused tone: two sines `beat` Hz apart (so they swell slowly, never buzz, at any pitch), a little vibrato. */
function chorus(buf, t0, f, amp, decay, attack = 0.02, beat = 3) {
  const cents = 1200 * Math.log2((f + beat / 2) / f)
  partial(buf, t0, f, amp * 0.55, decay, { attack, detune: -cents, vib: [4.3, 3] })
  partial(buf, t0, f, amp * 0.55, decay, { attack, detune: cents, vib: [5.1, 3], phase: 1.3 })
}

/** A state-variable filter (TPT), one sample at a time: returns { lp, bp, hp }. */
function svf() {
  let ic1 = 0, ic2 = 0
  return (x, f, q) => {
    const g = Math.tan((Math.PI * Math.min(f, SR * 0.45)) / SR)
    const k = 1 / q
    const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2
    const v3 = x - ic2
    const v1 = a1 * ic1 + a2 * v3
    const v2 = ic2 + a2 * ic1 + a3 * v3
    ic1 = 2 * v1 - ic1
    ic2 = 2 * v2 - ic2
    return { lp: v2, bp: v1, hp: x - k * v1 - v2 }
  }
}

/**
 * The glass strike every rare sound opens with, where the mine clink sits:
 * a 3 ms tick of noise into a free bar's modes (1, 2.76, 5.40, 8.93) on `f`,
 * and a quiet digital glitch (crushed noise, held in steps) on its attack,
 * like the mine sound's.
 */
function strike(buf, t0, f, amp, seed) {
  const rnd = noise(seed)
  const i0 = Math.round(t0 * SR)
  const tick = Math.round(0.003 * SR)
  const hp = svf()
  for (let i = 0; i < tick && i0 + i < buf.length; i++) buf[i0 + i] += amp * 0.5 * hp(rnd(), 3000, 0.7).hp * (1 - i / tick)
  for (const [r, a, d] of [[1, 1, 0.11], [2.76, 0.55, 0.06], [5.4, 0.28, 0.035], [8.93, 0.12, 0.02]]) partial(buf, t0, f * r, amp * a, d, { attack: 0.0008 })
  // The glitch: noise held for 6 to 40 samples at a time, crushed to 3 bits, 25 ms, low.
  const glen = Math.round(0.025 * SR)
  let held = 0, left = 0
  for (let i = 0; i < glen && i0 + i < buf.length; i++) {
    if (left-- <= 0) { held = Math.round(rnd() * 3) / 3; left = 6 + Math.floor((rnd() + 1) * 17) }
    buf[i0 + i] += amp * 0.09 * held * (1 - i / glen)
  }
}

/** A rising or falling sweep of noise through a resonant band-pass: `from` to `to` Hz over `len` s. */
function sweep(buf, t0, len, from, to, amp, q, seed, shape = (u) => u) {
  const rnd = noise(seed)
  const f = svf()
  const i0 = Math.round(t0 * SR)
  const n = Math.round(len * SR)
  for (let i = 0; i < n && i0 + i < buf.length; i++) {
    const u = i / n
    const fr = from * (to / from) ** u
    buf[i0 + i] += amp * shape(u) * f(rnd(), fr, q).bp
  }
}

/** Air: high-passed noise, swelling and fading over `len` s, a breath of shimmer. */
function air(buf, t0, len, amp, seed, cutoff = 6000) {
  const rnd = noise(seed)
  const f = svf()
  const i0 = Math.round(t0 * SR)
  const n = Math.round(len * SR)
  for (let i = 0; i < n && i0 + i < buf.length; i++) {
    const u = i / n
    buf[i0 + i] += amp * Math.sin(Math.PI * u) ** 2 * f(rnd(), cutoff, 0.6).hp
  }
}

/** A low thump: a sine falling from `f` * 2 to `f`, with its second and third so a phone's small speaker carries it. */
function thump(buf, t0, f, amp, decay) {
  const i0 = Math.round(t0 * SR)
  const n = Math.min(buf.length - i0, Math.round(decay * 6 * SR))
  let ph = 0
  for (let i = 0; i < n; i++) {
    const t = i / SR
    const fi = f * (1 + Math.exp(-t / 0.03))
    ph += (2 * Math.PI * fi) / SR
    const env = Math.min(1, t / 0.003) * Math.exp(-t / decay)
    buf[i0 + i] += amp * env * (Math.sin(ph) + 0.45 * Math.sin(2 * ph) + 0.2 * Math.sin(3 * ph))
  }
}

/** A small room of glass: four damped combs and two all-passes (Schroeder), `wet` of it added. */
function reverb(buf, wet, size = 1) {
  const combs = [1116, 1188, 1277, 1356].map((d) => ({ d: Math.round(d * size), line: null, i: 0, store: 0 }))
  for (const c of combs) c.line = new Float32Array(c.d)
  const aps = [556, 441].map((d) => ({ d, line: new Float32Array(d), i: 0 }))
  const fb = 0.74, damp = 0.35
  const out = new Float32Array(buf.length)
  for (let n = 0; n < buf.length; n++) {
    const x = buf[n] * 0.25
    let y = 0
    for (const c of combs) {
      const o = c.line[c.i]
      c.store = o * (1 - damp) + c.store * damp
      c.line[c.i] = x + c.store * fb
      c.i = (c.i + 1) % c.d
      y += o
    }
    for (const a of aps) {
      const o = a.line[a.i]
      const v = y + o * 0.5
      a.line[a.i] = v
      a.i = (a.i + 1) % a.d
      y = o - v * 0.5
    }
    out[n] = buf[n] + wet * y
  }
  return out
}

/** Fade in 1 ms and out over the last `tail` s, so neither end clicks. */
function fade(buf, tail = 0.06) {
  const a = Math.round(0.001 * SR)
  for (let i = 0; i < a; i++) buf[i] *= i / a
  const f = Math.round(tail * SR)
  for (let i = 0; i < f; i++) buf[buf.length - 1 - i] *= (i / f) ** 2
  return buf
}

// ---- The tiers, rarest last. Each returns its samples; `v` is the variant. ----

/** Glowcore, about 1 hour (a vein, so three variants): the strike and one bright cyan ping with a soft glow under it. */
function glowcore(v) {
  const b = buffer(0.62)
  strike(b, 0, NOTE.Cs6, 0.5, 11 + v)
  const top = [NOTE.E7, NOTE.Fs7, NOTE.Cs7][v]
  ping(b, 0.045, top, 0.42, 0.13)
  chorus(b, 0.05, top / 2, 0.12, 0.16, 0.04, 4)
  return fade(reverb(b, 0.22, 0.8), 0.12)
}

/** Voidpearl, about 2 hours: the strike, two round pearl notes rising, and a hollow low tone of the void under them. */
function voidpearl(v) {
  const b = buffer(0.82)
  strike(b, 0, NOTE.Cs6, 0.5, 21 + v)
  const [a, c] = [[NOTE.A6, NOTE.E7], [NOTE.Fs6, NOTE.Cs7]][v]
  ping(b, 0.04, a, 0.34, 0.14)
  ping(b, 0.13, c, 0.4, 0.2)
  partial(b, 0.03, NOTE.A4, 0.16, 0.22, { attack: 0.06, vib: [3, 18] })
  partial(b, 0.03, NOTE.E5, 0.06, 0.18, { attack: 0.06 })
  return fade(reverb(b, 0.26, 0.9), 0.16)
}

/** Auroric, about 4 hours: the strike, a three-note arpeggio of chorused glass that wavers like an aurora, a breath of air. */
function auroric(v) {
  const b = buffer(1.0)
  strike(b, 0, NOTE.Cs6, 0.48, 31 + v)
  const notes = [[NOTE.E6, NOTE.A6, NOTE.Cs7], [NOTE.Fs6, NOTE.B6, NOTE.E7]][v]
  notes.forEach((f, i) => {
    chorus(b, 0.05 + i * 0.075, f, 0.36, 0.22 + i * 0.04, 0.006, 2.5)
    partial(b, 0.05 + i * 0.075, f * 2, 0.05, 0.09)
  })
  air(b, 0.06, 0.6, 0.08, 33 + v, 7000)
  return fade(reverb(b, 0.3, 1), 0.2)
}

/** Chronite, about 8 hours: the strike, four clockwork ticks closing in, then a golden bell. */
function chronite(v) {
  const b = buffer(1.15)
  strike(b, 0, NOTE.Cs6, 0.46, 41 + v)
  const ticks = [0.07, 0.15, 0.21, 0.25]
  ticks.forEach((t, i) => {
    sweep(b, t, 0.012, 5200, 4200, 0.55, 6, 43 + i + v * 10, (u) => 1 - u)
    partial(b, t, [NOTE.A7, NOTE.E7][i % 2], 0.07, 0.025)
  })
  const root = [NOTE.A6, NOTE.E6][v]
  bell(b, 0.29, root, 0.42, 0.34, [[1, 1], [2.0, 0.3], [2.4, 0.18], [3.0, 0.16], [4.2, 0.08], [5.43, 0.05]])
  ping(b, 0.29, root * 1.5, 0.12, 0.25)
  return fade(reverb(b, 0.28, 1.05), 0.22)
}

/** Gibsonite, about 16 hours: the strike, a crushed run of data up two octaves, resolving into a clean crystal chord. */
function gibsonite() {
  const b = buffer(1.22)
  strike(b, 0, NOTE.Cs6, 0.46, 51)
  // The run: eight steps, each a square-ish tone (odd harmonics) held and crushed, 18 ms apart.
  const run = [NOTE.A5, NOTE.Cs6, NOTE.E6, NOTE.Fs6, NOTE.A6, NOTE.Cs7, NOTE.E7, NOTE.A7]
  run.forEach((f, k) => {
    const t0 = 0.04 + k * 0.018
    const i0 = Math.round(t0 * SR)
    const n = Math.round(0.03 * SR)
    let ph = 0
    for (let i = 0; i < n; i++) {
      ph += (2 * Math.PI * f) / SR
      const sq = Math.sin(ph) + Math.sin(3 * ph) / 3 + Math.sin(5 * ph) / 5
      const crushed = Math.round(sq * 4) / 4
      b[i0 + i] += 0.1 * crushed * Math.exp(-i / SR / 0.012)
    }
  })
  const at = 0.2
  for (const [f, a] of [[NOTE.A6, 0.3], [NOTE.Cs7, 0.24], [NOTE.E7, 0.22], [NOTE.A5, 0.16]]) {
    chorus(b, at, f, a, 0.32, 0.004, 3)
    partial(b, at, f * 2.76, a * 0.12, 0.08)
  }
  air(b, at, 0.5, 0.06, 57, 8000)
  return fade(reverb(b, 0.32, 1.1), 0.24)
}

/** Singularity core, about 32 hours: the strike, everything drawn inward (a falling sweep), a deep thump, a beat of quiet, then one pure tone. */
function singularity() {
  const b = buffer(1.4)
  strike(b, 0, NOTE.Cs6, 0.44, 61)
  sweep(b, 0.02, 0.26, 6000, 160, 0.9, 5, 63, (u) => u ** 1.5 * (1 - u ** 8))
  // The pull: a sine falling three octaves under the sweep.
  {
    const i0 = Math.round(0.02 * SR), n = Math.round(0.26 * SR)
    let ph = 0
    for (let i = 0; i < n; i++) {
      const u = i / n
      ph += (2 * Math.PI * NOTE.A6 * 2 ** (-3 * u)) / SR
      b[i0 + i] += 0.14 * u * (1 - u ** 6) * Math.sin(ph)
    }
  }
  thump(b, 0.28, NOTE.A2, 0.55, 0.14)
  // After the quiet: one pure tone, high, and its octave below, ringing.
  ping(b, 0.48, NOTE.E7, 0.32, 0.3, { attack: 0.004 })
  partial(b, 0.48, NOTE.E6, 0.12, 0.34, { attack: 0.01 })
  partial(b, 0.48, NOTE.A5, 0.08, 0.3, { attack: 0.03 })
  return fade(reverb(b, 0.36, 1.2), 0.26)
}

/** Relic shard, about 64 hours: the strike, an old low gong under a minor glass choir swelling in. */
function relic() {
  const b = buffer(1.45)
  strike(b, 0, NOTE.Cs6, 0.44, 71)
  // The gong: inharmonic partials on A3, two a hair apart so it beats slowly.
  bell(b, 0.03, NOTE.A3, 0.34, 0.6, [[1, 1], [1.006, 0.6], [1.48, 0.42], [2.0, 0.45], [2.66, 0.3], [3.43, 0.18], [4.18, 0.1]], { attack: 0.006 })
  thump(b, 0.03, NOTE.A2, 0.22, 0.12)
  // The choir: F sharp minor, rising in over 0.15 s, chorused.
  const at = 0.12
  for (const [f, a] of [[NOTE.Fs6, 0.2], [NOTE.A6, 0.18], [NOTE.Cs7, 0.16], [NOTE.Fs5, 0.12]]) chorus(b, at, f, a, 0.38, 0.15, 2)
  ping(b, 0.34, NOTE.Fs7, 0.12, 0.2)
  air(b, 0.1, 0.8, 0.05, 77, 6500)
  return fade(reverb(b, 0.4, 1.25), 0.3)
}

/** Genesis shard, about 128 hours, the rarest: the strike, a cascade of six pings up two octaves, blooming into a bright A major chord over a warm low A. */
function genesis() {
  const b = buffer(1.46)
  strike(b, 0, NOTE.Cs6, 0.44, 81)
  const cascade = [NOTE.A5, NOTE.Cs6, NOTE.E6, NOTE.A6, NOTE.Cs7, NOTE.E7]
  cascade.forEach((f, i) => ping(b, 0.035 + i * 0.034, f, 0.2 + i * 0.02, 0.12))
  const at = 0.24
  for (const [f, a] of [[NOTE.A6, 0.22], [NOTE.Cs7, 0.18], [NOTE.E7, 0.17], [NOTE.A7, 0.1], [NOTE.E6, 0.14], [NOTE.A5, 0.12]]) chorus(b, at, f, a, 0.42, 0.012, 3)
  partial(b, at, NOTE.A3, 0.2, 0.42, { attack: 0.03 })
  partial(b, at, NOTE.A4, 0.12, 0.4, { attack: 0.03 })
  thump(b, at, NOTE.A2, 0.25, 0.16)
  air(b, 0.2, 0.9, 0.08, 87, 7500)
  return fade(reverb(b, 0.42, 1.3), 0.3)
}

/** Every file, by name: rare-<tier>-<variant>. */
export const RENDERS = {
  'rare-glowcore-1': () => glowcore(0),
  'rare-glowcore-2': () => glowcore(1),
  'rare-glowcore-3': () => glowcore(2),
  'rare-voidpearl-1': () => voidpearl(0),
  'rare-voidpearl-2': () => voidpearl(1),
  'rare-auroric-1': () => auroric(0),
  'rare-auroric-2': () => auroric(1),
  'rare-chronite-1': () => chronite(0),
  'rare-chronite-2': () => chronite(1),
  'rare-gibsonite-1': gibsonite,
  'rare-singularity-1': singularity,
  'rare-relic-1': relic,
  'rare-genesis-1': genesis,
}

/** 16-bit PCM WAV, mono, of samples scaled by `gain`. */
function wav(samples, gain) {
  const data = Buffer.alloc(samples.length * 2)
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * gain * 32767))), i * 2)
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(data.length, 40)
  return Buffer.concat([h, data])
}

/** The decoded peak of an MP3, in dBFS. */
function decodedPeak(mp3) {
  const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', mp3, '-f', 'f32le', '-ac', '1', '-'], { maxBuffer: 1 << 26 })
  const x = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  let p = 0
  for (const v of x) p = Math.max(p, Math.abs(v))
  return 20 * Math.log10(p)
}

const tmp = mkdtempSync(join(tmpdir(), 'rare-sfx-'))
let total = 0
for (const [name, render] of Object.entries(RENDERS)) {
  const s = render()
  let peak = 0
  for (const v of s) peak = Math.max(peak, Math.abs(v))
  let gain = 10 ** (PEAK_DB / 20) / peak
  const mp3 = join(OUT, `${name}.mp3`)
  // Encode, measure the decoded peak, trim the gain; MP3 can overshoot the source's peak a little.
  for (let pass = 0; pass < 6; pass++) {
    const w = join(tmp, `${name}.wav`)
    writeFileSync(w, wav(s, gain))
    execFileSync(FFMPEG, ['-v', 'error', '-y', '-i', w, '-ac', '1', '-ar', String(SR), '-c:a', 'libmp3lame', '-q:a', '6', '-map_metadata', '-1', mp3])
    const got = decodedPeak(mp3)
    // Never over -1 dBFS, and within 0.1 dB of it.
    if (got <= PEAK_DB && got > PEAK_DB - 0.1) break
    gain *= 10 ** ((PEAK_DB - 0.04 - got) / 20)
  }
  if (KEEP_WAV) writeFileSync(join(OUT, `${name}.wav`), wav(s, gain))
  const size = statSync(mp3).size
  total += size
  console.log(`${name}.mp3  ${(s.length / SR).toFixed(2)} s  ${size} bytes  peak ${decodedPeak(mp3).toFixed(2)} dBFS`)
}
console.log(`total ${total} bytes`)
