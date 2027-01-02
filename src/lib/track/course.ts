/**
 * course.ts - a test course laid out from the track kit (lib/track/pieces.ts), snapped joint to joint (TRACK-KIT.md
 * section 3), for the owner to ride the Cyber Hornet on (owner, 2026-12-30: "I can't really test the hornet without a
 * road. please place the new track to make a course for me with some nice long straightaways and a closed circuit so I
 * can race laps. Make it varied."). LOCAL ONLY, behind a preview's `?track=1` (lib/track/switch.ts): drawn on this
 * device, never published.
 *
 * A course is a list of steps: a piece (`m` its right-hand twin, `rev` used backwards, which turns a left curve into a
 * right one and a ramp up into a ramp down), or the open air between a kicker's lip and its landing (`gap`). Laid out,
 * every piece is baked into the course's own space in the rider's frame: its frames in the order you ride them, its
 * right your right, its section's left your left. So a piece turned round or mirrored is ridden, drawn and lit exactly as
 * any other (cyan always on your left).
 *
 * Course space: travel at the start is -Z, up +Y, a unit a gibson, the start gate's entry at the origin.
 */

import { Matrix4, Vector3 } from 'three'
import { CHECK_LINE_S, GATE_LINE_S, SEC_N, edgeL, edgeR, pieceDef, pieceFrames, sectionOf, type PieceDef, type Section } from './pieces'
import { pieceLane, placeLane, type Lane } from './laneData'
import { kitPiece, type RoundJoin } from './showoff'
import { GT_OUT, GT_R, connectorDrop, glassSide, type GlassSide } from './glassTubes'

/**
 * A piece, or the air after a kicker's lip: `gap` gibsons forward to the landing's mouth, level again and back down at
 * the height the kicker began. A glass tube (lib/track/glassTubes.ts) may be laid rolled round the ring's axis, `roll`
 * degrees to the right: the ring turned round its own middle is the same ring, so it joins at any roll.
 */
export type CourseStep = { id: string; m?: boolean; rev?: boolean; roll?: number } | { gap: number }

export interface CourseDef {
  id: string
  name: string
  steps: readonly CourseStep[]
  /** Where the rider is put to start: on the first piece, this far along, mounted and still. */
  startS: number
  /**
   * Laid from its pieces as drawn, their ends not snapped (lib/track/pieces.ts pieceFrames): the courses recorded on
   * v2 (THE MERIDIAN, THE GLASSWORKS, THE GAUNTLET), so a ride on them is number for number v2's
   * (store/__tests__/hornetSurfacesSame.test.ts). The track builder's courses snap, to meet and close exactly.
   */
  asDrawn?: boolean
}

/**
 * Where a rider goes past a part's end (or before its start) when more than one part is there: the part the rider is
 * on hands over to one of `to`. 'same': the one whose deck reaches where the rider is across (the Island's two roads,
 * which begin as the two halves of one), as far across as it was. 'round': round a ring of radius `R`, this part's line
 * at `from` and each of `to`'s at `at` (radians toward the rider's right): the nearest round, as far across as it was
 * round it (the Braid's barrel and its three tubes).
 */
export type Hand =
  | { to: number[]; kind: 'same' }
  | { to: number[]; kind: 'round'; R: number; from: number; at: number[] }
  /**
   * 'ring': between two glass tubes (lib/track/glassTubes.ts) laid at a roll round the ring's axis (`roll` radians to the
   * right), or whose ends lay their lines on different sides of the glass (`from`, `at`: 'in' the floor, 'out' the
   * crown): the same place round the ring, on the same side of the glass (ringHand).
   */
  | { to: number[]; kind: 'ring'; roll: number; from: GlassSide; at: GlassSide }

const p = (id: string, o: { m?: boolean; rev?: boolean } = {}): CourseStep => ({ id, ...o })

/**
 * THE MERIDIAN: a closed circuit of 30 pieces, 9041 g of road, a lap of about 71 s at 128 g/s (141 s at 64).
 *
 * | Run | Heading | What |
 * |---|---|---|
 * | the main straight | north, out from the gate | the gate, a boost strip and four STRAIGHT 512s; with the home straight before the gate, 2560 g flat out |
 * | the far end | left, then west | a full-speed BANK 256, a checkpoint, the S-BEND 96, the TUNNEL, an S-BEND 32, a pace strip |
 * | the hairpin | back east | the banked BOWL 64 (a 64 g/s corner), then a right-hand BANK 128 |
 * | the back straight | south | the KICKER 10 jump onto its landing, two STRAIGHT 512s, a climb and a drop, the WALL RIDE: 2224 g |
 * | the stunt run | east | a full-speed BANK 256, the LOOP 96, an S-BEND 32 back onto the line, a checkpoint, the HALF-PIPE |
 * | home | north | a BANK 128 and the home straight onto the gate |
 */
export const MERIDIAN: CourseDef = {
  id: 'meridian',
  name: 'THE MERIDIAN',
  startS: 40,
  asDrawn: true,
  steps: [
    p('GATE'), p('BOOST'), p('ST-512'), p('ST-512'), p('ST-512'), p('ST-512'),
    p('BK-256-90'), p('CHECK'), p('SB-96'), p('TUN'), p('SB-32'), p('PACE'),
    p('BK-64-180'), p('ST-256'), p('BK-128-90', { m: true }),
    p('KICK-10'), { gap: 16 }, p('LAND-FLAT'),
    p('ST-512'), p('ST-512'), p('RAMP-32'), p('ST-128'), p('RAMP-32', { rev: true }), p('WALL'),
    p('BK-256-90'), p('LOOP-96'), p('SB-32'), p('CHECK'), p('PIPE'),
    p('BK-128-90'), p('ST-256'),
  ],
}

/**
 * THE GLASSWORKS (track-kit/showoff/round2b/SHOWOFF2B.md, test course 3): a lap of glass, 13 pieces, about 6,225 g, 49 s
 * at 128. Climb 96 on three ramps, THE DROP (fly off the barrel's end onto the catch road 96 below), THE BARREL and
 * BARREL BEND ridden round the outside, a BANK 256, the PANE (a glass road with two faces), THE BORE ridden inside,
 * THE BRAID (OUTSIDE), a straight and a wide SAUCER home. `inside`: THE BRAID (INSIDE) swapped in (same length, same
 * ends).
 */
export const GLASSWORKS: CourseDef = {
  id: 'glassworks',
  name: 'THE GLASSWORKS',
  startS: 40,
  asDrawn: true,
  steps: [
    p('GATE'), p('RAMP-32'), p('RAMP-32'), p('RAMP-32'), p('DROP'), p('BARREL'), p('BARREL-BEND'), p('BK-256-90'),
    p('PANE'), p('BORE'), p('BRAID'), p('ST-128'), p('SAUCER'),
  ],
}
export const GLASSWORKS_IN: CourseDef = { ...GLASSWORKS, id: 'glassworks-in', name: 'THE GLASSWORKS (INSIDE BRAID)', steps: GLASSWORKS.steps.map((q) => ('id' in q && q.id === 'BRAID' ? p('BRAID-IN') : q)) }

/**
 * THE GAUNTLET (track-kit/showoff/SHOWOFF.md, section 5): every way the bike sticks, 44 pieces, about 10,319 g, 81 s at
 * 128. A Spire in the first ten seconds; four Brinks round a box and the corkscrew; up the Pillar, a slow roll onto the
 * ceiling, the Island ridden upside down, down two Overhangs; floor, wall, ceiling, wall, floor by two Coves; the Drill
 * Spire and a short Spire before the last corner.
 */
export const GAUNTLET: CourseDef = {
  id: 'gauntlet',
  name: 'THE GAUNTLET',
  startS: 40,
  asDrawn: true,
  steps: [
    p('GATE'), p('ST-128'), p('TWIST-360'), p('ST-64'), p('SPIRE-256'), p('ST-128'), p('BK-256-90'),
    p('ST-128'), p('BRINK'), p('ST-64'), p('BRINK'), p('ST-64'), p('BRINK'), p('ST-64'), p('BRINK'), p('ST-128'), p('CORK'), p('ST-256'), p('BK-128-90'),
    p('ST-256'), p('PILLAR'), p('ROLL-180'), p('ISLAND'), p('OVERHANG-256', { rev: true }), p('SB-96', { m: true }), p('TWIST-180'), p('OVERHANG-128', { rev: true }), p('ST-256'), p('CHECK'), p('SB-32'), p('BK-128-90'),
    p('TWIST-90'), p('ST-128'), p('COVE'), p('ST-128'), p('COVE'), p('ST-128'), p('TWIST-90'), p('ST-64'), p('DRILL-512'), p('ST-128'), p('SPIRE-128'), p('BK-256-90'),
    p('ST-128'),
  ],
}

/** A piece laid on a course, baked into course space in the rider's frame (flat arrays, 3 numbers a vector). */
export interface Placed {
  index: number
  def: PieceDef
  /** Turned round, or the right-hand twin, as laid. */
  rev: boolean
  mirror: boolean
  L: number
  step: number
  n: number
  p: Float64Array
  T: Float64Array
  U: Float64Array
  R: Float64Array
  dir: Float64Array
  /** The section at each frame, in the rider's frame (lib/track/pieces.ts SEC_N numbers each). */
  sec: Float64Array
  /** The piece ridden on to at the end, and back to at the start; null at an open end (a lip, a mouth), or where more than one part is there (endTo, startTo). */
  next: number | null
  prev: number | null
  /** Past the end (before the start) where it is not a plain joint: which part you go on to and how far across (Hand); before next and prev. */
  endTo: Hand | null
  startTo: Hand | null
  /** The course it is on (its id), and which piece of it: a piece of several parts lays each part as its own, all one shard. */
  course: string
  shard: number
  part: number
  /** A glass tube's ends as laid (lib/track/glassTubes.ts glassSide): which side of the glass each lays its line on; null off the set. */
  ringStart: GlassSide | null
  ringEnd: GlassSide | null
  /** The roll it was laid at round the ring's axis, radians to the right (CourseStep roll). */
  roll: number
  /** The lane of its underside, a road too (a piece with two faces: the Pane), else null. */
  laneUnder: Lane | null
  /** The end you leave by is a lip, the end you come in by a mouth: you fly off either, never wrap. */
  openEnd: boolean
  openStart: boolean
  /** A sphere round the whole piece: its middle and radius (deck and walls inside it). */
  centre: [number, number, number]
  radius: number
  /** A lap line on it (the start gate's, a checkpoint's), how far along. */
  line: { kind: 'start' | 'check'; s: number } | null
  /** Its piece-space matrix as laid (the sandbox's), for checks. */
  M: Matrix4
  /**
   * Its lane as laid (lib/track/laneData.ts): the piece's own, made from its section (pieceLane), moved with it, a point
   * at each of its frames. The guard rail reads its edges from here.
   */
  lane: Lane
}

export interface Course {
  def: CourseDef
  placed: Placed[]
  /** The pieces as laid, each its placed parts (one for most). */
  shards: Array<{ id: string; parts: number[] }>
  /** The road's whole length, gibsons. */
  length: number
  /** How far the end misses the start: its point, and the angle between the two ways, degrees. */
  miss: number
  missDeg: number
  closed: boolean
  /** The lowest and highest the road goes, along course +Y. */
  minY: number
  maxY: number
  /** The checkpoints, in the order a lap meets them (placed indices). */
  checks: number[]
  /** The start gate's placed index. */
  gate: number
  /** The open end after the last piece: its connector's frame (course space), where the next piece would go. */
  end: Matrix4
}

const S = new Matrix4().makeScale(-1, 1, 1)
const Y180 = new Matrix4().makeRotationY(Math.PI)

/** A piece's exit connector in its own space: its path's end, moved down to the floor line at a glass tube's crown end. */
function exitMatrix(def: PieceDef, exact = true): Matrix4 {
  const f = pieceFrames(def, exact), i = (f.n - 1) * 3
  const R = new Vector3().fromArray(f.R, i), U = new Vector3().fromArray(f.U, i), T = new Vector3().fromArray(f.T, i)
  const m = new Matrix4().makeBasis(R, U, T.negate()).setPosition(new Vector3().fromArray(f.p, i))
  const drop = connectorDrop(glassSide(def, 'exit'))
  return drop ? m.multiply(new Matrix4().makeTranslation(0, drop, 0)) : m
}
/** A piece's entry connector in its own space: the origin, or the floor line under a crown entry. */
function entryMatrix(def: PieceDef): Matrix4 {
  return new Matrix4().makeTranslation(0, connectorDrop(glassSide(def, 'entry')), 0)
}
/** The roll of a socket round the glass ring's axis (GT_R over its floor), `deg` to the right. */
export function ringRoll(deg: number): Matrix4 {
  return new Matrix4().makeTranslation(0, GT_R, 0).multiply(new Matrix4().makeRotationZ((deg * Math.PI) / 180)).multiply(new Matrix4().makeTranslation(0, -GT_R, 0))
}

const wrapAngle = (a: number): number => { let x = a % (2 * Math.PI); if (x > Math.PI) x -= 2 * Math.PI; if (x <= -Math.PI) x += 2 * Math.PI; return x }
/** Where `w` across is round a glass ring, radians to the right of its floor, from an end laying its line on `side`. */
export const ringAngle = (side: GlassSide, w: number): number => (side === 'out' ? Math.PI - w / GT_OUT : w / GT_R)
/** The `w` across at `angle` round the ring, on an end laying its line on `side`. */
export const ringAcross = (side: GlassSide, angle: number): number => (side === 'out' ? wrapAngle(Math.PI - angle) * GT_OUT : wrapAngle(angle) * GT_R)

/** How close an end must come to the start for the course to be closed, gibsons (TRACK-KIT section 3: within 0.05 g). */
export const CLOSE_G = 0.05

/** Each piece's own lane (pieceLane), worked out once: a piece is the same shape wherever it is laid (the track builder lays again on every change). */
const lanes = new Map<string, Lane>()
const ownLane = (def: PieceDef, under = false, exact = true): Lane => {
  const k = `${def.id}|${under ? 1 : 0}|${exact ? 1 : 0}`
  let l = lanes.get(k)
  if (!l) lanes.set(k, (l = pieceLane(def, under, exact)))
  return l
}

function bake(index: number, def: PieceDef, M: Matrix4, rev: boolean, mirror: boolean, course: string, shard: number, part: number, exact = true): Placed {
  const f = pieceFrames(def, exact), n = f.n
  const out = { p: new Float64Array(n * 3), T: new Float64Array(n * 3), U: new Float64Array(n * 3), R: new Float64Array(n * 3), dir: new Float64Array(n * 3), sec: new Float64Array(n * SEC_N) }
  const v = new Vector3(), t = new Vector3(), u = new Vector3(), r = new Vector3()
  const flip = rev !== mirror
  const sg = rev ? -1 : 1
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n; i++) {
    const j = rev ? n - 1 - i : i
    v.fromArray(f.p, j * 3).applyMatrix4(M).toArray(out.p, i * 3)
    t.fromArray(f.T, j * 3).transformDirection(M).multiplyScalar(sg)
    u.fromArray(f.U, j * 3).transformDirection(M)
    r.crossVectors(t, u).normalize()
    t.toArray(out.T, i * 3); u.toArray(out.U, i * 3); r.toArray(out.R, i * 3)
    v.fromArray(f.dir, j * 3).transformDirection(M).multiplyScalar(sg).toArray(out.dir, i * 3)
    const a = j * SEC_N, b = i * SEC_N
    if (!flip) for (let q = 0; q < SEC_N; q++) out.sec[b + q] = f.sec[a + q]
    else {
      // The rider's left is the piece's right: aL <-> aR, lL <-> lR, rL <-> rR, tL <-> tR; th stays.
      out.sec[b] = f.sec[a + 1]; out.sec[b + 1] = f.sec[a]; out.sec[b + 2] = f.sec[a + 3]; out.sec[b + 3] = f.sec[a + 2]
      out.sec[b + 4] = f.sec[a + 5]; out.sec[b + 5] = f.sec[a + 4]; out.sec[b + 6] = f.sec[a + 7]; out.sec[b + 7] = f.sec[a + 6]; out.sec[b + 8] = f.sec[a + 8]
    }
    for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], out.p[i * 3 + k]); hi[k] = Math.max(hi[k], out.p[i * 3 + k]) }
  }
  const centre: [number, number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]
  let radius = 0
  for (let i = 0; i < n; i++) radius = Math.max(radius, Math.hypot(out.p[i * 3] - centre[0], out.p[i * 3 + 1] - centre[1], out.p[i * 3 + 2] - centre[2]))
  lo = hi = []
  const line = def.gate === 'start' ? { kind: 'start' as const, s: rev ? f.L - GATE_LINE_S : GATE_LINE_S } : def.gate === 'check' ? { kind: 'check' as const, s: rev ? f.L - CHECK_LINE_S : CHECK_LINE_S } : null
  return {
    index, def, rev, mirror, L: f.L, step: f.step, n, ...out,
    next: null, prev: null, endTo: null, startTo: null, course, shard, part,
    ringStart: glassSide(def, rev ? 'exit' : 'entry'), ringEnd: glassSide(def, rev ? 'entry' : 'exit'), roll: 0,
    laneUnder: def.twoFace ? placeLane(ownLane(def, true, exact), M, rev, mirror) : null,
    openEnd: rev ? def.ends === 'exit' : def.ends === 'entry',
    openStart: rev ? def.ends === 'entry' : def.ends === 'exit',
    // Room for the widest section and its walls round the line.
    centre, radius: radius + 28,
    line, M: M.clone(),
    lane: placeLane(ownLane(def, false, exact), M, rev, mirror),
  }
}

const secE: Section = { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 }

/** The edges of a part at its start or end, in the rider's frame: [left, right] across. */
export function endEdges(pl: Placed, end: boolean): [number, number] {
  sectionOf(pl.sec, end ? pl.n - 1 : 0, secE)
  return [edgeL(secE), edgeR(secE)]
}

const wrapPi = (a: number): number => { let x = a % (2 * Math.PI); if (x > Math.PI) x -= 2 * Math.PI; if (x <= -Math.PI) x += 2 * Math.PI; return x }

/**
 * Past the end of `pl` (or, `end` false, before its start), at `w` across: the part a rider goes on to and how far
 * across on it, or null where there is none (an open end).
 */
export function handOver(course: { placed: readonly Placed[] }, pl: Placed, end: boolean, w: number): { piece: number; w: number; flip?: boolean } | null {
  const one = end ? pl.next : pl.prev
  const h = end ? pl.endTo : pl.startTo
  if (!h) return one === null ? null : { piece: one, w }
  if (h.kind === 'same') {
    let best = h.to[0], bd = Infinity
    for (const k of h.to) {
      const [l, r] = endEdges(course.placed[k], !end)
      const d = w < l ? l - w : w > r ? w - r : 0
      if (d < bd) { bd = d; best = k }
    }
    return { piece: best, w }
  }
  if (h.kind === 'ring') return ringHand(h, w)
  const a = h.from + w / h.R
  let best = 0, bd = Infinity
  for (let k = 0; k < h.to.length; k++) { const d = Math.abs(wrapPi(a - h.at[k])); if (d < bd) { bd = d; best = k } }
  return { piece: h.to[best], w: wrapPi(a - h.at[best]) * h.R }
}

/**
 * Across a 'ring' joint: the same place round the ring, on the same side of the glass. Where the two ends lay their lines
 * on different sides (a crown end met by a floor end), the face you are on is the other one there (`flip`): the glass's
 * inside is one end's top and the other's underside.
 */
export function ringHand(h: Extract<Hand, { kind: 'ring' }>, w: number): { piece: number; w: number; flip: boolean } {
  return { piece: h.to[0], w: ringAcross(h.at, ringAngle(h.from, w) - h.roll), flip: h.from !== h.at }
}

/** Two glass tube ends (a's exit, b's entry) joined at b's roll: the 'ring' hands each way, or null where a plain joint does (the same side, no roll). */
function ringJoin(a: Placed, b: Placed, roll: number): [Hand, Hand] | null {
  const x = a.ringEnd, y = b.ringStart
  if (!x || !y || x === 'road' || y === 'road') return null
  if (x === y && Math.abs(wrapAngle(roll)) < 1e-9) return null
  return [{ kind: 'ring', to: [b.index], roll, from: x, at: y }, { kind: 'ring', to: [a.index], roll: -roll, from: y, at: x }]
}

/**
 * Whether a course of glass tubes closes on its start where the two rings meet, whatever their roll: the rings' axes
 * within CLOSE_G and their ways within 0.05 degrees. Then the roll the start is met at (radians to the right), else null.
 */
function ringClose(start: Matrix4, end: Matrix4): number | null {
  const rel = end.clone().invert().multiply(start)
  const a = new Vector3(0, GT_R, 0).applyMatrix4(rel)
  const e = rel.elements
  const fwd = new Vector3(-e[8], -e[9], -e[10]).normalize()
  if (a.distanceTo(new Vector3(0, GT_R, 0)) > CLOSE_G || fwd.angleTo(new Vector3(0, 0, -1)) * (180 / Math.PI) > 0.05) return null
  return Math.atan2(-e[4], e[5])
}

/** Lay a course out (TRACK-KIT's sandbox courses.js layout, one road with no branches), from `start` (course space; the origin heading -Z if left out). */
export function layCourse(def: CourseDef, start: Matrix4 = new Matrix4()): Course {
  const exact = !def.asDrawn
  const placed: Placed[] = []
  const shards: Array<{ id: string; parts: number[]; entry: number[]; exit: number[]; joins: RoundJoin[]; mirror: boolean; len: number; gapAfter: boolean; gapBefore: boolean; roll: number }> = []
  let M = start.clone()
  let gapBefore = false
  for (const st of def.steps) {
    if ('gap' in st) {
      // Level again exactly (the lip's own angle, from its frames), then forward, and down to where the kicker began.
      const local = start.clone().invert().multiply(M)
      const fwd = new Vector3().setFromMatrixColumn(local, 2).negate()
      const pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)))
      const began = placed.length ? new Vector3().fromArray(placed[placed.length - 1].p, 0).applyMatrix4(start.clone().invert()).y : 0
      M = M.clone().multiply(new Matrix4().makeRotationX(-pitch))
      const lift = new Vector3().setFromMatrixPosition(start.clone().invert().multiply(M)).y - began
      M = M.clone().multiply(new Matrix4().makeTranslation(0, -lift, -st.gap))
      if (shards.length) shards[shards.length - 1].gapAfter = true
      gapBefore = true
      continue
    }
    const kit = kitPiece(st.id)
    if (st.rev && kit.parts.length > 1) throw new Error(`${st.id}: a piece of several parts is not laid turned round`)
    const parts = kit.parts.map((id) => pieceDef(id))
    const exitDef = parts[kit.exit[0]], entryDef = parts[kit.entry[0]]
    // A glass tube laid at a roll: the socket turned round the ring's axis first.
    const roll = st.roll && entryDef.glassTube ? st.roll : 0
    if (roll) M = M.clone().multiply(ringRoll(roll))
    // A glass tube's crown end is laid as the set's one connector, the floor line under it (glassTubes.ts).
    const E = entryMatrix(entryDef), Ei = E.clone().invert()
    let at: Matrix4
    if (st.rev && st.m) {
      // The right-hand twin turned round (the track builder's FLIP and MIRROR together): the twin's exit (S E S) met
      // turned round, its shape drawn through the mirror.
      const P = M.clone().multiply(S.clone().multiply(exitMatrix(exitDef, exact)).multiply(S).multiply(Y180).invert())
      at = P.clone().multiply(S); M = P.multiply(E).multiply(Y180)
    } else if (st.rev) { at = M.clone().multiply(exitMatrix(exitDef, exact).multiply(Y180).invert()); M = at.clone().multiply(E).multiply(Y180) }
    else if (st.m) { at = M.clone().multiply(S).multiply(Ei); M = at.clone().multiply(exitMatrix(exitDef, exact)).multiply(S) }
    else { at = M.clone().multiply(Ei); M = at.clone().multiply(exitMatrix(exitDef, exact)) }
    const ids: number[] = []
    parts.forEach((pd, k) => { const pl = bake(placed.length, pd, at, !!st.rev, !!st.m, def.id, shards.length, k, exact); pl.roll = (roll * Math.PI) / 180; placed.push(pl); ids.push(pl.index) })
    const len = kit.len ?? placed[ids[0]].L
    shards.push({ id: st.id, parts: ids, entry: kit.entry.map((k) => ids[k]), exit: kit.exit.map((k) => ids[k]), joins: kit.joins, mirror: !!st.m, len, gapAfter: false, gapBefore, roll: (roll * Math.PI) / 180 })
    for (const k of kit.entry) if (gapBefore) placed[ids[k]].openStart = true
    gapBefore = false
  }
  const rel = start.clone().invert().multiply(M)
  const e = rel.elements
  const miss = Math.hypot(e[12], e[13], e[14])
  // The end's way forward against the start's (-Z).
  const missDeg = Math.acos(Math.max(-1, Math.min(1, e[10] / (Math.hypot(e[8], e[9], e[10]) || 1)))) * (180 / Math.PI)
  // A course of glass tubes closes where its two rings meet, at any roll: the start met at that roll.
  const lastPl = placed[placed.length - 1], firstPl = placed[0]
  const ringEnds = !!lastPl?.ringEnd && lastPl.ringEnd !== 'road' && !!firstPl?.ringStart && firstPl.ringStart !== 'road'
  const closeRoll = ringEnds && shards.length > 1 ? ringClose(start, M) : null
  const closed = (miss <= CLOSE_G && missDeg < 0.05) || closeRoll !== null
  // Inside a piece of several parts: its round joins (the Braid's).
  for (const sh of shards) for (const j of sh.joins) {
    const sg = sh.mirror ? -1 : 1
    const ang = (k: number): number => sg * j.angle[k]
    const from = j.from.map((k) => sh.parts[k]), to = j.to.map((k) => sh.parts[k])
    if (from.length === 1) {
      if (to.length === 1) placed[from[0]].next = to[0]
      else placed[from[0]].endTo = { kind: 'round', R: j.R, from: ang(j.from[0]), to, at: j.to.map(ang) }
      // Back from each of several: round too, so the across you have round a tube is the same place round the barrel.
      to.forEach((t, k) => { placed[t].prev = from[0]; if (to.length > 1) placed[t].startTo = { kind: 'round', R: j.R, from: ang(j.to[k]), to: [from[0]], at: [ang(j.from[0])] } })
    } else {
      if (to.length !== 1) throw new Error(`${sh.id}: a join of several parts to several`)
      from.forEach((f, k) => { placed[f].next = to[0]; placed[f].endTo = { kind: 'round', R: j.R, from: ang(j.from[k]), to: [to[0]], at: [ang(j.to[0])] } })
      placed[to[0]].startTo = { kind: 'round', R: j.R, from: ang(j.to[0]), to: from, at: j.from.map(ang) }
    }
  }
  // Piece to piece: one exit part to one entry part a plain joint; more than one either side, the one under you ('same').
  for (let i = 0; i < shards.length; i++) {
    const a = shards[i]
    const jn = (i + 1) % shards.length
    if (jn === 0 && !closed) continue
    const b = shards[jn]
    if (a.gapAfter) continue
    const outs = a.exit.filter((k) => !placed[k].openEnd), ins = b.entry.filter((k) => !placed[k].openStart)
    if (!outs.length || !ins.length) continue
    // Two glass tubes: the same place round the ring, on the same side of the glass (ringJoin), at the roll between them.
    if (outs.length === 1 && ins.length === 1) {
      const roll = jn === 0 ? closeRoll ?? 0 : b.roll
      const h = ringJoin(placed[outs[0]], placed[ins[0]], roll)
      if (h) { placed[outs[0]].next = ins[0]; placed[outs[0]].endTo = h[0]; placed[ins[0]].prev = outs[0]; placed[ins[0]].startTo = h[1]; continue }
    }
    for (const k of outs) {
      if (ins.length === 1) placed[k].next = ins[0]
      else placed[k].endTo = { kind: 'same', to: ins }
    }
    for (const k of ins) {
      if (outs.length === 1) placed[k].prev = outs[0]
      else placed[k].startTo = { kind: 'same', to: outs }
    }
  }
  let minY = Infinity, maxY = -Infinity
  for (const pl of placed) for (let i = 0; i < pl.n; i++) { minY = Math.min(minY, pl.p[i * 3 + 1]); maxY = Math.max(maxY, pl.p[i * 3 + 1]) }
  const checks = placed.filter((q) => q.line?.kind === 'check').map((q) => q.index)
  const gate = placed.find((q) => q.line?.kind === 'start')?.index ?? 0
  return { def, placed, shards: shards.map((q) => ({ id: q.id, parts: q.parts })), length: shards.reduce((x, q) => x + q.len, 0), miss, missDeg, closed, minY, maxY, checks, gate, end: M }
}

let meridian: Course | null = null
/** The Meridian, laid out once. */
export function meridianCourse(): Course {
  return (meridian ??= layCourse(MERIDIAN))
}

/** A course's placed pieces moved `off` along in a list of several courses' (lib/track/stack.ts): every index they hold too. */
export function shiftPlaced(pl: Placed, off: number): Placed {
  const sh = (h: Hand | null): Hand | null => (h ? { ...h, to: h.to.map((k) => k + off) } : null)
  return { ...pl, index: pl.index + off, next: pl.next === null ? null : pl.next + off, prev: pl.prev === null ? null : pl.prev + off, endTo: sh(pl.endTo), startTo: sh(pl.startTo) }
}
