/**
 * firstVoice.ts: the Voidsiren's first voice: a plucked glass tine over a void. Made here on the spot, no file.
 *
 * A note is the pitch twice, a few cents apart so it beats slowly; a tink above six times the pitch, gone at once, what
 * makes a clamped tine a tine; a short octave of warmth; an octave below that swells in after the pluck; and the
 * thumb's own click. Low notes ring longer. Behind it a dark echo of about two and a half seconds, and a limiter so a
 * chord never clips.
 */

import { TINES, hz } from './notes'
import type { OpenVoice, TineVoice } from './voice'

/** At most this many notes ring at once: the oldest makes room. */
const MOST = 8
const CLOSE = 0.06
/** Noise that is the same every time. */
const noise = (seed: number): (() => number) => {
  let s = seed
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return (s / 4294967296) * 2 - 1 }
}

/** The echo: noise that fades and loses its top as it goes, so only the dark is left. */
function darkTail(ac: AudioContext): AudioBuffer {
  const sr = ac.sampleRate, len = Math.floor(sr * 2.7), pre = Math.floor(sr * 0.028), buf = ac.createBuffer(2, len, sr)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch), next = noise(1234 + ch * 77)
    let a = 0, b = 0
    for (let i = pre; i < len; i++) {
      const t = i / sr, k = 0.02 + 0.4 * Math.exp(-t * 5)
      a += (next() - a) * k; b += (a - b) * k
      d[i] = b * (1 - Math.exp(-(t - 0.028) * 30)) * Math.exp(-t * 1.55) * 3.2
    }
  }
  return buf
}

interface Note { out: GainNode; nodes: AudioScheduledSourceNode[]; all: AudioNode[]; over: number }

function openFirst(ac: AudioContext, dest: AudioNode): OpenVoice {
  const limit = ac.createDynamicsCompressor()
  limit.threshold.value = -12; limit.knee.value = 6; limit.ratio.value = 14; limit.attack.value = 0.002; limit.release.value = 0.18
  const master = ac.createGain(); master.gain.value = 0.8
  limit.connect(master); master.connect(dest)
  const echo = ac.createGain(), room = ac.createConvolver(), dark = ac.createBiquadFilter(), level = ac.createGain()
  room.buffer = darkTail(ac)
  dark.type = 'lowpass'; dark.frequency.value = 1500; dark.Q.value = 0.4
  level.gain.value = 1.5
  echo.connect(room); room.connect(dark); dark.connect(level); level.connect(limit)
  const thumb = ac.createBuffer(1, Math.floor(ac.sampleRate * 0.03), ac.sampleRate)
  { const d = thumb.getChannelData(0), next = noise(99); for (let i = 0; i < d.length; i++) d[i] = next() }

  let ringing: Note[] = []
  let closed = false
  const letGo = (n: Note): void => { for (const x of n.all) { try { x.disconnect() } catch { /* gone */ } } ringing = ringing.filter((r) => r !== n) }
  const cut = (n: Note, now: number): void => {
    n.out.gain.setTargetAtTime(0, now, 0.012)
    for (const s of n.nodes) { try { s.stop(now + 0.08) } catch { /* done */ } }
  }

  return {
    pluck(index, when, vel) {
      if (closed) return
      while (ringing.length >= MOST) { const oldest = ringing.shift()!; cut(oldest, ac.currentTime) }
      const f = hz(index), pos = index / (TINES - 1), ring = 1.8 - 0.9 * pos
      const out = ac.createGain(), send = ac.createGain()
      out.gain.value = vel; send.gain.value = 0.55
      out.connect(limit); out.connect(send); send.connect(echo)
      const note: Note = { out, nodes: [], all: [out, send], over: when }
      let last: AudioScheduledSourceNode | null = null
      const tone = (freq: number, peak: number, attack: number, decay: number): void => {
        const o = ac.createOscillator(), g = ac.createGain(), over = when + attack + decay
        o.type = 'sine'; o.frequency.value = freq
        g.gain.setValueAtTime(0, when)
        g.gain.linearRampToValueAtTime(peak, when + attack)
        g.gain.exponentialRampToValueAtTime(Math.max(1e-4, peak * 0.001), over)
        o.connect(g); g.connect(out); o.start(when); o.stop(over + 0.05)
        note.nodes.push(o); note.all.push(o, g)
        if (over > note.over) { note.over = over; last = o }
      }
      const cents = 2.6 - 1.2 * pos
      tone(f * 2 ** (cents / 1200), 0.3, 0.003, ring)
      tone(f * 2 ** (-cents / 1200), 0.3, 0.004, ring * 0.94)
      tone(f * 6.27, 0.075 * (1 - 0.4 * pos), 0.001, 0.055)
      tone(f * 2, 0.085, 0.003, 0.5)
      tone(f / 2, 0.11, 0.14, ring * 1.25)
      const n = ac.createBufferSource(), bp = ac.createBiquadFilter(), ng = ac.createGain()
      n.buffer = thumb
      bp.type = 'bandpass'; bp.frequency.value = 2300 + 900 * pos; bp.Q.value = 1.1
      ng.gain.setValueAtTime(0.16, when); ng.gain.exponentialRampToValueAtTime(0.0005, when + 0.018)
      n.connect(bp); bp.connect(ng); ng.connect(out); n.start(when); n.stop(when + 0.03)
      note.nodes.push(n); note.all.push(n, bp, ng)
      if (last) (last as AudioScheduledSourceNode).onended = () => letGo(note)
      ringing.push(note)
    },
    close() {
      if (closed) return
      closed = true
      const now = ac.currentTime
      master.gain.cancelScheduledValues(now)
      master.gain.setValueAtTime(master.gain.value, now)
      master.gain.linearRampToValueAtTime(0, now + CLOSE)
      for (const n of ringing) for (const s of n.nodes) { try { s.stop(now + CLOSE) } catch { /* done */ } }
      setTimeout(() => {
        for (const n of [...ringing]) letGo(n)
        for (const x of [echo, room, dark, level, limit, master]) { try { x.disconnect() } catch { /* gone */ } }
      }, CLOSE * 1000 + 60)
    },
  }
}

export const FIRST_VOICE: TineVoice = { open: openFirst, tail: 5.5 }
