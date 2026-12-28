/**
 * shipVoice.ts - a ship's sound, made on the spot in Web Audio: no file, nothing to license (owner, 2026-12-21:
 * "sound design will be crucial to making the ships feel awesome ... every ship feels unique in every way").
 * The principles are in ships/SOUND.md; the short of it: layers that each answer what the ship is doing, so the
 * pilot hears speed, effort and state without looking, and one sound nobody else has that says which ship this is.
 *
 * A voice is a small fixed graph on whatever context it is given (the app's one context, lib/audioContext, or an
 * offline one, which is how its loudness and spectrum are measured). Its layers, all running while someone is in
 * the seat, each following the flight continuously:
 *   - the CORE, the ship's signature: a low fifth that swirls from ear to ear, and a glassy ring above it, both
 *     turning faster and rising as the ship does;
 *   - the ENGINE: two saws a hair apart and their fundamental, through a lowpass that opens with speed and, at
 *     once, with any speed asked for but not yet reached, so a small push is heard before the ship has moved;
 *   - the RAILS: air over the hull and a thin metal note that climbs, there only at speed;
 *   - the AFTERBURNER's roar while it is held, between an ignition and a release that are sounds of their own;
 *   - the ROOM: the quiet of the cockpit, always there;
 *   - STRAIN in a turn, on the side turned to, and the side and belly THRUSTERS for a slide or a rise.
 * Getting in and out are short sounds built from the core's own two notes.
 *
 * Everything a ship sounds like is in its ShipVoiceDef, so another ship is another definition, not another graph.
 * About fifty nodes while seated, a few more for a second around an ignition or a refuel; none once it has stopped.
 */

import type { CoreSound } from './coreIn'
import { lockSamples, motionOf, motionSamples, type Mechanism, type Motion } from './ratchet'

/** What makes one ship's voice its own. */
export interface ShipVoiceDef {
  /** The core's low note, Hz, at rest. */
  coreHz: number
  /** The core's second note over its first (1.5 is a fifth). */
  coreInterval: number
  /** The ring over the core: two bands, as multiples of the core's note. */
  ring: readonly [number, number]
  /** How fast the core swirls, turns a second: at rest, and added at top speed. */
  swirl: readonly [number, number]
  /** The engine's note, Hz, at rest, and how many times higher at top speed. */
  engineHz: number
  engineRise: number
  /** The rails' metal note, Hz, at rest, and how many times higher at top speed. */
  railHz: number
  railRise: number
  /** How loud the whole voice is, 0 to 1. */
  level: number
  /**
   * The ship's own character, past its notes (owner, 2026-12-22: "unique engine noise" for every ship, with the feel of
   * the first kept: how fast it answers, the weight in the low end, the sense of space). Everything left out is the
   * first ship's, to the number: its voice is this graph with no flavour at all.
   */
  flavor?: ShipVoiceFlavor
}

export interface ShipVoiceFlavor {
  /** The engine's two reeds: their wave, how far apart they are tuned (1.007 is the first ship's hair), and how loud. */
  engineWave?: OscillatorType
  engineSpread?: number
  engineLevel?: number
  /** How open the engine's tone is at rest, Hz (320 is the first ship's). */
  engineOpen?: number
  /** An unevenness at idle that the throttle smooths out: how fast it wavers, Hz, and how far, 0 to 1. */
  wobble?: { hz: number; depth: number }
  /** The rails' note: how narrow its band is (30 is a thin metal note, under 10 a breath with a pitch: a whistle), how loud, and a second band over it as a multiple. */
  railQ?: number
  railLevel?: number
  whistle?: number
  /** The air over the hull: how loud, and how much of it spills when the speed is coming down (a sail let go). */
  airLevel?: number
  luff?: number
  /** The side thrusters: their band, Hz, and a flap in them (a cloth's), Hz and 0 to 1. */
  sideHz?: number
  sideFlutter?: { hz: number; depth: number }
  /** The afterburner held: its band at rest and what full burn adds, Hz, how fast it flutters, how loud. */
  burnTone?: readonly [number, number]
  burnFlutterHz?: number
  burnLevel?: number
  /**
   * A ship that can run out (the Sailfin, on its Glowcore): how the engine falters, Hz, as two beats that never line
   * up. Low, it dips and sags a little; empty, it sputters, the whistle gone thin. Left out, the ship never starves.
   */
  starve?: { hz: number }
  /**
   * A heavy engine's grit (the Brawler; owner, 2026-12-28: "mean, grumbly"): how hard the reeds are driven into a soft
   * clip after their tone, 0 to 1. Left out, no clip.
   */
  growl?: number
  /**
   * A lope: the engine chopped in uneven pulses, turns a second at idle and with the throttle fully asked, and how deep
   * the chop is, 0 to 1. The throttle closes the gaps. Left out, the engine runs smooth.
   */
  lope?: { idle: number; full: number; depth: number }
  /** A sub under everything: a sine and its octave under a low-pass, Hz and how loud. Left out, none. */
  sub?: { hz: number; level: number }
  /** How the afterburner catches and lets go: the first ship's low boom and falling sigh, or a canvas snapping full and a soft fall. */
  ignite?: 'boom' | 'snap'
  /**
   * A ship you put a core into by hand (the Sailfin; owner, 2026-12-22: "something locking into place with a hiss of steam
   * and a mechanical ratchet"): which mechanism draws it in; how loud the metal, the steam and the core waking under
   * them are; how slowly the steam thins, seconds; and the side it leaves on, -1 to 1.
   * Left out, refuel() is silent.
   */
  refuel?: { by: Mechanism; metal: number; steam: number; thin: number; hum: number; side: number }
}

/** What the voice follows, every value already held to its range. */
export interface VoiceInput {
  /** The speed now and the speed asked for, as shares of the top speed, 0 to 1. */
  speed: number
  asked: number
  /** The afterburner, 0 to 1. */
  burn: number
  /** The turn: -1 (hard right) to 1 (hard left), and how hard the ship is being flung about, 0 to 1. */
  turn: number
  strain: number
  /** The slide right (above zero) or left, and up (above zero) or down, -1 to 1. */
  strafe: number
  lift: number
  /** What it runs on running out: 0 or left out for plenty, 0.5 low, 1 empty. Heard only by a voice with a `starve`. */
  starve?: number
}

export interface ShipVoice {
  /** Follow the flight, from `when` on the context's clock (now when left out). */
  input(v: VoiceInput, when?: number): void
  /** Someone gets in: the voice comes up. */
  enter(when?: number): void
  /** They get out: the voice goes down. Gives the seconds until it is silent; stop() after that. */
  exit(when?: number): number
  /**
   * A core is going in: its ratchet, at once. Told it is `seated`, the lock follows as soon as the teeth are done, then
   * steam, and the core waking into the engine's note, about 1.2 seconds in all; told it `failed`, the ratchet stops. The
   * steam of one before it is cut softly. `seed` is what makes each a little different: left out, chance. Null from a ship
   * with none, or a voice that is not up.
   */
  refuel(when?: number, seed?: number): CoreSound | null
  /** Stop and let go of every node, at once. */
  stop(): void
  /** The nodes alive now. */
  nodeCount(): number
  /** Whether stop() has been called. */
  readonly stopped: boolean
}

function mulberry32(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

/** The noise made so far, by the context it was made for: a voice is built at every sit-down, and its noise was 15 to 39 ms of that each time. */
const noiseKept = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>()

/** Noise that loops with no seam: `seconds` of it, white or brown, the same every time. Made once a context and kept: a buffer may play in any number of sources. */
function noiseBuffer(ac: BaseAudioContext, seconds: number, brown: boolean, seed: number): AudioBuffer {
  let kept = noiseKept.get(ac)
  if (!kept) noiseKept.set(ac, kept = new Map())
  const key = `${seconds} ${brown} ${seed}`
  let buf = kept.get(key)
  if (!buf) kept.set(key, buf = makeNoise(ac, seconds, brown, seed))
  return buf
}

function makeNoise(ac: BaseAudioContext, seconds: number, brown: boolean, seed: number): AudioBuffer {
  const n = Math.floor(ac.sampleRate * seconds), fade = Math.floor(ac.sampleRate * 0.25)
  const rand = mulberry32(seed)
  const y = new Float32Array(n + fade)
  let last = 0
  for (let i = 0; i < y.length; i++) {
    const w = rand() * 2 - 1
    if (brown) { last = (last + 0.02 * w) / 1.02; y[i] = last * 3.5 } else y[i] = w
  }
  const buf = ac.createBuffer(1, n, ac.sampleRate)
  const out = buf.getChannelData(0)
  for (let i = 0; i < n; i++) out[i] = y[i + fade]
  // The end fades into what came before the start, so the last sample leads into the first.
  for (let j = 0; j < fade; j++) { const t = j / fade; out[n - fade + j] = out[n - fade + j] * (1 - t) + y[j] * t }
  return buf
}

/** A soft clip, for the afterburner's grit. */
function gritCurve(): Float32Array<ArrayBuffer> {
  const c = new Float32Array(new ArrayBuffer(1024 * 4))
  for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(x * 2.6) }
  return c
}

/** The longest after its ratchet began that a core's lock still sounds, seconds: a store that takes longer (a database reopening may take five) is silent. */
export const LOCK_LATE = 2

/** The core's third voice over its low note: two octaves and a hair, so it beats, and a small speaker can sound it. */
const CORE_TOP = 4.01

const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo)

/** Build a ship's voice on `ac`, sounding into `dest`. Silent until enter(). */
export function buildShipVoice(ac: BaseAudioContext, def: ShipVoiceDef, dest: AudioNode): ShipVoice {
  const fl = def.flavor ?? {}
  const spread = fl.engineSpread ?? 1.007, engLevel = fl.engineLevel ?? 1, railLevel = fl.railLevel ?? 1, airLevel = fl.airLevel ?? 1, luff = fl.luff ?? 0
  const burnBand = fl.burnTone ?? [500, 1500], burnLevel = fl.burnLevel ?? 0.16
  const nodes = new Set<AudioNode>()
  const sources: AudioScheduledSourceNode[] = []
  let lopeLate: OscillatorNode | null = null
  const keep = <T extends AudioNode>(n: T): T => { nodes.add(n); return n }
  const gain = (v: number): GainNode => { const g = keep(ac.createGain()); g.gain.value = v; return g }
  const osc = (type: OscillatorType, hz: number): OscillatorNode => { const o = keep(ac.createOscillator()); o.type = type; o.frequency.value = hz; sources.push(o); return o }
  const filter = (type: BiquadFilterType, hz: number, q: number): BiquadFilterNode => { const f = keep(ac.createBiquadFilter()); f.type = type; f.frequency.value = hz; f.Q.value = q; return f }
  const pan = (): StereoPannerNode => keep(ac.createStereoPanner())
  const loop = (buf: AudioBuffer): AudioBufferSourceNode => { const s = keep(ac.createBufferSource()); s.buffer = buf; s.loop = true; sources.push(s); return s }

  // Out: the layers' bus, the seat's fade, a compressor as the safety on the sum, the ship's level.
  const bus = gain(1)
  const seat = gain(0)
  const comp = keep(ac.createDynamicsCompressor())
  comp.threshold.value = -9; comp.knee.value = 4; comp.ratio.value = 12; comp.attack.value = 0.003; comp.release.value = 0.15
  const out = gain(def.level)
  bus.connect(seat); seat.connect(comp); comp.connect(out); out.connect(dest)

  const white = loop(noiseBuffer(ac, 2.3, false, 0x51ce))
  const brown = loop(noiseBuffer(ac, 3.1, true, 0xc0de))

  // CORE: the fifth, swirled from ear to ear by one slow oscillator, and the glassy ring over it.
  const c1 = osc('sine', def.coreHz), c2 = osc('sine', def.coreHz * def.coreInterval), c3 = osc('triangle', def.coreHz * CORE_TOP)
  const coreSum = gain(1), c2g = gain(0.6), c3g = gain(0.9)
  const coreAmp = gain(0.7), corePan = pan(), coreTone = filter('lowpass', 600, 0.5), coreOut = gain(0.03)
  const swirl = osc('sine', def.swirl[0]), swirlAmp = gain(0.3), swirlPan = gain(0.55)
  c1.connect(coreSum); c2.connect(c2g); c2g.connect(coreSum); c3.connect(c3g); c3g.connect(coreSum)
  coreSum.connect(coreAmp); coreAmp.connect(coreTone); coreTone.connect(corePan); corePan.connect(coreOut); coreOut.connect(bus)
  swirl.connect(swirlAmp); swirlAmp.connect(coreAmp.gain); swirl.connect(swirlPan); swirlPan.connect(corePan.pan)
  const ringA = filter('bandpass', def.coreHz * def.ring[0], 28), ringB = filter('bandpass', def.coreHz * def.ring[1], 28)
  const ringOut = gain(3), ringAmp = gain(0.6)
  white.connect(ringA); white.connect(ringB); ringA.connect(ringAmp); ringB.connect(ringAmp); ringAmp.connect(ringOut); ringOut.connect(corePan)
  swirlAmp.connect(ringAmp.gain)

  // ENGINE: two saws and their fundamental, through the lowpass the throttle opens.
  const e1 = osc(fl.engineWave ?? 'sawtooth', def.engineHz), e2 = osc(fl.engineWave ?? 'sawtooth', def.engineHz * spread), e3 = osc('sine', def.engineHz)
  const engTone = filter('lowpass', fl.engineOpen ?? 320, 1.6), engOut = gain(0.02), engLow = gain(0.008)
  e1.connect(engTone); e2.connect(engTone); engOut.connect(bus); e3.connect(engLow); engLow.connect(bus)
  // Grit (flavor.growl): the reeds' tone through a soft clip; without one, straight on, as ever.
  if (fl.growl) {
    const clip = keep(ac.createWaveShaper()), k = 1 + 24 * clamp(fl.growl, 0, 1), n = 1024, curve = new Float32Array(n)
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(k * x) / Math.tanh(k) }
    clip.curve = curve
    engTone.connect(clip); clip.connect(engOut)
  } else engTone.connect(engOut)
  // A lope (flavor.lope): a lopsided pulse riding the engine's level, uneven so it limps at idle.
  const lope = fl.lope ? osc('square', fl.lope.idle) : null, lopeAmp = fl.lope ? gain(0) : null
  if (lope && lopeAmp) { const late = osc('square', (fl.lope?.idle ?? 1) * 0.5), lateAmp = gain(0.45); lope.connect(lopeAmp); late.connect(lateAmp); lateAmp.connect(lopeAmp); lopeAmp.connect(engOut.gain); lopeLate = late }
  // A sub (flavor.sub): a sine and its octave, low-passed, the weight you feel.
  const subOut = fl.sub ? gain(0) : null
  if (fl.sub && subOut) { const a = osc('sine', fl.sub.hz), b = osc('sine', fl.sub.hz * 1.99), bg = gain(0.35), low = filter('lowpass', 90, 0.7); a.connect(low); b.connect(bg); bg.connect(low); low.connect(subOut); subOut.connect(bus) }
  // An engine that is not quite even at idle: one slow waver on a reed's pitch and on the engine's level.
  const wobblePitch = fl.wobble ? gain(0) : null, wobbleAmp = fl.wobble ? gain(0) : null
  if (fl.wobble && wobblePitch && wobbleAmp) { const w = osc('sine', fl.wobble.hz); w.connect(wobblePitch); wobblePitch.connect(e1.detune); w.connect(wobbleAmp); wobbleAmp.connect(engOut.gain) }

  // STARVING: two square beats that never line up, pulling the engine's level down in dips.
  const starveAmp = fl.starve ? gain(0) : null
  if (fl.starve && starveAmp) { const a = osc('square', fl.starve.hz), b = osc('square', fl.starve.hz * 1.37), half = gain(0.5); a.connect(half); b.connect(half); half.connect(starveAmp); starveAmp.connect(engOut.gain) }

  // RAILS: air over the hull, and the rails' thin metal note.
  const air = filter('bandpass', 400, 0.8), airOut = gain(0)
  const rail = filter('bandpass', def.railHz, fl.railQ ?? 30), railOut = gain(0)
  white.connect(air); air.connect(airOut); airOut.connect(bus); white.connect(rail); rail.connect(railOut); railOut.connect(bus)
  const whistle = fl.whistle ? filter('bandpass', def.railHz * fl.whistle, fl.railQ ?? 30) : null
  if (whistle) { const half = gain(0.5); white.connect(whistle); whistle.connect(half); half.connect(railOut) }

  // AFTERBURNER, held: noise driven into a soft clip, fluttering.
  const burnTone = filter('lowpass', 500, 0.9), burnDrive = gain(2.2), burnGrit = keep(ac.createWaveShaper()), burnOut = gain(0)
  burnGrit.curve = gritCurve()
  const flutter = osc('sine', fl.burnFlutterHz ?? 23), flutterAmp = gain(0)
  white.connect(burnTone); burnTone.connect(burnDrive); burnDrive.connect(burnGrit); burnGrit.connect(burnOut); burnOut.connect(bus)
  flutter.connect(flutterAmp); flutterAmp.connect(burnOut.gain)

  // ROOM: the cockpit's own quiet.
  const roomTone = filter('lowpass', 240, 0.5), roomOut = gain(0.025), vent = filter('bandpass', 1100, 0.6), ventOut = gain(0.03)
  brown.connect(roomTone); roomTone.connect(roomOut); roomOut.connect(bus); white.connect(vent); vent.connect(ventOut); ventOut.connect(bus)

  // STRAIN and THRUSTERS.
  const strainTone = filter('bandpass', 180, 9), strainOut = gain(0), strainPan = pan()
  white.connect(strainTone); strainTone.connect(strainOut); strainOut.connect(strainPan); strainPan.connect(bus)
  const sideTone = filter('bandpass', fl.sideHz ?? 1500, 1.4), sideOut = gain(0), sidePan = pan()
  const bellyTone = filter('bandpass', 760, 1.4), bellyOut = gain(0)
  if (fl.sideFlutter) {
    // A flap in the side thrusters: the level between them and the bus beats.
    const flap = gain(1 - fl.sideFlutter.depth / 2), beat = osc('triangle', fl.sideFlutter.hz), depth = gain(fl.sideFlutter.depth / 2)
    white.connect(sideTone); sideTone.connect(sideOut); sideOut.connect(flap); flap.connect(sidePan); sidePan.connect(bus)
    beat.connect(depth); depth.connect(flap.gain)
  } else { white.connect(sideTone); sideTone.connect(sideOut); sideOut.connect(sidePan); sidePan.connect(bus) }
  white.connect(bellyTone); bellyTone.connect(bellyOut); bellyOut.connect(bus)

  let started = false, stopped = false, burning = false, live = 0
  const start = (t: number): void => { if (started) return; started = true; for (const s of sources) s.start(t) }
  const set = (p: AudioParam, v: number, t: number, tc: number): void => { p.setTargetAtTime(v, t, tc) }

  /**
   * A sound of a moment, sounded past the seat's fade so getting in and out are heard: its nodes are let go when its
   * source ends, or at stop() if it is still sounding then (a context put to sleep never ends a source, and nothing of
   * a voice may outlive it).
   */
  const shots = new Set<() => void>()
  const shot = (make: (add: <T extends AudioNode>(n: T) => T) => AudioScheduledSourceNode): void => {
    const mine: AudioNode[] = []
    const add = <T extends AudioNode>(n: T): T => { mine.push(n); live++; return n }
    const last = make(add)
    let gone = false
    const release = (): void => {
      if (gone) return
      gone = true
      shots.delete(cut)
      for (const n of mine) { try { n.disconnect() } catch { /* gone */ } }
      live -= mine.length
    }
    const cut = (): void => {
      last.onended = null
      for (const n of mine) { try { (n as Partial<AudioScheduledSourceNode>).stop?.() } catch { /* never started, or ended */ } }
      release()
    }
    shots.add(cut)
    last.onended = release
  }
  /** A sine that slides from one note to another and dies away. */
  const sweep = (t: number, from: number, to: number, len: number, peak: number, type: OscillatorType = 'sine'): void => shot((add) => {
    const o = add(ac.createOscillator()), g = add(ac.createGain())
    o.type = type
    o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.02, len / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    o.connect(g); g.connect(comp); o.start(t); o.stop(t + len + 0.03)
    return o
  })
  /** A breath of noise through a band that slides. */
  const breath = (t: number, from: number, to: number, len: number, peak: number, q = 1.2, attack = 0.015): void => shot((add) => {
    const s = add(ac.createBufferSource()), f = add(ac.createBiquadFilter()), g = add(ac.createGain())
    s.buffer = white.buffer; s.loop = true
    f.type = 'bandpass'; f.Q.value = q
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    s.connect(f); f.connect(g); g.connect(comp); s.start(t, (t * 0.37) % 2); s.stop(t + len + 0.03)
    return s
  })
  /** One of the core's notes, struck like glass. */
  const chime = (t: number, hz: number, peak: number): void => { sweep(t, hz, hz * 0.999, 0.7, peak); sweep(t, hz * 2.01, hz * 2.0, 0.35, peak * 0.3) }

  const low = def.coreHz * def.ring[0], high = low * def.coreInterval
  const glide = [c1, c2, c3, e1, e2, e3]

  // A REFUEL (flavor.refuel): the engine's note now, which the waking core rises into and follows, and the last one's
  // steam and hum, let go when another starts.
  let engNow = def.engineHz
  let waking: { notes: Array<[OscillatorNode, number]>; hush: GainNode; end: number } | null = null
  type Add = <T extends AudioNode>(n: T) => T
  /** The metal, a little off centre, on the other side from the steam. All of a refuel goes past the compressor, or the lock would push the engine and its own steam down. */
  const metalSound = (add: Add, t: number, y: Float32Array<ArrayBuffer>, r: NonNullable<ShipVoiceFlavor['refuel']>): { source: AudioBufferSourceNode; level: GainNode } => {
    const buf = ac.createBuffer(1, y.length, ac.sampleRate)
    buf.getChannelData(0).set(y)
    const source = add(ac.createBufferSource()), level = add(ac.createGain()), side = add(ac.createStereoPanner())
    source.buffer = buf; level.gain.value = r.metal; side.pan.value = -0.3 * r.side
    source.connect(level); level.connect(side); side.connect(out); source.start(t)
    return { source, level }
  }
  const refuelSound = (t: number, seed: number, r: NonNullable<ShipVoiceFlavor['refuel']>): CoreSound => {
    const rand = mulberry32(seed), motion = motionOf(r.by, rand)
    if (waking) waking.hush.gain.setTargetAtTime(0, t, 0.035)
    let teeth: GainNode | null = null, told = false
    shot((add) => { const m = metalSound(add, t, motionSamples(ac.sampleRate, motion, rand), r); teeth = m.level; return m.source })
    return {
      // Never before the teeth are done, and at once if they already are; too long after them it would be a clunk from nowhere.
      seated: () => { if (told || stopped) return; told = true; if (ac.currentTime - t <= LOCK_LATE) lockSound(Math.max(t + motion.lock, ac.currentTime), motion, rand, r) },
      failed: () => { if (told || stopped) return; told = true; teeth?.gain.setTargetAtTime(0, Math.max(t, ac.currentTime), 0.012) },
    }
  }
  const lockSound = (lock: number, motion: Motion, rand: () => number, r: NonNullable<ShipVoiceFlavor['refuel']>): void => shot((add) => {
    const end = lock + 0.98
    const level = (v: number): GainNode => { const g = add(ac.createGain()); g.gain.value = v; return g }
    metalSound(add, lock, lockSamples(ac.sampleRate, motion, rand), r)

    const hush = level(1)
    hush.connect(out)
    // The steam: it bursts from the lock with some body, then thins out as its low end goes.
    const steam = add(ac.createBufferSource()), low = add(ac.createBiquadFilter()), top = add(ac.createBiquadFilter()), steamOut = level(0), steamPan = add(ac.createStereoPanner())
    steam.buffer = white.buffer; steam.loop = true
    low.type = 'highpass'; low.Q.value = 0.5
    low.frequency.setValueAtTime(520, lock); low.frequency.exponentialRampToValueAtTime(2600, lock + 0.3 + 0.1 * rand())
    top.type = 'lowpass'; top.Q.value = 0.6
    top.frequency.setValueAtTime(5200, lock); top.frequency.exponentialRampToValueAtTime(8800, lock + 0.7)
    const puff = r.steam * (0.88 + 0.24 * rand())
    steamOut.gain.setValueAtTime(0, lock + 0.006); steamOut.gain.linearRampToValueAtTime(puff, lock + 0.04)
    steamOut.gain.setTargetAtTime(puff * 0.7, lock + 0.05, 0.05)
    steamOut.gain.setTargetAtTime(0, lock + 0.17, r.thin * (0.9 + 0.2 * rand()))
    steamPan.pan.setValueAtTime(r.side * 0.6, lock); steamPan.pan.linearRampToValueAtTime(r.side, lock + 0.5)
    steam.connect(low); low.connect(top); top.connect(steamOut); steamOut.connect(steamPan); steamPan.connect(hush)
    steam.start(lock, 2 * rand()); steam.stop(end)

    // The core waking: the engine's own note and its two octaves, from well under it up to it, and there it is let go.
    const humOut = level(0), notes: Array<[OscillatorNode, number]> = []
    for (const [octave, share] of [[1, 1], [2, 0.6], [4, 0.22]]) {
      const o = add(ac.createOscillator()), g = level(share)
      o.type = 'sine'; o.frequency.value = engNow * octave
      o.detune.setValueAtTime(-1500, lock); o.detune.setTargetAtTime(0, lock + 0.02, 0.2)
      o.connect(g); g.connect(humOut); o.start(lock); o.stop(end)
      notes.push([o, octave])
    }
    humOut.gain.setValueAtTime(0, lock + 0.03); humOut.gain.linearRampToValueAtTime(r.hum, lock + 0.42)
    humOut.gain.setTargetAtTime(0, lock + 0.5, 0.085)
    // However slowly it thins, nothing is left to be cut off at the end.
    steamOut.gain.setTargetAtTime(0, end - 0.04, 0.008)
    humOut.connect(hush)
    waking = { notes, hush, end }
    return notes[0][0]
  })

  return {
    get stopped() { return stopped },
    input(v, when) {
      if (stopped) return
      const t = Math.max(when ?? ac.currentTime, ac.currentTime)
      const s = clamp(v.speed, 0, 1), a = clamp(v.asked, 0, 1), b = clamp(v.burn, 0, 1)
      const strain = clamp(v.strain, 0, 1), turn = clamp(v.turn, -1, 1), strafe = clamp(v.strafe, -1, 1), lift = clamp(v.lift, -1, 1)
      // What the engine is being asked for leads what the ship is doing: a push is heard at once.
      const drive = 0.6 * s + 0.4 * a
      const push = Math.max(0, a - s)
      const coreHz = def.coreHz * (1 + 0.42 * drive + 0.2 * b) * (1 + 0.025 * lift)
      set(c1.frequency, coreHz, t, 0.09); set(c2.frequency, coreHz * def.coreInterval, t, 0.09); set(c3.frequency, coreHz * CORE_TOP, t, 0.09)
      set(swirl.frequency, def.swirl[0] + def.swirl[1] * drive + 5 * b, t, 0.2)
      set(coreTone.frequency, 600 + 1900 * drive + 800 * b, t, 0.1)
      set(coreOut.gain, 0.03 + 0.05 * drive + 0.03 * b, t, 0.1)
      set(ringA.frequency, coreHz * def.ring[0], t, 0.09); set(ringB.frequency, coreHz * def.ring[1], t, 0.09)
      set(ringOut.gain, 3 + 7 * drive, t, 0.12)

      const engHz = def.engineHz * (1 + (def.engineRise - 1) * drive + 0.5 * b)
      set(e1.frequency, engHz, t, 0.07); set(e2.frequency, engHz * spread, t, 0.07); set(e3.frequency, engHz, t, 0.07)
      set(e2.detune, 34 * strain, t, 0.08)
      engNow = engHz
      if (waking && t >= waking.end) waking = null
      if (waking) for (const [o, octave] of waking.notes) set(o.frequency, engHz * octave, t, 0.07)
      set(engTone.frequency, (fl.engineOpen ?? 320) + 1500 * Math.pow(drive, 1.3) + 1500 * push + 1900 * b, t, 0.03)
      const hungry = fl.starve ? clamp(v.starve ?? 0, 0, 1) : 0
      const engGain = (0.02 + 0.1 * drive + 0.2 * push + 0.05 * b) * engLevel
      // Starving, the level sits lower so the dips never push it under nothing, and the reeds sag.
      set(engOut.gain, engGain * (1 - 0.45 * hungry), t, 0.03)
      if (starveAmp) { set(starveAmp.gain, engGain * (hungry >= 1 ? 0.5 : 0.22 * hungry * 2) , t, 0.05); set(e2.detune, 34 * strain - 70 * hungry, t, 0.08) }
      if (fl.wobble && wobblePitch && wobbleAmp) { const idle = Math.max(0, 1 - 2.2 * drive) * (1 - b); set(wobblePitch.gain, 26 * fl.wobble.depth * idle, t, 0.1); set(wobbleAmp.gain, 0.012 * fl.wobble.depth * idle * engLevel, t, 0.1) }
      set(engLow.gain, 0.008 + 0.03 * drive, t, 0.06)
      if (fl.lope && lope && lopeAmp) {
        const hz = fl.lope.idle + (fl.lope.full - fl.lope.idle) * a
        set(lope.frequency, hz, t, 0.1); if (lopeLate) set(lopeLate.frequency, hz * 0.5, t, 0.1)
        // The chop is deepest at idle and closes as the throttle opens.
        set(lopeAmp.gain, engGain * fl.lope.depth * (1 - 0.6 * a) * 0.5, t, 0.05)
      }
      if (fl.sub && subOut) set(subOut.gain, fl.sub.level * (0.6 + 0.4 * drive + 0.3 * b), t, 0.1)

      set(air.frequency, 400 + 2600 * s, t, 0.12); set(airOut.gain, (0.24 * Math.pow(s, 1.3) + luff * Math.max(0, s - a)) * airLevel, t, 0.12)
      set(rail.frequency, def.railHz * (1 + (def.railRise - 1) * s), t, 0.1); set(railOut.gain, 2.4 * Math.pow(s, 0.9) * railLevel * (fl.starve && (v.starve ?? 0) >= 1 ? 0.3 : 1), t, 0.12)

      if (whistle && fl.whistle) set(whistle.frequency, def.railHz * fl.whistle * (1 + (def.railRise - 1) * s), t, 0.1)
      set(burnTone.frequency, burnBand[0] + burnBand[1] * b, t, 0.08); set(burnOut.gain, burnLevel * b, t, 0.06); set(flutterAmp.gain, 0.035 * b, t, 0.06)
      set(roomOut.gain, 0.025 - 0.008 * b, t, 0.2)

      set(strainTone.frequency, 170 + 430 * strain, t, 0.06); set(strainOut.gain, 1.1 * strain, t, 0.05); set(strainPan.pan, -0.8 * turn, t, 0.05)
      // A thruster fires on the side the ship is pushed from.
      set(sideOut.gain, 0.2 * Math.abs(strafe), t, 0.02); set(sidePan.pan, strafe > 0 ? -0.7 : 0.7, t, 0.02)
      set(bellyOut.gain, 0.2 * Math.abs(lift), t, 0.02); set(bellyTone.frequency, lift >= 0 ? 760 : 560, t, 0.02)

      // The afterburner lights and lets go as sounds of their own, once each.
      if (!burning && b > 0.12) {
        burning = true
        if (fl.ignite === 'snap') {
          // Canvas snapping full: a crack with no pitch, the thud of the cloth taking the load, then the air filling it.
          breath(t, 5200, 1700, 0.07, 0.5, 0.5, 0.0015)
          sweep(t + 0.004, 210, 84, 0.13, 0.3)
          breath(t + 0.05, 700, 2900, 0.42, 0.2, 1.1, 0.06)
          sweep(t + 0.05, high, high * 1.5, 0.4, 0.04, 'triangle')
        } else {
          sweep(t, 150, 38, 0.42, 0.32)
          breath(t, 320, 3400, 0.3, 0.3, 0.9, 0.008)
          sweep(t + 0.02, low, high * 2, 0.5, 0.05, 'triangle')
        }
      } else if (burning && b < 0.05) {
        burning = false
        if (fl.ignite === 'snap') {
          // A soft fall: the cloth lets its air go, long and with no weight in it.
          breath(t, 2400, 500, 1.5, 0.11, 0.6, 0.12)
          sweep(t + 0.05, high * 1.5, high * 0.75, 0.9, 0.025, 'triangle')
        } else {
          sweep(t, 240, 52, 0.7, 0.12)
          breath(t, 2600, 240, 0.95, 0.16, 0.8, 0.03)
        }
      }
    },
    enter(when) {
      if (stopped) return
      const t = Math.max(when ?? ac.currentTime, ac.currentTime)
      start(t)
      // The canopy seals, the core spins up from far below its note, and the two notes say the ship is yours.
      seat.gain.cancelScheduledValues(t); seat.gain.setValueAtTime(Math.max(0.0001, seat.gain.value), t); seat.gain.exponentialRampToValueAtTime(1, t + 1.1)
      for (const o of glide) { o.detune.cancelScheduledValues(t); o.detune.setValueAtTime(-1700, t); o.detune.linearRampToValueAtTime(0, t + 1.0) }
      sweep(t, 110, 44, 0.16, 0.25); breath(t, 900, 300, 0.12, 0.2, 1.5, 0.004)
      chime(t + 0.75, low, 0.1); chime(t + 0.93, high, 0.09)
    },
    exit(when) {
      if (stopped) return 0
      const t = Math.max(when ?? ac.currentTime, ac.currentTime)
      burning = false
      chime(t, high, 0.09); chime(t + 0.16, low, 0.09)
      breath(t + 0.1, 3000, 700, 0.5, 0.08, 0.7, 0.05)
      for (const o of glide) { o.detune.cancelScheduledValues(t); o.detune.setValueAtTime(0, t); o.detune.linearRampToValueAtTime(-1900, t + 1.0) }
      seat.gain.cancelScheduledValues(t); seat.gain.setValueAtTime(1, t); seat.gain.setTargetAtTime(0, t + 0.25, 0.16)
      return 1.4
    },
    refuel(when, seed = Math.floor(Math.random() * 0x7fffffff)) {
      if (stopped || !started || !fl.refuel) return null
      return refuelSound(Math.max(when ?? ac.currentTime, ac.currentTime), seed, fl.refuel)
    },
    stop() {
      if (stopped) return
      stopped = true
      waking = null
      for (const s of sources) { try { if (started) s.stop() } catch { /* never started */ } }
      for (const n of nodes) { try { n.disconnect() } catch { /* gone */ } }
      nodes.clear(); sources.length = 0
      // Whatever sound of a moment is still going: cut and let go, so nothing of this voice is left.
      for (const cut of [...shots]) cut()
    },
    nodeCount() { return nodes.size + live },
  }
}
