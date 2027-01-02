/**
 * triarchSound.ts - TRIARCH's engine: recordings, layered, each layer following the flight (owner, 2027-01-02: "I want
 * full quality engine sounds"; his standing rule of 2026-12-29: layered real recordings, never a synth-only final).
 * A big luxury liner crossed with a spacecraft: deep, smooth and stately. Nothing like another ship's: the Sailfin,
 * the Skiff and the Brawler are synthesised on the shared voice graph (sound/shipVoice.ts), the Cyber Hornet is one
 * turbine loop (hornet/hornetVoice.ts); this is five loops of its own and a chord.
 *
 * | Layer | What | Follows |
 * |---|---|---|
 * | the core | ships' engines heard from inside the hull: the deep drone, with its own overtones brought out so a phone's speaker keeps it | a little higher and much more open with the throttle, and at once with a push not yet answered |
 * | the pods | one turbine's whine, three times over, a hair apart and spread left to right: the three engine pods | its note: E5 at rest, then A5, C sharp 6, E6 and A6 at the four throttle steps (an A major chord, climbed), C sharp 7 on the overboost |
 * | the cores | the two Singularity cores: a hum on A, a crystal bowl held on A3, a singing glass on C sharp; twice, a hair apart, one on each side, so they beat slowly | faint and always there; never re-pitched, so the pods' notes are in tune with it |
 * | the air | air over the hull, and the thrusters: a slide fires on the side the ship is pushed from, a rise or a sink under it | the speed; the slide and the lift |
 * | the overboost | a roar with a shimmer of rubbed crystal over it, between a catch and a let-go that are sounds of their own | the afterburner, 0 to 1 |
 *
 * It is driven exactly as the shared voice is (shipVoice.ts input): what the engine is asked for leads what the ship is
 * doing (`drive` = 0.6 of the speed and 0.4 of the speed asked), and it opens further while the two differ (`push`).
 * Getting in and out are the ship's own two notes, A and C sharp, up for in and down for out, over the cores spinning
 * up and down.
 *
 * Behind the same four calls the flight side makes of every ship (shipSound.ts ShipSound) and the same gates: MUTE ALL,
 * Sound effects, TV, a hidden page; parked it idles quietly, held in a parking orbit it is silent. A failure is silent:
 * a sound never stops the ship.
 */

import { audioContext, wantSound } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { PARKED_LEVEL, shipSoundAllowed, voiceInputOf, type ShipSound } from './shipSound'
import type { VoiceInput } from './shipVoice'
import { LOOP_PAD_S, PRISM_FILES, TRIARCH_LOOPS, TRIARCH_SHOTS, triarchFile, triarchFiles, type TriarchLoop, type TriarchShot } from './triarchFiles'

/** How loud the whole engine is, 0 to 1 (set by measurement against the Brawler and the Sailfin: scripts/triarch-sound.mjs). */
export const TRIARCH_LEVEL = 0.55

/** Its top throttle step as a share of its overboost (shipDef.ts TRIARCH: 128 of 192). */
export const TRIARCH_CRUISE = 128 / 192

/**
 * The pods' note, semitones above its resting note (E5), by how far the throttle is open, 0 to 1: the four steps stand
 * on A5, C sharp 6, E6 and A6. The loop's own speed is E6 (WHINE_HOME); the overboost carries it on to C sharp 7.
 */
export const WHINE_NOTES: ReadonlyArray<readonly [number, number]> = [[0, 0], [0.25, 5], [0.5, 9], [0.75, 12], [1, 17]]
export const WHINE_HOME = 12
export const WHINE_BOOST = 4

/** The three pods: how far each is tuned off the note, and where it sits, left (-1) to right. */
export const PODS: ReadonlyArray<{ tune: number; pan: number }> = [{ tune: 1, pan: 0 }, { tune: 1.0042, pan: -0.5 }, { tune: 0.9963, pan: 0.5 }]
/** The two cores: the same, and where in the loop each starts, as a share of it. */
export const CORES: ReadonlyArray<{ tune: number; pan: number; at: number }> = [{ tune: 1, pan: -0.55, at: 0 }, { tune: 1.0028, pan: 0.55, at: 0.5 }]

/** Getting in: the engine rises from this share of its pitch, over this long, s, starting this long after the seat is taken. */
export const LIFE = { from: 0.55, s: 1.9, after: 0.2 }
/** Getting out: how long until nothing is left sounding, s (the seat-out sound's own length and a little). */
export const EXIT_S = 2.9

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)

/** The pods' note at throttle `g` (0 to 1), semitones above rest. */
export function whineSemis(g: number): number {
  const x = clamp01(g)
  for (let i = 1; i < WHINE_NOTES.length; i++) {
    const [x1, s1] = WHINE_NOTES[i]
    if (x <= x1) { const [x0, s0] = WHINE_NOTES[i - 1]; return s0 + ((s1 - s0) * (x - x0)) / (x1 - x0) }
  }
  return WHINE_NOTES[WHINE_NOTES.length - 1][1]
}

/** What every layer is set to for a moment of flight. Plain numbers, for the checks. */
export interface TriarchMix {
  core: { rate: number; cut: number; gain: number }
  /** The pods: the note's speed (each pod's is this times its own tune and the spread), the tone, how loud each is. */
  pods: { rate: number; spread: number; cut: number; gain: number }
  cores: { rate: number; gain: number }
  air: { cut: number; gain: number; side: number; sidePan: number; belly: number; bellyHz: number }
  boost: { rate: number; cut: number; gain: number }
}

export function triarchMix(v: VoiceInput): TriarchMix {
  const s = clamp01(v.speed), a = clamp01(v.asked), b = clamp01(v.burn)
  const strain = clamp01(v.strain), strafe = Math.max(-1, Math.min(1, v.strafe || 0)), lift = Math.max(-1, Math.min(1, v.lift || 0))
  // What the engine is being asked for leads what the ship is doing: a push is heard at once (shipVoice.ts).
  const drive = 0.6 * s + 0.4 * a
  const push = Math.max(0, a - s)
  // The throttle's own range, 0 to 1 at the top step; past it, how far into the overboost's speed.
  const g = Math.min(1, drive / TRIARCH_CRUISE), over = clamp01((drive - TRIARCH_CRUISE) / (1 - TRIARCH_CRUISE))
  const semis = whineSemis(g) + WHINE_BOOST * over
  return {
    core: {
      rate: 0.9 + 0.16 * g + 0.1 * over + 0.02 * lift,
      cut: 420 + 1600 * Math.pow(g, 1.3) + 1500 * push + 1900 * b,
      gain: 0.24 + 0.66 * g + 0.25 * push + 0.15 * b + 0.12 * strain,
    },
    pods: {
      rate: Math.pow(2, (semis - WHINE_HOME) / 12),
      // Flung about, the pods pull apart a little: the hull working.
      spread: 1 + 1.5 * strain,
      cut: 1500 + 8500 * g + 4000 * push + 5000 * b,
      gain: 0.035 + 0.255 * Math.pow(g, 0.9) + 0.12 * push + 0.05 * b,
    },
    cores: { rate: 1, gain: 0.2 + 0.18 * g + 0.14 * b },
    air: {
      cut: 500 + 3600 * s,
      gain: 0.42 * Math.pow(s, 1.4),
      // A thruster fires on the side the ship is pushed from.
      side: 0.3 * Math.abs(strafe), sidePan: strafe > 0 ? -0.7 : 0.7,
      belly: 0.3 * Math.abs(lift), bellyHz: lift >= 0 ? 760 : 560,
    },
    boost: { rate: 0.86 + 0.24 * b, cut: 600 + 6400 * b, gain: 1.15 * Math.pow(b, 1.2) },
  }
}

export type TriarchBuffers = Partial<Record<TriarchLoop | TriarchShot, AudioBuffer | null>>

/** The engine as a graph: what the wrapper below drives in the app, and what the checks render offline. */
export interface TriarchVoice {
  input(v: VoiceInput, when?: number): void
  enter(when?: number): void
  /** The voice goes down; gives the seconds until it is silent. stop() after that. */
  exit(when?: number): number
  stop(): void
  nodeCount(): number
  readonly stopped: boolean
}

/** Build TRIARCH's engine on `ac`, sounding into `dest`. Silent until enter(). A layer whose file has not come is left out. */
export function buildTriarchVoice(ac: BaseAudioContext, bufs: TriarchBuffers, dest: AudioNode): TriarchVoice {
  const nodes = new Set<AudioNode>(), sources: AudioBufferSourceNode[] = []
  const keep = <T extends AudioNode>(n: T): T => { nodes.add(n); return n }
  const gain = (v: number): GainNode => { const g = keep(ac.createGain()); g.gain.value = v; return g }
  const low = (hz: number, type: BiquadFilterType = 'lowpass', q = 0.707): BiquadFilterNode => { const f = keep(ac.createBiquadFilter()); f.type = type; f.frequency.value = hz; f.Q.value = q; return f }
  const pan = (p: number): StereoPannerNode => { const n = keep(ac.createStereoPanner()); n.pan.value = p; return n }
  const loop = (name: TriarchLoop, at = 0): AudioBufferSourceNode | null => {
    const buf = bufs[name]
    if (!buf) return null
    const src = keep(ac.createBufferSource()), len = TRIARCH_LOOPS[name].s
    src.buffer = buf
    src.loop = true
    src.loopStart = LOOP_PAD_S
    src.loopEnd = Math.min(LOOP_PAD_S + len, buf.duration)
    sources.push(src)
    starts.push(LOOP_PAD_S + len * at)
    return src
  }
  const starts: number[] = []

  // The whole voice: everything that follows the flight through the seat's fade; the sounds of a moment past it.
  const comp = keep(ac.createDynamicsCompressor())
  comp.threshold.value = -10; comp.knee.value = 10; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2
  const out = gain(TRIARCH_LEVEL), seat = gain(0.0001), bus = gain(1), shots = gain(1)
  bus.connect(seat); seat.connect(comp); shots.connect(comp); comp.connect(out); out.connect(dest)

  const core = loop('core'), coreTone = low(300), coreOut = gain(0)
  if (core) { core.connect(coreTone); coreTone.connect(coreOut); coreOut.connect(bus) }

  const podTone = low(1500), podOut = gain(0)
  const pods = PODS.map((p, i) => {
    const src = loop('turbine', i / PODS.length)
    if (src) { const where = pan(p.pan); src.connect(where); where.connect(podTone) }
    return src
  })
  podTone.connect(podOut); podOut.connect(bus)

  const coresOut = gain(0)
  const cores = CORES.map((c) => {
    const src = loop('cores', c.at)
    if (src) { const where = pan(c.pan); src.connect(where); where.connect(coresOut) }
    return src
  })
  coresOut.connect(bus)

  const air = loop('air'), airTone = low(500), airOut = gain(0)
  const sideTone = low(1100, 'bandpass', 1.1), sideOut = gain(0), sidePan = pan(0)
  const bellyTone = low(760, 'bandpass', 1.1), bellyOut = gain(0)
  if (air) {
    air.connect(airTone); airTone.connect(airOut); airOut.connect(bus)
    air.connect(sideTone); sideTone.connect(sideOut); sideOut.connect(sidePan); sidePan.connect(bus)
    air.connect(bellyTone); bellyTone.connect(bellyOut); bellyOut.connect(bus)
  }

  const boost = loop('boost'), boostTone = low(600), boostOut = gain(0)
  if (boost) { boost.connect(boostTone); boostTone.connect(boostOut); boostOut.connect(bus) }

  let started = false, stopped = false, burning = false, live = 0
  /** When the seat was taken, on the context's clock; and, once left, when. */
  let enteredAt = Number.NEGATIVE_INFINITY, leftAt = Number.POSITIVE_INFINITY
  const set = (p: AudioParam, v: number, t: number, tc: number): void => { p.setTargetAtTime(v, t, tc) }

  const cuts = new Set<() => void>()
  /** A sound of a moment: its nodes are let go when it ends, or at stop(). */
  const shot = (name: TriarchShot, t: number): void => {
    const buf = bufs[name]
    if (!buf) return
    const src = ac.createBufferSource(), g = ac.createGain()
    src.buffer = buf
    g.gain.value = TRIARCH_SHOTS[name].level
    src.connect(g); g.connect(shots)
    live += 2
    let gone = false
    const release = (): void => {
      if (gone) return
      gone = true
      live -= 2
      cuts.delete(release)
      try { src.stop() } catch { /* ended */ }
      try { src.disconnect(); g.disconnect() } catch { /* gone */ }
    }
    cuts.add(release)
    src.onended = release
    src.start(t)
  }

  /** How far the engine has come to life, 0 to 1, at `t`: rising after the seat is taken, falling once it is left. */
  const lifeAt = (t: number): number => {
    if (t >= leftAt) return Math.max(0, 1 - (t - leftAt) / 1.4)
    return clamp01((t - enteredAt - LIFE.after) / LIFE.s)
  }

  return {
    get stopped() { return stopped },
    input(v, when) {
      if (stopped) return
      const t = Math.max(when ?? ac.currentTime, ac.currentTime)
      const m = triarchMix(v), life = LIFE.from + (1 - LIFE.from) * lifeAt(t)
      if (core) set(core.playbackRate, m.core.rate * life, t, 0.14)
      set(coreTone.frequency, m.core.cut, t, 0.05); set(coreOut.gain, m.core.gain, t, 0.08)
      // The turbines have weight: their note glides to where it is asked, it never jumps.
      pods.forEach((src, i) => { if (src) set(src.playbackRate, m.pods.rate * (1 + (PODS[i].tune - 1) * m.pods.spread) * life, t, 0.22) })
      set(podTone.frequency, Math.min(m.pods.cut, ac.sampleRate / 2 - 100), t, 0.06); set(podOut.gain, m.pods.gain, t, 0.09)
      cores.forEach((src, i) => { if (src) set(src.playbackRate, m.cores.rate * CORES[i].tune * (0.5 + 0.5 * life), t, 0.2) })
      set(coresOut.gain, m.cores.gain, t, 0.15)
      set(airTone.frequency, m.air.cut, t, 0.12); set(airOut.gain, m.air.gain, t, 0.12)
      set(sideOut.gain, m.air.side, t, 0.03); set(sidePan.pan, m.air.sidePan, t, 0.03)
      set(bellyOut.gain, m.air.belly, t, 0.03); set(bellyTone.frequency, m.air.bellyHz, t, 0.03)
      if (boost) set(boost.playbackRate, m.boost.rate, t, 0.12)
      set(boostTone.frequency, m.boost.cut, t, 0.1); set(boostOut.gain, m.boost.gain, t, 0.09)
      // The overboost catches and lets go as sounds of their own, once each (as every ship's afterburner does).
      const b = clamp01(v.burn)
      if (!burning && b > 0.12) { burning = true; shot('boostIn', t) }
      else if (burning && b < 0.05) { burning = false; if (t < leftAt) shot('boostOut', t) }
    },
    enter(when) {
      if (stopped) return
      const t = Math.max(when ?? ac.currentTime, ac.currentTime)
      if (!started) { started = true; sources.forEach((s, i) => s.start(t, starts[i])) }
      enteredAt = t; leftAt = Number.POSITIVE_INFINITY
      seat.gain.cancelScheduledValues(t); seat.gain.setValueAtTime(Math.max(0.0001, seat.gain.value), t)
      seat.gain.setValueAtTime(0.0001, t + LIFE.after); seat.gain.exponentialRampToValueAtTime(1, t + LIFE.after + LIFE.s)
      shot('seatIn', t)
    },
    exit(when) {
      if (stopped) return 0
      const t = Math.max(when ?? ac.currentTime, ac.currentTime)
      burning = false
      leftAt = t
      shot('seatOut', t)
      // The cores spin down under the two notes: every loop falls in pitch as it fades.
      for (const src of sources) { src.playbackRate.cancelScheduledValues(t); src.playbackRate.setTargetAtTime(src.playbackRate.value * 0.5, t, 0.6) }
      seat.gain.cancelScheduledValues(t); seat.gain.setValueAtTime(Math.max(0.0001, seat.gain.value), t); seat.gain.setTargetAtTime(0, t + 0.15, 0.35)
      return EXIT_S
    },
    stop() {
      if (stopped) return
      stopped = true
      for (const s of sources) { try { if (started) s.stop() } catch { /* never started */ } }
      for (const n of nodes) { try { n.disconnect() } catch { /* gone */ } }
      nodes.clear(); sources.length = 0
      for (const cut of [...cuts]) cut()
    },
    nodeCount() { return nodes.size + live },
  }
}

/** The engine's files on `ac`. */
export const triarchBuffers = (ac: BaseAudioContext): Promise<TriarchBuffers> => triarchFiles(ac, {
  ...(Object.fromEntries(Object.entries(TRIARCH_LOOPS).map(([k, l]) => [k, l.file])) as Record<TriarchLoop, string>),
  ...(Object.fromEntries(Object.entries(TRIARCH_SHOTS).map(([k, s]) => [k, s.file])) as Record<TriarchShot, string>),
})

/** How often the voice is sent the flight, and the app's switches are read, a second (as shipSound.ts). */
const SEND_HZ = 30
const GATE_HZ = 5
/** How long before a seated ship with no voice tries for one again, ms. */
const RETRY_MS = 1000

interface Live { ac: AudioContext; voice: TriarchVoice | null; gate: GainNode; open: boolean; hushed: boolean; docked: boolean; meter: AnalyserNode | null; onState: () => void; onVisible: () => void; timer: ReturnType<typeof setTimeout> | null }

/** TRIARCH's sound for the flight side (lib/ships/flight.ts ShipSound), on the app's one audio context. */
export function makeTriarchSound(): ShipSound {
  let live: Live | null = null
  let last: VoiceInput | null = null
  let sentAt = -1, gatedAt = -1, triedAt = -Infinity
  let hushed = false, docked = false
  const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now())

  const gate = (l: Live, force = false): void => {
    const open = shipSoundAllowed()
    if (open === l.open && hushed === l.hushed && docked === l.docked && !force) return
    const easeDock = docked !== l.docked
    l.open = open; l.hushed = hushed; l.docked = docked
    const t = l.ac.currentTime
    l.gate.gain.cancelScheduledValues(t)
    // Docked: down to silence over about a second and a half, and back as slowly when it leaves.
    l.gate.gain.setTargetAtTime(open && !docked ? (hushed ? PARKED_LEVEL : 1) : 0, t, easeDock ? 0.5 : hushed ? 0.25 : 0.04)
  }

  const end = (): void => {
    const l = live
    if (!l) return
    live = null
    last = null
    if (l.timer) clearTimeout(l.timer)
    l.ac.removeEventListener?.('statechange', l.onState)
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', l.onVisible)
    l.voice?.stop()
    try { l.gate.disconnect() } catch { /* gone */ }
    try { l.meter?.disconnect() } catch { /* gone */ }
  }

  const api: ShipSound = {
    enter(state) {
      // Back in before the last exit had wound down: start clean.
      if (live) end()
      const ac = audioContext()
      if (!ac || ac.state === 'closed') return
      try {
        wantSound()
        wakeAudio(ac)
        const g = ac.createGain()
        g.gain.value = 0
        g.connect(ac.destination)
        const l: Live = {
          ac, voice: null, gate: g, open: false, hushed: false, docked: false, meter: null, timer: null,
          // Running again after the browser held it back: the gate and the flight are sent again, on the new clock.
          onState: () => { if (live === l && ac.state === 'running') { gate(l, true); if (last) l.voice?.input(last) } },
          onVisible: () => { if (live !== l) return; gate(l); if (document.visibilityState === 'visible') wakeAudio(ac) },
        }
        ac.addEventListener?.('statechange', l.onState)
        if (typeof document !== 'undefined') document.addEventListener('visibilitychange', l.onVisible)
        live = l
        gate(l, true)
        if (state) last = voiceInputOf(state)
        sentAt = gatedAt = triedAt = now()
        // The engine comes up when its files have (at once, from the second time on); the laser's are asked for too.
        void triarchBuffers(ac).then((bufs) => {
          if (live !== l || l.timer || l.voice) return
          try {
            l.voice = buildTriarchVoice(ac, bufs, l.gate)
            if (last) l.voice.input(last)
            l.voice.enter()
          } catch { l.voice = null }
        })
        for (const file of Object.values(PRISM_FILES)) void triarchFile(ac, file)
      } catch { end() }
    },
    update(state) {
      hushed = state.parked === true
      docked = state.docked === true
      // The safety net every ship has (shipSound.ts): whoever is seated has a sound.
      const ac = live ? audioContext() : null
      if (state.seated && (!live || (!live.timer && (live.ac.state === 'closed' || (ac !== null && ac !== live.ac))))) {
        const t = now()
        if (t - triedAt < RETRY_MS) return
        triedAt = t
        api.enter(state)
        if (!live) return
      }
      const l = live
      if (!l || l.timer) return
      try {
        const t = now()
        if (t - gatedAt >= 1000 / GATE_HZ) { gatedAt = t; gate(l) }
        if (t - sentAt < 1000 / SEND_HZ) return
        sentAt = t
        last = voiceInputOf(state)
        if (l.ac.state === 'running') l.voice?.input(last)
      } catch { /* never in the ship's way */ }
    },
    exit() {
      const l = live
      if (!l || l.timer) return
      // Held back, or never come up: nothing would be heard. Stop now.
      if (l.ac.state !== 'running' || !l.voice) { end(); return }
      let tail = 0
      try { tail = l.voice.exit() } catch { /* stopped below */ }
      l.timer = setTimeout(() => { if (live === l) end() }, Math.ceil(tail * 1000) + 100)
    },
    dispose() { end() },
    nodeCount() { return live ? (live.voice?.nodeCount() ?? 0) + 1 + (live.meter ? 1 : 0) : 0 },
    meter() {
      const l = live
      if (!l) return 0
      try {
        if (!l.meter) { l.meter = l.ac.createAnalyser(); l.meter.fftSize = 2048; l.gate.connect(l.meter) }
        const buf = new Float32Array(l.meter.fftSize)
        l.meter.getFloatTimeDomainData(buf)
        let sum = 0
        for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
        return Math.sqrt(sum / buf.length)
      } catch { return 0 }
    },
  }
  return api
}

/** TRIARCH's sound. */
export const triarchSound: ShipSound = makeTriarchSound()
