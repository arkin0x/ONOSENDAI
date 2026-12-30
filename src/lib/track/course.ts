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
import { CHECK_LINE_S, GATE_LINE_S, SEC_N, pieceDef, pieceFrames, type PieceDef } from './pieces'
import { pieceLane, placeLane, type Lane } from './laneData'

/** A piece, or the air after a kicker's lip: `gap` gibsons forward to the landing's mouth, level again and back down at the height the kicker began. */
export type CourseStep = { id: string; m?: boolean; rev?: boolean } | { gap: number }

export interface CourseDef {
  id: string
  name: string
  steps: readonly CourseStep[]
  /** Where the rider is put to start: on the first piece, this far along, mounted and still. */
  startS: number
}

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
  /** The piece ridden on to at the end, and back to at the start; null at an open end (a lip, a mouth). */
  next: number | null
  prev: number | null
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
}

const S = new Matrix4().makeScale(-1, 1, 1)
const Y180 = new Matrix4().makeRotationY(Math.PI)

function exitMatrix(def: PieceDef): Matrix4 {
  const f = pieceFrames(def), i = (f.n - 1) * 3
  const R = new Vector3().fromArray(f.R, i), U = new Vector3().fromArray(f.U, i), T = new Vector3().fromArray(f.T, i)
  return new Matrix4().makeBasis(R, U, T.negate()).setPosition(new Vector3().fromArray(f.p, i))
}

/** How close an end must come to the start for the course to be closed, gibsons (TRACK-KIT section 3: within 0.05 g). */
export const CLOSE_G = 0.05

function bake(index: number, def: PieceDef, M: Matrix4, rev: boolean, mirror: boolean): Placed {
  const f = pieceFrames(def), n = f.n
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
    next: null, prev: null,
    openEnd: rev ? def.ends === 'exit' : def.ends === 'entry',
    openStart: rev ? def.ends === 'entry' : def.ends === 'exit',
    // Room for the widest section and its walls round the line.
    centre, radius: radius + 28,
    line, M: M.clone(),
    lane: placeLane(pieceLane(def), M, rev, mirror),
  }
}

/** Lay a course out (TRACK-KIT's sandbox courses.js layout, one road with no branches). */
export function layCourse(def: CourseDef): Course {
  const placed: Placed[] = []
  let M = new Matrix4()
  let gapBefore = false
  const gapAfter: boolean[] = []
  for (const st of def.steps) {
    if ('gap' in st) {
      // Level again exactly (the lip's own angle, from its frames), then forward, and down to where the kicker began.
      const fwd = new Vector3().setFromMatrixColumn(M, 2).negate()
      const pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)))
      const began = placed.length ? placed[placed.length - 1].p[1] : 0
      M = M.clone().multiply(new Matrix4().makeRotationX(-pitch))
      const lift = new Vector3().setFromMatrixPosition(M).y - began
      M = M.clone().multiply(new Matrix4().makeTranslation(0, -lift, -st.gap))
      if (placed.length) gapAfter[placed.length - 1] = true
      gapBefore = true
      continue
    }
    const pd = pieceDef(st.id)
    let at: Matrix4
    if (st.rev) { at = M.clone().multiply(exitMatrix(pd).multiply(Y180).invert()); M = at.clone().multiply(Y180) }
    else if (st.m) { at = M.clone().multiply(S); M = M.clone().multiply(S).multiply(exitMatrix(pd)).multiply(S) }
    else { at = M.clone(); M = M.clone().multiply(exitMatrix(pd)) }
    const pl = bake(placed.length, pd, at, !!st.rev, !!st.m)
    if (gapBefore) pl.openStart = true
    gapBefore = false
    placed.push(pl)
  }
  const e = M.elements
  const miss = Math.hypot(e[12], e[13], e[14])
  // The end's way forward against the start's (-Z).
  const missDeg = Math.acos(Math.max(-1, Math.min(1, e[10] / (Math.hypot(e[8], e[9], e[10]) || 1)))) * (180 / Math.PI)
  const closed = miss <= CLOSE_G && missDeg < 0.05
  for (let i = 0; i < placed.length; i++) {
    const a = placed[i]
    const j = (i + 1) % placed.length
    if (j === 0 && !closed) continue
    if (a.openEnd || gapAfter[i] || placed[j].openStart) continue
    a.next = j
    placed[j].prev = i
  }
  let minY = Infinity, maxY = -Infinity
  for (const pl of placed) for (let i = 0; i < pl.n; i++) { minY = Math.min(minY, pl.p[i * 3 + 1]); maxY = Math.max(maxY, pl.p[i * 3 + 1]) }
  const checks = placed.filter((q) => q.line?.kind === 'check').map((q) => q.index)
  const gate = placed.find((q) => q.line?.kind === 'start')?.index ?? 0
  return { def, placed, length: placed.reduce((a, q) => a + q.L, 0), miss, missDeg, closed, minY, maxY, checks, gate }
}

let meridian: Course | null = null
/** The Meridian, laid out once. */
export function meridianCourse(): Course {
  return (meridian ??= layCourse(MERIDIAN))
}
