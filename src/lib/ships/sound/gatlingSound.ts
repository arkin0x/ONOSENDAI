/**
 * gatlingSound.ts - the Brawler's gatling heard (owner, 2026-12-28: "excellent sound design"; store/seatGun.ts plays
 * it): the barrels' whine climbing over the two second spin-up and held while they turn, wound down when let go; and
 * each round a short hard crack over a low thump, a little different every time. Synthesised, no files. Every gate the
 * other sound effects pass (lib/sfx.ts sfxAllowed) applies; a failure is silent.
 */

import { audioContext } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { sfxAllowed } from '../../sfx'
import { smashOut } from '../../blueprint/smashSound'
import { GUN_SPINDOWN_MS, GUN_SPINUP_MS } from '../seatWeapon'

function ctx(): AudioContext | null {
  if (!sfxAllowed()) return null
  try { const ac = audioContext(); if (!ac) return null; wakeAudio(ac); return ac.state === 'running' ? ac : null } catch { return null }
}

let whine: { gain: GainNode; oscs: OscillatorNode[] } | null = null
let noiseBuf: AudioBuffer | null = null

function noiseOf(ac: AudioContext): AudioBuffer {
  if (noiseBuf && noiseBuf.sampleRate === ac.sampleRate) return noiseBuf
  const b = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.12), ac.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  noiseBuf = b
  return b
}

/** The barrels taken hold of (`on`), from `speed` (0 to 1, where they are now), or let go. */
export function gunWhine(on: boolean, speed = 0): void {
  const ac = ctx()
  if (!ac) { if (!on) stopWhine(0); return }
  try {
    const t = ac.currentTime
    if (on) {
      if (whine) stopWhine(0.05)
      const left = Math.max(0.05, (1 - Math.max(0, Math.min(1, speed))) * GUN_SPINUP_MS / 1000)
      const gain = ac.createGain()
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.16, t + left)
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(260, t); lp.frequency.exponentialRampToValueAtTime(1900, t + left)
      lp.connect(gain); gain.connect(smashOut(ac))
      const oscs: OscillatorNode[] = []
      for (const [type, from, to, detune] of [['sawtooth', 38, 150, -5], ['triangle', 76, 300, 4], ['sine', 19, 75, 0]] as const) {
        const o = ac.createOscillator(); o.type = type; o.detune.setValueAtTime(detune, t)
        o.frequency.setValueAtTime(from + (to - from) * speed, t); o.frequency.exponentialRampToValueAtTime(to, t + left)
        o.connect(lp); o.start(t); oscs.push(o)
      }
      whine = { gain, oscs }
    } else stopWhine(GUN_SPINDOWN_MS / 1000)
  } catch { whine = null }
}

function stopWhine(fall: number): void {
  const w = whine
  whine = null
  if (!w) return
  try {
    const ac = w.gain.context, t = ac.currentTime
    w.gain.gain.cancelScheduledValues(t); w.gain.gain.setValueAtTime(Math.max(0.0001, w.gain.gain.value), t)
    w.gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.02, fall))
    for (const o of w.oscs) { o.frequency.cancelScheduledValues(t); o.frequency.setValueAtTime(o.frequency.value, t); o.frequency.exponentialRampToValueAtTime(Math.max(10, o.frequency.value * 0.3), t + Math.max(0.02, fall)); o.stop(t + Math.max(0.02, fall) + 0.05) }
  } catch { /* gone */ }
}

/** One round: a crack and a thump. */
export function gunShot(): void {
  const ac = ctx()
  if (!ac) return
  try {
    const t = ac.currentTime, v = 0.85 + Math.random() * 0.3
    const out = smashOut(ac)
    const src = ac.createBufferSource(); src.buffer = noiseOf(ac)
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.setValueAtTime(0.9, t)
    bp.frequency.setValueAtTime(2400 * v, t); bp.frequency.exponentialRampToValueAtTime(380, t + 0.06)
    const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * v, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07)
    src.connect(bp); bp.connect(g); g.connect(out); src.start(t); src.stop(t + 0.08)
    const o = ac.createOscillator(); o.type = 'sine'
    o.frequency.setValueAtTime(110 * v, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.07)
    const og = ac.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.38, t + 0.003); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.1)
  } catch { /* silent */ }
}
