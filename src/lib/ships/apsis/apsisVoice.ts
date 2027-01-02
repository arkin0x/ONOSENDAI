/**
 * apsisVoice.ts - APSIS's sound, THE ROUND (onosendai/hovercraft-2026-12-31/new-entrants-r2-2026-12-31/NOTES.md):
 * no engine note. A turbine hall heard from outside, swelling round and round, one beat for each ring the craft
 * presses into the track; the beats come quicker with speed until they run together. All of it is recordings
 * (public/audio/apsis, CREDITS.md), layered and steered here; nothing that is heard is synthesised (the beat is a
 * slow curve that only turns the recordings up and down).
 *
 * | Layer | What | How it answers |
 * |---|---|---|
 * | the swell | the cushion, always on: a mine's ventilation hall, a hydroelectric turbine, a large fan's blades | it beats: slow at rest, quicker with speed (and a little quicker at once on ACCEL), the beats shallower from 60% of the top speed and gone at the top, where it is one sound; it drifts from ear to ear with each beat; louder and brighter when the cushion is squeezed |
 * | the rough swell | the same hall's upper air | comes in as the cushion is squeezed, beating with the swell |
 * | the thrust | the ventilation hall at full power and a dam's spillway, low-passed | its gain and its brightness follow ACCEL's spool at once, and it beats a little with the swell |
 * | the rush | desert wind | silent under RUSH_FROM gibsons a second, full at the top speed |
 * | the airbrakes | a chunk as a panel opens (a mechanical clank, then a boot shut on its strut), and a woosh of air while it is out (an air vent, a ventilation outlet), low-passed (APSIS_WOOSH) | each panel in its own ear; the woosh is silent folded, low and soft a little out, fuller and higher fully out, and only at speed |
 * | the lip | metal dragged on metal | while the hull scrapes a wall's lip, on that side |
 * | one-shots | the start (a helicopter's turbine spooling up), a landing (the swell sagging under it), a jump | once each |
 *
 * The player under it (makeHoverVoice) is shared with NOCTURNE (nocturne/nocturneVoice.ts): loops, each with its own
 * low-pass, side and beat, steered by the craft's own mix; the same gates and the same one-shots as UNDERTOW's
 * (undertow/undertowVoice.ts), read from the same live hover state (undertow/state.ts). A failure is silent: a sound
 * never stops the craft.
 */

import { audioContext, wantSound } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { shipFlight } from '../flight'
import { FALL_S, RISE_S, shotsFor } from '../hornet/hornetVoice'
import type { ShipFlightState } from '../look/shipFlightState'
import { shipSoundAllowed, type ShipSound } from '../sound/shipSound'
import { undertowLive } from '../undertow/state'
import { BRAKE_PAN, BRAKE_REARM_AT, BRAKE_WOOSH, LAND_GAP_S, LIP_PAN, RUSH_FROM, SAG_DROP, SAG_S, brakeOpens, brakeWoosh, type BrakeWooshDef, type ChoirInput, type ChoirShot } from '../undertow/undertowVoice'

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)
const clamp11 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0)
const smooth = (t: number): number => { const c = clamp01(t); return c * c * (3 - 2 * c) }

/* ------------------------------------------------------------------------------------------------------------------
 * The player: loops and one-shots behind a ShipSound, steered by a craft's own mix.
 * ---------------------------------------------------------------------------------------------------------------- */

/** One loop: a file written twice over with one turn of it looped from inside (the encoder's start is never in the loop). */
export interface HoverLoopDef {
  file: string
  loopStart: number
  loopEnd: number
  /** Its level in the mix, over the gain the craft's mix gives it. */
  level: number
  /** How far round the loop it starts, seconds (two players of one file are then never the same sound). */
  offset?: number
  /** Its low-passes, one after another, each by its Q; none when left out. */
  lowpass?: number[]
  /** Where it sits, -1 left to 1 right: a number for a fixed side, 'live' when the mix says (the lip). */
  pan?: number | 'live'
  /** How much of the beat it takes, 0 (none, or left out) to 1. */
  beat?: number
  /** It drifts from ear to ear with the beat. */
  round?: boolean
  /** How fast it answers, seconds: its gain, its low-pass, and its pitch ('speed' = quick on the way up, slower down, as the hornet's). */
  tau: { gain: number; rate: number | 'speed'; cutoff?: number }
}

/** A loop for one frame: its pitch, its gain before its level (0 to about 1), its low-pass and its side where it has them. */
export interface HoverLayerMix { rate: number; gain: number; cutoff?: number; pan?: number }
/** The beat for one frame: how many a second, and how deep (0 = none, the loops are steady; 1 = silent between beats). */
export interface HoverBeatMix { hz: number; depth: number }
export interface HoverMix<K extends string> { layers: Record<K, HoverLayerMix>; beat?: HoverBeatMix }

export interface HoverVoiceDef<K extends string> {
  loops: Record<K, HoverLoopDef>
  shots: Record<ChoirShot, { file: string; level: number }>
  /** Getting in: the start one-shot once, and the loops rising under it from `from` seconds over `s`. */
  startRise: { from: number; s: number }
  /** Every loop for a frame of the craft. Plain. */
  mix(i: ChoirInput): HoverMix<K>
  /** The beat's shape if the craft has one: how far ear to ear a `round` loop drifts at full depth, 0 to 1. */
  beat?: { roundPan: number }
}

/** The beat's curve, one turn: 0 between beats to 1 on the beat, the rise a little quicker than the fall. Plain, for tests. */
export function beatShape(phase: number): number {
  const p = Number.isFinite(phase) ? phase - Math.floor(phase) : 0
  // The turn is bent so the beat lands at 0.42 of it: the swell comes on a little faster than it goes.
  const w = p < 0.42 ? (p / 0.42) * 0.5 : 0.5 + ((p - 0.42) / 0.58) * 0.5
  return Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * w), 1.4)
}
/** Where a `round` loop is across one turn of the beat, -1 to 1: over the middle on the beat. Plain, for tests. */
export function beatSide(phase: number): number {
  const p = Number.isFinite(phase) ? phase - Math.floor(phase) : 0
  return Math.sin(2 * Math.PI * (p - 0.42))
}

/** Decoded files, by path, per context. */
const decoded = new WeakMap<AudioContext, Map<string, Promise<AudioBuffer | null>>>()
function bufferOf(ac: AudioContext, file: string): Promise<AudioBuffer | null> {
  let m = decoded.get(ac)
  if (!m) decoded.set(ac, (m = new Map()))
  let p = m.get(file)
  if (!p) {
    p = fetch(file).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((b) => ac.decodeAudioData(b)).catch(() => null)
    m.set(file, p)
  }
  return p
}

/** The beat's curve as one second of sound the player turns at the beat's rate: the left channel the shape, the right the side. */
const beatBuffers = new WeakMap<AudioContext, AudioBuffer>()
function beatBufferOf(ac: AudioContext): AudioBuffer {
  let b = beatBuffers.get(ac)
  if (!b) {
    const n = Math.max(1, Math.round(ac.sampleRate))
    b = ac.createBuffer(2, n, ac.sampleRate)
    const shape = b.getChannelData(0), side = b.getChannelData(1)
    for (let i = 0; i < n; i++) { shape[i] = beatShape(i / n); side[i] = beatSide(i / n) }
    beatBuffers.set(ac, b)
  }
  return b
}

/** One loop playing: its source once its file is in, the gain that is its level, and what it runs through. */
interface Voice {
  src: AudioBufferSourceNode | null
  gain: GainNode
  lps: BiquadFilterNode[]
  pan: StereoPannerNode | null
  /** Its beat: the gain the curve moves, how much of the curve reaches it, and how far it drifts. */
  beatGain: GainNode | null
  beatDepth: GainNode | null
  roundDepth: GainNode | null
}
interface Live<K extends string> {
  ac: AudioContext; gate: GainNode; bus: AudioNode
  voices: Record<K, Voice>
  lfo: AudioBufferSourceNode | null
  nodes: number; open: boolean; timer: ReturnType<typeof setTimeout> | null; gone: boolean
}

const nowS = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000

/** A hovercraft's sound from its loops, its one-shots and its mix, for the flight side (lib/ships/flight.ts ShipSound). */
export function makeHoverVoice<K extends string>(def: HoverVoiceDef<K>): ShipSound & { update(state: ShipFlightState, dt?: number): void; shot(name: ChoirShot, pan?: number): boolean } {
  const keys = Object.keys(def.loops) as K[]
  let live: Live<K> | null = null
  let was = { accel: 0, fans: 0, air: false, airS: 0 }
  let lastX = 0
  /** When this seat's start began, on the audio clock. */
  let startAt = Number.NEGATIVE_INFINITY
  /** The landing's sag, 1 falling to 0; the ride's landing last heard; when the last thump was, seconds. */
  let sag = 0
  let landed = Number.NEGATIVE_INFINITY
  let thumpAt = Number.NEGATIVE_INFINITY
  let armedL = true, armedR = true
  let frameAt = 0

  const gate = (l: Live<K>): void => {
    const open = shipSoundAllowed()
    if (open === l.open) return
    l.open = open
    const t = l.ac.currentTime
    l.gate.gain.cancelScheduledValues(t)
    l.gate.gain.setTargetAtTime(open ? 1 : 0, t, 0.05)
  }
  const end = (): void => {
    const l = live
    if (!l) return
    live = null
    l.gone = true
    if (l.timer) clearTimeout(l.timer)
    for (const k of keys) { try { l.voices[k].src?.stop() } catch { /* stopped */ } }
    try { l.lfo?.stop() } catch { /* stopped */ }
    try { l.gate.disconnect() } catch { /* gone */ }
  }
  /** A pan node at `pan`, into `into`; none where the browser has no StereoPannerNode (then it is heard in the middle). */
  const panner = (ac: AudioContext, into: AudioNode, pan: number): StereoPannerNode | null => {
    if (typeof ac.createStereoPanner !== 'function') return null
    const p = ac.createStereoPanner()
    p.pan.value = pan
    p.connect(into)
    return p
  }
  const shot = (name: ChoirShot, pan = 0): boolean => {
    const l = live, s = def.shots[name]
    if (!l || !s || !l.open || l.ac.state !== 'running') return false
    void bufferOf(l.ac, s.file).then((buf) => {
      if (!buf || live !== l || l.gone) return
      try {
        const src = l.ac.createBufferSource(), g = l.ac.createGain()
        src.buffer = buf
        g.gain.value = s.level
        src.connect(g)
        g.connect((pan !== 0 && panner(l.ac, l.bus, pan)) || l.bus)
        src.start()
      } catch { /* silent */ }
    })
    return true
  }
  const input = (state: ShipFlightState | undefined, t: number): ChoirInput => {
    const r = def.startRise
    return {
      speed: state ? Math.abs(state.speed) : 0,
      top: state && state.topSpeed > 0 ? state.topSpeed : undertowLive.top,
      accel: shipFlight.accel ?? undertowLive.accel ?? 0,
      squeeze: undertowLive.squeeze, brakeL: undertowLive.brakeL, brakeR: undertowLive.brakeR,
      // A wall's scrape (the ride's, undertow/state.ts) grinds on the lip's loop, whichever is harder.
      lip: Math.max(undertowLive.lip, undertowLive.scrape), lipSide: undertowLive.scrape > undertowLive.lip ? undertowLive.scrapeSide : undertowLive.lipSide,
      sag, life: clamp01((t - startAt - r.from) / r.s),
    }
  }
  /** Send a frame's mix to the graph; `at` is the pitch's time for the loops that follow the speed. */
  const set = (l: Live<K>, m: HoverMix<K>, at: number): void => {
    const t = l.ac.currentTime, nyq = l.ac.sampleRate / 2 - 100
    const to = (p: AudioParam | undefined, v: number, tau: number): void => { if (Number.isFinite(v)) p?.setTargetAtTime(v, t, tau) }
    const depth = m.beat ? clamp01(m.beat.depth) : 0
    if (m.beat) to(l.lfo?.playbackRate, Math.max(0.05, m.beat.hz), 0.08)
    for (const k of keys) {
      const d = def.loops[k], v = l.voices[k], x = m.layers[k]
      if (!x) continue
      to(v.src?.playbackRate, x.rate, d.tau.rate === 'speed' ? at : d.tau.rate)
      to(v.gain.gain, x.gain * d.level, d.tau.gain)
      if (x.cutoff !== undefined) for (const f of v.lps) to(f.frequency, Math.min(x.cutoff, nyq), d.tau.cutoff ?? d.tau.gain)
      if (d.pan === 'live' && x.pan !== undefined && x.gain > 0) to(v.pan?.pan, x.pan, d.tau.gain)
      if (v.beatGain && v.beatDepth) {
        // Between beats the loop is at 1 - its depth, on the beat at 1: at no depth it is steady.
        const share = depth * clamp01(d.beat ?? 0)
        to(v.beatGain.gain, 1 - share, 0.1); to(v.beatDepth.gain, share, 0.1)
        if (v.roundDepth) to(v.roundDepth.gain, depth * clamp01(def.beat?.roundPan ?? 0), 0.1)
      }
    }
  }
  /** The craft at rest with nobody aboard, for the wind-down. */
  const REST: ChoirInput = { speed: 0, top: 256, accel: 0, squeeze: -1, brakeL: 0, brakeR: 0, lip: 0, lipSide: 0, sag: 1, life: 1 }

  return {
    enter(state?: ShipFlightState) {
      end()
      const ac = audioContext()
      if (!ac || ac.state === 'closed') return
      try {
        wantSound()
        wakeAudio(ac)
        const gateNode = ac.createGain()
        gateNode.gain.value = 0
        gateNode.connect(ac.destination)
        // Every layer at once (ACCEL from a landing with both airbrakes out) stays under full scale.
        const bus = ac.createDynamicsCompressor()
        bus.threshold.value = -12; bus.knee.value = 8; bus.ratio.value = 5; bus.attack.value = 0.004; bus.release.value = 0.22
        bus.connect(gateNode)
        let nodes = 2
        // The beat's curve, turning from the start: its shape to every beating loop's gain, its side to every drifting loop's pan.
        let lfo: AudioBufferSourceNode | null = null, shape: AudioNode | null = null, side: AudioNode | null = null
        if (def.beat && keys.some((k) => (def.loops[k].beat ?? 0) > 0)) {
          lfo = ac.createBufferSource()
          lfo.buffer = beatBufferOf(ac)
          lfo.loop = true
          const split = ac.createChannelSplitter(2), a = ac.createGain(), b = ac.createGain()
          lfo.connect(split); split.connect(a, 0); split.connect(b, 1)
          shape = a; side = b
          nodes += 4
        }
        const voices = {} as Record<K, Voice>
        for (const k of keys) {
          const d = def.loops[k]
          // Back from the bus: its side, its low-passes, its beat, its level.
          let into: AudioNode = bus
          let pan: StereoPannerNode | null = null
          if (d.pan !== undefined || d.round) { pan = panner(ac, bus, typeof d.pan === 'number' ? d.pan : 0); if (pan) { into = pan; nodes++ } }
          const lps: BiquadFilterNode[] = []
          for (const q of [...(d.lowpass ?? [])].reverse()) {
            const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q; f.connect(into); into = f; lps.push(f); nodes++
          }
          let beatGain: GainNode | null = null, beatDepth: GainNode | null = null, roundDepth: GainNode | null = null
          if (shape && (d.beat ?? 0) > 0) {
            beatGain = ac.createGain(); beatGain.gain.value = 1; beatGain.connect(into); into = beatGain
            beatDepth = ac.createGain(); beatDepth.gain.value = 0; shape.connect(beatDepth); beatDepth.connect(beatGain.gain)
            nodes += 2
            if (d.round && pan && side) { roundDepth = ac.createGain(); roundDepth.gain.value = 0; side.connect(roundDepth); roundDepth.connect(pan.pan); nodes++ }
          }
          const g = ac.createGain(); g.gain.value = 0; g.connect(into); nodes++
          voices[k] = { src: null, gain: g, lps, pan, beatGain, beatDepth, roundDepth }
        }
        const l: Live<K> = { ac, gate: gateNode, bus, voices, lfo, nodes, open: false, timer: null, gone: false }
        live = l
        gate(l)
        // Getting in: the start, once (only here), the loops rising out of it.
        startAt = ac.currentTime
        shot('start')
        was = { accel: 0, fans: 0, air: false, airS: 0 }
        sag = 0
        landed = undertowLive.landedAt
        armedL = undertowLive.brakeL < BRAKE_REARM_AT
        armedR = undertowLive.brakeR < BRAKE_REARM_AT
        frameAt = nowS()
        lfo?.start()
        // Each loop starts as its file comes in.
        for (const k of keys) {
          const d = def.loops[k], v = voices[k]
          void bufferOf(ac, d.file).then((buf) => {
            if (!buf || live !== l || l.gone) return
            try {
              const src = ac.createBufferSource()
              src.buffer = buf
              src.loop = true
              src.loopStart = d.loopStart
              src.loopEnd = Math.min(d.loopEnd, buf.duration)
              src.connect(v.gain)
              v.src = src
              l.nodes++
              src.start(0, Math.min(d.loopStart + (d.offset ?? 0), Math.max(d.loopStart, src.loopEnd - 0.05)))
              set(l, def.mix(input(state, ac.currentTime)), 0.01)
            } catch { /* silent */ }
          })
        }
        set(l, def.mix(input(state, ac.currentTime)), 0.01)
      } catch { end() }
    },
    update(state: ShipFlightState, dt: number = 0) {
      const l = live
      if (!l || l.timer) return
      try {
        gate(l)
        // The frame's length: what the caller gives, else the clock's (the look's wiring passes none).
        const n = nowS(), step = dt > 0 ? dt : Math.min(0.1, Math.max(0, n - frameAt))
        frameAt = n
        // A landing: the ride's (state.ts landedAt), or the flight's own air ending; one thump, and the cushion's loop sags.
        const air = shipFlight.air === true || undertowLive.air === true
        const r = shotsFor(was, { accel: 0, fans: 0, air, leapt: shipFlight.leapt === true }, step)
        was = r.next
        let land = r.shots.includes('land')
        if (undertowLive.landedAt !== landed) {
          landed = undertowLive.landedAt
          if (Number.isFinite(landed) && undertowLive.clock - landed < 0.3) land = true
        }
        sag *= Math.exp(-step / SAG_S)
        if (land && n - thumpAt >= LAND_GAP_S) { thumpAt = n; sag = 1; shot('land') }
        if (r.shots.includes('jump')) shot('jump')
        // Each airbrake's opening, in its own ear.
        const bl = brakeOpens(armedL, undertowLive.brakeL), br = brakeOpens(armedR, undertowLive.brakeR)
        armedL = bl.armed; armedR = br.armed
        if (bl.open) shot('brakeOpen', -BRAKE_PAN)
        if (br.open) shot('brakeOpen', BRAKE_PAN)
        const i = input(state, l.ac.currentTime), x = clamp01(i.speed / (i.top > 0 ? i.top : 256))
        set(l, def.mix(i), x < lastX ? FALL_S : RISE_S)
        lastX = x
      } catch { /* never in the craft's way */ }
    },
    exit() {
      const l = live
      if (!l || l.timer) return
      if (l.ac.state !== 'running') { end(); return }
      // It winds down: the cushion falls to rest, everything else closes, and it fades out over half a second.
      set(l, def.mix(REST), 0.15)
      l.gate.gain.setTargetAtTime(0, l.ac.currentTime + 0.2, 0.12)
      l.timer = setTimeout(() => { if (live === l) end() }, 900)
    },
    dispose() { end() },
    nodeCount() { return live ? live.nodes : 0 },
    meter() { return 0 },
    shot,
  }
}

/**
 * What every hovercraft's wind, airbrakes and lip do, the same as UNDERTOW's (undertowVoice.ts choirMix), each craft
 * with its own airbrake woosh (`woosh`: its pitches and low-passes; undertowVoice.ts brakeWoosh). Plain.
 */
export function hoverCommonMix(i: ChoirInput, woosh: BrakeWooshDef = BRAKE_WOOSH): { x: number; rush: HoverLayerMix; brakeL: HoverLayerMix; brakeR: HoverLayerMix; scrape: HoverLayerMix } {
  const top = i.top > 0 ? i.top : 256
  const speed = Number.isFinite(i.speed) ? Math.abs(i.speed) : 0
  const x = clamp01(speed / top), life = clamp01(i.life)
  // The rush: nothing under RUSH_FROM, all of it at the top speed.
  const r = clamp01((speed - RUSH_FROM) / Math.max(1, top - RUSH_FROM))
  // The airbrakes: each panel's woosh by how far it is out (silent folded, and in still air).
  const wl = brakeWoosh(i.brakeL, x, woosh), wr = brakeWoosh(i.brakeR, x, woosh)
  const lip = clamp01(i.lip)
  return {
    x,
    rush: { rate: 0.85 + 0.3 * r, gain: Math.pow(r, 1.4) * life, cutoff: 1600 * Math.pow(10000 / 1600, r) },
    brakeL: { rate: wl.rate, gain: wl.gain * life, cutoff: wl.cutoff },
    brakeR: { rate: wr.rate, gain: wr.gain * life, cutoff: wr.cutoff },
    scrape: { rate: 0.85 + 0.35 * x, gain: lip * (0.35 + 0.65 * x) * life, pan: LIP_PAN * Math.sign(clamp11(i.lipSide)) },
  }
}

/* ------------------------------------------------------------------------------------------------------------------
 * APSIS
 * ---------------------------------------------------------------------------------------------------------------- */

export type ApsisLoop = 'swell' | 'rough' | 'thrust' | 'rush' | 'brakeL' | 'brakeR' | 'scrape'

/** The beat, a second: at rest, and at the top speed (where it has run together and is no longer heard as beats). */
export const BEAT_REST_HZ = 0.7
export const BEAT_TOP_HZ = 14
/** ACCEL quickens the beat at once by this share, before the speed has moved. */
export const BEAT_ACCEL = 0.25
/** How deep the beat is (0.82: between beats the swell is at 18%), and the share of the top speed from which it runs together. */
export const BEAT_DEPTH = 0.82
export const BEAT_MERGE_FROM = 0.6
/** APSIS's airbrake woosh: turbine air, the lightest of the three (still low-passed well under a hiss). */
export const APSIS_WOOSH: BrakeWooshDef = { rate: { low: 0.8, full: 1.25 }, cut: { low: 420, full: 2600 }, q: 3.5 }
/** The swell has no note to raise: its pitch only leans up this much from rest to the top speed. */
export const SWELL_LEAN = 0.12

/** Every APSIS layer's pitch, gain and brightness for a frame of the craft, and the beat. Plain, for tests. */
export function apsisMix(i: ChoirInput): HoverMix<ApsisLoop> & { beat: HoverBeatMix } {
  const c = hoverCommonMix(i, APSIS_WOOSH), x = c.x
  const a = clamp01(i.accel), sq = clamp11(i.squeeze), sag = clamp01(i.sag), life = clamp01(i.life)
  const up = Math.max(0, sq), light = Math.max(0, -sq)
  // The beat: quicker with speed, a little quicker at once on ACCEL; a landing slows it as the swell sags.
  const hz = BEAT_REST_HZ * Math.pow(BEAT_TOP_HZ / BEAT_REST_HZ, x) * (1 + BEAT_ACCEL * a * (1 - x)) * (1 - 0.3 * sag)
  const depth = BEAT_DEPTH * (1 - smooth((x - BEAT_MERGE_FROM) / (1 - BEAT_MERGE_FROM))) * life
  const swellRate = (1 + SWELL_LEAN * x) * (1 - SAG_DROP * sag) * (0.55 + 0.45 * life)
  // The thrust: ACCEL at once, a little kept at speed so a coast is not an engine cut dead.
  const drive = Math.min(1, Math.pow(a, 0.8) + 0.12 * x)
  return {
    layers: {
      swell: { rate: swellRate, gain: (0.62 + 0.2 * x) * (1 + 0.5 * up - 0.3 * light) * life, cutoff: 900 * Math.pow(6500 / 900, Math.min(1, x + 0.12 * a)) * (1 + 0.8 * up) * (1 - 0.35 * light) },
      rough: { rate: swellRate, gain: Math.min(1, 0.04 + 0.1 * x + 0.86 * Math.pow(up, 0.8)) * life },
      thrust: { rate: 0.8 + 0.2 * x + 0.1 * a, gain: (0.05 + 0.95 * drive) * life, cutoff: 240 * Math.pow(7500 / 240, Math.min(1, 0.85 * Math.pow(a, 0.7) + 0.15 * x)) },
      rush: c.rush, brakeL: c.brakeL, brakeR: c.brakeR, scrape: c.scrape,
    },
    beat: { hz, depth },
  }
}

const A = '/audio/apsis/'
export const APSIS_VOICE: HoverVoiceDef<ApsisLoop> = {
  loops: {
    swell: { file: `${A}swell-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.8, lowpass: [0.707], beat: 1, round: true, tau: { gain: 0.05, rate: 'speed' } },
    rough: { file: `${A}swell-rough-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.5, offset: 1.3, beat: 1, round: true, tau: { gain: 0.05, rate: 'speed' } },
    // ACCEL is answered at once: the thrust never waits on the speed's own easing.
    thrust: { file: `${A}thrust-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.66, lowpass: [1.0, 0.707], beat: 0.55, tau: { gain: 0.04, rate: 0.08 } },
    rush: { file: `${A}rush-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.5, lowpass: [0.707], tau: { gain: 0.12, rate: 0.15 } },
    // The right airbrake starts further round the same loop, so the two sides are never the same air. Each follows
    // its own panel: pitch, low-pass and level together, eased.
    brakeL: { file: `${A}brake-woosh-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.49, lowpass: [APSIS_WOOSH.q], pan: -BRAKE_PAN, tau: { gain: 0.05, rate: 0.08, cutoff: 0.06 } },
    brakeR: { file: `${A}brake-woosh-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.49, offset: 2.7, lowpass: [APSIS_WOOSH.q], pan: BRAKE_PAN, tau: { gain: 0.05, rate: 0.08, cutoff: 0.06 } },
    scrape: { file: `${A}lip-scrape-loop.mp3`, loopStart: 2, loopEnd: 6, level: 0.45, pan: 'live', tau: { gain: 0.03, rate: 0.1 } },
  },
  shots: {
    start: { file: `${A}start.mp3`, level: 0.7 },
    land: { file: `${A}land.mp3`, level: 0.8 },
    jump: { file: `${A}jump.mp3`, level: 0.55 },
    brakeOpen: { file: `${A}brake-chunk.mp3`, level: 0.58 },
  },
  startRise: { from: 0.25, s: 0.9 },
  mix: apsisMix,
  beat: { roundPan: 0.35 },
}

/** APSIS's sound. */
export const apsisSound = makeHoverVoice(APSIS_VOICE)
