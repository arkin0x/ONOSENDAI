/**
 * hoverKit.ts - the hovercraft's track kit and its first test course (hovercraft-2026-12-31/TRACK-KIT.md; owner,
 * 2026-12-31: "the hovercraft will be larger and it will probably need its own track set ... something with deeper
 * walls"), for UNDERTOW at 256 g/s. The same kit language as the Hornet's (lib/track/pieces.ts: one section swept along
 * a path, the same LANE), sized by time at 256: a 48 wide floor, walls curling up out of it at radius 16 to 32 high,
 * 64 high in the canyon; turns at radius 512 (steering) and 256 (the airbrake corner); a 360 degree corkscrew over
 * 1024 g (90 degrees a second at 256). LOCAL ONLY, behind a preview's `?undertow=1` (lib/ships/undertow/flag.ts):
 * drawn on this device, never published.
 *
 * Every piece of a channel meets the next at the one channel connector (the floor and both 32 walls), so any two
 * join; a piece with other walls (the canyon, the corner, the open bank's curb) grows them in and out over its first and
 * last 128 g.
 */

import { ARC, ST, addPieces, grow, bankEase, smooth, type PieceDef, type Section } from './pieces'
import type { CourseDef } from './course'

/** The floor's half width: a 48 wide road. */
export const HV_HALF = 24
/** A curl of radius `r` turned a quarter and run straight on to `high` over the floor: its length across. */
const wallLen = (r: number, high: number): number => (r * Math.PI) / 2 + Math.max(0, high - r)
/** The standard channel wall: radius 16, 32 high. */
export const HV_WALL = { r: 16, l: wallLen(16, 32) }
/** The canyon's: radius 24, 64 high. */
export const HV_CANYON = { r: 24, l: wallLen(24, 64) }
/** The open road's curb: radius 16, 4 high (a quarter turn would be 16: the curl is cut where it reaches 4). */
export const HV_CURB = { r: 16, l: 16 * Math.acos(1 - 4 / 16) }
/** Walls grow in and out over this long, gibsons (half a second at 256). */
export const HV_GROW = 128

const channel = (): Partial<Section> => ({ aL: HV_HALF, aR: HV_HALF, rL: HV_WALL.r, rR: HV_WALL.r, lL: HV_WALL.l, lR: HV_WALL.l, tL: 90, tR: 90 })
/** Walls of radius `r` and length `l` in the middle of a piece, grown from the channel's over HV_GROW at each end. */
const walls = (to: { r: number; l: number }, left = true, right = true) => (s: number, L: number): Partial<Section> => {
  const k = grow(HV_GROW)(s, L)
  const r = HV_WALL.r + (to.r - HV_WALL.r) * k, l = HV_WALL.l + (to.l - HV_WALL.l) * k
  return { aL: HV_HALF, aR: HV_HALF, rL: left ? r : HV_WALL.r, rR: right ? r : HV_WALL.r, lL: left ? l : HV_WALL.l, lR: right ? l : HV_WALL.l, tL: 90, tR: 90 }
}

/**
 * A floor this long dips and rises as high again over a crest, level and flat at both ends (so it joins as any piece
 * does): about 0.65 `depth` down at a third of the way, as high up at two thirds, gentle at 256.
 */
const dipCrest = (len: number, depth: number): PieceDef['path'] => ({ kind: 'func', f: (t) => [0, (-depth * Math.sin(2 * Math.PI * t) * (1 - Math.cos(2 * Math.PI * t))) / 2, len * t] })

// ---------------------------------------------------------------- the course's lengths, so it closes

/** The S-bend: two 45 degree channel sweepers at radius 512, left then right: how far forward and how far across. */
const S_R = 512, S_FWD = 2 * S_R * Math.sin(Math.PI / 4), S_SIDE = 2 * S_R * (1 - Math.cos(Math.PI / 4))
/** The legs (course space, the start heading north, every corner a left one: 512, 512, 256, 512). */
const LEG1 = 256 + 1024 + 1024
const LEG2 = 1024 + 256
const LEG4_FILL = LEG2 + 256 - S_FWD
const LEG3 = LEG1 + 512 - 512 - 256 + S_SIDE + 512
const LEG3_FILL = LEG3 - 768 - 512 - 64

export const HOVER_PIECES: readonly PieceDef[] = [
  { id: 'HV-GATE', name: 'START / FINISH GATE 48', path: ST(256), gate: 'start', sec: channel, wallLines: 'LR' },
  { id: 'HV-CHECK', name: 'CHECKPOINT 48', path: ST(64), gate: 'check', sec: channel },
  { id: 'HV-ST-256', name: 'CHANNEL 256', path: ST(256), sec: channel, wallLines: 'LR' },
  { id: 'HV-ST-1024', name: 'CHANNEL 1024', path: ST(1024), sec: channel, wallLines: 'LR' },
  { id: 'HV-FILL-3', name: 'CHANNEL (the back straight)', path: ST(LEG3_FILL), sec: channel, wallLines: 'LR' },
  { id: 'HV-FILL-4', name: 'CHANNEL (the run home)', path: ST(LEG4_FILL), sec: channel, wallLines: 'LR' },
  { id: 'HV-SW-512-90', name: 'SWEEPER 512', path: ARC(512, 90), sec: channel, wallLines: 'LR' },
  { id: 'HV-SW-512-45', name: 'SWEEPER 512 / 45', path: ARC(S_R, 45), sec: channel, wallLines: 'LR' },
  // The airbrake corner: radius 256, its outer (right-hand, as it turns left) wall a canyon's.
  { id: 'HV-CN-256-90', name: 'CORNER 256', path: ARC(256, 90), sec: walls(HV_CANYON, false, true), wallLines: 'LR' },
  { id: 'HV-CANYON-512', name: 'CANYON 512', path: ST(512), sec: walls(HV_CANYON), wallLines: 'LR' },
  // The banked turn: open road (a 4 high curb) banked 30 degrees round radius 512, the walls down and up again at its ends.
  { id: 'HV-BANK-512-90', name: 'BANK 512', path: ARC(512, 90), sec: walls(HV_CURB), bank: (s, L) => 30 * smooth.sm2(Math.min(s / 200, (L - s) / 200, 1)) },
  // The dip and the crest: about 23 down, 23 up, over 768.
  { id: 'HV-DIP-768', name: 'DIP AND CREST', path: dipCrest(768, 36), sec: channel, wallLines: 'LR' },
  // The corkscrew (owner, 2026-12-31: "a full 360 twist of the track along its length"): the whole channel rolled once
  // round its line over 1024, eased in and out, so the hold follows its normal the whole way round.
  { id: 'HV-CORK-1024', name: 'CORKSCREW 1024', path: ST(1024), sec: channel, bank: (s, L) => 360 * smooth.sm2(s / L), wallLines: 'LR' },
]
addPieces(HOVER_PIECES)
void bankEase

const p = (id: string, o: { m?: boolean } = {}): { id: string; m?: boolean } => ({ id, ...o })

/**
 * THE TIDEWAY: UNDERTOW's first test course, a closed circuit of about 10,800 g, a lap of about 45 s flat out.
 *
 * | Run | What |
 * |---|---|
 * | the main straight | the gate and two CHANNEL 1024s: 2304 g, long enough to reach 256 |
 * | the first sweeper | SWEEPER 512 at full speed, high on the outer wall |
 * | the corkscrew | CORKSCREW 1024, the channel rolled once round, then a CHANNEL 256 |
 * | the banked turn | BANK 512, open road with a curb, banked 30 degrees |
 * | the back straight | DIP AND CREST, the CANYON 512 (walls 64 high), a checkpoint and the long channel |
 * | the airbrake corner | CORNER 256: 57 degrees a second at 256, an airbrake or the wall |
 * | the S | SWEEPER 512 / 45 left, then right: wall to wall |
 * | home | the run home and SWEEPER 512 onto the gate |
 */
export const TIDEWAY: CourseDef = {
  id: 'tideway',
  name: 'THE TIDEWAY',
  startS: 40,
  steps: [
    p('HV-GATE'), p('HV-ST-1024'), p('HV-ST-1024'),
    p('HV-SW-512-90'),
    p('HV-CORK-1024'), p('HV-ST-256'),
    p('HV-BANK-512-90'),
    p('HV-DIP-768'), p('HV-CANYON-512'), p('HV-CHECK'), p('HV-FILL-3'),
    p('HV-CN-256-90'),
    p('HV-SW-512-45'), p('HV-SW-512-45', { m: true }), p('HV-FILL-4'),
    p('HV-SW-512-90'),
  ],
}
