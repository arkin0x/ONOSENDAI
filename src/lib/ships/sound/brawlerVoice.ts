/**
 * brawlerVoice.ts - the Brawler's own engine (owner, 2026-12-28: "mean, grumbly, and awesome"; the brief is
 * onosendai/ships/ship3-design-2026-12-28/DESIGN.md, its sound section). A graph of its own, not a flavour of the other
 * ships' (sound/shipVoice.ts), on the same ShipVoice terms, so shipSound.ts drives it as it drives theirs. All of it made
 * here from oscillators and noise; no recording.
 *
 *   SUB      a sine about 34 Hz and one a slightly flat octave over it, under a low-pass at 90: the weight you feel
 *   GRUMBLE  two saws about 55 Hz a few cents apart, one each side, driven hard into a low-pass at 220, chopped by THE
 *            LOPE: seven pulses a turn, one missing and one late, nine turns a second at idle rising to twenty six
 *            with the throttle asked, the gaps closing as it rises, so it lopes at rest and roars when pushed
 *   GROWL    band noise and a square an octave up, through a resonant low-pass that follows the throttle asked and
 *            the speed reached, opening an octave while the ship is still catching up (a heavy ship strains to its
 *            step), its level coming up over most of a second
 *   TURBO    a narrow band of noise from 900 Hz to 2.4 kHz with the speed reached; a falling sigh when the throttle drops
 *   RATTLE   two plate resonances, 310 and 470 Hz, struck by the lope, heard only between a fifth and three fifths of the throttle
 *   CORE     the Singularity core's slow pulse under it all
 *   BURN     the afterburner lights with a cough and a pitch drop, roars while held, spools down for a second and a half
 *            with two late pops
 *   BRAKE    two or three low coughs with a pitch drop as the speed comes down hard
 *   STRAFE   a cough on the side pushed toward, and a hiss
 *   STRAIN   a resonant band near 140 Hz that bends down as the ship is flung about
 *   IN       a rising fourth, 65 to 87 Hz, a latch's clunk and a seal's hiss; OUT a falling fourth, the lope stumbling to
 *            a stop, one tick
 *
 * The fixed graph is some sixty nodes; each cough, pop and hiss is a few nodes made for it and let go when it ends.
 */

import type { CoreSound } from './coreIn'
import type { ShipVoice, VoiceInput } from './shipVoice'

const clamp = (v: number, lo: number, hi: number): number => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo)

/** The numbers that make it this ship's, for the demo's measures and the tests. */
export const BRAWLER_SOUND = {
  subHz: 34,
  grumbleHz: 55,
  /** Lope turns a second at idle and with the throttle fully asked. */
  lope: [9, 26] as const,
  /** Pulses a turn (one of them missing, one late). */
  pulses: 7,
  turbo: [900, 2400] as const,
  rattle: [310, 470] as const,
  strainHz: 140,
  fourth: [65, 87] as const,
  level: 0.5,
} as const

function mulberry32(seed: number): () => number { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }

const kept = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>()
function keep(ac: BaseAudioContext, key: string, make: () => AudioBuffer): AudioBuffer {
  let m = kept.get(ac)
  if (!m) kept.set(ac, m = new Map())
  let b = m.get(key)
  if (!b) m.set(key, b = make())
  return b
}

/** Two seconds of noise that loops with no seam, white or brown. */
function noise(ac: BaseAudioContext, brown: boolean): AudioBuffer {
  return keep(ac, `noise ${brown}`, () => {
    const n = Math.max(1, Math.floor(ac.sampleRate * 2)), fade = Math.floor(n / 8)
    const rand = mulberry32(brown ? 77 : 41)
    const y = new Float32Array(n + fade)
    let last = 0
    for (let i = 0; i < y.length; i++) { const w = rand() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; y[i] = last * 3.5 } else y[i] = w }
    const buf = ac.createBuffer(1, n, ac.sampleRate)
    const out = buf.getChannelData(0)
    for (let i = 0; i < n; i++) out[i] = y[i + fade]
    for (let j = 0; j < fade; j++) { const t = j / fade; out[n - fade + j] = out[n - fade + j] * (1 - t) + y[j] * t }
    return buf
  })
}

/**
 * The lope: one turn of seven pulses, the fifth missing and the third late, each a quick swell and a slower fall, as a
 * loop a second long (played faster for more turns a second: its playbackRate is the turns a second).
 */
export function lopeShape(n: number): Float32Array {
  const out = new Float32Array(n)
  const P = BRAWLER_SOUND.pulses
  for (let k = 0; k < P; k++) {
    if (k === 4) continue
    const at = (k + (k === 2 ? 0.35 : 0)) / P
    const amp = k === 0 ? 1 : 0.8 + 0.05 * (k % 3)
    for (let i = 0; i < n; i++) {
      let d = i / n - at
      if (d < 0) d += 1
      const w = d * P
      if (w < 1) out[i] = Math.max(out[i], amp * (w < 0.12 ? w / 0.12 : Math.exp(-(w - 0.12) * 4.5)))
    }
  }
  return out
}

function lopeBuffer(ac: BaseAudioContext): AudioBuffer {
  return keep(ac, 'lope', () => {
    const n = Math.max(7, Math.floor(ac.sampleRate))
    const buf = ac.createBuffer(1, n, ac.sampleRate)
    buf.getChannelData(0).set(lopeShape(n))
    return buf
  })
}

function driveCurve(k: number): Float32Array<ArrayBuffer> {
  const c = new Float32Array(new ArrayBuffer(1024 * 4))
  for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k) }
  return c
}

/** Build the Brawler's voice on `ac`, sounding into `dest`. Silent until enter(). */
export function buildBrawlerVoice(ac: BaseAudioContext, dest: AudioNode): ShipVoice {
  const S = BRAWLER_SOUND
  const nodes: AudioNode[] = []
  const sources: Array<AudioScheduledSourceNode> = []
  const once = new Set<AudioNode>()
  const add = <T extends AudioNode>(n: T): T => { nodes.push(n); return n }
  const osc = (type: OscillatorType, hz: number): OscillatorNode => { const o = add(ac.createOscillator()); o.type = type; o.frequency.value = hz; sources.push(o); return o }
  const gain = (v: number): GainNode => { const g = add(ac.createGain()); g.gain.value = v; return g }
  const filter = (type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode => { const f = add(ac.createBiquadFilter()); f.type = type; f.frequency.value = hz; f.Q.value = q; return f }
  const loop = (buf: AudioBuffer): AudioBufferSourceNode => { const s = add(ac.createBufferSource()); s.buffer = buf; s.loop = true; sources.push(s); return s }
  const pan = (v: number): StereoPannerNode => { const p = add(ac.createStereoPanner()); p.pan.value = v; return p }

  // The whole voice: a gate for in and out, a gentle limiter, the level.
  const master = gain(0)
  const limit = add(ac.createDynamicsCompressor())
  limit.threshold.value = -10; limit.knee.value = 8; limit.ratio.value = 4; limit.attack.value = 0.005; limit.release.value = 0.2
  const level = gain(S.level)
  master.connect(limit); limit.connect(level); level.connect(dest)

  // SUB
  const sub1 = osc('sine', S.subHz), sub2 = osc('sine', S.subHz * 2 * 0.985)
  const subMix = gain(0.55), sub2g = gain(0.35), subLp = filter('lowpass', 90)
  sub1.connect(subMix); sub2.connect(sub2g); sub2g.connect(subMix); subMix.connect(subLp); subLp.connect(master)

  // THE LOPE: its shape, played at so many turns a second, opening the grumble's gate (and striking the rattle).
  const lope = loop(lopeBuffer(ac))
  lope.playbackRate.value = S.lope[0]
  const lopeDepth = gain(0.85)
  lope.connect(lopeDepth)

  // GRUMBLE
  const saws = [osc('sawtooth', S.grumbleHz), osc('sawtooth', S.grumbleHz)]
  saws[0].detune.value = -7; saws[1].detune.value = 7
  const shaper = add(ac.createWaveShaper()); shaper.curve = driveCurve(3.2)
  const grumbleIn = gain(0.5), grumbleLp = filter('lowpass', 220, 1.4), grumbleVca = gain(0.15), grumbleLevel = gain(0.55)
  saws.forEach((s, i) => { const p = pan(i ? 0.35 : -0.35); s.connect(p); p.connect(grumbleIn) })
  grumbleIn.connect(shaper); shaper.connect(grumbleLp); grumbleLp.connect(grumbleVca); grumbleVca.connect(grumbleLevel); grumbleLevel.connect(master)
  lopeDepth.connect(grumbleVca.gain)

  // GROWL
  const white = noise(ac, false), brown = noise(ac, true)
  const growlNoise = loop(brown), growlSq = osc('square', S.grumbleHz * 2)
  const growlBp = filter('bandpass', 260, 1.2), growlSqG = gain(0.12), growlLp = filter('lowpass', 300, 6), growlLevel = gain(0)
  growlNoise.connect(growlBp); growlBp.connect(growlLp); growlSq.connect(growlSqG); growlSqG.connect(growlLp); growlLp.connect(growlLevel); growlLevel.connect(master)

  // TURBO
  const turboNoise = loop(white), turboBp = filter('bandpass', S.turbo[0], 14), turboLevel = gain(0)
  turboNoise.connect(turboBp); turboBp.connect(turboLevel); turboLevel.connect(master)

  // RATTLE: noise struck by the lope, through two plate resonances.
  const rattleNoise = loop(white), rattleVca = gain(0), rattleLevel = gain(0)
  const lopeRattle = gain(1)
  lope.connect(lopeRattle); lopeRattle.connect(rattleVca.gain)
  rattleNoise.connect(rattleVca)
  for (const hz of S.rattle) { const f = filter('bandpass', hz, 28); rattleVca.connect(f); f.connect(rattleLevel) }
  rattleLevel.connect(master)

  // CORE: a soft pulse under it all.
  const core = osc('sine', 62), coreVca = gain(0.04), coreLfo = osc('sine', 0.8), coreDepth = gain(0.03)
  coreLfo.connect(coreDepth); coreDepth.connect(coreVca.gain); core.connect(coreVca); coreVca.connect(master)

  // BURN's roar: brown noise and a low saw through the drive, held while it burns.
  const roarNoise = loop(brown), roarSaw = osc('sawtooth', 41), roarLp = filter('lowpass', 700, 1), roarSawG = gain(0.4), roarLevel = gain(0)
  roarNoise.connect(roarLp); roarSaw.connect(roarSawG); roarSawG.connect(roarLp); roarLp.connect(roarLevel); roarLevel.connect(master)

  // STRAIN
  const strainNoise = loop(brown), strainBp = filter('bandpass', S.strainHz, 9), strainLevel = gain(0)
  strainNoise.connect(strainBp); strainBp.connect(strainLevel); strainLevel.connect(master)

  // ---- the one-shots: a few nodes each, let go when they end
  const shot = (start: number, len: number, build: (out: GainNode) => AudioScheduledSourceNode[], side = 0): void => {
    const out = ac.createGain(); out.gain.value = 0
    const p = ac.createStereoPanner(); p.pan.value = clamp(side, -1, 1)
    out.connect(p); p.connect(master)
    const made = build(out)
    once.add(out); once.add(p)
    let left = made.length
    for (const s of made) {
      once.add(s)
      s.onended = () => {
        once.delete(s)
        try { s.disconnect() } catch { /* gone */ }
        if (--left <= 0) { for (const n of [out, p]) { once.delete(n); try { n.disconnect() } catch { /* gone */ } } }
      }
      s.start(start); s.stop(start + len + 0.05)
    }
  }
  /** A low cough: a burst of noise through a closing low-pass with a falling thump under it. */
  const cough = (t: number, loud: number, lpHz: number, hz: number, side = 0, len = 0.07): void => shot(t, len + 0.08, (out) => {
    const n = ac.createBufferSource(); n.buffer = brown
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(lpHz, t); lp.frequency.exponentialRampToValueAtTime(Math.max(60, lpHz * 0.35), t + len)
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(hz, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, hz * 0.55), t + len)
    const og = ac.createGain(); og.gain.value = 0.7
    n.connect(lp); lp.connect(out); o.connect(og); og.connect(out)
    once.add(lp); once.add(og)
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(loud, t + 0.008); out.gain.exponentialRampToValueAtTime(0.001, t + len + 0.06)
    return [n, o]
  }, side)
  /** A hiss: high noise, falling away. */
  const hiss = (t: number, loud: number, len: number, side = 0, hz = 3000): void => shot(t, len, (out) => {
    const n = ac.createBufferSource(); n.buffer = white
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = hz
    n.connect(hp); hp.connect(out); once.add(hp)
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(loud, t + 0.02); out.gain.exponentialRampToValueAtTime(0.001, t + len)
    return [n]
  }, side)
  /** A tone: a filtered saw at `hz` for `len` seconds. */
  const tone = (t: number, hz: number, len: number, loud: number): void => shot(t, len, (out) => {
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = hz * 4
    o.connect(lp); lp.connect(out); once.add(lp)
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(loud, t + 0.03); out.gain.setTargetAtTime(0, t + len * 0.6, len * 0.15)
    return [o]
  })
  /** A tick: a click of high noise. */
  const tick = (t: number, loud: number): void => hiss(t, loud, 0.025, 0, 5000)

  let up = false, stopped = false, started = false, last: VoiceInput | null = null, burnLit = false, braking = false, strafeSide = 0, lastSigh = -Infinity, lastBrake = -Infinity
  const now = (when?: number): number => (when !== undefined && Number.isFinite(when) ? when : ac.currentTime)
  const set = (p: AudioParam, v: number, t: number, tau: number): void => { p.cancelScheduledValues(t); p.setTargetAtTime(v, t, tau) }

  const voice: ShipVoice = {
    input(v, when) {
      if (stopped) return
      const t = now(when)
      const speed = clamp(v.speed, 0, 1), asked = clamp(v.asked, 0, 1), burn = clamp(v.burn, 0, 1)
      const strafe = clamp(v.strafe, -1, 1), strain = clamp(v.strain, 0, 1)
      // Still catching up with what is asked: the growl opens and strains.
      const gap = clamp((asked - speed) * 4, 0, 1)
      const push = Math.max(asked, burn)
      if (up) {
        set(lope.playbackRate, S.lope[0] + (S.lope[1] - S.lope[0]) * push, t, 0.25)
        // The gaps close as it is pushed: the gate opens wider between the pulses.
        const depth = 0.85 - 0.55 * push
        set(lopeDepth.gain, depth, t, 0.2)
        set(grumbleVca.gain, 1 - depth, t, 0.2)
      }
      set(grumbleLp.frequency, 220 + 520 * push + 200 * burn, t, 0.15)
      set(sub1.frequency, S.subHz * (1 + 0.22 * speed), t, 0.4)
      set(sub2.frequency, S.subHz * 2 * 0.985 * (1 + 0.22 * speed), t, 0.4)
      for (const s of saws) set(s.frequency, S.grumbleHz * (1 + 0.35 * speed + 0.15 * burn), t, 0.3)
      set(growlSq.frequency, S.grumbleHz * 2 * (1 + 0.35 * speed), t, 0.3)
      const open = (300 + 1100 * (0.6 * asked + 0.4 * speed)) * (1 + gap)
      set(growlLp.frequency, open, t, 0.12)
      set(growlLevel.gain, 0.04 + 0.32 * (0.6 * asked + 0.4 * speed) + 0.12 * gap, t, 0.3)
      set(turboBp.frequency, S.turbo[0] + (S.turbo[1] - S.turbo[0]) * speed, t, 0.2)
      set(turboLevel.gain, 0.025 + 0.13 * speed, t, 0.2)
      // The rattle only in the middle of the throttle.
      const mid = clamp(1 - Math.abs(asked - 0.4) / 0.2, 0, 1)
      set(rattleLevel.gain, 0.5 * mid, t, 0.15)
      set(roarLevel.gain, 0.5 * burn, t, burn > (last?.burn ?? 0) ? 0.08 : 0.5)
      set(roarLp.frequency, 500 + 900 * burn, t, 0.2)
      set(strainBp.frequency, S.strainHz * (1 - 0.25 * strain), t, 0.15)
      set(strainLevel.gain, 0.35 * strain, t, 0.15)
      if (up && last) {
        // The burn lights: a cough and a pitch drop. Let go: two late pops as it spools down.
        if (burn > 0.3 && !burnLit) { burnLit = true; cough(t, 0.9, 900, 95, 0, 0.06) }
        else if (burn < 0.1 && burnLit) { burnLit = false; cough(t + 0.6, 0.35, 700, 70, -0.3, 0.05); cough(t + 1.1, 0.3, 700, 64, 0.3, 0.05) }
        // Coming down hard: two or three low coughs.
        const brake = speed - asked > 0.12
        if (brake && !braking && t - lastBrake > 0.8) { lastBrake = t; for (let i = 0; i < (speed > 0.6 ? 3 : 2); i++) cough(t + i * 0.13, 0.55, 500, 80 - i * 6, 0, 0.07) }
        braking = brake
        // The throttle dropped: the turbo's falling sigh.
        if (asked < last.asked - 0.1 && t - lastSigh > 0.5) {
          lastSigh = t
          shot(t, 0.7, (out) => {
            const n = ac.createBufferSource(); n.buffer = white
            const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 10
            bp.frequency.setValueAtTime(S.turbo[0] + (S.turbo[1] - S.turbo[0]) * speed, t); bp.frequency.exponentialRampToValueAtTime(400, t + 0.65)
            n.connect(bp); bp.connect(out); once.add(bp)
            out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(0.25, t + 0.04); out.gain.exponentialRampToValueAtTime(0.001, t + 0.65)
            return [n]
          })
        }
        // A push to one side: a cough on that side and a hiss.
        const side = strafe > 0.3 ? 1 : strafe < -0.3 ? -1 : 0
        if (side !== 0 && side !== strafeSide) { cough(t, 0.4, 600, 90, side * 0.8, 0.05); hiss(t + 0.02, 0.12, 0.3, side * 0.8, 2200) }
        strafeSide = side
      }
      last = { ...v }
    },
    enter(when) {
      if (stopped) return
      const t = now(when)
      if (!started) { started = true; for (const s of sources) { try { s.start(t) } catch { /* started */ } } }
      up = true
      set(master.gain, 1, t, 0.12)
      // A rising fourth, a latch's clunk, a seal's hiss.
      tone(t, S.fourth[0], 0.22, 0.25); tone(t + 0.2, S.fourth[1], 0.4, 0.25)
      cough(t + 0.55, 0.5, 300, 70, 0, 0.04)
      hiss(t + 0.6, 0.14, 0.5, 0, 2600)
    },
    exit(when) {
      const t = now(when)
      if (stopped) return 0
      up = false
      // A falling fourth; the lope stumbles slower and stops; one tick.
      tone(t, S.fourth[1], 0.2, 0.22); tone(t + 0.18, S.fourth[0], 0.35, 0.22)
      lope.playbackRate.cancelScheduledValues(t)
      lope.playbackRate.setValueAtTime(S.lope[0], t)
      lope.playbackRate.linearRampToValueAtTime(3, t + 0.6)
      lope.playbackRate.linearRampToValueAtTime(0.6, t + 1.1)
      set(roarLevel.gain, 0, t, 0.2); set(growlLevel.gain, 0, t, 0.3); set(turboLevel.gain, 0, t, 0.3)
      tick(t + 1.15, 0.18)
      master.gain.cancelScheduledValues(t)
      master.gain.setTargetAtTime(0, t + 1.0, 0.12)
      return 1.8
    },
    refuel(): CoreSound | null { return null },
    stop() {
      if (stopped) return
      stopped = true
      if (started) for (const s of sources) { try { s.stop() } catch { /* never started */ } }
      for (const n of [...nodes, ...once]) { try { n.disconnect() } catch { /* gone */ } }
      for (const n of [...once]) { try { (n as AudioScheduledSourceNode).stop?.() } catch { /* done */ } }
      once.clear()
    },
    nodeCount() { return stopped ? 0 : nodes.length + once.size },
    get stopped() { return stopped },
  }
  return voice
}
