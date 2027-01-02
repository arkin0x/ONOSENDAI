/**
 * nocturneVoice.ts - NOCTURNE's sound, THE SECTION (onosendai/hovercraft-2026-12-31/new-entrants-r2-2026-12-31/NOTES.md):
 * bowed strings. One low held note from the double basses; a second note a fifth above joins at half speed, and the
 * two close to a unison at the top speed. All of it is recordings of an orchestra's strings and percussion, of wind,
 * of cloth and of a car's doors (public/audio/nocturne, CREDITS.md), layered and steered here; nothing is synthesised.
 *
 * | Layer | What | How it answers |
 * |---|---|---|
 * | the bass | the cushion, always on: double basses and cellos holding a low E | rises a fifth from rest to the top speed; louder and brighter when the cushion is squeezed, thinner when it is light |
 * | the fifth | the same players on the B above | silent under half speed; joins there a fifth over the bass and falls as the bass rises, the two meeting on one note at the top speed |
 * | the tremolo | the basses and cellos, bows shaking | digs in at once on ACCEL and as the cushion is squeezed; it keeps the bass's pitch |
 * | the thrust | a bass drum roll, a gong roll and a cymbal roll, low-passed | its gain and its brightness follow ACCEL's spool at once; no click on ACCEL |
 * | the rush | wind, and the basses' harmonics | silent under RUSH_FROM gibsons a second, full at the top speed |
 * | the airbrakes | a chunk as a panel opens (a struck pipe, then a heavy car door shut over a soft bass drum stroke), and a woosh of air while it is out (muffled rushing air, a strong wind's low end), low-passed (NOCTURNE_WOOSH) | each panel in its own ear; the woosh is silent folded, low and soft a little out, fuller and higher fully out, and only at speed |
 * | the lip | a cello's body scraped | while the hull scrapes a wall's lip, on that side |
 * | one-shots | the start (a bow's attack and a cymbal swell), a landing (a bass drum, the bass sagging under it), a jump (a plucked string) | once each |
 *
 * The player is the one APSIS's sound is on (apsis/apsisVoice.ts makeHoverVoice), behind the same ShipSound the
 * flight side calls and the same gates, read from the same live hover state (undertow/state.ts).
 */

import { hoverCommonMix, makeHoverVoice, type HoverMix, type HoverVoiceDef } from '../apsis/apsisVoice'
import { BRAKE_PAN, SAG_DROP, type BrakeWooshDef, type ChoirInput } from '../undertow/undertowVoice'

const clamp01 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0)
const clamp11 = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0)
const smooth = (t: number): number => { const c = clamp01(t); return c * c * (3 - 2 * c) }

export type NocturneLoop = 'bass' | 'fifth' | 'tremolo' | 'thrust' | 'rush' | 'brakeL' | 'brakeR' | 'scrape'

/** NOCTURNE's airbrake woosh: deep and smooth. */
export const NOCTURNE_WOOSH: BrakeWooshDef = { rate: { low: 0.72, full: 1.12 }, cut: { low: 300, full: 1900 }, q: 4.5 }
/** A fifth, as a ratio of pitches. */
export const FIFTH = 1.5
/** The fifth's file is recorded this far above the bass's (fifth-loop.mp3 is a B, bass-loop.mp3 the E under it). */
export const FIFTH_FILE_OVER_BASS = FIFTH
/** The share of the top speed where the fifth joins, and how much further on it is fully in. */
export const FIFTH_FROM = 0.5
export const FIFTH_IN_OVER = 0.12

/**
 * The two notes at a share of the top speed, as pitches over the bass at rest: the bass rises a fifth from rest to
 * the top; the second note is a fifth over it up to half speed, then falls as the bass rises, and they meet. Plain, for tests.
 */
export function nocturneNotes(x: number): { bass: number; fifth: number } {
  const c = clamp01(x)
  return { bass: Math.pow(FIFTH, c), fifth: Math.pow(FIFTH, c < FIFTH_FROM ? 1 + c : 2 - c) }
}

/** Every NOCTURNE layer's pitch, gain and brightness for a frame of the craft. Plain, for tests. */
export function nocturneMix(i: ChoirInput): HoverMix<NocturneLoop> {
  const c = hoverCommonMix(i, NOCTURNE_WOOSH), x = c.x
  const a = clamp01(i.accel), sq = clamp11(i.squeeze), sag = clamp01(i.sag), life = clamp01(i.life)
  const up = Math.max(0, sq), light = Math.max(0, -sq)
  // A landing sags both notes together; the start brings them up from 55%.
  const bend = (1 - SAG_DROP * sag) * (0.55 + 0.45 * life)
  const n = nocturneNotes(x)
  const cushion = (1 + 0.5 * up - 0.3 * light) * life
  // The bows lean in with ACCEL: a little brighter at once.
  const cutoff = 1000 * Math.pow(5200 / 1000, Math.min(1, x + 0.15 * a)) * (1 + 0.8 * up) * (1 - 0.35 * light)
  // The thrust: ACCEL at once, a little kept at speed so a coast is not an engine cut dead.
  const drive = Math.min(1, Math.pow(a, 0.8) + 0.12 * x)
  return {
    layers: {
      bass: { rate: n.bass * bend, gain: (0.6 + 0.18 * x) * cushion, cutoff },
      fifth: { rate: (n.fifth / FIFTH_FILE_OVER_BASS) * bend, gain: smooth((x - FIFTH_FROM) / FIFTH_IN_OVER) * (0.5 + 0.2 * x) * cushion, cutoff },
      tremolo: { rate: n.bass * bend, gain: Math.min(1, 0.03 + 0.08 * x + 0.8 * Math.pow(up, 0.8) + 0.32 * Math.pow(a, 0.8)) * life },
      thrust: { rate: 0.8 + 0.2 * x + 0.1 * a, gain: (0.05 + 0.95 * drive) * life, cutoff: 240 * Math.pow(7500 / 240, Math.min(1, 0.85 * Math.pow(a, 0.7) + 0.15 * x)) },
      rush: c.rush, brakeL: c.brakeL, brakeR: c.brakeR, scrape: c.scrape,
    },
  }
}

const N = '/audio/nocturne/'
export const NOCTURNE_VOICE: HoverVoiceDef<NocturneLoop> = {
  loops: {
    bass: { file: `${N}bass-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.8, lowpass: [0.707], tau: { gain: 0.05, rate: 'speed' } },
    fifth: { file: `${N}fifth-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.75, offset: 2.1, lowpass: [0.707], tau: { gain: 0.09, rate: 'speed' } },
    // ACCEL is answered at once: the bows and the thrust never wait on the speed's own easing.
    tremolo: { file: `${N}tremolo-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.5, offset: 1.3, tau: { gain: 0.04, rate: 'speed' } },
    thrust: { file: `${N}thrust-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.6, lowpass: [1.0, 0.707], tau: { gain: 0.04, rate: 0.08 } },
    rush: { file: `${N}rush-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.5, lowpass: [0.707], tau: { gain: 0.12, rate: 0.15 } },
    // The right airbrake starts further round the same loop, so the two sides are never the same air. Each follows
    // its own panel: pitch, low-pass and level together, eased.
    brakeL: { file: `${N}brake-woosh-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.53, lowpass: [NOCTURNE_WOOSH.q], pan: -BRAKE_PAN, tau: { gain: 0.05, rate: 0.08, cutoff: 0.06 } },
    brakeR: { file: `${N}brake-woosh-loop.mp3`, loopStart: 3, loopEnd: 9, level: 0.53, offset: 2.7, lowpass: [NOCTURNE_WOOSH.q], pan: BRAKE_PAN, tau: { gain: 0.05, rate: 0.08, cutoff: 0.06 } },
    scrape: { file: `${N}lip-scrape-loop.mp3`, loopStart: 2, loopEnd: 6, level: 0.45, pan: 'live', tau: { gain: 0.03, rate: 0.1 } },
  },
  shots: {
    start: { file: `${N}start.mp3`, level: 0.7 },
    land: { file: `${N}land.mp3`, level: 0.8 },
    jump: { file: `${N}jump.mp3`, level: 0.55 },
    brakeOpen: { file: `${N}brake-chunk.mp3`, level: 0.58 },
  },
  startRise: { from: 0.25, s: 0.9 },
  mix: nocturneMix,
}

/** NOCTURNE's sound. */
export const nocturneSound = makeHoverVoice(NOCTURNE_VOICE)
