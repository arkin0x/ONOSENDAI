/**
 * hoverPieces.ts - the rest of the hovercraft's track kit (hovercraft-2026-12-31/TRACK-KIT.md section 2), for the track
 * builder: open road, the open bank at 45, the slot, the S-channel, the half-pipe, the pipe and its bend, the two jump
 * sets (the skip and the leap), the fallaway, the wave, the adapter to the Hornet's road and the on-ramp. LOCAL ONLY,
 * behind a preview's `?trackbuilder=1` (flag.ts): drawn on this device, never published.
 *
 * Every piece meets the next at the channel's connector (lib/track/hoverKit.ts: the 48 floor and both 32 walls), so any
 * two join, exactly as THE TIDEWAY's pieces do; a piece with other walls grows them in and out over HV_GROW (128 g) at
 * each end. The exceptions are the ends that are not connectors: a kicker's lip, a landing's mouth, the on-ramp's
 * blade, and the adapter's narrow end, which is the Hornet's road (24 wide, no walls).
 *
 * Under the channel connector every channel already keeps its walls end to end, so TRACK-KIT's CHANNEL, RUNNING is the
 * CHANNEL 256 (hoverKit.ts), and its CHANNEL 512 is the builder's (kits.ts).
 */

import { ARC, ST, addPieces, closedCurl, grow, smooth, SECTION, type PieceDef, type Section } from '../pieces'
import { HV_CANYON, HV_CURB, HV_GROW, HV_HALF, HV_WALL } from '../hoverKit'

const { sm, sm2 } = smooth

/** The channel's connector section (hoverKit.ts). */
const CHANNEL: Readonly<Partial<Section>> = { aL: HV_HALF, aR: HV_HALF, rL: HV_WALL.r, rR: HV_WALL.r, lL: HV_WALL.l, lR: HV_WALL.l, tL: 90, tR: 90 }
const KEYS = ['aL', 'aR', 'lL', 'lR', 'rL', 'rR', 'tL', 'tR', 'th'] as const

/** Section `a` blended to `b` by `k` (0: a, 1: b); a key neither gives is left to the default. */
function blend(a: Partial<Section>, b: Partial<Section>, k: number): Partial<Section> {
  const out: Partial<Section> = {}
  for (const key of KEYS) {
    const x = a[key] ?? SECTION[key], y = b[key] ?? SECTION[key]
    if (a[key] !== undefined || b[key] !== undefined) out[key] = x + (y - x) * k
  }
  return out
}
/** A section grown in from the channel's over HV_GROW at each end, `mid` in the middle. */
const grown = (mid: Partial<Section>) => (s: number, L: number): Partial<Section> => blend(CHANNEL, mid, grow(HV_GROW)(s, L))
const channel = (): Partial<Section> => ({ ...CHANNEL })

/** The open road: the floor with a 4 high curb each side (hoverKit.ts HV_CURB). */
const ROAD = { ...CHANNEL, lL: HV_CURB.l, lR: HV_CURB.l }
/** The slot: a canyon whose floor narrows to 24, one craft wide. */
const SLOT = { aL: 12, aR: 12, rL: HV_CANYON.r, rR: HV_CANYON.r, lL: HV_CANYON.l, lR: HV_CANYON.l, tL: 90, tR: 90 }
/** The half-pipe: both sides curling at radius 40 to lips 40 high (a quarter turn), the floor narrowed to 16. */
const HALF_PIPE = { aL: 8, aR: 8, rL: 40, rR: 40, lL: (40 * Math.PI) / 2, lR: (40 * Math.PI) / 2, tL: 90, tR: 90 }
/** The pipe: the floor's edges curling half a turn at radius 32 and on across the roof to meet (pieces.ts closedCurl). */
const PIPE_R = 32
const PIPE = { aL: HV_HALF, aR: HV_HALF, rL: PIPE_R, rR: PIPE_R, tL: 180, tR: 180, lL: closedCurl(PIPE_R, HV_HALF), lR: closedCurl(PIPE_R, HV_HALF) }

/** A floor rising `up` (or falling, turned round) over `len`, level at both ends. */
const rise = (len: number, up: number): PieceDef['path'] => ({ kind: 'func', f: (t) => [0, up * sm2(t), len * t] })

/** A kicker `len` long whose lip is `lip` high: a parabola off the level floor, the walls down and the slab thinned to a blade at the lip. */
function kicker(id: string, name: string, len: number, lip: number): PieceDef {
  return {
    id, name, ends: 'entry', kicker: true, lane: { strength: 1.5 },
    path: { kind: 'func', f: (t) => [0, lip * t * t, len * t] },
    sec: (s, L) => {
      const down = 1 - sm((s - (L - 64)) / 64)
      return { ...CHANNEL, lL: HV_WALL.l * down, lR: HV_WALL.l * down, th: 2 - 1.75 * sm(s / L) }
    },
  }
}
/** A landing `len` long: its mouth 72 wide (a blade you meet), narrowing to the floor's 48 over its first 256, walls 32 all along. */
function landing(id: string, name: string, len: number, path: PieceDef['path'] = ST(len)): PieceDef {
  return {
    id, name, ends: 'exit', landing: true, path, wallLines: 'LR',
    sec: (s) => { const w = 12 * (1 - sm(s / 256)); return { ...CHANNEL, aL: HV_HALF + w, aR: HV_HALF + w, th: 0.25 + 1.75 * sm(s / 24) } },
  }
}

/**
 * THE FALLAWAY: the floor drops away along the curve a craft leaving it level at 256 g/s would fly (66.7 g/s² of fall),
 * a little faster, for its first 256 (a second at 256), then eases level again over the last 256. At top speed you float
 * just over it; any slower and the floor falls away less quickly than you would, so you stay on it.
 */
const FALL_V = 256, FALL_G = 66.7
const FALL_A = (FALL_G / (2 * FALL_V * FALL_V)) * 1.05
const FALL_HALF = 256
const FALL_SLOPE = 2 * FALL_A * FALL_HALF
const fallaway = (x: number): number => {
  if (x <= FALL_HALF) return -FALL_A * x * x
  const u = x - FALL_HALF
  // The slope eases from the drop's steepest back to level, linearly: the floor curves up, pressing you onto it.
  return -FALL_A * FALL_HALF * FALL_HALF - FALL_SLOPE * (u - (u * u) / (2 * FALL_HALF))
}

/** The adapter's section: the Hornet's road (24 wide, no walls) growing to the channel over its length. */
const adapter = (s: number, L: number): Partial<Section> => {
  const k = sm2(s / L)
  return blend({ aL: SECTION.aL, aR: SECTION.aR, rL: HV_WALL.r, rR: HV_WALL.r, lL: 0, lR: 0, tL: 90, tR: 90 }, CHANNEL, k)
}

export const HOVER_BUILDER_PIECES: readonly PieceDef[] = [
  // Open road.
  { id: 'HV-ROAD-256', name: 'ROAD 256', path: ST(256), sec: grown(ROAD) },
  { id: 'HV-ROAD-512', name: 'ROAD 512', path: ST(512), sec: grown(ROAD) },
  { id: 'HV-ROAD-1024', name: 'ROAD 1024', path: ST(1024), sec: grown(ROAD) },
  { id: 'HV-BANK-512-45', name: 'BANK 512 / 45', path: ARC(512, 45), sec: grown(ROAD), bank: (s, L) => 30 * sm2(Math.min(s / 128, (L - s) / 128, 1)) },
  // Channels.
  { id: 'HV-SLOT-512', name: 'SLOT', path: ST(512), sec: grown(SLOT), wallLines: 'LR' },
  { id: 'HV-S-512', name: 'S-CHANNEL', path: { kind: 'turtle', segs: [{ len: (512 * Math.PI) / 4, yaw: 45 }, { len: (512 * Math.PI) / 4, yaw: -45 }] }, sec: channel, wallLines: 'LR' },
  // Pipes.
  { id: 'HV-HALFPIPE-512', name: 'HALF-PIPE 512', path: ST(512), sec: grown(HALF_PIPE), wallLines: 'LR' },
  { id: 'HV-PIPE-512', name: 'PIPE 512', path: ST(512), tunnel: true, sec: grown(PIPE), wallLines: 'LR' },
  { id: 'HV-PIPE-512-45', name: 'PIPE BEND 512 / 45', path: ARC(512, 45), tunnel: true, sec: grown(PIPE), wallLines: 'LR' },
  // Jumps: the leap and the skip (laid as sets, kits.ts), and the fallaway.
  kicker('HV-KICK-6', 'KICKER 6', 192, 10),
  landing('HV-LAND-512', 'LANDING 512', 512),
  kicker('HV-KICK-4', 'KICKER 4', 128, 4.5),
  landing('HV-LAND-384', 'LANDING 384', 384),
  // The crooked landing: LANDING 512's mouth, but the pad itself bends 45 degrees left at radius 1024 as you come down.
  landing('HV-LAND-BEND', 'LANDING, CROOKED', (1024 * Math.PI) / 4, ARC(1024, 45)),
  { id: 'HV-FALL-512', name: 'THE FALLAWAY', path: { kind: 'func', f: (t) => [0, fallaway(512 * t), 512 * t] }, sec: channel, wallLines: 'LR' },
  // Climbs.
  { id: 'HV-WAVE-768', name: 'WAVE', path: { kind: 'func', f: (t) => [0, 8 * (1 - Math.cos(6 * Math.PI * t)), 768 * t] }, sec: channel, wallLines: 'LR' },
  // Joins and ends.
  { id: 'HV-ADAPT', name: 'ADAPTER 24 TO 48', path: ST(256), sec: adapter },
  {
    id: 'HV-ONRAMP', name: 'ON-RAMP', ends: 'entry', path: rise(256, -8),
    sec: (s, L) => { const k = sm(s / L); return { ...CHANNEL, aL: HV_HALF + 16 * k, aR: HV_HALF + 16 * k, lL: HV_WALL.l * (1 - k), lR: HV_WALL.l * (1 - k), th: 2 - 1.75 * sm((s - L / 2) / (L / 2)) } },
  },
]
addPieces(HOVER_BUILDER_PIECES)

/** The ramp both ways is the builder's RAMP 64 (kits.ts), laid turned round to descend. */
export const HOVER_RAMP = 'HV-RAMP-64'
