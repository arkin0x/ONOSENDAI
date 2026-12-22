/**
 * ceremonySound.ts: the OPEN ceremony's sound and buzz (arkinox,
 * 2026-10-30, sound A: "our own synthesized sounds through the existing
 * audio context ... plus a short haptic via the existing buzz gate; sound
 * and haptic each at most once per 10 s").
 *
 * Synthesised on the spot through the one audio context (lib/audioContext),
 * no asset, nothing copied from any game: for a chest, a lock tick (a short
 * band of noise and a low click), then three rising notes of our own (C5,
 * E5, A5), and the message chime as the loot lands over it; for a door,
 * a low unlatch and a rising whoosh as the slab lifts (doorOpening). Quiet, at the chime's gain, and failing silent where there is
 * no audio. The buzz is three short pulses through lib/buzz.ts.
 *
 * Gated across every chest and door together: the sound at most once per
 * CEREMONY_GAP_MS, the buzz at most once per CEREMONY_GAP_MS, so opening
 * ten chests in a row sounds the first and stays quiet until ten seconds
 * have passed. The ceremony's picture is never gated.
 *
 * CLOSE on a door (arkinox, 2026-11-09) sounds a soft lock tick (doorClosing)
 * with the door's short buzz, through the same two gates (closeFeedback): a
 * close right after an opening is quiet, and the other way round. OPEN on a
 * closed door is silent and offers nothing here.
 */

import { audioContext } from './audioContext'
import { whenRunning } from './audioWake'
import { sfxAllowed } from './sfx'
import { buzzGate, onceEvery } from './buzz'
import { chimeAt } from './chime'
import type { CeremonyKind } from './ceremony'

/** The least time between two ceremony sounds, and between two ceremony buzzes. */
export const CEREMONY_GAP_MS = 10_000
/** The buzz: two short pulses and a longer one. */
export const CEREMONY_BUZZ: Record<CeremonyKind, number[]> = { chest: [30, 40, 60], door: [50] }

const sounded = new Map<string, number>()

/** What was let through: the sound and the buzz, each by its own gate. */
export interface Feedback { sound: boolean; buzz: boolean }

/**
 * Sound and buzz for an opening, each only if its gate lets it. Call inside
 * or right after the tap (OPEN), with resumeAudio() already called in the
 * tap, so a phone lets the sound out.
 */
export function ceremonyFeedback(kind: CeremonyKind, now = Date.now(), landMs?: number): Feedback {
  // Sound effects off, MUTE ALL, TV or a hidden page keep it quiet, as every sound effect (lib/sfx sfxAllowed); the buzz is its own.
  const sound = sfxAllowed() && onceEvery(sounded, 'ceremony', now, CEREMONY_GAP_MS)
  if (sound) play(kind, landMs)
  const buzz = buzzGate(['ceremony'], now, CEREMONY_GAP_MS, CEREMONY_BUZZ[kind])
  return { sound, buzz }
}

/**
 * Sound and buzz for CLOSE on a door: the soft lock tick and the door's buzz, each
 * only if the gate it shares with every opening lets it. Call inside or right
 * after the tap (CLOSE), with resumeAudio() already called in the tap.
 */
export function closeFeedback(now = Date.now()): Feedback {
  const sound = sfxAllowed() && onceEvery(sounded, 'ceremony', now, CEREMONY_GAP_MS)
  if (sound) {
    try {
      const ac = audioContext()
      // Held back after a quiet spell: it waits for the context (lib/audioWake), dropped if late.
      if (ac) whenRunning(ac, (c, t0) => doorClosing(c, t0), { still: sfxAllowed })
    } catch {
      /* no audio here */
    }
  }
  const buzz = buzzGate(['ceremony'], now, CEREMONY_GAP_MS, CEREMONY_BUZZ.door)
  return { sound, buzz }
}

/** For tests: forget when the last sound played. */
export function resetCeremonySound(): void {
  sounded.clear()
}

function play(kind: CeremonyKind, landMs?: number): void {
  try {
    const ac = audioContext()
    if (!ac) return
    whenRunning(ac, (c, t0) => {
      if (kind === 'chest') chestOpening(c, t0, landMs)
      else doorOpening(c, t0)
    }, { still: sfxAllowed })
  } catch {
    /* no audio here */
  }
}

/** A short burst of white noise, made once per context. */
const noises = new WeakMap<AudioContext, AudioBuffer>()
function noise(ac: AudioContext): AudioBuffer {
  let b = noises.get(ac)
  if (!b) {
    b = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.5), ac.sampleRate)
    const d = b.getChannelData(0)
    // Deterministic, so the tick is the same tick every time.
    let x = 0x2545f491
    for (let i = 0; i < d.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; d[i] = ((x >>> 0) / 4294967296) * 2 - 1 }
    noises.set(ac, b)
  }
  return b
}

/** One enveloped voice: attack to `peak`, then down to nothing by `t0 + length`. */
function envelope(ac: AudioContext, t0: number, peak: number, length: number, attack = 0.008): GainNode {
  const g = ac.createGain()
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + length)
  g.connect(ac.destination)
  return g
}

/** How a lock's tick sounds: the band its noise is heard through and how loud each half is. */
interface Tick { band: number; noisePeak: number; clickPeak: number }
/** The chest's tick as its lid unlocks. */
const OPEN_TICK: Tick = { band: 2600, noisePeak: 0.12, clickPeak: 0.07 }
/** CLOSE's tick: softer and lower, a latch settling rather than springing. */
export const CLOSE_TICK: Tick = { band: 1500, noisePeak: 0.05, clickPeak: 0.045 }

/** The lock's tick: 60 ms of noise through a narrow band, and a low click under it. */
function lockTick(ac: AudioContext, t0: number, tick: Tick = OPEN_TICK): void {
  const src = ac.createBufferSource()
  src.buffer = noise(ac)
  const band = ac.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.setValueAtTime(tick.band, t0)
  band.Q.setValueAtTime(4, t0)
  src.connect(band)
  band.connect(envelope(ac, t0, tick.noisePeak, 0.06, 0.002))
  src.start(t0)
  src.stop(t0 + 0.07)
  const click = ac.createOscillator()
  click.type = 'sine'
  click.frequency.setValueAtTime(190, t0)
  click.frequency.exponentialRampToValueAtTime(90, t0 + 0.04)
  click.connect(envelope(ac, t0, tick.clickPeak, 0.05, 0.002))
  click.start(t0)
  click.stop(t0 + 0.06)
}

/** A door closing (CLOSE): one soft lock tick, under a tenth of a second, and nothing after. */
function doorClosing(ac: AudioContext, t0: number): void {
  lockTick(ac, t0, CLOSE_TICK)
}

/** Rising notes, each a sine with a quiet octave above it. */
function notes(ac: AudioContext, t0: number, list: ReadonlyArray<readonly [number, number]>, peak = 0.07): void {
  for (const [freq, at] of list) {
    const g = envelope(ac, t0 + at, peak, 0.32)
    for (const [mul, type] of [[1, 'sine'], [2, 'triangle']] as const) {
      const osc = ac.createOscillator()
      osc.type = type
      osc.frequency.setValueAtTime(freq * mul, t0 + at)
      if (mul === 1) osc.connect(g)
      else { const quiet = ac.createGain(); quiet.gain.setValueAtTime(0.18, t0 + at); osc.connect(quiet); quiet.connect(g) }
      osc.start(t0 + at)
      osc.stop(t0 + at + 0.34)
    }
  }
}

/** A chest opening: the tick at once, then C5, E5, A5 rising from 150 ms over the lid's turn. */
export const CHEST_NOTES: ReadonlyArray<readonly [number, number]> = [[523.25, 0.15], [659.25, 0.33], [880, 0.51]]

function chestOpening(ac: AudioContext, t0: number, landMs?: number): void {
  lockTick(ac, t0)
  notes(ac, t0, CHEST_NOTES)
  // The message chime's two notes (lib/chime.ts) as the last loot object lands, a little softer.
  if (landMs !== undefined) chimeAt(ac, t0 + landMs / 1000, 0.06)
}

/**
 * A door opening: a low unlatch (a falling thump under a short dull click),
 * then a rising whoosh as the slab lifts (noise through a band sweeping up
 * over the slab's decode). Its own sound, never the chest's notes.
 */
function doorOpening(ac: AudioContext, t0: number): void {
  const thump = ac.createOscillator()
  thump.type = 'sine'
  thump.frequency.setValueAtTime(120, t0)
  thump.frequency.exponentialRampToValueAtTime(52, t0 + 0.18)
  thump.connect(envelope(ac, t0, 0.14, 0.22, 0.004))
  thump.start(t0)
  thump.stop(t0 + 0.24)
  const click = ac.createBufferSource()
  click.buffer = noise(ac)
  const dull = ac.createBiquadFilter()
  dull.type = 'lowpass'
  dull.frequency.setValueAtTime(700, t0)
  click.connect(dull)
  dull.connect(envelope(ac, t0, 0.08, 0.05, 0.002))
  click.start(t0)
  click.stop(t0 + 0.06)
  const w0 = t0 + 0.12
  const air = ac.createBufferSource()
  air.buffer = noise(ac)
  air.loop = true
  const band = ac.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.setValueAtTime(1.6, w0)
  band.frequency.setValueAtTime(260, w0)
  band.frequency.exponentialRampToValueAtTime(2400, w0 + 0.8)
  const swell = ac.createGain()
  swell.gain.setValueAtTime(0.0001, w0)
  swell.gain.exponentialRampToValueAtTime(0.07, w0 + 0.45)
  swell.gain.exponentialRampToValueAtTime(0.0001, w0 + 0.9)
  swell.connect(ac.destination)
  air.connect(band)
  band.connect(swell)
  air.start(w0)
  air.stop(w0 + 0.95)
}
