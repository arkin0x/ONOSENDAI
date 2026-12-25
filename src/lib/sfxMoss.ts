/**
 * sfxMoss.ts - Mossweave's sounds, each synthesised on the spot through the one audio context as the bounce is
 * (lib/sfx.ts, which plays them: 'mossCatch', 'mossLetGo'). Our own: no files. Nothing here
 * reads a setting: lib/sfx.ts is the one door, with the mute and the sound settings.
 * scripts/sfx-render.mjs renders each to a WAV to listen to.
 */
import type { SfxVoice } from './sfx'

/** A second of white noise for `ac`, made once: the rustle and the scrape below are cut from it. */
const noises = new WeakMap<AudioContext, AudioBuffer>()
function noise(ac: AudioContext): AudioBuffer {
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

/** Mossweave takes you: the vines creeping in. */
export const MOSS_CATCH: SfxVoice = vines(false)
/** Mossweave lets go: the vines pulling away, quieter. */
export const MOSS_LET_GO: SfxVoice = vines(true)
