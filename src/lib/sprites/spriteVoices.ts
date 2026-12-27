/**
 * spriteVoices.ts - each sprite kind's sound (lib/sprites/spriteSound.ts SOUND_OF), synthesised on the spot through
 * the one audio context as the bounce and Mossweave are (lib/sfx.ts, lib/sfxMoss.ts): our own, no files, nothing to
 * license. Soft and spacey, never cartoony: a loop that sounds as long as the sprite is near, alive with slow
 * movement of its own, a few nodes each. Nothing here reads a setting: lib/sprites/spriteSoundBank.ts is the door,
 * with the mute, the sound settings and how near you are.
 *
 *   breath     Wire jelly    a soft hum, a fifth in it, swelling and settling like a jellyfish's pulse
 *   flutter    Glyph moth    a quick, airy wingbeat whirr that comes and goes
 *   fold       Fold          two soft tones crossing slowly in pitch, so their shimmer folds faster and slower
 *   glass      Shard school  a scatter of tiny high glass twinkles
 *   glide      Eel of light  a smooth tone gliding slowly up and down, like something swimming
 *   wood       Branch        slow, uneven soft wooden drops on a few notes
 *   ember      Lights        a faint warm hum with tiny crackles, as embers
 *   crystal    Lattice       a clear, steady crystal chord, slowly beating
 *   circle     Gyre          a soft whoosh circling round you
 *   blips      Lamp grid     a quiet, regular run of electronic blips, lamps clicking on in turn
 *   whistle    Dart          a thin, high whistle with a quick flutter, passing
 *   sweep      Ray           a slow, deep whoosh, a wing sweeping
 *   fire       Seraph        a soft fire: a low, flickering roar with crackles and now and then a pop
 *   paper      Paper crane   slow, soft paper wingflaps
 *   twang      Knot          a low, rubbery plucked note now and then, bending as it settles
 *   fizz       Corona        a bright, delicate fizz of sparks over a faint ring
 *   hum        Tessel        a low, hollow hum of a wall, opening and closing slowly
 *   bells      Stirring      soft high bells in a gentle arpeggio, its notes and timing loosely random, stuttering
 *
 * A voice is made with `vary` (-1 to 1, from the sprite's id), which moves its pitch and pace by a couple of
 * percent, so two of a kind side by side are not one loop doubled. Each is brought to about the same loudness by
 * SOUND_LEVEL (measured: scripts/sprite-sounds-render.mjs prints each one's level), and none sounds louder than
 * SPRITE_PEAK next to you. scripts/sprite-sounds-render.mjs renders each to a WAV to listen to.
 */

/** The loudest a sprite sounds, touching it: well under the message chime's 0.08 (lib/chime.ts). */
export const SPRITE_PEAK = 0.03

/** A kind's sound playing: scheduled ahead by `tick` (called a few times a second), stopped by `stop`. */
export interface SpriteVoice {
  /** Schedule what comes next, up to LOOKAHEAD past `now` (the context's clock). */
  tick(now: number): void
  /** Stop every source at `at`; nothing more is scheduled. */
  stop(at: number): void
}

/** A sound: made on `ac` at `t0` into `out`, `vary` -1 to 1. */
export type SpriteVoiceDesign = (ac: BaseAudioContext, out: AudioNode, t0: number, vary: number) => SpriteVoice

/** How far ahead a voice with notes schedules them, seconds: past the bank's update and a slow frame. */
export const LOOKAHEAD = 0.35

/** A few seconds of white noise for `ac`, made once: every noisy sound is cut from it. */
const noises = new WeakMap<BaseAudioContext, AudioBuffer>()
function noise(ac: BaseAudioContext): AudioBuffer {
  let b = noises.get(ac)
  if (!b) {
    b = ac.createBuffer(1, Math.floor(ac.sampleRate * 2), ac.sampleRate)
    const d = b.getChannelData(0)
    const r = rng(0x5eed)
    for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1
    noises.set(ac, b)
  }
  return b
}

/** A small seeded random (mulberry32): a voice's notes come from its own, so two of a kind do not tick together. */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const osc = (ac: BaseAudioContext, type: OscillatorType, f: number, t0: number): OscillatorNode => {
  const o = ac.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f, t0)
  o.start(t0)
  return o
}
const amp = (ac: BaseAudioContext, v: number, t0: number, to?: AudioNode): GainNode => {
  const g = ac.createGain()
  g.gain.setValueAtTime(v, t0)
  if (to) g.connect(to)
  return g
}
const filter = (ac: BaseAudioContext, type: BiquadFilterType, f: number, q: number, t0: number, to?: AudioNode): BiquadFilterNode => {
  const b = ac.createBiquadFilter()
  b.type = type
  b.frequency.setValueAtTime(f, t0)
  b.Q.setValueAtTime(q, t0)
  if (to) b.connect(to)
  return b
}
/** A slow sine moving `param` by `depth` either way about where it is set, `rate` times a second. */
const lfo = (ac: BaseAudioContext, t0: number, rate: number, depth: number, ...params: AudioParam[]): OscillatorNode => {
  const o = osc(ac, 'sine', rate, t0)
  const g = amp(ac, depth, t0)
  o.connect(g)
  for (const p of params) g.connect(p)
  return o
}
/** The noise, looping from `at` into `to`, at `rate`. */
const hiss = (ac: BaseAudioContext, t0: number, rate: number, to: AudioNode, at = 0): AudioBufferSourceNode => {
  const s = ac.createBufferSource()
  s.buffer = noise(ac)
  s.loop = true
  s.playbackRate.setValueAtTime(rate, t0)
  s.connect(to)
  s.start(t0, at)
  return s
}

/** A voice of sources that sound until stopped. */
const held = (sources: AudioScheduledSourceNode[], tick: (now: number) => void = () => {}): SpriteVoice => ({
  tick,
  stop(at) { for (const s of sources) { try { s.stop(at) } catch { /* already stopped */ } } },
})

/**
 * A voice of notes: `play` is asked for each one at its time, the next `gap` seconds after (from the voice's own
 * random), scheduled LOOKAHEAD ahead on each tick. Held sources (a bed under the notes) stop with it.
 */
function notes(t0: number, vary: number, first: number, gap: (r: () => number) => number, play: (at: number, i: number, r: () => number) => void, sources: AudioScheduledSourceNode[] = []): SpriteVoice {
  const r = rng(Math.floor((vary + 1) * 1e6) ^ 0x9e3779b9)
  let next = t0 + first
  let i = 0
  let stopped = false
  const v = held(sources, (now) => {
    if (stopped) return
    while (next < now + LOOKAHEAD) {
      if (next >= now - 0.05) play(next, i, r)
      i++
      next += Math.max(0.03, gap(r))
    }
  })
  return { tick: v.tick, stop(at) { stopped = true; v.stop(at) } }
}

/** One short note: a sine (or `type`) rising over `attack` (soft enough not to click) and falling away over `len`, into `to`. */
function ping(ac: BaseAudioContext, at: number, f: number, level: number, len: number, to: AudioNode, type: OscillatorType = 'sine', attack = 0.006): void {
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), at + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, at + len)
  g.connect(to)
  const o = ac.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f, at)
  o.connect(g)
  o.start(at)
  o.stop(at + len + 0.02)
}

/** A short brush of the noise at `at`, `len` long, its rise `attack`, into `to`. */
function brush(ac: BaseAudioContext, at: number, level: number, len: number, to: AudioNode, r: () => number, attack = 0.002, rate = 1): void {
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, at)
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, level), at + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, at + len)
  g.connect(to)
  const s = ac.createBufferSource()
  s.buffer = noise(ac)
  s.playbackRate.setValueAtTime(rate, at)
  s.connect(g)
  s.start(at, r() * 1.6)
  s.stop(at + len + 0.02)
}

/** `f` moved by `vary`: up to 2 % either way. */
const by = (f: number, vary: number): number => f * (1 + 0.02 * vary)

/** Wire jelly: a soft hum with a fifth in it, swelling and settling like a jellyfish's pulse. */
const breath: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const f = by(196, vary)
  const soft = filter(ac, 'lowpass', 900, 0.5, t0, out)
  const swell = amp(ac, 0.55, t0, soft)
  const sources: AudioScheduledSourceNode[] = []
  for (const [mul, level] of [[1, 0.5], [1.5, 0.2], [2.003, 0.08]] as const) {
    const o = osc(ac, 'sine', f * mul, t0)
    o.connect(amp(ac, level, t0, swell))
    sources.push(o)
  }
  sources.push(lfo(ac, t0, by(0.22, vary), 0.45, swell.gain))
  return held(sources)
}

/** Glyph moth: a quick, airy wingbeat whirr that comes and goes. */
const flutter: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const come = amp(ac, 0.5, t0, out)
  const wing = amp(ac, 0.3, t0, come)
  const band = filter(ac, 'bandpass', by(2600, vary), 1.2, t0, wing)
  return held([hiss(ac, t0, 1, band), lfo(ac, t0, by(16, vary), 0.3, wing.gain), lfo(ac, t0, by(0.4, vary), 0.5, come.gain)])
}

/** Fold: two soft tones crossing slowly in pitch, one rising as the other falls, so their shimmer folds faster and slower. */
const fold: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const f = by(261.6, vary)
  const soft = filter(ac, 'lowpass', 1200, 0.5, t0, out)
  const a = osc(ac, 'sine', f, t0), b = osc(ac, 'sine', f, t0)
  a.connect(amp(ac, 0.4, t0, soft)); b.connect(amp(ac, 0.4, t0, soft))
  const bend = osc(ac, 'sine', by(0.07, vary), t0)
  bend.connect(amp(ac, 4, t0)).connect(a.frequency)
  bend.connect(amp(ac, -4, t0)).connect(b.frequency)
  return held([a, b, bend])
}

const GLASS = [2093, 2637, 3136, 3520, 4186]
/** Shard school: a scatter of tiny high glass twinkles. */
const glass: SpriteVoiceDesign = (ac, out, t0, vary) => notes(t0, vary, 0.05, (r) => 0.12 + 0.33 * r(), (at, _i, r) => {
  const f = by(GLASS[Math.floor(r() * GLASS.length)], vary)
  const level = 0.2 + 0.3 * r()
  const len = 0.25 + 0.25 * r()
  ping(ac, at, f, level, len, out, 'sine', 0.008)
  ping(ac, at, f * 2.76, level * 0.25, len * 0.5, out, 'sine', 0.008)
})

/** Eel of light: a smooth tone gliding slowly up and down, like something swimming. */
const glide: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const f = by(523, vary)
  const soft = filter(ac, 'lowpass', 1800, 0.5, t0, out)
  const a = osc(ac, 'sine', f, t0), b = osc(ac, 'triangle', f / 2, t0)
  a.connect(amp(ac, 0.4, t0, soft)); b.connect(amp(ac, 0.15, t0, soft))
  const sweep = osc(ac, 'sine', by(0.18, vary), t0)
  sweep.connect(amp(ac, 90, t0)).connect(a.frequency)
  sweep.connect(amp(ac, 45, t0)).connect(b.frequency)
  return held([a, b, sweep, lfo(ac, t0, 0.05, 40, a.frequency), lfo(ac, t0, 5, 3, a.frequency)])
}

const WOOD = [392, 440, 523.25, 587.33, 659.25]
/** Branch: slow, uneven soft wooden drops on a few notes. */
const wood: SpriteVoiceDesign = (ac, out, t0, vary) => notes(t0, vary, 0.1, (r) => 0.5 + 0.9 * r(), (at, _i, r) => {
  const f = by(WOOD[Math.floor(r() * WOOD.length)], vary)
  const level = 0.35 + 0.25 * r()
  ping(ac, at, f, level, 0.38, out, 'sine', 0.006)
  ping(ac, at, f * 4, level * 0.2, 0.08, out, 'sine', 0.005)
})

/** Lights: a faint warm hum with tiny crackles, as embers. */
const ember: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const f = by(87, vary)
  const warm = filter(ac, 'lowpass', 400, 0.5, t0, out)
  const hum = amp(ac, 0.08, t0, warm)
  const a = osc(ac, 'sine', f, t0), b = osc(ac, 'sine', f * 2, t0)
  a.connect(hum); b.connect(amp(ac, 0.5, t0, hum))
  const wobble = lfo(ac, t0, 0.13, 0.03, hum.gain)
  const crack = filter(ac, 'highpass', 1800, 0.7, t0, out)
  // Crackles come in little bursts: mostly close together, now and then a pause.
  return notes(t0, vary, 0.05, (r) => 0.04 + 0.5 * r() ** 3, (at, _i, r) => {
    brush(ac, at, 0.1 + 0.5 * r(), 0.004 + 0.008 * r(), crack, r, 0.001)
  }, [a, b, wobble])
}

/** The Lattice's chord in one wave: its 2nd, 3rd, 4th and 6th harmonics, a fifth and octaves over the note under them. */
const crystalWave = new WeakMap<BaseAudioContext, PeriodicWave>()
function crystalOf(ac: BaseAudioContext): PeriodicWave {
  let w = crystalWave.get(ac)
  if (!w) {
    const imag = new Float32Array([0, 0, 1, 0.5, 0.35, 0, 0.15])
    w = ac.createPeriodicWave(new Float32Array(imag.length), imag)
    crystalWave.set(ac, w)
  }
  return w
}
/** Lattice: a clear, steady crystal chord, slowly beating. */
const crystal: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const f = by(55, vary)
  const level = amp(ac, 0.25, t0, out)
  const sources: AudioScheduledSourceNode[] = []
  for (const df of [0, 0.18]) {
    const o = ac.createOscillator()
    o.setPeriodicWave(crystalOf(ac))
    o.frequency.setValueAtTime(f + df, t0)
    o.connect(level)
    o.start(t0)
    sources.push(o)
  }
  return held(sources)
}

/** Gyre: a soft whoosh circling round you. */
const circle: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const rate = by(0.3, vary)
  let to: AudioNode = out
  const sources: AudioScheduledSourceNode[] = []
  if (typeof ac.createStereoPanner === 'function') {
    const p = ac.createStereoPanner()
    p.pan.setValueAtTime(0, t0)
    p.connect(out)
    to = p
    sources.push(lfo(ac, t0, rate, 0.6, p.pan))
  }
  const swell = amp(ac, 0.5, t0, to)
  const band = filter(ac, 'bandpass', 700, 2.5, t0, swell)
  sources.push(hiss(ac, t0, 1, band, 0.5), lfo(ac, t0, rate, 400, band.frequency), lfo(ac, t0, rate * 2, 0.2, swell.gain))
  return held(sources)
}

const BLIPS = [1046.5, 0, 1318.5, 1568, 0, 1318.5, 1760, 0]
/** Lamp grid: a quiet, regular run of electronic blips, lamps clicking on in turn. */
const blips: SpriteVoiceDesign = (ac, out, t0, vary) => notes(t0, vary, 0.05, () => by(0.18, -vary), (at, i) => {
  const f = BLIPS[i % BLIPS.length]
  if (f > 0) ping(ac, at, by(f, vary), 0.3, 0.08, out, 'triangle', 0.008)
})

/** Dart: a thin, high whistle with a quick flutter, passing. */
const whistle: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const pass = amp(ac, 0.5, t0, out)
  const tone = osc(ac, 'sine', by(1480, vary), t0)
  tone.connect(amp(ac, 0.25, t0, pass))
  const air = filter(ac, 'bandpass', 5000, 3, t0, amp(ac, 0.15, t0, pass))
  return held([tone, lfo(ac, t0, by(7.5, vary), 18, tone.frequency), lfo(ac, t0, by(0.6, vary), 0.4, pass.gain), hiss(ac, t0, 1, air, 1)])
}

/** Ray: a slow, deep whoosh, a wing sweeping, with a low tone under it. */
const sweep: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const swell = amp(ac, 0.5, t0, out)
  const low = filter(ac, 'lowpass', 320, 0.8, t0, swell)
  const deep = osc(ac, 'sine', by(65, vary), t0)
  deep.connect(amp(ac, 0.3, t0, swell))
  const wing = osc(ac, 'sine', by(0.12, vary), t0)
  wing.connect(amp(ac, 220, t0)).connect(low.frequency)
  wing.connect(amp(ac, 0.45, t0)).connect(swell.gain)
  return held([hiss(ac, t0, 1, low, 1.3), deep, wing])
}

/**
 * Seraph: a soft fire (owner, 2026-12-27: "a fire sound"). A low roar of noise that flickers at random, a breath of
 * brighter air over it, and crackles in uneven bursts with now and then a deeper pop, as a fire in a hearth. Still quiet.
 */
const fire: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const roar = amp(ac, 0.35, t0, out)
  const low = filter(ac, 'lowpass', by(520, vary), 0.5, t0, roar)
  // The roar's flicker: slow noise, through a low pass, moving its level a few times a second.
  const flicker = filter(ac, 'lowpass', 6, 0.7, t0)
  flicker.connect(roar.gain)
  const air = filter(ac, 'bandpass', 1500, 0.7, t0, amp(ac, 0.08, t0, out))
  const crackle = filter(ac, 'bandpass', by(2600, vary), 0.9, t0, out)
  const pop = filter(ac, 'bandpass', by(850, vary), 1.2, t0, out)
  return notes(t0, vary, 0.05, (r) => 0.03 + 0.45 * r() ** 2.5, (at, _i, r) => {
    if (r() < 0.12) brush(ac, at, 0.5 + 0.4 * r(), 0.03 + 0.03 * r(), pop, r, 0.002)
    else brush(ac, at, 0.15 + 0.45 * r(), 0.005 + 0.015 * r(), crackle, r, 0.001)
  }, [hiss(ac, t0, 0.5, low, 0.2), hiss(ac, t0, 0.2, amp(ac, 9, t0, flicker), 1.1), hiss(ac, t0, 1, air, 0.7)])
}

/** Paper crane: slow, soft paper wingflaps, a stroke down and a lighter one up. */
const paper: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const band = filter(ac, 'bandpass', by(1100, vary), 0.8, t0, out)
  return notes(t0, vary, 0.1, (r) => 1.6 + 0.8 * r(), (at, _i, r) => {
    brush(ac, at, 0.5, 0.2, band, r, 0.05, 0.8)
    brush(ac, at + 0.28, 0.3, 0.14, band, r, 0.04, 0.9)
  })
}

/** Knot: a low, rubbery plucked note now and then, bending down as it settles. */
const twang: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const soft = filter(ac, 'lowpass', 700, 1.5, t0, out)
  return notes(t0, vary, 0.2, (r) => 2.2 + 1.2 * r(), (at, _i, r) => {
    const f = by(98, vary) * (r() < 0.3 ? 1.335 : 1)
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(0.6, at + 0.006)
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.9)
    g.connect(soft)
    const o = ac.createOscillator()
    o.type = 'triangle'
    o.frequency.setValueAtTime(f * 1.06, at)
    o.frequency.exponentialRampToValueAtTime(f, at + 0.3)
    o.connect(g)
    o.start(at)
    o.stop(at + 0.92)
  })
}

/** Corona: a bright, delicate fizz of sparks over a faint ring. */
const fizz: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const grains = amp(ac, 0, t0, out)
  const band = filter(ac, 'bandpass', 5200, 1.5, t0, grains)
  // The sparks' level, moving at random a few dozen times a second: slow noise, through a low pass, drives it.
  const flicker = filter(ac, 'lowpass', 30, 0.7, t0)
  flicker.connect(grains.gain)
  const ring = osc(ac, 'sine', by(2960, vary), t0)
  const ringLevel = amp(ac, 0.05, t0, out)
  ring.connect(ringLevel)
  return held([hiss(ac, t0, 1, band), hiss(ac, t0, 0.25, amp(ac, 3, t0, flicker), 0.9), ring, lfo(ac, t0, by(0.5, vary), 0.04, ringLevel.gain)])
}

/** Tessel: a low, hollow hum of a wall, opening and closing slowly. */
const hum: SpriteVoiceDesign = (ac, out, t0, vary) => {
  const f = by(73.4, vary)
  const hollow = filter(ac, 'lowpass', 380, 3, t0, out)
  const a = osc(ac, 'square', f, t0), b = osc(ac, 'square', f * 1.004, t0)
  // The second a little quieter, so where the two meet out of step the hum thins but never stops.
  a.connect(amp(ac, 0.12, t0, hollow)); b.connect(amp(ac, 0.07, t0, hollow))
  return held([a, b, lfo(ac, t0, by(0.05, vary), 120, hollow.frequency)])
}

const BELLS = [880, 1108.73, 1318.51, 1661.22, 1975.53]
/**
 * Stirring: soft high bells in a gentle arpeggio (owner, 2026-12-27: "subtle, random, soft high bells" at "glitchy
 * intervals"; "maybe stirring should be described as a soft arpeggio, but kinda random"). Up through A major's notes
 * (A5 to B6, under the Shard school's glass) mostly a step at a time, now and then a skip or a step back; each a bell
 * of two partials that rings out for most of a second. The timing stutters: mostly an easy pace, sometimes a quick
 * double, sometimes a beat dropped, and a rest between runs.
 */
const bells: SpriteVoiceDesign = (ac, out, t0, vary) => {
  let at = 0
  return notes(t0, vary, 0.1, (r) => {
    const x = r()
    return x < 0.14 ? 0.9 + 0.9 * r() : x < 0.34 ? 0.06 + 0.05 * r() : x < 0.5 ? 0.42 + 0.3 * r() : 0.17 + 0.12 * r()
  }, (when, _i, r) => {
    const x = r()
    at = x < 0.68 ? at + 1 : x < 0.84 ? at + 2 : at - 1
    if (at >= BELLS.length || at < 0) at = r() < 0.5 ? 0 : 1
    const f = by(BELLS[at], vary)
    const level = 0.22 + 0.16 * r()
    ping(ac, when, f, level, 0.85, out, 'sine', 0.008)
    ping(ac, when, f * 2.76, level * 0.16, 0.3, out, 'sine', 0.008)
    // A glitch now and then: the same bell struck again at once, softer.
    if (r() < 0.12) ping(ac, when + 0.045, f, level * 0.5, 0.4, out, 'sine', 0.006)
  })
}

/** Every sound, by its id (lib/sprites/spriteSound.ts SOUND_OF). */
export const SOUND_VOICES: Readonly<Record<string, SpriteVoiceDesign>> = {
  breath, flutter, fold, glass, glide, wood, ember, crystal, circle, blips, whistle, sweep, fire, paper, twang, fizz, hum, bells,
}

/**
 * Each sound's level, so all are about as loud touching the sprite (the same RMS, 0.006, none peaking past
 * SPRITE_PEAK over 40 s, the slowest swells included), then a tenth under that, for the notes that fall otherwise
 * for another sprite of the kind: measured with `node scripts/sprite-sounds-render.mjs <folder> --measure`.
 */
export const SOUND_LEVEL: Readonly<Record<string, number>> = {
  breath: 0.0217, flutter: 0.0616, fold: 0.0131, glass: 0.0437, glide: 0.0175, wood: 0.0398,
  ember: 0.036, crystal: 0.0308, circle: 0.121, blips: 0.0927, whistle: 0.0523, sweep: 0.0381,
  fire: 0.0465, paper: 0.0999, twang: 0.0429, fizz: 0.0618, hum: 0.0442, bells: 0.047,
}

/** A number from -1 to 1 for a sprite's id: how its voice varies (the same for everyone). */
export function varyOf(id: string): number {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return ((h >>> 0) / 4294967295) * 2 - 1
}
