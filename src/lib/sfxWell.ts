/**
 * sfxWell.ts - a gravity well's two sounds (owner, 2026-12-27: "gravity wells, especially wild ones, need sound effects:
 * one when you enter their pull, one when you land on their surface"), each synthesised on the spot through the one
 * audio context as the bounce and Mossweave's are (lib/sfx.ts plays them: 'wellEnter', 'wellEnterWild', 'wellLand',
 * 'wellLandWild'; store/wellSounds.ts says when). Our own: no files, nothing to license. Nothing here reads a setting:
 * lib/sfx.ts is the one door, with the mute and the sound settings. scripts/sfx-render.mjs renders each to a WAV.
 *
 * Since the owner's "these sfx sound very basic... can we jazz it up a bit?" (2026-12-28) these are the stand-ins:
 * each well sound plays its recording (lib/sfxFiles.ts WELL_FILES, made by scripts/well-sfx-render.mjs), and one of
 * these only while that file has not come yet (or would not decode).
 *
 * | Sound | What |
 * |---|---|
 * | entering the pull | a deep, airy swell: a low tone sinking under a breath of air that rises and settles, about 1.9 s, quiet |
 * | a wild well's pull | the same swell, longer and richer: the air wavers slowly, a rumble sits under it and a few embers crackle in it, about 2.5 s |
 * | landing on the core | a soft weighty touch-down: a low thump with a muffled puff of air and a faint ring of the metal ball under it, about 0.6 s |
 * | landing on a wild core | the same, deeper, with a little grit as its crags take your weight |
 *
 * Every level is ramped from and to near silence (never a click), every frequency stays above 20 Hz, and the swell
 * carries its low tone an octave up too, so a phone's small speaker still hears it. `strength`, 0 to 1, is the level:
 * for a landing, how hard you came down.
 */
import type { SfxVoice } from './sfx'
import { noise } from './sfxMoss'

/** The quietest a level ramps from or to: exponential ramps need a number above 0. */
const HUSH = 0.0001

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)

/** A gain that swells from silence to `peak` at `top` and back to silence at `end`, connected to `to`. */
function swell(ac: AudioContext, to: AudioNode, t0: number, peak: number, top: number, end: number): GainNode {
  const g = ac.createGain()
  g.gain.setValueAtTime(HUSH, t0)
  g.gain.exponentialRampToValueAtTime(Math.max(HUSH * 2, peak), t0 + top)
  g.gain.exponentialRampToValueAtTime(HUSH, t0 + end)
  g.connect(to)
  return g
}

/** A tone from `f0` to `f1` Hz over the sound, through `to`. */
function tone(ac: AudioContext, to: AudioNode, type: OscillatorType, t0: number, f0: number, f1: number, glide: number, end: number): OscillatorNode {
  const osc = ac.createOscillator()
  osc.type = type
  osc.frequency.setValueAtTime(f0, t0)
  osc.frequency.exponentialRampToValueAtTime(f1, t0 + glide)
  osc.connect(to)
  osc.start(t0)
  osc.stop(t0 + end + 0.02)
  return osc
}

/** Noise for `len` seconds from `t0`, through `to`, at `rate`. */
function air(ac: AudioContext, to: AudioNode, t0: number, len: number, rate: number): AudioBufferSourceNode {
  const src = ac.createBufferSource()
  src.buffer = noise(ac)
  src.loop = true
  src.playbackRate.setValueAtTime(rate, t0)
  src.connect(to)
  src.start(t0, Math.random() * 0.5)
  src.stop(t0 + len + 0.02)
  return src
}

/** How long each sound lasts, seconds (lib/sfx.ts keeps two plays of one at least this far apart, and the render). */
export const WELL_SOUND_S = { enter: 1.9, enterWild: 2.5, land: 0.6, landWild: 0.75 } as const

/**
 * Entering a well's pull: the deep, airy swell (the table above). `wild`: longer, the air wavering, a rumble and a
 * few embers.
 */
const enter = (wild: boolean): SfxVoice => (ac, t0, strength) => {
  const level = clamp01(strength)
  const len = wild ? WELL_SOUND_S.enterWild : WELL_SOUND_S.enter
  const top = wild ? 0.85 : 0.65
  const soft = ac.createBiquadFilter()
  soft.type = 'lowpass'
  soft.frequency.setValueAtTime(2600, t0)
  soft.Q.setValueAtTime(0.5, t0)
  soft.connect(ac.destination)
  // The low tone, sinking as the pull takes you, and its octave for small speakers.
  const deep = swell(ac, soft, t0, 0.045 * level, top, len)
  const sub = tone(ac, deep, 'sine', t0, wild ? 58 : 64, wild ? 41 : 47, len, len)
  const octave = swell(ac, soft, t0, 0.016 * level, top * 0.9, len * 0.85)
  const up = tone(ac, octave, 'triangle', t0, wild ? 116 : 128, wild ? 82 : 94, len, len)
  // The air: noise through a band that rises with the swell and settles after it.
  const band = ac.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.setValueAtTime(0.9, t0)
  band.frequency.setValueAtTime(240, t0)
  band.frequency.exponentialRampToValueAtTime(wild ? 820 : 700, t0 + top)
  band.frequency.exponentialRampToValueAtTime(wild ? 300 : 360, t0 + len)
  air(ac, swell(ac, band, t0, 0.05 * level, top, len), t0, len, 0.6)
  band.connect(soft)
  if (!wild) return
  // A wild well: the air and the low tone waver slowly, as the well turns.
  const lfo = ac.createOscillator()
  lfo.type = 'sine'
  lfo.frequency.setValueAtTime(2.6, t0)
  const sway = ac.createGain()
  sway.gain.setValueAtTime(140, t0)
  lfo.connect(sway)
  sway.connect(band.frequency)
  const bend = ac.createGain()
  bend.gain.setValueAtTime(2.5, t0)
  lfo.connect(bend)
  bend.connect(sub.frequency)
  bend.connect(up.frequency)
  lfo.start(t0)
  lfo.stop(t0 + len + 0.02)
  // A rumble under it.
  const low = ac.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.setValueAtTime(150, t0)
  low.Q.setValueAtTime(0.7, t0)
  low.connect(soft)
  air(ac, swell(ac, low, t0, 0.07 * level, top * 1.1, len), t0, len, 0.35)
  // A few embers crackling in the crags, short and high, scattered through the swell.
  const crackle = ac.createBiquadFilter()
  crackle.type = 'highpass'
  crackle.frequency.setValueAtTime(2200, t0)
  crackle.Q.setValueAtTime(0.7, t0)
  crackle.connect(soft)
  for (let i = 0; i < 6; i++) {
    const at = t0 + 0.35 + (len - 0.8) * ((i + Math.random() * 0.7) / 6)
    const g = swell(ac, crackle, at, 0.014 * level * (0.5 + 0.5 * Math.random()), 0.003, 0.03)
    air(ac, g, at, 0.04, 1)
  }
}

/**
 * Landing on a well's core: the soft weighty touch-down (the table above). `wild`: deeper, with grit.
 */
const land = (wild: boolean): SfxVoice => (ac, t0, strength) => {
  const s = clamp01(strength)
  const level = 0.5 + 0.5 * s
  const len = wild ? WELL_SOUND_S.landWild : WELL_SOUND_S.land
  const soft = ac.createBiquadFilter()
  soft.type = 'lowpass'
  soft.frequency.setValueAtTime(1800, t0)
  soft.Q.setValueAtTime(0.6, t0)
  soft.connect(ac.destination)
  // The thump: a low tone dropping fast, a harder landing a little deeper.
  tone(ac, swell(ac, soft, t0, 0.06 * level, 0.01, len * 0.8), 'sine', t0, (wild ? 100 : 112) - 18 * s, wild ? 38 : 46, 0.18, len)
  // Its body, for small speakers: short.
  tone(ac, swell(ac, soft, t0, 0.018 * level, 0.006, 0.14), 'triangle', t0, 230, 120, 0.1, 0.14)
  // The puff of air pressed out under you, muffled.
  const puff = ac.createBiquadFilter()
  puff.type = 'lowpass'
  puff.frequency.setValueAtTime(900, t0)
  puff.frequency.exponentialRampToValueAtTime(260, t0 + 0.22)
  puff.Q.setValueAtTime(0.5, t0)
  puff.connect(soft)
  air(ac, swell(ac, puff, t0, 0.05 * level, 0.012, 0.26), t0, 0.26, 0.8)
  // The ball rings faintly as it takes your weight: two partials out of tune with each other, gone soon.
  for (const [f, peak, end] of [[wild ? 392 : 523, 0.006, 0.5], [wild ? 1013 : 1351, 0.003, 0.3]] as const) {
    tone(ac, swell(ac, soft, t0 + 0.01, peak * level, 0.004, end), 'sine', t0 + 0.01, f, f, end, end)
  }
  if (!wild) return
  // A wild core's crags: a little grit as they take your weight.
  const grit = ac.createBiquadFilter()
  grit.type = 'bandpass'
  grit.frequency.setValueAtTime(1600, t0)
  grit.Q.setValueAtTime(1.2, t0)
  grit.connect(soft)
  for (let i = 0; i < 5; i++) {
    const at = t0 + 0.015 + i * 0.03 + Math.random() * 0.02
    air(ac, swell(ac, grit, at, 0.02 * level * (1 - 0.15 * i), 0.003, 0.035), at, 0.04, 1.2)
  }
}

/** Entering a placed well's pull. */
export const WELL_ENTER: SfxVoice = enter(false)
/** Entering a wild well's pull: richer. */
export const WELL_ENTER_WILD: SfxVoice = enter(true)
/** Landing on a placed well's core. */
export const WELL_LAND: SfxVoice = land(false)
/** Landing on a wild well's core: deeper, with grit. */
export const WELL_LAND_WILD: SfxVoice = land(true)
