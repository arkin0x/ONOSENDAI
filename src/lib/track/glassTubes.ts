/**
 * glassTubes.ts - the GLASS TUBES set for the Cyber Hornet (owner, 2027-01-02: "a whole set of track pieces for the
 * hornet that are tubes that connect. turns, straightaways, drains, turns that go down or up instead of left or right.
 * some tubes you drive inside, and some you can drive outside, or both. all made of glass"). LOCAL ONLY, as the rest of
 * the kit: nothing here is published. The design sheet: onosendai/track-glass-tubes-2027-01-02/.
 *
 * ONE PROFILE, ONE CONNECTOR: every piece is the same glass ring, 40 across inside (GT_R 20) and 2 thick (44 across
 * outside). A piece's line runs along the ring's floor (the bottom of its inside), its up toward the ring's middle; the
 * ring's middle line is its axis, GT_R over the floor. So any piece joins any other, and at any roll round the axis
 * (course.ts CourseStep `roll`): the ring turned round its own middle is the same ring.
 *
 * | Faces | The inside is the deck's top, the outer skin its underside (a road too). Which of them is ridden is the rider's: both faces hold the Hornet, the face you are on carries over every joint (course.ts Hand 'ring') |
 * | Crown pieces | the arch and the keel, and the far end of INSIDE OUT, run their line along the crown (the top of the outer skin) instead: their top face is the skin. Their crown ends are laid as the one connector (course.ts connector offsets) and a rider keeps the side of the glass it is on |
 * | Open pieces | the channel (its top open), the arch (its bottom open): over their thick lips you wrap onto the other face (`wrap`) |
 * | Rideable | each piece's `glassTube.faces`: INSIDE, OUTSIDE, BOTH, or SWITCH (INSIDE OUT turns you from one to the other). The lane's dashes are drawn on those faces only |
 *
 * | Piece | What | Faces |
 * |---|---|---|
 * | TUBE 32 to 512 | straights | BOTH |
 * | TUBE TURN 64, 128, 128 / 45, 256; TUBE HAIRPIN 64 | left turns at the axis's radius (mirrored: right) | BOTH |
 * | UP 64, 128, 128 / 45; DOWN 64, 128, 128 / 45 | pitch bends at the axis's radius | BOTH |
 * | TUBE S-BEND 48, TUBE RISE 48 | a sideways and an upward step over 256 | BOTH |
 * | TUBE TWIST 90, 180, 360 | the ring rolls round its axis: your floor winds round the glass | BOTH |
 * | TUBE CORKSCREW | the axis corkscrews once round a line 32 off it, over 384 | BOTH |
 * | TUBE HELIX | one full turn left, radius 96, climbing 72: comes out right over where it went in | BOTH |
 * | TUBE LOOP 96 | a loop of radius 96 at the axis, stepping 52 to the left | BOTH |
 * | THE DRAIN | two turns down a vortex, tightening from 128 to 40 round and dropping 256, banked into it, its inner wall open in the middle | INSIDE |
 * | TUBE TO CHANNEL, CHANNEL 128, CHANNEL TURN 128 | the top opens 90 degrees wide | INSIDE |
 * | TUBE TO ARCH, ARCH 128 | the bottom opens: ride the crown | OUTSIDE |
 * | INSIDE OUT | the ring unrolls under you into a sheet 126 wide and rolls down the other way: in at the floor, out on the crown (turned round: OUTSIDE IN) | SWITCH |
 * | GLASS GATE, TUBE CHECKPOINT, TUBE BOOST | the marks, lit rings round the glass | BOTH |
 * | ROAD TO TUBE | the Hornet's road flares up into the ring (the adapter between the kits) | INSIDE |
 * | TUBE 8, 16, TUBE JOG 8, TUBE RISE 8 | short adjusters | BOTH |
 */

import { Vector3 } from 'three'
import { ARC, DEG, ST, addPieces, smooth, type PathSpec, type PieceDef, type Section } from './pieces'

const { sm2 } = smooth

/** The ring's radius inside, gibsons, and its glass's thickness. */
export const GT_R = 20
export const GT_TH = 2
/** The outer skin's radius. */
export const GT_OUT = GT_R + GT_TH
/** From a crown line (the top of the outer skin) down to the floor line (the bottom of the inside). */
export const GT_CROWN = 2 * GT_R + GT_TH

// ---------------------------------------------------------------- sections

/** The closed ring: no flat, each side curling up half a turn to meet the other at the top (pieces.ts closedCurl). */
export const ringSec = (): Partial<Section> => ({ aL: 0, aR: 0, rL: GT_R, rR: GT_R, tL: 180, tR: 180, lL: Math.PI * GT_R, lR: Math.PI * GT_R, th: GT_TH })
/** The same ring from its crown: curling DOWN half a turn each side, the top face its outer skin. */
export const crownSec = (): Partial<Section> => ({ aL: 0, aR: 0, rL: -GT_OUT, rR: -GT_OUT, tL: -180, tR: -180, lL: Math.PI * GT_OUT, lR: Math.PI * GT_OUT, th: GT_TH })
/** How much of each side's half turn an open piece leaves out: a quarter each side, a gap 90 degrees wide. */
export const GT_GAP = 0.25
/** The ring open at its top by `k` (0 closed, 1 the channel's 90 degrees). */
export const channelSec = (k: number): Partial<Section> => { const l = Math.PI * GT_R * (1 - GT_GAP * k); return { ...ringSec(), lL: l, lR: l } }
/** The crown ring open at its bottom by `k` (the arch). */
export const archSec = (k: number): Partial<Section> => { const l = Math.PI * GT_OUT * (1 - GT_GAP * k); return { ...crownSec(), lL: l, lR: l } }

/**
 * INSIDE OUT's section at `k` along (0 to 1): the ring's two halves unroll outward (each side the same length of glass,
 * its curl opening from half a turn to none), lie flat as one sheet, then roll down the other way round to the ring
 * seen from its crown. The line, and a rider on it, stays on the floor's middle the whole way: in at the floor, out on
 * the crown.
 */
export function insideOutSec(k: number): Partial<Section> {
  const arc = Math.PI * (GT_R + GT_TH * sm2(k))
  const A = 0.42, B = 0.58
  const tau = k < A ? Math.PI * sm2(1 - k / A) : k > B ? -Math.PI * sm2((k - B) / (1 - B)) : 0
  // Flat: no curl, its radius and turn given the sign of the fold on that side of the middle, so a section lerped
  // between two frames never mixes an upward curl's radius with a downward one's turn.
  if (Math.abs(tau) < 1e-4) { const sg = k < 0.5 ? 1 : -1; return { aL: arc, aR: arc, lL: 0, lR: 0, rL: sg * GT_R, rR: sg * GT_R, tL: sg * 180, tR: sg * 180, th: GT_TH } }
  const r = arc / tau
  return { aL: 0, aR: 0, rL: r, rR: r, tL: tau / DEG, tR: tau / DEG, lL: arc, lR: arc, th: GT_TH }
}

// ---------------------------------------------------------------- paths from the axis

type Axis = (t: number) => Vector3
/**
 * The step the axis's way is found with. Not smaller: the line is found from the way (its up), and the connectors from
 * the line's own way at each end (pieces.ts exactEnds), so a way rounded to noise would tilt an end by more than a
 * close allows (build.ts EXACT_RAD); the axis functions run smoothly on past 0 and 1, so the difference is central.
 */
const HSTEP = 1e-4

/**
 * A piece's line from its ring's axis (a function of t from 0 to 1, piece space: x right, y up, z back) and the up the
 * ring leans to: the floor line (the axis GT_R under it, along the up laid square to the axis), or with `crown` the
 * crown line (GT_OUT over it). The axis must start at (0, GT_R, 0) heading -Z with its up +Y.
 */
export function tubePath(axis: Axis, up: (t: number, T: Vector3) => Vector3, crown = false): PathSpec {
  const way = (t: number): Vector3 => axis(t + HSTEP).sub(axis(t - HSTEP)).normalize()
  const U = (t: number): Vector3 => { const T = way(t), u = up(t, T); return u.addScaledVector(T, -u.dot(T)).normalize() }
  const k = crown ? GT_OUT : -GT_R
  return {
    kind: 'func',
    f: (t) => { const p = axis(t).addScaledVector(U(t), k); return [p.x, p.y, -p.z] as const },
    up: (t) => U(t),
  }
}

const Y = (): Vector3 => new Vector3(0, 1, 0)
/** The up rolled `a` radians toward the right round the way T. */
const rolled = (T: Vector3, a: number): Vector3 => {
  const u = Y().addScaledVector(T, -T.y).normalize(), r = new Vector3().crossVectors(T, u).normalize()
  return u.multiplyScalar(Math.cos(a)).addScaledVector(r, -Math.sin(a))
}

/** A straight whose ring rolls `deg` round its axis (to the right) over `len`: the floor winds round the glass. */
const twist = (len: number, deg: number): PathSpec => tubePath(
  (t) => new Vector3(0, GT_R, -len * t),
  (t) => { const a = deg * DEG * sm2(t); return new Vector3(-Math.sin(a), Math.cos(a), 0) },
)
/** The axis corkscrews once round a line `rc` over it (to the left first), over `len`. */
const cork = (len: number, rc: number): PathSpec => tubePath(
  (t) => { const a = 2 * Math.PI * sm2(t); return new Vector3(-rc * Math.sin(a), GT_R + rc * (1 - Math.cos(a)), -len * t) },
  (t) => { const a = 2 * Math.PI * sm2(t); return new Vector3(Math.sin(a), Math.cos(a), 0) },
)
/** One full turn left of radius `rh`, climbing `h` (level at both ends). */
const helix = (rh: number, h: number): PathSpec => tubePath(
  (t) => { const a = 2 * Math.PI * t; return new Vector3(-rh + rh * Math.cos(a), GT_R + h * sm2(t), -rh * Math.sin(a)) },
  () => Y(),
)
/** A loop of radius `ra` at the axis, stepping `side` to the left as it goes round. */
const loop = (ra: number, side: number): PathSpec => tubePath(
  (t) => { const a = 2 * Math.PI * t; return new Vector3(-side * sm2(t), GT_R + ra * (1 - Math.cos(a)), -ra * Math.sin(a)) },
  (t) => { const a = 2 * Math.PI * t; return new Vector3(0, Math.cos(a), Math.sin(a)) },
)
/** A step up (or with `x`, sideways to the left) over `len`, level at both ends. */
const step = (len: number, left: number, up: number): PathSpec => tubePath(
  (t) => new Vector3(-left * sm2(t), GT_R + up * sm2(t), -len * t),
  () => Y(),
)

/** THE DRAIN's numbers: two turns left, its radius round the vortex from r0 to r1, dropping `drop`, banked in to `bank`. */
export const DRAIN = { turns: 2, r0: 128, r1: 40, drop: 256, bank: 50, open: 0.3 }
const drainAxis: Axis = (t) => {
  const a = 2 * Math.PI * DRAIN.turns * t, k = sm2(t)
  const r = DRAIN.r0 + (DRAIN.r1 - DRAIN.r0) * k
  return new Vector3(-DRAIN.r0 + r * Math.cos(a), GT_R - DRAIN.drop * k, -r * Math.sin(a))
}
/** How far into the middle of the drain `t` is, 0 at both ends to 1 half way, with no kink at the ends. */
const mid = (t: number): number => Math.sin(Math.PI * t) ** 2
const drainPath: PathSpec = tubePath(drainAxis, (t, T) => rolled(T, DRAIN.bank * DEG * mid(t)))

/** A crown line straight on (the arch, the keel): the path runs along the top of the outer skin. */
const crownST = (len: number): PathSpec => ST(len)

// ---------------------------------------------------------------- the pieces

const ring = (): Partial<Section> => ringSec()
const both = { faces: 'both' as const }

export type GlassSide = 'in' | 'out' | 'road'
export type GlassFaces = 'in' | 'out' | 'both' | 'switch'

export const GLASS_TUBES: readonly PieceDef[] = [
  // Straights.
  { id: 'GT-ST-32', name: 'TUBE 32', path: ST(32), sec: ring, glassTube: both },
  { id: 'GT-ST-64', name: 'TUBE 64', path: ST(64), sec: ring, glassTube: both },
  { id: 'GT-ST-128', name: 'TUBE 128', path: ST(128), sec: ring, glassTube: both },
  { id: 'GT-ST-256', name: 'TUBE 256', path: ST(256), sec: ring, glassTube: both },
  { id: 'GT-ST-512', name: 'TUBE 512', path: ST(512), sec: ring, glassTube: both },
  // Turns, left (the right-hand twin is the same piece mirrored): a yaw leaves the floor at the axis's radius.
  { id: 'GT-CV-64-90', name: 'TUBE TURN 64', path: ARC(64, 90), sec: ring, glassTube: both },
  { id: 'GT-CV-128-45', name: 'TUBE TURN 128 / 45', path: ARC(128, 45), sec: ring, glassTube: both },
  { id: 'GT-CV-128-90', name: 'TUBE TURN 128', path: ARC(128, 90), sec: ring, glassTube: both },
  { id: 'GT-CV-256-90', name: 'TUBE TURN 256', path: ARC(256, 90), sec: ring, glassTube: both },
  { id: 'GT-HP-64', name: 'TUBE HAIRPIN 64', path: ARC(64, 180), sec: ring, glassTube: both },
  { id: 'GT-S-48', name: 'TUBE S-BEND 48', path: step(256, 48, 0), sec: ring, glassTube: both },
  // Up and down: the floor is on the outside of an upward bend (its radius the axis's plus GT_R), on the inside of a
  // downward one (minus GT_R), so both bend the axis at the radius named.
  { id: 'GT-UP-64-90', name: 'UP 64', path: { kind: 'turtle', segs: [{ len: (64 + GT_R) * Math.PI / 2, pitch: 90 }] }, sec: ring, glassTube: both },
  { id: 'GT-UP-128-45', name: 'UP 128 / 45', path: { kind: 'turtle', segs: [{ len: (128 + GT_R) * Math.PI / 4, pitch: 45 }] }, sec: ring, glassTube: both },
  { id: 'GT-UP-128-90', name: 'UP 128', path: { kind: 'turtle', segs: [{ len: (128 + GT_R) * Math.PI / 2, pitch: 90 }] }, sec: ring, glassTube: both },
  { id: 'GT-DN-64-90', name: 'DOWN 64', path: { kind: 'turtle', segs: [{ len: (64 - GT_R) * Math.PI / 2, pitch: -90 }] }, sec: ring, glassTube: both },
  { id: 'GT-DN-128-45', name: 'DOWN 128 / 45', path: { kind: 'turtle', segs: [{ len: (128 - GT_R) * Math.PI / 4, pitch: -45 }] }, sec: ring, glassTube: both },
  { id: 'GT-DN-128-90', name: 'DOWN 128', path: { kind: 'turtle', segs: [{ len: (128 - GT_R) * Math.PI / 2, pitch: -90 }] }, sec: ring, glassTube: both },
  { id: 'GT-RISE-48', name: 'TUBE RISE 48', path: step(256, 0, 48), sec: ring, glassTube: both },
  // Stunts.
  { id: 'GT-TWIST-90', name: 'TUBE TWIST 90', path: twist(128, 90), sec: ring, glassTube: both },
  { id: 'GT-TWIST-180', name: 'TUBE TWIST 180', path: twist(192, 180), sec: ring, glassTube: both },
  { id: 'GT-TWIST-360', name: 'TUBE TWIST 360', path: twist(256, 360), sec: ring, glassTube: both },
  { id: 'GT-CORK', name: 'TUBE CORKSCREW', path: cork(384, 32), sec: ring, glassTube: both },
  { id: 'GT-HELIX', name: 'TUBE HELIX', path: helix(96, 72), sec: ring, glassTube: both },
  { id: 'GT-LOOP-96', name: 'TUBE LOOP 96', path: loop(96, 52), sec: ring, glassTube: both },
  {
    id: 'GT-DRAIN', name: 'THE DRAIN', path: drainPath, glassTube: { faces: 'in' }, lane: { strength: 2 },
    // Its inner wall (toward the vortex's middle: the left) opens in the middle turns, so you see down the drain.
    sec: (s, L) => { const l = Math.PI * GT_R * (1 - DRAIN.open * mid(s / L)); return { ...ringSec(), lL: l } },
  },
  // Open, and inside to outside.
  { id: 'GT-OPEN', name: 'TUBE TO CHANNEL', path: ST(128), sec: (s, L) => channelSec(sm2(s / L)), glassTube: { faces: 'in' }, wrap: true, lane: { open: 'LR' } },
  { id: 'GT-CH-128', name: 'CHANNEL 128', path: ST(128), sec: () => channelSec(1), glassTube: { faces: 'in' }, wrap: true, lane: { open: 'LR' } },
  { id: 'GT-CH-CV-128', name: 'CHANNEL TURN 128', path: ARC(128, 90), sec: () => channelSec(1), glassTube: { faces: 'in' }, wrap: true, lane: { open: 'LR' } },
  { id: 'GT-KEEL', name: 'TUBE TO ARCH', path: crownST(128), sec: (s, L) => archSec(sm2(s / L)), glassTube: { faces: 'out', entry: 'out', exit: 'out' }, wrap: true, lane: { open: 'LR' } },
  { id: 'GT-ARCH-128', name: 'ARCH 128', path: crownST(128), sec: () => archSec(1), glassTube: { faces: 'out', entry: 'out', exit: 'out' }, wrap: true, lane: { open: 'LR' } },
  { id: 'GT-INOUT', name: 'INSIDE OUT', path: ST(256), sec: (s, L) => insideOutSec(s / L), glassTube: { faces: 'switch', exit: 'out' }, wrap: true, lane: { strength: 2, open: 'LR' } },
  // The marks.
  { id: 'GT-GATE', name: 'GLASS GATE', path: ST(128), sec: ring, glassTube: both, gate: 'start' },
  { id: 'GT-CHECK', name: 'TUBE CHECKPOINT', path: ST(64), sec: ring, glassTube: both, gate: 'check' },
  { id: 'GT-BOOST', name: 'TUBE BOOST', path: ST(128), sec: ring, glassTube: both, strip: 'boost' },
  // The Hornet's road flares up into the ring (THE BORE's way, at the ring's size): the adapter between the kits.
  {
    id: 'GT-ADAPT', name: 'ROAD TO TUBE', path: ST(192), glassTube: { faces: 'in', entry: 'road' },
    sec: (s, L) => { const g = sm2(s / L); return { aL: 11 * (1 - g), aR: 11 * (1 - g), rL: GT_R, rR: GT_R, tL: 180, tR: 180, lL: Math.PI * GT_R * g, lR: Math.PI * GT_R * g } },
    open: (s, L) => sm2(s / L),
  },
  // Short adjusters.
  { id: 'GT-ST-8', name: 'TUBE 8', path: ST(8), sec: ring, glassTube: both },
  { id: 'GT-ST-16', name: 'TUBE 16', path: ST(16), sec: ring, glassTube: both },
  { id: 'GT-JOG-8', name: 'TUBE JOG 8', path: step(96, 8, 0), sec: ring, glassTube: both },
  { id: 'GT-RISE-8', name: 'TUBE RISE 8', path: step(128, 0, 8), sec: ring, glassTube: both },
]
addPieces(GLASS_TUBES)

/** Whether a piece is of the glass tube set (its ends the ring's, or the adapter's road). */
export const isGlassTube = (def: PieceDef): boolean => !!def.glassTube

/**
 * Which side of the glass a piece's end lays its line on, as laid (turned round or not): 'in' the floor (the set's
 * connector), 'out' the crown, 'road' the Hornet's road (the adapter's narrow end), null for a piece not of the set.
 */
export function glassSide(def: PieceDef, end: 'entry' | 'exit'): GlassSide | null {
  const g = def.glassTube
  if (!g) return null
  return (end === 'entry' ? g.entry : g.exit) ?? 'in'
}

/** From a piece's path end to the set's connector (the floor line), along the end's up: down GT_CROWN at a crown end. */
export const connectorDrop = (side: GlassSide | null): number => (side === 'out' ? -GT_CROWN : 0)
