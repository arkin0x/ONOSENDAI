/**
 * voidVoice.ts: the Voidsiren's third voice, "into the void", made for the game.
 *
 * The pluck of the first voice, ringing longer, in a short, quiet echo; the tines in tune with it
 * answer softly, a hollow body rings under it, and two slow waves that never line
 * up keep it changing: one opens and closes the brightness, one drifts the pitch by a few cents and the sound from
 * side to side. Made here on the spot, no file, nothing sent anywhere.
 *
 * Made live, all of that is three to four times the work of the first voice, too much for a phone. So each tine is
 * prepared once, in the background: its note (one recording) and its whole echo (one recording, two sides, kept at a
 * fifth of the note's speed: an echo has nothing high in it). A note played is then two recordings, one oscillator for
 * its shimmer and a handful of settings.
 *
 * The way in is the first voice's: VOID_VOICE.open(ac, out) gives { pluck, close }. Two more calls say when the
 * prepared sound may take up room:
 *   holdVoidVoice()      the Voidsiren is in the hotbar: prepare (or go on preparing) in the background.
 *   releaseVoidVoice()   it is not: stop preparing and give the room back (about 17 MB with every tine).
 * open() holds too, so a voice opened without either call still prepares. The first few prepared are spread over the
 * whole instrument, so a tine played before its own is ready sounds by its nearest neighbour's, a little faster or
 * slower, and jumps the line. Only before those is a note made live, without the echo: ten tones at once while the
 * others are still being prepared is what a phone's sound breaks up under.
 */

import { TINES, hz } from './notes'
import type { OpenVoice, TineVoice } from './voice'

// ---------------- the voice's numbers ----------------
const RING = 1.6, TRIM = 1.2, SEND = 0.7, CENTS = 4.5, SWAY = 0.46, BRIGHT = 0.95, SHIMMER = 0.095
const ECHO = { secs: 1.3, pre: 0.03, top: [800, 3900, 0.6], level: 0.1, f: 2100, open: 1100, pan: 0.42 }
const BODY: ReadonlyArray<readonly [number, number]> = [[262, 26], [415, 30], [660, 34]]
const ANSWERS: ReadonlyArray<readonly [number, number]> = [[12, 0.04], [-12, 0.036], [7, 0.024], [-7, 0.02], [-5, 0.014]]
const WAVE_A = 0.13, WAVE_B = 0.31           // turns a second
/** At most this many notes ring at once: the oldest makes room. */
const MOST = 8
/** Echoes held at once: past WETS the oldest fade once they are WET_YOUNG seconds old; never more than WETS_MOST. */
const WETS = 8, WETS_MOST = 14, WET_YOUNG = 2.5
/** Strummed there and back, a new echo comes every few hundredths of a second: past this many, fading or not, the oldest is gone at once. */
const WETS_EVER = 24
const CLOSE = 0.06
/** How long a note's slow movement is written out for, and in how many steps. */
const CURVE = 48, CURVE_SECS = 3.3

// ---------------- speeds ----------------
/** The note is prepared at NOTE_SR; what goes into the echo at IN_SR (it holds every tone of the pluck, at four tenths
 *  of the work); the echo itself is worked out and kept at WET_SR. The echo's own numbers are made at NOTE_SR
 *  and thinned. None of this depends on the speed of the page's sound. */
const NOTE_SR = 44100, IN_SR = 17640, WET_SR = 8820
/** Half the width of the even-sided curve a sound is passed over before only every nth number of it is kept. */
const KERNEL = 48
/** The echo's numbers are handed to the browser in pieces of this many. */
const PIECE = 33200
/** How many tines are prepared together: a few first, so there is something to play soon. */
const FIRST_LOT = 5, LOT = 7
/** Those first few, spread so that every tine is at most NEAR from one of them: near enough to sound by it until its own is ready. */
const FIRST: readonly number[] = [12, 3, 21, 8, 17], NEAR = 3
/** A note made live never begins in the past: it would start partway up its attack, which clicks. How far ahead, s, leaves room to build it. */
const AHEAD = 0.012
/** How long a note feeds its echo, and how long its echo is kept from the pluck on, seconds: by then it is far under the note's own end. */
const IN_SECS = 3.3, WET_SECS = 3
/** A recording slower than the sound it is played into is filled in by straight lines, which dulls its top a little:
 *  the echo is brightened by as much beforehand (within 0.3 dB up to 2.8 kHz). */
const LIFT = 0.129
/** The last of every echo, let down to nothing, s. */
const ECHO_FADE = 0.25
/** The last `n` samples let down evenly to nothing, so the end of a sound is not a step. */
export function letDown(d: Float32Array, n: number): void {
  for (let i = 0; i < n && i < d.length; i++) d[d.length - 1 - i] *= i / n
}

/** How high a tine is among them, 0 to 1. */
const place = (index: number): number => index / (TINES - 1)
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())
// ---------------- giving way to the page ----------------
/** How long this may work at one go, ms, before the page gets its turn: SLICE where the page answers at once, more
 *  where it is slow, a SHARE of how long it last kept this waiting. A page that draws two frames a second would
 *  otherwise give it a few milliseconds a second; so it goes on at about that share of the time however slow the
 *  frames are, and the frames are longer by no more than that. */
const SLICE = 4, SLICE_MOST = 60, SHARE = 0.15
let slice = SLICE
/** When the work now under way began. */
let since = 0
/** The page's turn, if this has worked for its slice (or `must`: something that cannot be cut up comes next). Every
 *  loop here that could take more than a few milliseconds stops for this. */
async function breath(must = false): Promise<void> {
  const asked = now()
  if (!must && asked - since < slice) return
  await new Promise<void>((r) => { setTimeout(r, 0) })
  since = now()
  slice = Math.min(SLICE_MOST, Math.max(SLICE, (since - asked) * SHARE))
}
/** A sound worked out in the background: what follows it is a new turn of its own. */
async function render(ac: Offline): Promise<AudioBuffer> {
  const made = await ac.startRendering()
  since = now()
  return made
}
/** A setting moved by a slow wave is read once for each small block of sound, not for every sample. */
const slow = (p: AudioParam): AudioParam => { try { p.automationRate = 'k-rate' } catch { /* every sample, then */ } return p }

type Offline = OfflineAudioContext
const offline = (channels: number, length: number, rate: number): Offline => {
  const g = globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext }
  const C = g.OfflineAudioContext ?? g.webkitOfflineAudioContext
  if (!C) throw new Error('no background sound here')
  return new C(channels, Math.max(1, Math.floor(length)), rate)
}

// ---------------- what is prepared, and when ----------------
interface Prepared { note: AudioBuffer; wet: AudioBuffer; took: number }
let prepared: (Prepared | undefined)[] = []
/** Raised by releaseVoidVoice: work begun before it is dropped when it comes back. */
let age = 0
let held = false
let queue: number[] = []
/** The tines being prepared now: never asked for twice. */
let making: number[] = []
/** This browser cannot prepare them: every note is made live, and it is not tried again until the room is given back. */
let cannot = false
let working = false
/** The echo's own numbers at WET_SR (and, where the slow way is needed, at NOTE_SR too). */
let echoNumbers: Promise<{ slow: Float32Array[]; full: Float32Array[] | null }> | null = null
/** Whether this browser makes background sound as slow as WET_SR. Found out once. */
let lowSpeeds: boolean | null = null
const kernels = new Map<string, AudioBuffer>()
const thumbs = new Map<number, AudioBuffer>()

/** The prepared tine nearest this one, itself if it can: the one it may sound by; none if all are too far. */
export function nearestReady(index: number, ready: (i: number) => boolean): number | null {
  for (let d = 0; d <= NEAR; d++) for (const i of [index - d, index + d]) if (i >= 0 && i < TINES && ready(i)) return i
  return null
}
/** The order they are prepared in: the spread few, then from the middle outwards. */
export function preparingOrder(): number[] {
  const rest = Array.from({ length: TINES }, (_, i) => i).filter((i) => !FIRST.includes(i))
  return [...FIRST, ...rest.sort((a, b) => Math.abs(a - 12) - Math.abs(b - 12))]
}

/** The Voidsiren is in the hotbar: prepare its tines in the background, a few spread over all of them first. */
export function holdVoidVoice(): void {
  held = true
  if (cannot) return
  for (const i of preparingOrder()) if (!prepared[i] && !queue.includes(i) && !making.includes(i)) queue.push(i)
  if (!working) void work()
}
/** It is not: stop preparing and give the room back. Notes still ringing ring out. */
export function releaseVoidVoice(): void {
  held = false; age++; cannot = false; queue = []; making = []; prepared = []; echoNumbers = null; kernels.clear(); thumbs.clear()
}
/** How many tines are prepared, how much room they take (bytes) and how long each took (ms). */
export function voidVoiceState(): { tines: number; bytes: number; took: number[]; held: boolean } {
  let tines = 0, bytes = 0
  const took: number[] = []
  for (const p of prepared) if (p) { tines++; bytes += (p.note.length * p.note.numberOfChannels + p.wet.length * p.wet.numberOfChannels) * 4; took.push(p.took) }
  return { tines, bytes, took, held }
}

async function work(): Promise<void> {
  working = true
  try {
    while (held && queue.length) {
      // The first few (spread over the instrument, or the tines just touched) are ready soonest; the rest follow in two lots.
      const mine = age, some = queue.splice(0, prepared.some((p) => p) ? LOT : FIRST_LOT)
      making = some
      let ps: Prepared[] | null = null
      try { ps = await prepareSome(some, mine) } catch { ps = null }
      if (mine !== age) continue                      // released meanwhile: dropped
      making = []
      if (!ps) { cannot = true; queue = []; break }   // every note is made live
      some.forEach((index, k) => { prepared[index] = ps![k] })
      await breath()
    }
  } finally { working = false }
}
const hurry = (index: number): void => {
  if (!held || prepared[index]) return
  const k = queue.indexOf(index)
  if (k > 0) { queue.splice(k, 1); queue.unshift(index) }   // in the next lot
}

/** The even-sided curve a sound is passed over before every nth number of it is kept: it takes off what the slower
 *  speed cannot hold, without shifting one tone against another. It sets the whole sound back by KERNEL numbers. */
function thinning(ac: BaseAudioContext, n: number): AudioBuffer {
  const key = ac.sampleRate + '/' + n, have = kernels.get(key)
  if (have) return have
  const b = ac.createBuffer(1, 2 * KERNEL + 1, ac.sampleRate), w = b.getChannelData(0)
  let sum = 0
  for (let k = -KERNEL; k <= KERNEL; k++) {
    const x = k * 0.88 / n, y = (k === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * (0.5 + 0.5 * Math.cos(Math.PI * k / (KERNEL + 1)))
    w[k + KERNEL] = y; sum += y
  }
  for (let k = 0; k < w.length; k++) w[k] /= sum
  kernels.set(key, b)
  return b
}
const everyNth = (d: Float32Array, n: number): Float32Array => {
  const o = new Float32Array(Math.max(0, Math.floor((d.length - KERNEL) / n)))
  for (let i = 0; i < o.length; i++) o[i] = d[i * n + KERNEL]
  return o
}

/** One side of the echo: a short breath of silence, then noise that fades, losing its top as it
 *  goes; the two sides are different noise (so it is wide) and swell against each other slowly (so it moves). Plain
 *  numbers, the same every time, made a piece at a time. */
async function echoSide(ch: number, mine: number): Promise<Float32Array | null> {
  const sr = NOTE_SR, pre = Math.floor(sr * ECHO.pre), len = pre + Math.floor(sr * ECHO.secs), d = new Float32Array(len)
  let lp = 0, lp2 = 0, seed = 4321 + 3 * 131 + ch * 977, k = 0, sway = 1, energy = 0, amp = 1
  const fall = Math.exp(-6.2 / (ECHO.secs * sr)), fadeLen = Math.floor(sr * 0.3)
  for (let i = pre; i < len; i++) {
    const n = i - pre
    if ((n & 63) === 0) {
      const t = n / sr, fc = ECHO.top[0] + ECHO.top[1] * Math.exp(-t * ECHO.top[2])
      k = 1 - Math.exp(-6.2832 * fc / sr)
      sway = (1 + (ch ? -0.14 : 0.14) * Math.sin(6.2832 * 0.19 * t + 0.6)) * (1 - Math.exp(-t * 22))
      if ((n & 1023) === 0) { await breath(); if (mine !== age) return null }
    }
    seed = (seed * 1664525 + 1013904223) >>> 0
    lp += (seed / 2147483648 - 1 - lp) * k; lp2 += (lp - lp2) * k
    const x = lp2 * amp * sway * (len - i < fadeLen ? (len - i) / fadeLen : 1)
    d[i] = x; energy += x * x; amp *= fall
  }
  await breath()
  const s = 1 / Math.sqrt(energy)
  for (let i = pre; i < len; i++) d[i] *= s
  return d
}
async function makeEchoNumbers(mine: number): Promise<{ slow: Float32Array[]; full: Float32Array[] | null }> {
  if (lowSpeeds === null) { try { offline(1, 8, WET_SR); offline(1, 8, IN_SR); lowSpeeds = true } catch { lowSpeeds = false } }
  const L = await echoSide(0, mine); await breath()
  const R = L && await echoSide(1, mine); await breath()
  if (!L || !R) throw new Error('released')
  const n = NOTE_SR / WET_SR, oc = offline(2, L.length + KERNEL, NOTE_SR), b = oc.createBuffer(2, L.length, NOTE_SR)
  b.getChannelData(0).set(L); b.getChannelData(1).set(R)
  const src = oc.createBufferSource(), thin = oc.createConvolver()
  thin.normalize = false; thin.buffer = thinning(oc, n); src.buffer = b; src.connect(thin); thin.connect(oc.destination); src.start(0)
  const r = await render(oc)
  const slowL = everyNth(r.getChannelData(0), n); await breath()
  const slowR = everyNth(r.getChannelData(1), n)
  return { slow: [slowL, slowR], full: lowSpeeds ? null : [L, R] }
}

// ---------------- one note made live (for preparing it, and for a tine not prepared yet) ----------------
interface Bus {
  ac: BaseAudioContext
  /** Where the note goes. */
  dry: AudioNode
  /** Where what feeds the echo goes; none when the note is made live in the game (its echo cannot be). */
  echoIn: AudioNode | null
  waveA: AudioNode
  waveB: AudioNode
  /** Being prepared: not placed from side to side, the shimmer left out of the note (both are added as it plays). */
  bake: boolean
  body: AudioNode | null
}
interface Struck { out: GainNode; sources: AudioScheduledSourceNode[]; all: AudioNode[]; fed: [AudioNode, AudioNode][]; last: AudioScheduledSourceNode | null }

function thumbNoise(ac: BaseAudioContext): AudioBuffer {
  const have = thumbs.get(ac.sampleRate)
  if (have) return have
  const b = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.03), ac.sampleRate), d = b.getChannelData(0)
  let s = 99
  for (let i = 0; i < d.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; d[i] = s / 4294967296 * 2 - 1 }
  thumbs.set(ac.sampleRate, b)
  return b
}
/** The hollow body: three soft resonances of a large hollow thing, rung by whatever is played into it. */
function bodyOf(bus: Bus): AudioNode {
  if (bus.body) return bus.body
  const ac = bus.ac, into = ac.createGain(), out = ac.createGain()
  out.gain.value = 0.2
  for (const [f, q] of BODY) { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; into.connect(b); b.connect(out) }
  // Live, the body goes straight to both sides. Prepared, it rides in the note's recording and is placed with it, so
  // it is made a little stronger there to come out as loud.
  if (bus.bake) { const even = ac.createGain(); even.gain.value = Math.SQRT2; out.connect(even); even.connect(bus.dry) } else out.connect(bus.dry)
  if (bus.echoIn) { const toEcho = ac.createGain(); toEcho.gain.value = 0.5; out.connect(toEcho); toEcho.connect(bus.echoIn) }
  bus.body = into
  return into
}
function strike(bus: Bus, index: number, when: number, vel: number): Struck {
  const ac = bus.ac, f = hz(index), pos = place(index), ring = (1.8 - 0.9 * pos) * RING
  const out = ac.createGain(), send = ac.createGain()
  out.gain.value = vel * TRIM; send.gain.value = SEND * (0.5 + 0.5 * pos)      // low notes send less into the echo
  const me: Struck = { out, sources: [], all: [out, send], fed: [], last: null }
  let lastStop = 0
  // The waves reach a note only as it rings on: nothing at the pluck, deeper with every second. (Shut from the start:
  // left open until the pluck was over, the whole wave went through for that tenth of a second and the note jumped
  // sideways when it shut.)
  const grow = (wave: AudioNode, depth: number): GainNode => {
    const g = ac.createGain(); g.gain.value = 0; g.gain.setValueAtTime(0, when + 0.1); g.gain.setTargetAtTime(depth, when + 0.1, 0.9)
    wave.connect(g); me.all.push(g); me.fed.push([wave, g])
    return g
  }
  const drift = grow(bus.waveB, CENTS)
  if (!bus.bake && ac.createStereoPanner) {
    const pan = ac.createStereoPanner(); pan.pan.value = (pos - 0.5) * 0.5
    grow(bus.waveB, SWAY).connect(slow(pan.pan)); out.connect(pan); pan.connect(bus.dry); me.all.push(pan)
  } else out.connect(bus.dry)
  const body = bodyOf(bus)
  out.connect(body); out.connect(send)
  if (bus.echoIn) send.connect(bus.echoIn)
  const tone = (freq: number, peak: number, attack: number, decay: number, to: AudioNode, moved: boolean): void => {
    const o = ac.createOscillator(), g = ac.createGain()
    o.type = 'sine'; o.frequency.value = freq
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(peak, when + attack)
    // Let go of once it is a hundredth of its height: by then the echo covers it.
    let over = when + attack + decay * 0.667
    g.gain.exponentialRampToValueAtTime(peak * 0.01, over); over += 0.07; g.gain.linearRampToValueAtTime(0, over)
    o.connect(g); g.connect(to); o.start(when); o.stop(over + 0.05)
    me.sources.push(o); me.all.push(o, g)
    if (moved) drift.connect(slow(o.detune))
    if (over > lastStop) { lastStop = over; me.last = o }
  }
  // The note twice, a few cents apart, so it beats slowly.
  const cents = 2.6 - 1.2 * pos
  tone(f * 2 ** (cents / 1200), 0.3, 0.003, ring, out, true)
  tone(f * 2 ** (-cents / 1200), 0.3, 0.004, ring * 0.94, out, true)
  // The tink a little above six times the pitch, what makes a clamped tine a tine; an octave of warmth; an octave below, swelling in.
  tone(f * 6.27, 0.075 * (1 - 0.4 * pos), 0.001, 0.055, out, false)
  tone(f * 2, 0.085, 0.003, 0.5, out, false)
  tone(f / 2, 0.11, 0.14, ring * 1.25, out, true)
  // The thumb: a tiny click of filtered noise.
  const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), ng = ac.createGain()
  n.buffer = thumbNoise(ac)
  bp.type = 'bandpass'; bp.frequency.value = 2300 + 900 * pos; bp.Q.value = 1.1
  ng.gain.setValueAtTime(0, when); ng.gain.linearRampToValueAtTime(0.16, when + 0.0004); ng.gain.exponentialRampToValueAtTime(0.0005, when + 0.018)
  n.connect(bp); bp.connect(ng); ng.connect(out); n.start(when); n.stop(when + 0.03)
  me.sources.push(n); me.all.push(n, bp, ng)
  // The shimmer: a soft octave that comes in after the pluck and breathes with the first wave.
  const air = ac.createGain(); me.all.push(air)
  grow(bus.waveA, BRIGHT).connect(slow(air.gain))
  if (!bus.bake) air.connect(out)
  // Being prepared, the shimmer is left out of the note (it is played beside it), but still rings the body and the echo.
  else { const sg = ac.createGain(); sg.gain.value = vel * TRIM; me.all.push(sg); air.connect(sg); sg.connect(send); sg.connect(body) }
  tone(f * 2.001, SHIMMER, 0.55, ring * 1.3, air, true)
  // The other tines answer, softly and late: only those in tune with this one, never more than two.
  let answers = 0
  for (const [d, a] of ANSWERS) {
    const j = index + d
    if (j < 0 || j >= TINES || answers === 2) continue
    answers++; tone(hz(j) * 1.0004, a, 0.32, (1.8 - 0.9 * place(j)) * RING, out, true)
  }
  return me
}

// ---------------- preparing a few tines together ----------------
/** A few tines at once: each one's note, then all their echoes in one go, one after another on a long line. (The
 *  browser gets the echo's numbers ready on the page's own thread each time it is given them; once for several tines,
 *  and in pieces, that is a few milliseconds a few times instead of a dropped frame for every tine.) */
async function prepareSome(indices: number[], mine: number): Promise<Prepared[] | null> {
  const t0 = now()
  if (!echoNumbers) { const p = makeEchoNumbers(mine); echoNumbers = p; p.catch(() => { if (echoNumbers === p) echoNumbers = null }) }
  const numbers = await echoNumbers
  if (mine !== age) return null
  const fast = numbers.full === null, inSr = fast ? IN_SR : NOTE_SR
  const still = (ac: BaseAudioContext): AudioNode => ac.createGain()                 // a wave that does not move
  const wave = (ac: BaseAudioContext, f: number): AudioNode => { const o = ac.createOscillator(); o.frequency.value = f; o.start(0); return o }
  const notes: AudioBuffer[] = [], inputs: Float32Array[] = []
  for (const index of indices) {
    // The note with nothing moving it (the waves move it as it plays).
    const a = offline(1, NOTE_SR * 3.4, NOTE_SR)
    strike({ ac: a, dry: a.destination, echoIn: null, waveA: still(a), waveB: still(a), bake: true, body: null }, index, 0, 1)
    await breath()
    const noteAll = (await render(a)).getChannelData(0)
    if (mine !== age) return null
    await breath()
    // Kept only as long as it sounds, its last hundredth of a second faded.
    let n = Math.floor(2.9 * NOTE_SR)
    while (n > NOTE_SR * 0.5 && Math.abs(noteAll[n - 1]) < 2e-5) n--
    n = Math.min(Math.floor(2.9 * NOTE_SR), n + Math.floor(NOTE_SR * 0.03))
    const note = a.createBuffer(1, n, NOTE_SR), nd = note.getChannelData(0), fade = Math.floor(NOTE_SR * 0.01)
    nd.set(noteAll.subarray(0, n))
    for (let i = 0; i < fade; i++) nd[n - 1 - i] *= i / fade
    notes.push(note)
    await breath()
    // What goes into its echo, with the waves moving it as they would from a note's start: the echo cannot be moved
    // as it plays, and without that drift in it each tone would stand still in the echo instead of shifting.
    const b = offline(1, inSr * IN_SECS + (fast ? KERNEL : 0), inSr), into = b.createGain()
    if (fast) { const thin = b.createConvolver(); thin.normalize = false; thin.buffer = thinning(b, inSr / WET_SR); into.connect(thin); thin.connect(b.destination) } else into.connect(b.destination)
    strike({ ac: b, dry: b.createGain(), echoIn: into, waveA: wave(b, WAVE_A), waveB: wave(b, WAVE_B), bake: true, body: null }, index, 0, 1)
    await breath()
    const made = (await render(b)).getChannelData(0)
    if (mine !== age) return null
    await breath()
    inputs.push(fast ? everyNth(made, inSr / WET_SR) : made)
    await breath()
  }

  // Their echoes: the inputs one after another, far enough apart that no echo runs into the next, through the echo once.
  // The fast way works at a fifth of the note's speed (twenty-five times less work there);
  // a browser that cannot make sound that slow in the background works at the note's speed and thins the result.
  const rate = fast ? WET_SR : NOTE_SR, by = rate / WET_SR
  const wetLen = Math.floor(WET_SR * WET_SECS), slot = wetLen + Math.ceil(WET_SR * IN_SECS) + 8
  const c = offline(2, indices.length * slot * by + (fast ? 0 : KERNEL), rate), line = c.createBuffer(1, indices.length * slot * by, rate), src = c.createBufferSource()
  { const d = line.getChannelData(0); for (let k = 0; k < inputs.length; k++) { d.set(inputs[k].subarray(0, Math.min(inputs[k].length, slot * by)), k * slot * by); await breath() } }
  src.buffer = line
  // Nothing low goes into the echo: many notes must not turn to mud.
  const h1 = c.createBiquadFilter(), h2 = c.createBiquadFilter(), up = c.createGain()
  h1.type = 'highpass'; h1.frequency.value = 200; h1.Q.value = 0.6; h2.type = 'highpass'; h2.frequency.value = 200; h2.Q.value = 0.9
  src.connect(h1); h1.connect(h2)
  up.gain.value = fast ? NOTE_SR / WET_SR : 1                      // a fifth as many numbers to add up: made up for
  const sides = fast ? numbers.slow : numbers.full!
  // The echo's numbers are given to the browser in pieces, each set back by where it begins: given whole, the browser
  // holds the page for as long as it takes to get them ready.
  for (let at = 0; at < sides[0].length; at += PIECE * by) {
    const len = Math.min(PIECE * by, sides[0].length - at), ir = c.createBuffer(2, len, rate), conv = c.createConvolver()
    ir.getChannelData(0).set(sides[0].subarray(at, at + len)); ir.getChannelData(1).set(sides[1].subarray(at, at + len))
    await breath(true)
    conv.normalize = false; conv.buffer = ir; conv.connect(up)
    if (at === 0) h2.connect(conv)
    else { const d = c.createDelay(at / rate + 1); d.delayTime.value = at / rate; h2.connect(d); d.connect(conv) }
    await breath()
  }
  if (fast) up.connect(c.destination)
  else { const thin = c.createConvolver(); thin.normalize = false; thin.buffer = thinning(c, by); up.connect(thin); thin.connect(c.destination) }
  src.start(0)
  const all = await render(c)
  if (mine !== age) return null
  await breath()
  const sidesOut: Float32Array[] = []
  for (let ch = 0; ch < 2; ch++) { sidesOut.push(fast ? all.getChannelData(ch) : everyNth(all.getChannelData(ch), by)); await breath() }
  const out: Prepared[] = [], took = Math.round((now() - t0) / indices.length)
  for (let k = 0; k < indices.length; k++) {
    const wet = c.createBuffer(2, wetLen, WET_SR)
    for (let ch = 0; ch < 2; ch++) {
      const d = wet.getChannelData(ch)
      d.set(sidesOut[ch].subarray(k * slot, k * slot + wetLen))
      // Brightened by as much as playing it slower will dull it.
      let before = 0
      for (let i = 0; i < d.length - 1; i++) { const x = d[i]; d[i] = x * (1 + 2 * LIFT) - LIFT * (before + d[i + 1]); before = x }
      letDown(d, Math.floor(WET_SR * ECHO_FADE))
      await breath()
    }
    out.push({ note: notes[k], wet, took })
  }
  return out
}

// ---------------- the voice opened ----------------
function openVoid(ac: BaseAudioContext, dest: AudioNode): OpenVoice {
  holdVoidVoice()
  const limit = ac.createDynamicsCompressor()
  limit.threshold.value = -12; limit.knee.value = 6; limit.ratio.value = 14; limit.attack.value = 0.002; limit.release.value = 0.18
  const master = ac.createGain(); master.gain.value = 0.8
  limit.connect(master); master.connect(dest)
  // The two waves start here, so where each one stands at any moment can be worked out.
  const waveFrom = ac.currentTime
  const waveA = ac.createOscillator(), waveB = ac.createOscillator()
  waveA.frequency.value = WAVE_A; waveB.frequency.value = WAVE_B; waveA.start(waveFrom); waveB.start(waveFrom)
  // What every echo passes on its way out: the first wave opens and closes its brightness, the second drifts it from side to side.
  const top = ac.createBiquadFilter(), open = ac.createGain(), level = ac.createGain(), drift = ac.createGain()
  top.type = 'lowpass'; top.frequency.value = ECHO.f; top.Q.value = 0.5
  open.gain.value = ECHO.open; waveA.connect(open); open.connect(slow(top.detune))
  level.gain.value = ECHO.level; level.connect(limit)
  const shared: AudioNode[] = [limit, master, top, open, level, drift]
  if (ac.createStereoPanner) {
    const pan = ac.createStereoPanner(); drift.gain.value = ECHO.pan
    waveB.connect(drift); drift.connect(slow(pan.pan)); top.connect(pan); pan.connect(level); shared.push(pan)
  } else top.connect(level)
  const live: Bus = { ac, dry: limit, echoIn: null, waveA, waveB, bake: false, body: null }

  interface Note { rung: number; cut: (t: number) => void }
  interface Wet { from: number; until: number; fading: boolean; fade: (t: number) => void; end: (t: number) => void }
  let ringing: Note[] = [], wets: Wet[] = [], closed = false
  const sounding = new Set<AudioScheduledSourceNode>()
  const gone = (...xs: AudioNode[]): void => { for (const x of xs) { try { x.disconnect() } catch { /* gone */ } } }
  const ring = (n: Note, when: number): void => {
    ringing = ringing.filter((x) => x.rung > when); ringing.push(n)
    while (ringing.length > MOST) ringing.shift()!.cut(when)
  }
  /** A note's drift, sway and breathing written out ahead: nothing until a tenth of a second after the pluck, then
   *  deeper with every second. The waves are not wired to each note; where each stands is known. */
  const write = (param: AudioParam, rest: number, turns: number, depth: number, when: number): void => {
    const c = new Float32Array(CURVE), t0 = when + 0.1
    for (let i = 0; i < CURVE; i++) { const dt = i * CURVE_SECS / (CURVE - 1); c[i] = rest + depth * (1 - Math.exp(-dt / 0.9)) * Math.sin(2 * Math.PI * turns * (t0 + dt - waveFrom)) }
    slow(param); param.setValueAtTime(rest, Math.max(0, when)); param.setValueCurveAtTime(c, t0, CURVE_SECS)
  }

  /** `by`: how much faster the recording runs, when it is a neighbour's. */
  const playPrepared = (P: Prepared, index: number, when: number, vel: number, by = 1): void => {
    const pos = place(index), ringS = (1.8 - 0.9 * pos) * RING
    const out = ac.createGain(); out.gain.value = vel
    // The note: one recording, its pitch drifting by its speed (so many cents, as a share of the speed).
    const note = ac.createBufferSource(); note.buffer = P.note
    write(note.playbackRate, by, WAVE_B, CENTS * 0.00057779 * by, when)
    note.connect(out)
    // The shimmer beside it: a soft octave that comes in after the pluck, drifts with the note and breathes with the first wave.
    const sh = ac.createOscillator(), env = ac.createGain(), air = ac.createGain(), peak = SHIMMER * TRIM
    sh.frequency.value = hz(index) * 2.001
    let over = when + 0.55 + ringS * 1.3 * 0.667
    env.gain.setValueAtTime(0, when); env.gain.linearRampToValueAtTime(peak, when + 0.55)
    env.gain.exponentialRampToValueAtTime(peak * 0.01, over); over += 0.07; env.gain.linearRampToValueAtTime(0, over)
    write(sh.detune, 0, WAVE_B, CENTS, when); write(air.gain, 1, WAVE_A, BRIGHT, when)
    sh.connect(env); env.connect(air); air.connect(out)
    const all: AudioNode[] = [out, note, sh, env, air]
    if (ac.createStereoPanner) {
      const pan = ac.createStereoPanner(), rest = (pos - 0.5) * 0.5
      pan.pan.value = rest; write(pan.pan, rest, WAVE_B, SWAY, when)
      out.connect(pan); pan.connect(limit); all.push(pan)
    } else out.connect(limit)
    // Its echo: one recording, two sides.
    const tail = ac.createBufferSource(), wet = ac.createGain()
    tail.buffer = P.wet; tail.playbackRate.value = by; wet.gain.value = vel; tail.connect(wet); wet.connect(top)
    note.start(when); sh.start(when); sh.stop(over + 0.05); tail.start(when)
    sounding.add(note); sounding.add(sh); sounding.add(tail)
    let left = 2
    const done = (s: AudioScheduledSourceNode) => (): void => { sounding.delete(s); if (--left === 0) gone(...all) }
    note.onended = done(note); sh.onended = done(sh)
    tail.onended = (): void => { sounding.delete(tail); gone(tail, wet) }
    // Only so many echoes are held at once: past that the oldest (far down in its fall by then) fades away.
    const mine: Wet = { from: when, until: when + P.wet.duration / by, fading: false, fade: (t) => { mine.fading = true; mine.until = t + 2; wet.gain.setTargetAtTime(0, t, 0.35); try { tail.stop(t + 2) } catch { /* over */ } }, end: (t) => { mine.fading = true; mine.until = t; wet.gain.cancelScheduledValues(t); wet.gain.setTargetAtTime(0, t, 0.08); try { tail.stop(t + 0.5) } catch { /* over */ } } }
    wets = wets.filter((x) => x.until > when); wets.push(mine)
    while (wets.length > WETS_EVER) wets.shift()!.end(when)
    const on = wets.filter((x) => !x.fading)
    for (let k = 0; k < on.length - WETS; k++) on[k].fade(k < on.length - WETS_MOST ? when : Math.max(when, on[k].from + WET_YOUNG))
    ring({ rung: when + 0.24 + ringS * 0.84, cut: (t) => { out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(0, t, 0.03); for (const s of [note, sh]) { try { s.stop(t + 0.25) } catch { /* over */ } } } }, when)
  }
  const playLive = (index: number, at: number, vel: number): void => {
    const when = Math.max(at, ac.currentTime + AHEAD)
    const s = strike(live, index, when, vel), ringS = (1.8 - 0.9 * place(index)) * RING
    for (const x of s.sources) sounding.add(x)
    if (s.last) s.last.onended = (): void => { for (const x of s.sources) sounding.delete(x); gone(...s.all); for (const [w, g] of s.fed) { try { w.disconnect(g) } catch { /* gone */ } } }
    ring({ rung: when + 0.24 + ringS * 0.84, cut: (t) => { s.out.gain.cancelScheduledValues(t); s.out.gain.setTargetAtTime(0, t, 0.03); for (const o of s.sources) { try { o.stop(t + 0.25) } catch { /* over */ } } } }, when)
  }

  return {
    pluck(index, when, vel) {
      if (closed || index < 0 || index >= TINES) return
      const own = prepared[index]
      if (own) { playPrepared(own, index, when, vel); return }
      hurry(index)
      const by = nearestReady(index, (i) => prepared[i] !== undefined)
      if (by !== null) playPrepared(prepared[by]!, index, when, vel, hz(index) / hz(by))
      else playLive(index, when, vel)
    },
    close() {
      if (closed) return
      closed = true
      const t = ac.currentTime
      master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(0, t + CLOSE)
      for (const s of sounding) { try { s.stop(t + CLOSE) } catch { /* over */ } }
      for (const w of [waveA, waveB]) { try { w.stop(t + CLOSE) } catch { /* over */ } }
      setTimeout(() => { sounding.clear(); ringing = []; wets = []; gone(waveA, waveB, ...shared); if (live.body) gone(live.body) }, CLOSE * 1000 + 60)
    },
  }
}

/** The third voice. */
export const VOID_VOICE: TineVoice = { open: openVoid, tail: 4 }
