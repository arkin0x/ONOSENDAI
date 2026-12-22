/**
 * voice.ts: how a melody lock sounds. Our own, made on the spot through the
 * one audio context (lib/audioContext): no file, nothing copied from anywhere.
 *
 * One small glass tone for every note, and the place's answer when the melody
 * is right: the same notes an octave down, wider, with a fifth under a quiet
 * octave. The whole voice is one object (MelodyVoice), so another can take its
 * place with setMelodyVoice and nothing else changes. The Voidsiren has its
 * own voice and is not this.
 *
 * Quiet where every sound effect is quiet (lib/sfx sfxAllowed): MUTE ALL,
 * Sound effects off, TV, a hidden page. Nothing here is sent anywhere.
 */

import { audioContext } from '../audioContext'
import { whenRunning } from '../audioWake'
import { sfxAllowed } from '../sfx'

export interface MelodyVoice {
  /** One note played, at `t0` on the context's clock. */
  note: (ac: AudioContext, t0: number, midi: number) => void
  /** One note of the place's answer; `last` is the one the lid opens on. */
  answer: (ac: AudioContext, t0: number, midi: number, last: boolean) => void
}

export const hzOf = (midi: number): number => 440 * 2 ** ((midi - 69) / 12)

/** One partial: a sine that is struck and dies away. */
function partial(ac: AudioContext, out: AudioNode, t0: number, hz: number, peak: number, length: number, attack = 0.004): void {
  const osc = ac.createOscillator()
  const g = ac.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(hz, t0)
  g.gain.setValueAtTime(0.0001, t0)
  g.gain.exponentialRampToValueAtTime(peak, t0 + attack)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + length)
  osc.connect(g)
  g.connect(out)
  osc.start(t0)
  osc.stop(t0 + length + 0.02)
}

/** Where a voice goes out, a little to one side where the browser can. */
function side(ac: AudioContext, t0: number, pan: number): AudioNode {
  if (typeof ac.createStereoPanner !== 'function') return ac.destination
  const p = ac.createStereoPanner()
  p.pan.setValueAtTime(pan, t0)
  p.connect(ac.destination)
  return p
}

/** Struck glass: a clear tone, an octave of shine and a high ring that is gone at once. */
export const GLASS: MelodyVoice = {
  note: (ac, t0, midi) => {
    const f = hzOf(midi)
    partial(ac, ac.destination, t0, f, 0.11, 1.1)
    partial(ac, ac.destination, t0, f * 2.003, 0.03, 0.55)
    partial(ac, ac.destination, t0, f * 5.41, 0.012, 0.12, 0.002)
  },
  answer: (ac, t0, midi, last) => {
    const f = hzOf(midi - 12)
    const long = last ? 2.8 : 1.5
    partial(ac, side(ac, t0, -0.45), t0, f, 0.09, long, 0.012)
    partial(ac, side(ac, t0, 0.45), t0, f * 1.004, 0.08, long, 0.012)
    partial(ac, side(ac, t0, 0.7), t0, f * 1.498, 0.035, long * 0.8, 0.03)
    partial(ac, side(ac, t0, -0.7), t0, f * 2.002, 0.02, long * 0.6, 0.02)
    if (last) partial(ac, ac.destination, t0, f / 2, 0.08, long, 0.02)
  },
}

let voice: MelodyVoice = GLASS
/** Another voice in this one's place; none puts GLASS back. */
export function setMelodyVoice(v: MelodyVoice = GLASS): void { voice = v }

function sound(play: (ac: AudioContext, t0: number) => void): void {
  if (!sfxAllowed()) return
  try {
    const ac = audioContext()
    if (ac) whenRunning(ac, (c, t0) => play(c, t0), { still: sfxAllowed })
  } catch { /* no audio here */ }
}

/** Sound one note, now. */
export const playNote = (midi: number): void => sound((ac, t0) => voice.note(ac, t0, midi))
/** Sound one note of the answer, now. */
export const playAnswer = (midi: number, last: boolean): void => sound((ac, t0) => voice.answer(ac, t0, midi, last))

/** The breath before the place answers, ms. */
export const ANSWER_AFTER_MS = 420
/** How far apart the answer's notes are: never past about two and a half seconds in all. */
export const answerStepMs = (count: number): number => Math.min(230, Math.round(2400 / Math.max(1, count - 1)))
