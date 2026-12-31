/**
 * sfxMoss.ts - Mossweave's sounds, each synthesised on the spot through the one audio context as the bounce is
 * (lib/sfx.ts, which plays them: 'mossCatch', 'mossLetGo', 'mossJump', 'mossLand'). Our own: no files. Nothing here
 * reads a setting: lib/sfx.ts is the one door, with the mute and the sound settings.
 * scripts/sfx-render.mjs renders each to a WAV to listen to.
 */
import type { SfxVoice } from './sfx'

/** A second of white noise for `ac`, made once: the rustle and the scrape below are cut from it (and the wells' air, lib/sfxWell.ts). */
const noises = new WeakMap<AudioContext, AudioBuffer>()
export function noise(ac: AudioContext): AudioBuffer {
  let b = noises.get(ac)
  if (!b) {
    b = ac.createBuffer(1, Math.floor(ac.sampleRate), ac.sampleRate)
    const d = b.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    noises.set(ac, b)
  }
  return b
}

/**
 * Mossweave has you, or lets go (store/mossCaught.ts): creeping vines. A soft rustle, a few uneven brushes of
 * filtered noise that settle, over a low tendril creak in short dry ticks. Under a second and quiet, below the
 * bounce. Letting go (`back`) is the same pulled away: shorter, quieter, the brushes thinning out and no creak to
 * speak of. Our own, synthesised: no file. `strength` is its level.
 */
const vines = (back: boolean): SfxVoice => (ac, t0, strength) => {
  const level = Math.max(0, Math.min(1, strength)) * (back ? 0.55 : 1)
  const len = back ? 0.34 : 0.72
  // Brought up to about the bounce's level after the filters (measured: scripts/sfx-render.mjs prints each one's peak).
  const out = ac.createGain()
  out.gain.setValueAtTime(back ? 4.3 : 3, t0)
  out.connect(ac.destination)
  // The rustle: brushes of noise through a band that falls as the vines settle (rises as they pull away).
  const band = ac.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.setValueAtTime(0.9, t0)
  band.frequency.setValueAtTime(back ? 1500 : 3400, t0)
  band.frequency.exponentialRampToValueAtTime(back ? 3600 : 1300, t0 + len)
  band.connect(out)
  const brushes = back ? 4 : 7
  for (let i = 0; i < brushes; i++) {
    const at = t0 + (len * 0.82 * (i + 0.5 * Math.random())) / brushes
    const dur = 0.05 + 0.06 * Math.random()
    // Growing in, each brush a little softer than the last as they settle; pulling away, thinning out.
    const peak = 0.03 * level * (back ? 1 - 0.18 * i : 0.55 + 0.45 * Math.sin((Math.PI * (i + 1)) / (brushes + 1)))
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + dur * 0.4)
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    g.connect(band)
    const src = ac.createBufferSource()
    src.buffer = noise(ac)
    src.playbackRate.setValueAtTime(0.7 + 0.5 * Math.random(), at)
    src.start(at, Math.random() * 0.8)
    src.stop(at + dur + 0.02)
    src.connect(g)
  }
  // The creak: a low dry tone let through in short ticks that slow, as a tendril tightens.
  const wood = ac.createBiquadFilter()
  wood.type = 'bandpass'
  wood.frequency.setValueAtTime(520, t0)
  wood.Q.setValueAtTime(5, t0)
  wood.connect(out)
  const osc = ac.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(back ? 96 : 74, t0)
  osc.frequency.exponentialRampToValueAtTime(back ? 80 : 98, t0 + len)
  const ticks = ac.createGain()
  ticks.gain.setValueAtTime(0.0001, t0)
  let at = t0 + 0.06
  for (let gap = 0.022; at < t0 + len - 0.08; gap *= 1.22) {
    ticks.gain.setValueAtTime(0.0001, at)
    ticks.gain.exponentialRampToValueAtTime(0.02 * level * (back ? 0.4 : 1), at + 0.004)
    ticks.gain.exponentialRampToValueAtTime(0.0001, at + Math.min(0.02, gap * 0.8))
    at += gap * (0.85 + 0.3 * Math.random())
  }
  osc.connect(ticks)
  ticks.connect(wood)
  osc.start(t0)
  osc.stop(t0 + len + 0.02)
}

/**
 * When each crinkle of a jump from Mossweave starts, in seconds from the sound's start (MOSS_JUMP): a really fast run
 * that slows, then two slow ones to end on (the owner, 2026-12-25: "really fast crinkles then slowing down to a couple
 * slow ones"). `chance`, 0 to 1 each call, makes no two jumps quite alike; the last crinkle starts by 0.53 s whatever
 * it gives.
 */
export function jumpCrinkles(chance: () => number = Math.random): number[] {
  const at: number[] = []
  let t = 0.008
  // The run: each gap a quarter longer than the last, from 12 ms.
  for (let gap = 0.012; gap < 0.06; gap *= 1.25) { at.push(t); t += gap * (0.92 + 0.16 * chance()) }
  at.push(t)
  // The two slow ones.
  for (const gap of [0.105, 0.135]) { t += gap * (0.95 + 0.1 * chance()); at.push(t) }
  return at
}

/**
 * A jump from Mossweave (store/mossCaught.ts): the same plant as the catch (vines above), springing off instead of
 * creeping in. The owner, 2026-12-25: "make the jump similar to the caught sound, but really fast crinkles then
 * slowing down to a couple slow ones". The same settling filtered noise and the same dry tendril tick, but in
 * crinkles (jumpCrinkles): each a short brush of the noise with a tick under it, a fast run of small ones that
 * slows, the last two slower and a little fuller. Under 0.6 s and as quiet as the catch. Our own, synthesised: no
 * file. `strength` is its level.
 */
export const MOSS_JUMP: SfxVoice = (ac, t0, strength) => {
  const level = Math.max(0, Math.min(1, strength))
  const times = jumpCrinkles()
  const len = times[times.length - 1] + 0.06
  // The catch's level after the filters.
  const out = ac.createGain()
  out.gain.setValueAtTime(3, t0)
  out.connect(ac.destination)
  // The catch's band, falling as the pile settles behind you.
  const band = ac.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.setValueAtTime(0.9, t0)
  band.frequency.setValueAtTime(3600, t0)
  band.frequency.exponentialRampToValueAtTime(1400, t0 + len)
  band.connect(out)
  // The catch's creak, let through under each crinkle: a little higher, and falling as the tendril lets you off.
  const wood = ac.createBiquadFilter()
  wood.type = 'bandpass'
  wood.frequency.setValueAtTime(520, t0)
  wood.Q.setValueAtTime(5, t0)
  wood.connect(out)
  const osc = ac.createOscillator()
  osc.type = 'sawtooth'
  osc.frequency.setValueAtTime(108, t0)
  osc.frequency.exponentialRampToValueAtTime(80, t0 + len)
  const ticks = ac.createGain()
  ticks.gain.setValueAtTime(0.0001, t0)
  for (let i = 0; i < times.length; i++) {
    const at = t0 + times[i]
    const slow = i >= times.length - 2
    // No crinkle runs into the next: it is gone in most of the gap after it.
    const room = i + 1 < times.length ? times[i + 1] - times[i] : 0.06
    const dur = Math.min(slow ? 0.055 : 0.03, room * 0.8)
    // The run comes up fast and thins as it slows; the two slow ones are a little fuller.
    const share = slow ? 0.9 : 0.5 + 0.5 * Math.sin((Math.PI * (i + 1)) / (times.length - 1))
    const g = ac.createGain()
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.03 * level * share), at + Math.min(0.004, dur * 0.3))
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    g.connect(band)
    const src = ac.createBufferSource()
    src.buffer = noise(ac)
    src.playbackRate.setValueAtTime(0.8 + 0.5 * Math.random(), at)
    src.start(at, Math.random() * 0.8)
    src.stop(at + dur + 0.02)
    src.connect(g)
    ticks.gain.setValueAtTime(0.0001, at)
    ticks.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.02 * level * share), at + 0.003)
    ticks.gain.exponentialRampToValueAtTime(0.0001, at + Math.min(0.02, dur))
  }
  osc.connect(ticks)
  ticks.connect(wood)
  osc.start(t0)
  osc.stop(t0 + len + 0.02)
}

/** Mossweave takes you: the vines creeping in. */
export const MOSS_CATCH: SfxVoice = vines(false)
/** Mossweave lets go: the vines pulling away, quieter. */
export const MOSS_LET_GO: SfxVoice = vines(true)

/**
 * A landing on Mossweave after a jump or a fall (store/mossCaught.ts; the owner: "a grass landing sound"): a short
 * muffled thud into the bed, and the pile brushed aside under it, a soft rustle that is gone at once. Under half a
 * second and quiet. `strength`, 0 to 1, is how far you came down: a longer fall is a little deeper and fuller.
 */
export const MOSS_LAND: SfxVoice = (ac, t0, strength) => {
  const s = Math.max(0, Math.min(1, strength))
  const level = 0.55 + 0.45 * s
  // The thud: a low tone dropping fast, through a lowpass so there is no click in it.
  const soft = ac.createBiquadFilter()
  soft.type = 'lowpass'
  soft.frequency.setValueAtTime(420, t0)
  soft.Q.setValueAtTime(0.6, t0)
  soft.connect(ac.destination)
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(0.034 * level, t0 + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2)
  g.connect(soft)
  const osc = ac.createOscillator()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(128 - 22 * s, t0)
  osc.frequency.exponentialRampToValueAtTime(52, t0 + 0.14)
  osc.connect(g)
  osc.start(t0)
  osc.stop(t0 + 0.22)
  // The pile: two brushes of noise, muffled, the second softer, as the needles spring back.
  const hush = ac.createBiquadFilter()
  hush.type = 'bandpass'
  hush.frequency.setValueAtTime(1500, t0)
  hush.frequency.exponentialRampToValueAtTime(900, t0 + 0.34)
  hush.Q.setValueAtTime(0.7, t0)
  hush.connect(ac.destination)
  for (const [at, dur, peak] of [[0.004, 0.13, 0.05], [0.13, 0.2, 0.024]] as const) {
    const b = ac.createGain()
    b.gain.setValueAtTime(0.0001, t0 + at)
    b.gain.exponentialRampToValueAtTime(peak * level, t0 + at + dur * 0.25)
    b.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur)
    b.connect(hush)
    const src = ac.createBufferSource()
    src.buffer = noise(ac)
    src.playbackRate.setValueAtTime(0.6 + 0.3 * Math.random(), t0 + at)
    src.start(t0 + at, Math.random() * 0.7)
    src.stop(t0 + at + dur + 0.02)
    src.connect(b)
  }
}
