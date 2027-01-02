/**
 * undertowVoice.ts - UNDERTOW's sound, THE CHOIR (onosendai/hovercraft-2026-12-31/IDEATION.md section 5): a large
 * electrical machine holding itself off the ground, with a furnace behind it. All of it is recordings
 * (public/audio/undertow, CREDITS.md), layered and steered here; nothing is synthesised.
 *
 * | Layer | What | How it answers |
 * |---|---|---|
 * | the hum | the cushion, always on: power transformers, a root and its fifth, low-passed (HUM_CUT, 850 Hz at rest to 3400 Hz at the top speed) | a fifth higher from rest to top speed; louder and brighter when the cushion is squeezed, thinner when it is light |
 * | the rough hum | the same transformers' buzz, low-passed (ROUGH_CUT, 2400 Hz to 3800 Hz: it is the brightest layer) | comes in as the cushion is squeezed (a landing, a compression, high on a wall) |
 * | the thrust | a rocket's roar and a gas furnace, low-passed (up to THRUST_CUT_TOP, 4800 Hz) | its gain and its brightness follow ACCEL's spool at once; no click on ACCEL |
 * | the rush | wind, low-passed (up to RUSH_CUT_TOP, 6500 Hz) | silent under RUSH_FROM gibsons a second, full at the top speed |
 * | the engine's trim | one gain over the four layers above (ENGINE_TRIM_DB) | 8.5 dB down at rest, easing to 3.5 dB down at the top speed: quiet to sit in, its full character only when fast |
 * | the airbrakes | a chunk as a panel opens (a latch let go, then a heavy door's thud), and a woosh of air while it is out (wind heard from inside a car, a tunnel's wind), low-passed (BRAKE_WOOSH) | each panel in its own ear; the woosh is silent folded, low and soft a little out, fuller and higher fully out (brakeWoosh), and only at speed |
 * | the scrape | metal ground on concrete, low-passed (SCRAPE_CUT, 2200 Hz opening to 4200 Hz with how hard) | while the hull touches a curled wall or its lip (the stronger of the two), on that side; light contact is heard, louder and higher the harder and the faster |
 * | a landing | the landing's hit, the same hit an octave down under a low-pass (the thump), and a short burst of the scrape on a hard one (landThud) | by how hard it hit (state.ts impact): next to nothing under 0.1, all of it at 1, the scrape burst over LAND_SCRAPE_FROM; the hum sags under it by as much |
 * | one-shots | the start (a breaker thrown, the hum rising out of it), a jump | once each |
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
export type ChoirLoop = 'hum' | 'rough' | 'thrust' | 'rush' | 'woosh' | 'scrape'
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
    woosh: { file: '/audio/undertow/brake-woosh-loop.mp3', loopStart: 3, loopEnd: 9, level: 0.33 },
    scrape: { file: '/audio/undertow/lip-scrape-loop.mp3', loopStart: 2, loopEnd: 6, level: 0.6 },
  },
  shots: {
    start: { file: '/audio/undertow/start.mp3', level: 0.7 },
    land: { file: '/audio/undertow/land.mp3', level: 0.8 },
    jump: { file: '/audio/undertow/jump.mp3', level: 0.55 },
    brakeOpen: { file: '/audio/undertow/brake-chunk.mp3', level: 0.39 },
  },
  startRise: { from: 0.25, s: 0.9 },
}

/** The rush is silent under this speed, gibsons a second. */
export const RUSH_FROM = 96
/**
 * The engine's trim, dB, at rest and at the top speed, straight in dB between them: the owner found the engine "a bit
 * harsh and a bit loud", less so when going fast. It is over the hum, the rough hum, the thrust and the rush; the
 * airbrakes, the lip and the one-shots are as they were.
 */
export const ENGINE_TRIM_DB = { rest: -8.5, top: -3.5 }
/** Each layer's low-pass, Hz. The hum's and the rough hum's open from `rest` to `top` with speed; the thrust's and the rush's top out here. */
export const HUM_CUT = { rest: 850, top: 3400 }
export const ROUGH_CUT = { rest: 2400, top: 3800 }
export const THRUST_CUT_TOP = 4800
export const RUSH_CUT_TOP = 6500
/** How far to its side each airbrake sits, and the lip's scrape, -1 to 1 (StereoPannerNode). */
export const BRAKE_PAN = 0.85
export const LIP_PAN = 0.8
/** The hum's sag on a landing: how far its pitch drops, and how long it takes to come back, seconds. */
export const SAG_DROP = 0.2
export const SAG_S = 0.32
/**
 * An airbrake's woosh for a craft: its pitch (the loop's playback rate) and its low-pass, Hz, each from a panel barely
 * out (`low`) to fully out (`full`), and the low-pass's Q (a BiquadFilterNode low-pass's: dB of lift at the cutoff; a
 * few, so the air has a body that is heard to rise with the panel). The top is well under anything shrill.
 */
export interface BrakeWooshDef { rate: { low: number; full: number }; cut: { low: number; full: number }; q: number }
/** UNDERTOW's: heavy and dark. */
export const BRAKE_WOOSH: BrakeWooshDef = { rate: { low: 0.7, full: 1.1 }, cut: { low: 240, full: 1500 }, q: 5 }
/** An airbrake's opening is heard as its panel passes BRAKE_OPEN_AT, and can be again once it is back under BRAKE_REARM_AT. */
export const BRAKE_OPEN_AT = 0.12
export const BRAKE_REARM_AT = 0.04
/** One landing, one thump: no second one within this long, seconds. */
export const LAND_GAP_S = 0.4
/** How hard a landing is taken to be when only the flight's own air ended (no impact from the ride). */
export const LAND_PLAIN = 0.35
/** A landing under this is next to silent; one over LAND_SCRAPE_FROM has the hull's scrape burst on top. */
export const LAND_SOFT = 0.1
export const LAND_SCRAPE_FROM = 0.4
/** The scrape's low-pass, Hz, from the lightest contact to the hardest: it opens a little, and is never bright. */
export const SCRAPE_CUT = { light: 2200, hard: 4200 }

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
  /** Scraping a curled wall, 0 to 1, and which side (state.ts scrape). None given is none. */
  scrape?: number
  scrapeSide?: number
  /** A landing's sag, 1 as it lands, falling to 0. */
  sag: number
  /** The start's rise, 0 to 1. */
  life: number
}

export interface ChoirMix {
  humRate: number; humGain: number; humCutoff: number
  roughGain: number; roughCutoff: number
  thrustRate: number; thrustGain: number; thrustCutoff: number
  rushRate: number; rushGain: number; rushCutoff: number
  brakeLRate: number; brakeLGain: number; brakeLCutoff: number
  brakeRRate: number; brakeRGain: number; brakeRCutoff: number
  scrapeRate: number; scrapeGain: number; scrapePan: number; scrapeCutoff: number
  /** The engine's trim, a gain (under 1) over the hum, the rough hum, the thrust and the rush, on top of their own gains. */
  engineTrim: number
}

/** One airbrake's woosh for a frame: its gain (0 to 1, before the loop's level), its playback rate, its low-pass, Hz. */
export interface BrakeWooshMix { gain: number; rate: number; cutoff: number }

/**
 * One airbrake's woosh by how far its panel is out (0 folded to 1 out) and the share of the top speed: folded or at
 * rest it is silent; a little out it is low and soft; fully out it is fuller and somewhat higher. Its gain, its pitch
 * and its low-pass all rise with the panel, and never fall as it opens. Plain, for tests.
 */
export function brakeWoosh(deploy: number, speedShare: number, def: BrakeWooshDef = BRAKE_WOOSH): BrakeWooshMix {
  const d = clamp01(deploy), x = clamp01(speedShare)
  // A panel out in still air is silent; the air over it comes with speed.
  const wind = Math.pow(x, 1.2)
  return {
    gain: Math.pow(d, 1.1) * wind,
    // The pitch leans up a little with speed as well, so the same panel is not the same note at every speed.
    rate: (def.rate.low + (def.rate.full - def.rate.low) * d) * (0.92 + 0.08 * x),
    cutoff: def.cut.low * Math.pow(def.cut.full / def.cut.low, d),
  }
}

/** Every layer's pitch, gain and brightness for a frame of the craft. Gains are 0 to about 1, before each loop's level and the engine's trim. Plain, for tests. */
export function choirMix(i: ChoirInput): ChoirMix {
  const top = i.top > 0 ? i.top : 256
  const x = clamp01(Math.abs(i.speed) / top)
  const a = clamp01(i.accel), sq = clamp11(i.squeeze), sag = clamp01(i.sag), life = clamp01(i.life)
  const up = Math.max(0, sq), light = Math.max(0, -sq)
  // The hum: a fifth higher (1.5 times) from rest to the top speed; a landing sags it; the start brings it up from 55%.
  const humRate = Math.pow(1.5, Math.pow(x, 0.9)) * (1 - SAG_DROP * sag) * (0.55 + 0.45 * life)
  const humGain = (0.6 + 0.18 * x) * (1 + 0.5 * up - 0.3 * light) * life
  const humCutoff = HUM_CUT.rest * Math.pow(HUM_CUT.top / HUM_CUT.rest, x) * (1 + 0.5 * up) * (1 - 0.35 * light)
  // The rough hum is the brightest layer (most of it is above 4 kHz): it is never heard unfiltered.
  const roughCutoff = ROUGH_CUT.rest * Math.pow(ROUGH_CUT.top / ROUGH_CUT.rest, x) * (1 + 0.25 * up)
  const roughGain = Math.min(1, 0.04 + 0.1 * x + 0.86 * Math.pow(up, 0.8)) * life
  // The thrust: ACCEL at once, a little kept at speed so a coast is not an engine cut dead.
  const drive = Math.min(1, Math.pow(a, 0.8) + 0.12 * x)
  const thrustGain = (0.05 + 0.95 * drive) * life
  const thrustCutoff = 240 * Math.pow(THRUST_CUT_TOP / 240, Math.min(1, 0.85 * Math.pow(a, 0.7) + 0.15 * x))
  const thrustRate = 0.8 + 0.2 * x + 0.1 * a
  // The rush: nothing under RUSH_FROM, all of it at the top speed.
  const r = clamp01((Math.abs(i.speed) - RUSH_FROM) / Math.max(1, top - RUSH_FROM))
  const rushGain = Math.pow(r, 1.4) * life
  // The airbrakes: each panel's woosh by how far it is out.
  const wl = brakeWoosh(i.brakeL, x), wr = brakeWoosh(i.brakeR, x)
  // The scrape: the stronger of the lip and the wall, on that one's side. Light contact is well up (the root), so a
  // hull running along a wall is heard; speed and strength raise it and open its low-pass a little.
  const lip = clamp01(i.lip), wall = clamp01(i.scrape ?? 0)
  const rub = Math.max(lip, wall), rubSide = wall > lip ? clamp11(i.scrapeSide ?? 0) : clamp11(i.lipSide)
  return {
    humRate, humGain, humCutoff, roughGain, roughCutoff,
    thrustRate, thrustGain, thrustCutoff,
    rushRate: 0.85 + 0.3 * r, rushGain, rushCutoff: 1600 * Math.pow(RUSH_CUT_TOP / 1600, r),
    brakeLRate: wl.rate, brakeLGain: wl.gain * life, brakeLCutoff: wl.cutoff,
    brakeRRate: wr.rate, brakeRGain: wr.gain * life, brakeRCutoff: wr.cutoff,
    scrapeRate: 0.8 + 0.25 * x + 0.15 * rub, scrapeGain: Math.sqrt(rub) * (0.35 + 0.65 * x) * life, scrapePan: LIP_PAN * Math.sign(rubSide),
    scrapeCutoff: SCRAPE_CUT.light * Math.pow(SCRAPE_CUT.hard / SCRAPE_CUT.light, rub),
    engineTrim: Math.pow(10, (ENGINE_TRIM_DB.rest + (ENGINE_TRIM_DB.top - ENGINE_TRIM_DB.rest) * x) / 20),
  }
}

export interface LandThud {
  /** The landing's hit: its gain (before the one-shot's level). */
  hit: number
  /** The thump under it, the same hit slowed and low-passed: its gain, its playback rate, its low-pass, Hz. */
  thump: number; thumpRate: number; thumpCutoff: number
  /** The hull's scrape burst on a hard one: its gain (before the scrape loop's level; 0 is none), how long, seconds, its rate and its low-pass, Hz. */
  scrape: number; scrapeS: number; scrapeRate: number; scrapeCutoff: number
  /** How far the hum sags, 0 to 1. */
  sag: number
}

/** A landing's sound by how hard it hit, 0 (a gentle touchdown) to 1 (a long, crooked fall). Plain, for tests. */
export function landThud(impact: number): LandThud {
  const i = clamp01(impact)
  // Under LAND_SOFT it is next to nothing; from there it climbs quickly, so a middling landing is already a hit.
  const hard = clamp01((i - LAND_SOFT) / (1 - LAND_SOFT))
  const hit = i < LAND_SOFT ? 0.05 * (i / LAND_SOFT) : 0.05 + 0.75 * Math.pow(hard, 0.8)
  const grind = clamp01((i - LAND_SCRAPE_FROM) / (1 - LAND_SCRAPE_FROM))
  return {
    hit,
    thump: 0.7 * Math.pow(hard, 1.4), thumpRate: 0.62 - 0.12 * hard, thumpCutoff: 110 + 70 * hard,
    scrape: i > LAND_SCRAPE_FROM ? 0.25 + 0.55 * grind : 0, scrapeS: 0.16 + 0.22 * grind, scrapeRate: 0.72 + 0.1 * grind, scrapeCutoff: 2400 + 1400 * grind,
    sag: i < LAND_SOFT ? 0 : 0.3 + 0.7 * hard,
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
  humLp: BiquadFilterNode; roughLp: BiquadFilterNode; thrustLp1: BiquadFilterNode; thrustLp2: BiquadFilterNode; rushLp: BiquadFilterNode
  scrapePan: StereoPannerNode | null; scrapeLp: BiquadFilterNode; brakeLLp: BiquadFilterNode; brakeRLp: BiquadFilterNode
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
  /** A landing, by how hard: the hit, the thump under it, and on a hard one a burst of the hull's scrape. */
  const thud = (impact: number): boolean => {
    const l = live, s = def.shots.land, sc = def.loops.scrape
    if (!l || !s || !l.open || l.ac.state !== 'running') return false
    const m = landThud(impact)
    void Promise.all([bufferOf(l.ac, s.file), m.scrape > 0 ? bufferOf(l.ac, sc.file) : null]).then(([buf, grind]) => {
      if (live !== l || l.gone) return
      try {
        const ac = l.ac, t = ac.currentTime
        if (buf) {
          const src = ac.createBufferSource(), g = ac.createGain()
          src.buffer = buf
          g.gain.value = s.level * m.hit
          src.connect(g); g.connect(l.bus)
          src.start(t)
          if (m.thump > 0) {
            const low = ac.createBufferSource(), lg = ac.createGain(), lp = ac.createBiquadFilter()
            low.buffer = buf
            low.playbackRate.value = m.thumpRate
            lp.type = 'lowpass'; lp.Q.value = 0.707; lp.frequency.value = m.thumpCutoff
            lg.gain.value = s.level * m.thump
            low.connect(lp); lp.connect(lg); lg.connect(l.bus)
            low.start(t)
          }
        }
        if (grind && m.scrape > 0) {
          const src = ac.createBufferSource(), g = ac.createGain(), lp = ac.createBiquadFilter()
          src.buffer = grind
          src.playbackRate.value = m.scrapeRate
          lp.type = 'lowpass'; lp.Q.value = 0.707; lp.frequency.value = m.scrapeCutoff
          // In at once behind the hit, then dying away: a skid, not a loop.
          g.gain.setValueAtTime(0, t)
          g.gain.linearRampToValueAtTime(sc.level * m.scrape, t + 0.012)
          g.gain.setTargetAtTime(0, t + 0.03, m.scrapeS / 3)
          src.connect(lp); lp.connect(g); g.connect(l.bus)
          src.start(t, sc.loopStart)
          src.stop(t + m.scrapeS * 2.5)
        }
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
      lip: undertowLive.lip, lipSide: undertowLive.lipSide, scrape: undertowLive.scrape, scrapeSide: undertowLive.scrapeSide,
      sag, life: clamp01((t - startAt - r.from) / r.s),
    }
  }
  const set = (l: Live, m: ChoirMix, at: number): void => {
    const t = l.ac.currentTime, L = def.loops, nyq = l.ac.sampleRate / 2 - 100
    const to = (p: AudioParam | undefined, v: number, tau = at): void => { p?.setTargetAtTime(v, t, tau) }
    to(l.hum.src?.playbackRate, m.humRate); to(l.rough.src?.playbackRate, m.humRate)
    // The engine's trim is over the four engine layers only, so the airbrakes, the lip and the one-shots keep their level.
    const k = m.engineTrim
    to(l.hum.gain.gain, m.humGain * L.hum.level * k, 0.05); to(l.rough.gain.gain, m.roughGain * L.rough.level * k, 0.05)
    to(l.humLp.frequency, Math.min(m.humCutoff, nyq), 0.05); to(l.roughLp.frequency, Math.min(m.roughCutoff, nyq), 0.05)
    // ACCEL is answered at once: the thrust never waits on the speed's own easing.
    to(l.thrust.src?.playbackRate, m.thrustRate, 0.08)
    to(l.thrust.gain.gain, m.thrustGain * L.thrust.level * k, 0.04)
    to(l.thrustLp1.frequency, Math.min(m.thrustCutoff, nyq), 0.04); to(l.thrustLp2.frequency, Math.min(m.thrustCutoff, nyq), 0.04)
    to(l.rush.src?.playbackRate, m.rushRate, 0.15); to(l.rush.gain.gain, m.rushGain * L.rush.level * k, 0.12)
    to(l.rushLp.frequency, Math.min(m.rushCutoff, nyq), 0.12)
    // Each airbrake's woosh follows its own panel: pitch, low-pass and level together, eased (no steps are heard).
    to(l.brakeL.src?.playbackRate, m.brakeLRate, 0.08); to(l.brakeR.src?.playbackRate, m.brakeRRate, 0.08)
    to(l.brakeL.gain.gain, m.brakeLGain * L.woosh.level, 0.05); to(l.brakeR.gain.gain, m.brakeRGain * L.woosh.level, 0.05)
    to(l.brakeLLp.frequency, Math.min(m.brakeLCutoff, nyq), 0.06); to(l.brakeRLp.frequency, Math.min(m.brakeRCutoff, nyq), 0.06)
    to(l.scrape.src?.playbackRate, m.scrapeRate, 0.1); to(l.scrape.gain.gain, m.scrapeGain * L.scrape.level, 0.03)
    to(l.scrapeLp.frequency, Math.min(m.scrapeCutoff, nyq), 0.05)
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
        const humLp = lowpass(0.707), roughLp = lowpass(0.707), thrustLp1 = lowpass(1.0), thrustLp2 = lowpass(0.707), rushLp = lowpass(0.707)
        humLp.connect(bus); roughLp.connect(bus); thrustLp1.connect(thrustLp2); thrustLp2.connect(bus); rushLp.connect(bus)
        const panL = panner(ac, bus, -BRAKE_PAN), panR = panner(ac, bus, BRAKE_PAN), scrapePan = panner(ac, bus, 0)
        nodes += (panL ? 1 : 0) + (panR ? 1 : 0) + (scrapePan ? 1 : 0)
        const scrapeLp = lowpass(0.707)
        scrapeLp.connect(scrapePan ?? bus)
        const brakeLLp = lowpass(BRAKE_WOOSH.q), brakeRLp = lowpass(BRAKE_WOOSH.q)
        brakeLLp.frequency.value = BRAKE_WOOSH.cut.low; brakeRLp.frequency.value = BRAKE_WOOSH.cut.low
        brakeLLp.connect(panL ?? bus); brakeRLp.connect(panR ?? bus)
        const l: Live = {
          ac, gate: gateNode, bus,
          hum: voice(humLp), rough: voice(roughLp), thrust: voice(thrustLp1), rush: voice(rushLp),
          brakeL: voice(brakeLLp), brakeR: voice(brakeRLp), scrape: voice(scrapeLp),
          humLp, roughLp, thrustLp1, thrustLp2, rushLp, scrapePan, scrapeLp, brakeLLp, brakeRLp, nodes, open: false, timer: null, gone: false,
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
        // sides are never the same air.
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
        start(l.brakeL, 'woosh'); start(l.brakeR, 'woosh', 2.7); start(l.scrape, 'scrape')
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
        // A landing: the ride's (state.ts landedAt, as hard as its impact), or the flight's own air ending (LAND_PLAIN);
        // one thud, and the hum sags by as much.
        const air = shipFlight.air === true || undertowLive.air === true
        const r = shotsFor(was, { accel: 0, fans: 0, air, leapt: shipFlight.leapt === true }, step)
        was = r.next
        let land = r.shots.includes('land'), impact = LAND_PLAIN
        if (undertowLive.landedAt !== landed) {
          landed = undertowLive.landedAt
          if (Number.isFinite(landed) && undertowLive.clock - landed < 0.3) { land = true; impact = clamp01(undertowLive.impact) }
        }
        sag *= Math.exp(-step / SAG_S)
        if (land && n - thumpAt >= LAND_GAP_S) { thumpAt = n; sag = Math.max(sag, landThud(impact).sag); thud(impact) }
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
