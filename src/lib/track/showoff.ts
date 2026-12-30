/**
 * showoff.ts - the show-off pieces (onosendai/cyber-hornet-2026-12-29/track-kit/showoff/: round 1, SHOWOFF.md, and the
 * glass of round 2b, round2b/SHOWOFF2B.md), ported from the design's own math (showoff.js, round2b.js), and the pieces
 * of several parts. LOCAL ONLY, as the rest of the kit: nothing here is published.
 *
 * Each piece is ONE shard whatever its size (owner, 2026-12-31: the 512 g reach rule is dropped; the SNO bound is 4,096
 * from the origin). A piece of several parts (the Braid's barrel, three tubes and barrel again; the Drop's barrel and
 * its catch road; the Island's two roads) is still one shard: its parts are laid with the one matrix, and a rider finds
 * the track near it by segment (lib/track/surface.ts CourseIndex), never by distance from its anchor.
 *
 * | Piece | What | Length |
 * |---|---|---|
 * | THE BARREL, BARREL BEND | the road folds DOWN into a glass barrel 48 across, ridden round the outside, and unfolds | 512, 402 |
 * | THE BORE | the road flares UP into a glass pipe 32 across, ridden inside: floor, walls and ceiling one surface | 384 |
 * | THE BRAID (OUTSIDE), (INSIDE) | a barrel parts into three glass tubes that weave over and under once and join again; five lanes | 1408 |
 * | THE DROP | an outside barrel that just ends, over a catch road 192 wide, 96 below | 896 |
 * | SAUCER, PANE | a wide dish through 180 degrees; a glass road with two faces | 804, 384 |
 * | SPIRE 128, 256, 512, DRILL SPIRE | straight up a wall, over the top on the outside, straight down (the Drill rolls a full turn each way) | 366 to 1134 |
 * | OVERHANG 128, 256 | up a wall and on over: you leave upside down, heading back | 183, 311 |
 * | PILLAR WRAP | up onto the outside of a glass column, once round it climbing, out over its dome | 622 |
 * | BRINK, COVE | the road rolls over its own edge round a line 32 below (above) it | 141 |
 * | SLOW ROLL 180 | half a turn over 512 | 512 |
 * | ISLAND | the kit's: splits round a gap and joins again (two parts) | 384 |
 *
 * A CLOSED SECTION IS ONE CONTINUOUS SURFACE: where a barrel's two edges meet they are the same line (0.0000 g apart at
 * every closed frame), no edge line is drawn there, and the lane declares no edge (a null half-width: no lip, no rail).
 */

import { Vector3 } from 'three'
import { ARC, DEG, ST, addPieces, grow, smooth, type PieceDef, type Section } from './pieces'

const { sm, sm2, clamp } = smooth
const cl = (t: number): number => clamp(t, 0, 1)

// ---------------------------------------------------------------- the barrel section

/** THE BARREL: 48 across, so its wall is a road 151 wide rolled into a ring. */
export const RB = 24
/** THE BORE: 32 across inside. */
export const RP = 16
/**
 * The road opening into a barrel of radius `R`: g = 0 the plain road, g = 1 the full ring. The flat shrinks to nothing
 * as the edges curl and meet. `fold` -1: the edges curl down (ride the outside); +1: up (ride the inside).
 */
export function barrelSec(g: number, R = RB, fold = -1): Partial<Section> {
  const a = 11 * (1 - g), l = Math.PI * R * g
  return { aL: a, aR: a, rL: fold * R, rR: fold * R, tL: fold * 180, tR: fold * 180, lL: l, lR: l }
}

// ---------------------------------------------------------------- THE BRAID

const BR = { flare: 128, hold: 32, split: 192, weave: 704, z1: 0, z2: 0, z3: 0, z4: 0, len: 0 }
BR.z1 = BR.flare + BR.hold; BR.z2 = BR.z1 + BR.split; BR.z3 = BR.z2 + BR.weave; BR.z4 = BR.z3 + BR.split; BR.len = BR.z4 + BR.hold + BR.flare
export { BR }
type BraidWay = 'out' | 'in'
/** How far the weave swings sideways and up and down, how far apart the tubes stand when they close (round2b.js BRV). */
export const BRV: Record<BraidWay, { fold: number; rs: number; A: number; B: number; rho: number; blend: number; t0: number; th: number[] }> = {
  out: { fold: -1, rs: 12, A: 80, B: 38, rho: 42, blend: 0.2, t0: 40 * DEG, th: [90, -30, 210].map((d) => d * DEG) },
  in: { fold: 1, rs: 14, A: 72, B: 32, rho: 36, blend: 0.2, t0: 320 * DEG, th: [-90, 30, 150].map((d) => d * DEG) },
}
/** Strand k of a Braid at z: its tube's middle, the way from the middle to its riding line, its radius, how far round its wall has closed (radians each way), how far apart. */
export function strand(k: number, z: number, v: BraidWay = 'out'): { c: [number, number]; d: [number, number]; r: number; phi: number; p: number } {
  const C = BRV[v], p = sm2(Math.min(z - BR.z1, BR.z4 - z) / BR.split)
  const r = RB - (RB - C.rs) * p, phi = (60 + 120 * sm2((p - 0.5) / 0.5)) * DEG
  const q = cl((z - BR.z2) / BR.weave), w = sm(q / C.blend) * sm((1 - q) / C.blend), tau = 2 * Math.PI * q + C.t0 + (2 * Math.PI * k) / 3
  const rho = C.rho * sm2(p / 0.85)
  const cx = (1 - w) * Math.cos(C.th[k]) * rho + w * C.A * Math.sin(tau)
  const cy = C.fold * RB + (1 - w) * Math.sin(C.th[k]) * rho + w * C.B * Math.sin(2 * tau)
  return { c: [cx, cy], d: [Math.cos(C.th[k]), Math.sin(C.th[k])], r, phi, p }
}
/** A tube's section at z: no flat, each side curled round its tube by `phi` (a third of the barrel at first, a whole tube once closed). */
function strandSec(k: number, z: number, v: BraidWay): Partial<Section> {
  const s = strand(k, z, v), fo = BRV[v].fold
  return { aL: 0, aR: 0, rL: fo * s.r, rR: fo * s.r, tL: fo * 180, tR: fo * 180, lL: s.r * s.phi, lR: s.r * s.phi }
}
function braid(v: BraidWay): PieceDef[] {
  const id = v === 'out' ? 'BRAID' : 'BRAID-IN', fo = BRV[v].fold
  const lineZ = (z0: number, z1: number) => ({ kind: 'func' as const, f: (t: number) => [0, 0, z0 + (z1 - z0) * t] as const })
  const tube = (k: number): PieceDef => ({
    id: `${id}/${k + 1}`, name: `${id} tube ${k + 1}`,
    path: {
      kind: 'func',
      f: (t) => { const z = BR.z1 + (BR.z4 - BR.z1) * t, s = strand(k, z, v); return [s.c[0] + s.d[0] * s.r, s.c[1] + s.d[1] * s.r, z] },
      up: (t) => { const s = strand(k, BR.z1 + (BR.z4 - BR.z1) * t, v); return new Vector3(-fo * s.d[0], -fo * s.d[1], 0) },
    },
    sec: (_s, _L, p) => strandSec(k, -p.z, v),
    open: () => 1,
  })
  return [
    { id: `${id}/0`, name: `${id} in`, path: lineZ(0, BR.z1), sec: (s) => barrelSec(sm2(s / BR.flare), RB, fo), open: (s) => sm2(s / BR.flare) },
    tube(0), tube(1), tube(2),
    { id: `${id}/4`, name: `${id} out`, path: lineZ(BR.z4, BR.len), sec: (s, L) => barrelSec(sm2((L - s) / BR.flare), RB, fo), open: (s, L) => sm2((L - s) / BR.flare) },
  ]
}

// ---------------------------------------------------------------- THE DROP

export const DR = { flare: 128, lip: 256, fall: 96, c0: 240, cLen: 656, wide: 96, flat: 320 }
/** The catch road's half-width at `s` along it: 96 for 320, funnelling to the road's 11 over 288, then 48 of road. */
export const catchHalf = (s: number): number => 11 + (DR.wide - 11) * (1 - sm2((s - DR.flat) / (DR.cLen - DR.flat - 48)))

// ---------------------------------------------------------------- round 1: Spires, Overhangs, the Pillar, Brink, Cove

const Q = Math.PI / 2
const R_SPIRE = 48
const spire = (H: number) => { const h = H - 2 * R_SPIRE; return { kind: 'turtle' as const, segs: [{ len: Q * R_SPIRE, pitch: 90 }, { len: h }, { len: Math.PI * R_SPIRE, pitch: -180 }, { len: h }, { len: Q * R_SPIRE, pitch: 90 }] } }
const overhang = (H: number) => ({ kind: 'turtle' as const, segs: [{ len: Q * R_SPIRE, pitch: 90 }, { len: H - 2 * R_SPIRE }, { len: Q * R_SPIRE, pitch: 90 }] })
const drillBank = (H: number) => { const h = H - 2 * R_SPIRE, s1 = Q * R_SPIRE, s2 = s1 + h + Math.PI * R_SPIRE; return (s: number): number => 360 * sm2((s - s1) / h) - 360 * sm2((s - s2) / h) }
export const PIL = { r: 80, Rc: 48, C: 256 }
function pillarAt(t: number): { p: [number, number, number]; u: Vector3 } {
  const { r, Rc, C } = PIL, zc = r + Rc, t1 = 0.14, t2 = 0.86
  if (t <= t1) { const x = t / t1, a = Q * x * x; return { p: [0, r * (1 - Math.cos(a)), r * Math.sin(a)], u: new Vector3(0, Math.cos(a), Math.sin(a)) } }
  if (t <= t2) { const y = C * ((t - t1) / (t2 - t1)), ph = 2 * Math.PI * sm2(y / C); return { p: [-Rc * Math.sin(ph), r + y, zc - Rc * Math.cos(ph)], u: new Vector3(-Math.sin(ph), 0, Math.cos(ph)) } }
  const x = (t - t2) / (1 - t2), b = Q * (1 - (1 - x) * (1 - x))
  return { p: [0, r + C + Rc * Math.sin(b), zc - Rc * Math.cos(b)], u: new Vector3(0, Math.sin(b), Math.cos(b)) }
}
const EDGE_R = 32
const roll = (sg: number, len: number) => ({
  kind: 'func' as const,
  f: (t: number) => { const a = Q * sm2(t); return [sg * EDGE_R * Math.sin(a), sg * EDGE_R * (1 - Math.cos(a)), len * t] as const },
  up: (t: number) => { const a = Q * sm2(t); return new Vector3(-Math.sin(a), Math.cos(a), 0) },
})

// ---------------------------------------------------------------- THE ISLAND (the kit's, two parts)

const island = (sg: number): PieceDef => ({
  id: `ISLAND/${sg < 0 ? 0 : 1}`, name: 'ISLAND', path: ST(384),
  shift: (s, L) => sg * 20 * sm2(Math.min(s, L - s) / 150),
  sec: (s, L) => { const c = 20 * sm2(Math.min(s, L - s) / 150), a = Math.min(c, 11); return sg < 0 ? { aR: a } : { aL: a } },
})

// ---------------------------------------------------------------- the pieces

const lineAt = (z0: number, z1: number, y = 0) => ({ kind: 'func' as const, f: (t: number) => [0, y, z0 + (z1 - z0) * t] as const })

export const SHOWOFF_PARTS: readonly PieceDef[] = [
  // Round 2b: glass. The Pane's faces carry no edge either side: you roll over onto the other face (the ruled page:
  // "two lanes, top and under, each [blank, blank]").
  { id: 'BARREL', name: 'THE BARREL', path: ST(512), sec: (s, L) => barrelSec(grow(128)(s, L)), open: (s, L) => grow(128)(s, L) },
  { id: 'BARREL-BEND', name: 'BARREL BEND', path: ARC(256, 90), sec: (s, L) => barrelSec(grow(96)(s, L)), open: (s, L) => grow(96)(s, L) },
  { id: 'BORE', name: 'THE BORE', path: ST(384), sec: (s, L) => barrelSec(grow(96)(s, L), RP, 1), open: (s, L) => grow(96)(s, L) },
  { id: 'PANE', name: 'PANE', path: ST(384), glassAll: true, twoFace: true, lane: { open: 'LR' } },
  { id: 'SAUCER', name: 'SAUCER', path: ARC(256, 180), lanesAt: [-17.5, -10.5, 10.5, 17.5, 24.5, 31.5], sec: (s, L) => { const g = grow(200)(s, L); return { aL: 11 + 13 * g, aR: 11 + 29 * g, rR: 24, tR: 62, lR: 30 * g } } },
  { id: 'DROP/0', name: 'THE DROP', path: lineAt(0, DR.lip), ends: 'entry', lipRing: true, open: (s) => sm2(s / DR.flare), sec: (s, L) => ({ ...barrelSec(sm2(s / DR.flare)), th: 2 - 1.75 * sm((s - (L - 40)) / 40) }) },
  { id: 'DROP/1', name: 'THE DROP catch', path: lineAt(DR.c0, DR.c0 + DR.cLen, -DR.fall), ends: 'exit', landing: true, sec: (s) => { const a = catchHalf(s), lip = 10 * cl((a - 11) / 40); return { aL: a, aR: a, rL: 16, rR: 16, tL: 40, tR: 40, lL: lip, lR: lip, th: 0.25 + 1.75 * sm(s / 24) } } },
  ...braid('out'), ...braid('in'),
  // Round 1.
  { id: 'SPIRE-128', name: 'SPIRE 128', path: spire(128), lane: { strength: 1.5 } },
  { id: 'SPIRE-256', name: 'SPIRE 256', path: spire(256), lane: { strength: 1.5 } },
  { id: 'SPIRE-512', name: 'SPIRE 512', path: spire(512), lane: { strength: 1.5 } },
  { id: 'DRILL-512', name: 'DRILL SPIRE', path: spire(512), bank: drillBank(512), lane: { strength: 3 } },
  { id: 'OVERHANG-128', name: 'OVERHANG 128', path: overhang(128) },
  { id: 'OVERHANG-256', name: 'OVERHANG 256', path: overhang(256) },
  { id: 'PILLAR', name: 'PILLAR WRAP', path: { kind: 'func', f: (t) => pillarAt(t).p, up: (t) => pillarAt(t).u }, lane: { strength: 3 }, column: { z: PIL.r + PIL.Rc, r: PIL.Rc - 3, top: PIL.r + PIL.C } },
  // The Brink rolls over its edge: one side has no lane edge (the ruled page: "[12, blank], lip left, roll over right").
  { id: 'BRINK', name: 'BRINK', path: roll(-1, 128), lane: { strength: 2, open: 'R' } },
  { id: 'COVE', name: 'COVE', path: roll(1, 128) },
  { id: 'ROLL-180', name: 'SLOW ROLL 180', path: ST(512), bank: (s, L) => 180 * sm2(s / L) },
  island(-1), island(1),
]
addPieces(SHOWOFF_PARTS)

// ---------------------------------------------------------------- pieces of several parts

/**
 * Inside a piece of several parts, the end of some parts hands over to the start of others round a ring of radius `R`
 * (the Braid: the barrel parts into three tubes): each part's line sits `angle` round it (radians toward the right,
 * piece space), and a rider goes on to the part whose line is nearest round the ring, as far across as it was round it.
 */
export interface RoundJoin { from: number[]; to: number[]; R: number; angle: number[] }

/** A piece as a course lays it: its parts (piece ids), the parts you ride on to it by and off it by, its length, and its joins. */
export interface KitPiece {
  id: string
  name: string
  parts: string[]
  entry: number[]
  exit: number[]
  /** The road's length as the design counts it (the Braid's 1408, the Drop's 896); one part: its own. */
  len?: number
  joins: RoundJoin[]
}

const braidKit = (v: BraidWay): KitPiece => {
  const id = v === 'out' ? 'BRAID' : 'BRAID-IN', a = [0, 0, 120 * DEG, -120 * DEG, 0]
  return {
    id, name: v === 'out' ? 'THE BRAID (OUTSIDE)' : 'THE BRAID (INSIDE)', parts: [0, 1, 2, 3, 4].map((k) => `${id}/${k}`), entry: [0], exit: [4], len: BR.len,
    joins: [{ from: [0], to: [1, 2, 3], R: RB, angle: a }, { from: [1, 2, 3], to: [4], R: RB, angle: a }],
  }
}
const KITS: Record<string, KitPiece> = {
  BRAID: braidKit('out'),
  'BRAID-IN': braidKit('in'),
  DROP: { id: 'DROP', name: 'THE DROP', parts: ['DROP/0', 'DROP/1'], entry: [0], exit: [1], len: DR.c0 + DR.cLen, joins: [] },
  ISLAND: { id: 'ISLAND', name: 'ISLAND', parts: ['ISLAND/0', 'ISLAND/1'], entry: [0, 1], exit: [0, 1], len: 384, joins: [] },
}

/** A piece by id as a course lays it: one of several parts, or any other piece as one part. */
export function kitPiece(id: string): KitPiece {
  return KITS[id] ?? { id, name: id, parts: [id], entry: [0], exit: [0], joins: [] }
}
export const isMultiPart = (id: string): boolean => id in KITS
