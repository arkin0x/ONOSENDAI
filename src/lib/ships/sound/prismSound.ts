/**
 * prismSound.ts - TRIARCH's PRISM laser, heard. TEMPORARY (2027-01-02, this round's brief: "a temporary layered sound is
 * fine, marked temporary"): made here from oscillators, three layers, until its real sound is built from recordings as
 * every final sound is (onosendai/ships/SOUND.md; owner's standing rule, 2026-12-29: never synth-only finals).
 *
 * | Layer | What |
 * |---|---|
 * | the beam | two saws a fifth apart through a low-pass that opens as the hold focuses: a held hum that rises and tightens over the three seconds |
 * | the glass | a high sine an octave and a fifth up, slowly beating: the crystal |
 * | the pulse | a short falling chirp each pulse, higher and shorter as the focus tightens; a tap is one of these alone |
 *
 * Through the same gate as every other sound (lib/sfx.ts sfxAllowed). A failure is silent.
 */

import { audioContext } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { sfxAllowed } from '../../sfx'
import { smashOut } from '../../blueprint/smashSound'
import { PRISM_FOCUS_S } from '../triarch/prism'

/** How loud the beam is held, and a pulse. */
export const PRISM_LEVEL = 0.16, PRISM_PULSE_LEVEL = 0.2

interface Beam { ac: AudioContext; out: GainNode; lp: BiquadFilterNode; oscs: OscillatorNode[]; at: number }
let beam: Beam | null = null

function ctx(): AudioContext | null {
  if (!sfxAllowed()) return null
  try {
    const ac = audioContext()
    if (!ac) return null
    wakeAudio(ac)
    return ac.state === 'running' ? ac : null
  } catch { return null }
}

/** LASER taken hold of (`on`) or let go: the beam's hum in, or out over a tenth of a second. */
export function prismHold(on: boolean): void {
  try {
    if (!on) {
      const b = beam
      beam = null
      if (!b) return
      const t = b.ac.currentTime
      b.out.gain.cancelScheduledValues(t); b.out.gain.setValueAtTime(b.out.gain.value, t); b.out.gain.linearRampToValueAtTime(0, t + 0.1)
      for (const o of b.oscs) o.stop(t + 0.15)
      return
    }
    if (beam) return
    const ac = ctx()
    if (!ac) return
    const t = ac.currentTime
    const out = ac.createGain(), lp = ac.createBiquadFilter()
    lp.type = 'lowpass'; lp.Q.setValueAtTime(4, t)
    // The focus, heard: the filter opens and the pitch climbs a fourth over the hold.
    lp.frequency.setValueAtTime(500, t); lp.frequency.linearRampToValueAtTime(4200, t + PRISM_FOCUS_S)
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(PRISM_LEVEL * 0.55, t + 0.06); out.gain.linearRampToValueAtTime(PRISM_LEVEL, t + PRISM_FOCUS_S)
    const oscs: OscillatorNode[] = []
    const add = (type: OscillatorType, hz: number, level: number, detune = 0): void => {
      const o = ac.createOscillator(), g = ac.createGain()
      o.type = type; o.detune.setValueAtTime(detune, t)
      o.frequency.setValueAtTime(hz, t); o.frequency.linearRampToValueAtTime(hz * 4 / 3, t + PRISM_FOCUS_S)
      g.gain.setValueAtTime(level, t)
      o.connect(g); g.connect(lp); o.start(t)
      oscs.push(o)
    }
    add('sawtooth', 196, 0.5)
    add('sawtooth', 294, 0.35, 7)
    add('sine', 1176, 0.3, -5)
    add('sine', 1181, 0.3)
    lp.connect(out); out.connect(smashOut(ac))
    beam = { ac, out, lp, oscs, at: t }
  } catch { beam = null }
}

/** One pulse at `held` seconds into the hold: a short falling chirp, higher and tighter with the focus. */
export function prismPulseSound(held: number): void {
  try {
    const ac = ctx()
    if (!ac) return
    const k = Math.min(1, Math.max(0, held / PRISM_FOCUS_S)), t = ac.currentTime
    const o = ac.createOscillator(), g = ac.createGain()
    o.type = 'triangle'
    const hz = 1400 + 1800 * k, len = 0.16 - 0.07 * k
    o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(hz * 0.35, t + len)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(PRISM_PULSE_LEVEL * (0.6 + 0.4 * k), t + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, t + len)
    o.connect(g); g.connect(smashOut(ac))
    o.start(t); o.stop(t + len + 0.02)
  } catch { /* silent */ }
}
