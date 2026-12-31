/**
 * undertowVoice.ts - UNDERTOW's sound, THE CHOIR (onosendai/hovercraft-2026-12-31/IDEATION.md section 5): a large
 * electrical machine holding itself off the ground, with a furnace behind it. All of it is recordings
 * (public/audio/undertow, CREDITS.md), layered and steered here; nothing is synthesised.
 *
 * | Layer | What | How it answers |
 * |---|---|---|
 * | the hum | the cushion, always on: power transformers, a root and its fifth | a fifth higher from rest to top speed; louder and brighter when the cushion is squeezed, thinner when it is light |
 * | the rough hum | the same transformers' buzz | comes in as the cushion is squeezed (a landing, a compression, high on a wall) |
 * | the thrust | a rocket's roar and a gas furnace, low-passed | its gain and its brightness follow ACCEL's spool at once; no click on ACCEL |
 * | the rush | wind | silent under RUSH_FROM gibsons a second, full at the top speed |
 * | the airbrakes | a pneumatic release as a panel opens, wind buffet while it is out | each panel in its own ear |
 * | the lip | metal ground on concrete | while the hull scrapes a wall's lip, on that side |
 * | one-shots | the start (a breaker thrown, the hum rising out of it), a landing (the hum sagging under it), a jump | once each |
 *
 * It is a sound of its own behind the same ShipSound the flight side calls, as the Cyber Hornet's is
 * (hornet/hornetVoice.ts), and behind the same gates (shipSoundAllowed: MUTE ALL, Sound effects off, TV, a hidden
 * page). A failure is silent: a sound never stops the craft.
 */

import { audioContext, wantSound } from '../../audioContext'
import { wakeAudio } from '../../audioWake'
import { shipFlight } from '../flight'
import { FALL_S, RISE_S, shotsFor } from '../hornet/hornetVoice'
import type { ShipFlightState } from '../look/shipFlightState'
import { shipSoundAllowed, type ShipSound } from '../sound/shipSound'
import { undertowLive } from './state'

/** The loops, each a file written twice over with one turn of it looped from inside (the encoder's start is never in the loop). */
export type ChoirLoop = 'hum' | 'rough' | 'thrust' | 'rush' | 'buffet' | 'scrape'
/** What happens on the craft that has a one-shot of its own. */
export type ChoirShot = 'start' | 'land' | 'jump' | 'brakeOpen'

export interface ChoirDef {
  loops: Record<ChoirLoop, { file: string; loopStart: number; loopEnd: number; level: number }>
  shots: Record<ChoirShot, { file: string; level: number }>
  /** Getting in: the start one-shot once, and the loops rising under it from `from` seconds over `s` (the hum from 55% of its pitch). */
  startRise: { from: number; s: number }
}

export const UNDERTOW_CHOIR: ChoirDef = {
  loops: {
    hum: { file: '/audio/undertow/hum-loop.mp3', loopStart: 3, loopEnd: 9, level: 0.62 },
    rough: { file: '/audio/undertow/hum-rough-loop.mp3', loopStart: 3, loopEnd: 9, level: 0.5 },
    thrust: { file: '/audio/undertow/thrust-loop.mp3', loopStart: 3, loopEnd: 9, level: 0.6 },
    rush: { file: '/audio/undertow/rush-loop.mp3', loopStart: 3, loopEnd: 9, level: 0.5 },
    buffet: { file: '/audio/undertow/brake-buffet-loop.mp3', loopStart: 3, loopEnd: 9, level: 0.6 },
    scrape: { file: '/audio/undertow/lip-scrape-loop.mp3', loopStart: 2, loopEnd: 6, level: 0.45 },
  },
  shots: {
    start: { file: '/audio/undertow/start.mp3', level: 0.7 },
    land: { file: '/audio/undertow/land.mp3', level: 0.8 },
    jump: { file: '/audio/undertow/jump.mp3', level: 0.55 },
    brakeOpen: { file: '/audio/undertow/brake-open.mp3', level: 0.5 },
  },
  startRise: { from: 0.25, s: 0.9 },
}

/** The rush is silent under this speed, gibsons a second. */
export const RUSH_FROM = 96
/** How far to its side each airbrake sits, and the lip's scrape, -1 to 1 (StereoPannerNode). */
export const BRAKE_PAN = 0.85
export const LIP_PAN = 0.8
/** The hum's sag on a landing: how far its pitch drops, and how long it takes to come back, seconds. */
export const SAG_DROP = 0.2
export const SAG_S = 0.32
/** An airbrake's opening is heard as its panel passes BRAKE_OPEN_AT, and can be again once it is back under BRAKE_REARM_AT. */
export const BRAKE_OPEN_AT = 0.12
export const BRAKE_REARM_AT = 0.04
/** One landing, one thump: no second one within this long, seconds. */
export const LAND_GAP_S = 0.4

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)
const clamp11 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0)

export interface ChoirInput {
  /** How fast, and its top, gibsons a second. */
  speed: number
  top: number
  /** ACCEL's spool, 0 to 1. */
  accel: number
  /** The cushion, -1 light to 1 squeezed. */
  squeeze: number
  /** Each airbrake panel, 0 folded to 1 out. */
  brakeL: number
  brakeR: number
  /** Scraping the lip, 0 to 1, and which side (-1 left, 1 right). */
  lip: number
  lipSide: number
  /** A landing's sag, 1 as it lands, falling to 0. */
  sag: number
  /** The start's rise, 0 to 1. */
  life: number
}

export interface ChoirMix {
  humRate: number; humGain: number; humCutoff: number
  roughGain: number
  thrustRate: number; thrustGain: number; thrustCutoff: number
  rushRate: number; rushGain: number; rushCutoff: number
  buffetRate: number; brakeLGain: number; brakeRGain: number
  scrapeRate: number; scrapeGain: number; scrapePan: number
}

/** Every layer's pitch, gain and brightness for a frame of the craft. Gains are 0 to about 1, before each loop's level. Plain, for tests. */
export function choirMix(i: ChoirInput): ChoirMix {
  const top = i.top > 0 ? i.top : 256
  const x = clamp01(Math.abs(i.speed) / top)
  const a = clamp01(i.accel), sq = clamp11(i.squeeze), sag = clamp01(i.sag), life = clamp01(i.life)
  const up = Math.max(0, sq), light = Math.max(0, -sq)
  // The hum: a fifth higher (1.5 times) from rest to the top speed; a landing sags it; the start brings it up from 55%.
  const humRate = Math.pow(1.5, Math.pow(x, 0.9)) * (1 - SAG_DROP * sag) * (0.55 + 0.45 * life)
  const humGain = (0.6 + 0.18 * x) * (1 + 0.5 * up - 0.3 * light) * life
  const humCutoff = 1100 * Math.pow(6000 / 1100, x) * (1 + 0.8 * up) * (1 - 0.35 * light)
  const roughGain = Math.min(1, 0.04 + 0.1 * x + 0.86 * Math.pow(up, 0.8)) * life
  // The thrust: ACCEL at once, a little kept at speed so a coast is not an engine cut dead.
  const drive = Math.min(1, Math.pow(a, 0.8) + 0.12 * x)
  const thrustGain = (0.05 + 0.95 * drive) * life
  const thrustCutoff = 240 * Math.pow(7500 / 240, Math.min(1, 0.85 * Math.pow(a, 0.7) + 0.15 * x))
  const thrustRate = 0.8 + 0.2 * x + 0.1 * a
  // The rush: nothing under RUSH_FROM, all of it at the top speed.
  const r = clamp01((Math.abs(i.speed) - RUSH_FROM) / Math.max(1, top - RUSH_FROM))
  const rushGain = Math.pow(r, 1.4) * life
  // The airbrakes: a panel out in still air is silent; at speed it buffets.
  const wind = 0.1 + 0.9 * Math.pow(x, 1.2)
  const lip = clamp01(i.lip)
  return {
    humRate, humGain, humCutoff, roughGain,
    thrustRate, thrustGain, thrustCutoff,
    rushRate: 0.85 + 0.3 * r, rushGain, rushCutoff: 1600 * Math.pow(10000 / 1600, r),
    buffetRate: 0.85 + 0.3 * x, brakeLGain: Math.pow(clamp01(i.brakeL), 0.8) * wind * life, brakeRGain: Math.pow(clamp01(i.brakeR), 0.8) * wind * life,
    scrapeRate: 0.85 + 0.35 * x, scrapeGain: lip * (0.35 + 0.65 * x) * life, scrapePan: LIP_PAN * Math.sign(clamp11(i.lipSide)),
  }
}

/** Whether a panel's opening is heard this frame, and whether it may be heard again (`armed`). Plain, for tests. */
export function brakeOpens(armed: boolean, brake: number): { open: boolean; armed: boolean } {
  const b = clamp01(brake)
  if (armed && b > BRAKE_OPEN_AT) return { open: true, armed: false }
  return { open: false, armed: armed || b < BRAKE_REARM_AT }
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

/** One loop playing: its source once its file is in, and the gain that is its level in the mix. */
interface Voice { src: AudioBufferSourceNode | null; gain: GainNode }
interface Live {
  ac: AudioContext; gate: GainNode; bus: AudioNode
  hum: Voice; rough: Voice; thrust: Voice; rush: Voice; brakeL: Voice; brakeR: Voice; scrape: Voice
  humLp: BiquadFilterNode; thrustLp1: BiquadFilterNode; thrustLp2: BiquadFilterNode; rushLp: BiquadFilterNode
  scrapePan: StereoPannerNode | null
  nodes: number; open: boolean; timer: ReturnType<typeof setTimeout> | null; gone: boolean
}

const nowS = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000

/** THE CHOIR, for the flight side (lib/ships/flight.ts ShipSound). */
export function makeChoirSound(def: ChoirDef = UNDERTOW_CHOIR): ShipSound & { update(state: ShipFlightState, dt?: number): void; shot(name: ChoirShot, pan?: number): boolean } {
  let live: Live | null = null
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

  const gate = (l: Live): void => {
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
    for (const v of [l.hum, l.rough, l.thrust, l.rush, l.brakeL, l.brakeR, l.scrape]) { try { v.src?.stop() } catch { /* stopped */ } }
    try { l.gate.disconnect() } catch { /* gone */ }
  }
  /** A pan node at `pan`, into the bus; none where the browser has no StereoPannerNode (then it is heard in the middle). */
  const panner = (ac: AudioContext, bus: AudioNode, pan: number): StereoPannerNode | null => {
    if (typeof ac.createStereoPanner !== 'function') return null
    const p = ac.createStereoPanner()
    p.pan.value = pan
    p.connect(bus)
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
      lip: undertowLive.lip, lipSide: undertowLive.lipSide,
      sag, life: clamp01((t - startAt - r.from) / r.s),
    }
  }
  const set = (l: Live, m: ChoirMix, at: number): void => {
    const t = l.ac.currentTime, L = def.loops, nyq = l.ac.sampleRate / 2 - 100
    const to = (p: AudioParam | undefined, v: number, tau = at): void => { p?.setTargetAtTime(v, t, tau) }
    to(l.hum.src?.playbackRate, m.humRate); to(l.rough.src?.playbackRate, m.humRate)
    to(l.hum.gain.gain, m.humGain * L.hum.level, 0.05); to(l.rough.gain.gain, m.roughGain * L.rough.level, 0.05)
    to(l.humLp.frequency, Math.min(m.humCutoff, nyq), 0.05)
    // ACCEL is answered at once: the thrust never waits on the speed's own easing.
    to(l.thrust.src?.playbackRate, m.thrustRate, 0.08)
    to(l.thrust.gain.gain, m.thrustGain * L.thrust.level, 0.04)
    to(l.thrustLp1.frequency, Math.min(m.thrustCutoff, nyq), 0.04); to(l.thrustLp2.frequency, Math.min(m.thrustCutoff, nyq), 0.04)
    to(l.rush.src?.playbackRate, m.rushRate, 0.15); to(l.rush.gain.gain, m.rushGain * L.rush.level, 0.12)
    to(l.rushLp.frequency, Math.min(m.rushCutoff, nyq), 0.12)
    to(l.brakeL.src?.playbackRate, m.buffetRate, 0.15); to(l.brakeR.src?.playbackRate, m.buffetRate, 0.15)
    to(l.brakeL.gain.gain, m.brakeLGain * L.buffet.level, 0.05); to(l.brakeR.gain.gain, m.brakeRGain * L.buffet.level, 0.05)
    to(l.scrape.src?.playbackRate, m.scrapeRate, 0.1); to(l.scrape.gain.gain, m.scrapeGain * L.scrape.level, 0.03)
    if (m.scrapeGain > 0) to(l.scrapePan?.pan, m.scrapePan, 0.03)
  }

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
        const lowpass = (q: number): BiquadFilterNode => { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q; nodes++; return f }
        const voice = (into: AudioNode): Voice => { const g = ac.createGain(); g.gain.value = 0; g.connect(into); nodes++; return { src: null, gain: g } }
        const humLp = lowpass(0.707), thrustLp1 = lowpass(1.0), thrustLp2 = lowpass(0.707), rushLp = lowpass(0.707)
        humLp.connect(bus); thrustLp1.connect(thrustLp2); thrustLp2.connect(bus); rushLp.connect(bus)
        const panL = panner(ac, bus, -BRAKE_PAN), panR = panner(ac, bus, BRAKE_PAN), scrapePan = panner(ac, bus, 0)
        nodes += (panL ? 1 : 0) + (panR ? 1 : 0) + (scrapePan ? 1 : 0)
        const l: Live = {
          ac, gate: gateNode, bus,
          hum: voice(humLp), rough: voice(bus), thrust: voice(thrustLp1), rush: voice(rushLp),
          brakeL: voice(panL ?? bus), brakeR: voice(panR ?? bus), scrape: voice(scrapePan ?? bus),
          humLp, thrustLp1, thrustLp2, rushLp, scrapePan, nodes, open: false, timer: null, gone: false,
        }
        live = l
        gate(l)
        // Getting in: the breaker, once (only here), the hum rising out of it.
        startAt = ac.currentTime
        shot('start')
        was = { accel: 0, fans: 0, air: false, airS: 0 }
        sag = 0
        landed = undertowLive.landedAt
        armedL = undertowLive.brakeL < BRAKE_REARM_AT
        armedR = undertowLive.brakeR < BRAKE_REARM_AT
        frameAt = nowS()
        // Each loop starts as its file comes in. The right airbrake starts further round the same loop, so the two
        // sides are never the same wind.
        const start = (v: Voice, name: ChoirLoop, offset = 0): void => {
          const d = def.loops[name]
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
              src.start(0, Math.min(d.loopStart + offset, Math.max(d.loopStart, src.loopEnd - 0.05)))
              set(l, choirMix(input(state, ac.currentTime)), 0.01)
            } catch { /* silent */ }
          })
        }
        start(l.hum, 'hum'); start(l.rough, 'rough', 1.3); start(l.thrust, 'thrust'); start(l.rush, 'rush')
        start(l.brakeL, 'buffet'); start(l.brakeR, 'buffet', 2.7); start(l.scrape, 'scrape')
        set(l, choirMix(input(state, ac.currentTime)), 0.01)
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
        // A landing: the ride's (state.ts landedAt), or the flight's own air ending; one thump, and the hum sags.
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
        set(l, choirMix(i), x < lastX ? FALL_S : RISE_S)
        lastX = x
      } catch { /* never in the craft's way */ }
    },
    exit() {
      const l = live
      if (!l || l.timer) return
      if (l.ac.state !== 'running') { end(); return }
      // It winds down: the hum falls to rest, everything else closes, and it fades out over half a second.
      set(l, choirMix({ speed: 0, top: 256, accel: 0, squeeze: -1, brakeL: 0, brakeR: 0, lip: 0, lipSide: 0, sag: 1, life: 1 }), 0.15)
      l.gate.gain.setTargetAtTime(0, l.ac.currentTime + 0.2, 0.12)
      l.timer = setTimeout(() => { if (live === l) end() }, 900)
    },
    dispose() { end() },
    nodeCount() { return live ? live.nodes : 0 },
    meter() { return 0 },
    shot,
  }
}

/** UNDERTOW's sound. */
export const undertowSound = makeChoirSound()
