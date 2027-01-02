/**
 * laneData.ts - a LANE as data: DECK-0003 §1.22 (lanes) and §1.9 rule 26, merged into the cyberspace spec 2026-12-31
 * (arkin0x/cyberspace decks/lane-reference.mjs and lane-vectors.json; this app runs those vectors in
 * lib/__tests__/laneVectors.test.ts). Owner, 2026-12-30, RULED: "a lane declares its width"; 2026-12-31, RULED: "a
 * null half-width means no lane edge on that side". The shape a published shard carries, and the one the kit's pieces
 * make for themselves, so the guard rail (lib/track/lane.ts railStep) reads one thing for both: never the triangles,
 * never a piece's section.
 *
 * | Field | What | Units |
 * |---|---|---|
 * | `points` | the line, in order, in the shard's own space | whole ticks of the shard's lattice (120 a gibson at unit 0) |
 * | `up` | one up for each point: which side of the slab the lane is on | unit vectors, written to four decimal places |
 * | `halfWidths` | one `[left, right]` for each point: how far the lane reaches either side of the line to its edge (a lip), measured across the surface (round a curl, up a wall), never negative; or null: no edge on that side | whole ticks, or null |
 * | `strength` | optional: the lane's own strength over the vehicle's (a rollercoaster piece) | 0 and up |
 *
 * Left and right are as you ride along the lane, from each point toward the next, with `up` up: right is
 * `forward x up`, left is `-right`. Between two points a half-width runs straight from one to the other, so a road
 * narrows or widens smoothly.
 *
 * A NULL HALF-WIDTH: the surface carries on there, with no lip and no rail. A stretch with null at either end has no
 * edge anywhere along it. A closed tube is `[null, null]` (round the outside of a barrel, inside the Bore: ride all the
 * way round), a road that rolls over one edge has one null side (the Brink), and each face of a two-sided sheet (the
 * Pane) is its own lane, `[null, null]`: the rider's up picks which (nearestLane), so you roll over onto the other face.
 *
 * The limits (§1.22): at most 16 lanes an object (the rest are not read), 2 to 4096 points a lane, every point and
 * half-width within 4096 gibsons (491,520 ticks), each up within 0.001 of unit and 30 degrees or more off its segment,
 * both ends of a segment agreeing on which side is right. A lane that breaks one is dropped and the others are read;
 * never a rejection of the object.
 *
 * The kit's pieces write their lanes in the published form (pieceLane: whole ticks, canonical ups); laid on a course a
 * lane is read back into gibsons in course space (placeLane), which is what a rider reads.
 */

import { Matrix4, Vector3 } from 'three'
import type { PieceDef, Section } from './pieces'
import { edgeL, edgeR, pieceFrames, sectionOf, sectionPoint } from './pieces'

export type V3 = [number, number, number]
/** One side's half-width: how far to its edge, or null for no edge (the surface carries on). */
export type HalfWidth = number | null

export interface Lane {
  points: V3[]
  up: V3[]
  halfWidths: [HalfWidth, HalfWidth][]
  strength?: number
}

// ---------------------------------------------------------------- the limits (DECK-0003 §1.22)

/** A reader reads the first 16 entries of `lanes` and ignores the rest. */
export const MAX_LANES = 16
export const MIN_POINTS = 2
/** Points in one lane. */
export const MAX_POINTS = 4096
/** 4096 x 120: the position bound of §1.8, in ticks. */
export const BOUND = 491520
/** An up's length is within this of 1. */
export const UP_TOLERANCE = 0.001
/** |forward x up| at least this: an up stands 30 degrees or more off its segment. */
export const MIN_SIDEWAYS = 0.5
/** A publisher rounds each component of an up to this many decimal places. */
export const UP_DECIMALS = 4
/** Ticks in a gibson, for a shard at unit 0 (the kit's pieces). */
export const TICKS = 120

// ---------------------------------------------------------------- small vector helpers

const sub = (a: readonly number[], b: readonly number[]): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: readonly number[], b: readonly number[]): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a: readonly number[]): number => Math.sqrt(dot(a, a))
const scale = (a: readonly number[], s: number): V3 => [a[0] * s, a[1] * s, a[2] * s]
const unit = (a: readonly number[]): V3 => scale(a, 1 / len(a))
const lerp = (a: readonly number[], b: readonly number[], k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
/** Negating 0 gives -0; keep it 0. */
const neg = (x: number): number => (x === 0 ? 0 : -x)
const isObject = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x)
const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)

// ---------------------------------------------------------------- reading (§1.22, §1.9 rule 26)

export type LaneError =
  | 'not-object' | 'points' | 'points-count' | 'point-shape' | 'point-range' | 'up-count' | 'up-shape' | 'up-unit'
  | 'halfwidths-count' | 'halfwidth-shape' | 'halfwidth-range' | 'strength' | 'points-repeat' | 'up-along' | 'up-flip'

/**
 * One entry of `lanes`, as written: the lane as a reader holds it (Z negated for a version 1 payload, every up made
 * exactly unit), or the first thing wrong with it, in the order §1.22 lists them.
 */
export function readLane(entry: unknown, v = 2): { lane: Lane; error?: undefined } | { error: LaneError; lane?: undefined } {
  if (!isObject(entry)) return { error: 'not-object' }
  const { points, up, halfWidths } = entry
  if (!Array.isArray(points)) return { error: 'points' }
  const n = points.length
  if (n < MIN_POINTS || n > MAX_POINTS) return { error: 'points-count' }
  for (const p of points) {
    if (!Array.isArray(p) || p.length !== 3 || !p.every((c) => Number.isInteger(c))) return { error: 'point-shape' }
    if (!p.every((c: number) => Math.abs(c) <= BOUND)) return { error: 'point-range' }
  }
  if (!Array.isArray(up) || up.length !== n) return { error: 'up-count' }
  for (const u of up) {
    if (!Array.isArray(u) || u.length !== 3 || !u.every(isNumber)) return { error: 'up-shape' }
    if (Math.abs(len(u) - 1) > UP_TOLERANCE) return { error: 'up-unit' }
  }
  if (!Array.isArray(halfWidths) || halfWidths.length !== n) return { error: 'halfwidths-count' }
  for (const h of halfWidths) {
    if (!Array.isArray(h) || h.length !== 2) return { error: 'halfwidth-shape' }
    for (const w of h) {
      if (w === null) continue
      if (!Number.isInteger(w)) return { error: 'halfwidth-shape' }
      if (w < 0 || w > BOUND) return { error: 'halfwidth-range' }
    }
  }
  if (Object.prototype.hasOwnProperty.call(entry, 'strength')) {
    if (!isNumber(entry.strength) || entry.strength < 0) return { error: 'strength' }
  }
  const flip = v === 1
  const lane: Lane = {
    points: (points as number[][]).map((p) => (flip ? [p[0], p[1], neg(p[2])] : [p[0], p[1], p[2]])),
    up: (up as number[][]).map((u) => unit(flip ? [u[0], u[1], neg(u[2])] : [u[0], u[1], u[2]])),
    halfWidths: (halfWidths as HalfWidth[][]).map((h) => [h[0], h[1]]),
  }
  if (entry.strength !== undefined) lane.strength = entry.strength as number
  // The line: no two points in a row the same, every up well off its segment, both ends of each agreeing on right.
  for (let i = 0; i < n - 1; i++) {
    const d = sub(lane.points[i + 1], lane.points[i])
    if (d[0] === 0 && d[1] === 0 && d[2] === 0) return { error: 'points-repeat' }
    const f = unit(d)
    const a = cross(f, lane.up[i]), b = cross(f, lane.up[i + 1])
    if (len(a) < MIN_SIDEWAYS || len(b) < MIN_SIDEWAYS) return { error: 'up-along' }
    if (!(dot(a, b) > 0)) return { error: 'up-flip' }
  }
  return { lane }
}

export interface ReadLanes { lanes: Array<{ index: number; lane: Lane }>; dropped: Array<{ index: number; error: LaneError }>; ignored: number }

/**
 * An object's `lanes` (`payload` the parsed SNO payload: only `v` and `lanes` are read): the lanes read, each with the
 * index of its entry; the entries dropped, with the reason; how many past the sixteenth were not read. A `lanes` that
 * is absent or not an array, null included, means no lanes. Never a rejection.
 */
export function readLanes(payload: unknown): ReadLanes {
  const out: ReadLanes = { lanes: [], dropped: [], ignored: 0 }
  const raw = isObject(payload) ? payload.lanes : undefined
  if (!Array.isArray(raw)) return out
  const v = isObject(payload) && payload.v === 1 ? 1 : 2
  raw.forEach((entry, index) => {
    if (index >= MAX_LANES) { out.ignored++; return }
    const r = readLane(entry, v)
    if (r.error) out.dropped.push({ index, error: r.error })
    else if (r.lane) out.lanes.push({ index, lane: r.lane })
  })
  return out
}

/** A lane as a publisher writes it: keys in order, every up to four decimal places, no strength when it has none. */
export function canonicalLane(lane: Lane): Lane {
  const r = (x: number): number => { const y = Math.round(x * 1e4) / 1e4; return y === 0 ? 0 : y }
  const out: Lane = {
    points: lane.points.map((p) => [p[0], p[1], p[2]]),
    up: lane.up.map((u) => [r(u[0]), r(u[1]), r(u[2])]),
    halfWidths: lane.halfWidths.map((h) => [h[0], h[1]]),
  }
  if (lane.strength !== undefined) out.strength = lane.strength
  return out
}

// ---------------------------------------------------------------- the frame, left and right (§1.22)

/**
 * The lane at `k` (0 to 1) of the way from point `i` to point `i + 1`: the point; the way along (unit); the up (the two
 * mixed by k, made unit); right = forward x up; left = -right. i is held to 0..n - 2 and k to 0..1.
 */
export function laneFrame(lane: Lane, i: number, k: number): { point: V3; forward: V3; up: V3; right: V3; left: V3 } {
  const n = lane.points.length
  const a = Math.max(0, Math.min(n - 2, i)), t = Math.max(0, Math.min(1, k))
  const P = lane.points[a], Q = lane.points[a + 1]
  const forward = unit(sub(Q, P))
  const up = unit(lerp(lane.up[a], lane.up[a + 1], t))
  const right = unit(cross(forward, up))
  return { point: lerp(P, Q, t), forward, up, right, left: scale(right, -1) }
}

/**
 * The lane's edges at `k` (0 to 1) of the way from point `i` to point `i + 1`, as two numbers across from the line
 * (negative left): `[-left, right]`, into `out`. A side whose half-width is null at either end of the segment has no
 * edge anywhere along it: null. i is held to 0..n - 2 and k to 0..1.
 */
export function laneEdges(lane: Lane, i: number, k: number, out: [HalfWidth, HalfWidth] = [0, 0]): [HalfWidth, HalfWidth] {
  const n = lane.halfWidths.length
  const a = Math.max(0, Math.min(n - 2, i)), t = Math.max(0, Math.min(1, k))
  const A = lane.halfWidths[a], B = lane.halfWidths[a + 1]
  const l = A[0] === null || B[0] === null ? null : A[0] + (B[0] - A[0]) * t
  const r = A[1] === null || B[1] === null ? null : A[1] + (B[1] - A[1]) * t
  out[0] = l === null ? null : neg(l)
  out[1] = r
  return out
}

/** How fast each edge moves out from the line along the segment from point `i`, across per along: [left, right], 0 where a side has no edge. A road that narrows has negative ones. */
export function laneEdgeSlopes(lane: Lane, i: number, out: [number, number]): [number, number] {
  const n = lane.halfWidths.length
  const a = Math.max(0, Math.min(n - 2, i))
  const A = lane.halfWidths[a], B = lane.halfWidths[a + 1]
  const along = len(sub(lane.points[a + 1], lane.points[a]))
  out[0] = A[0] === null || B[0] === null || !(along > 0) ? 0 : (B[0] - A[0]) / along
  out[1] = A[1] === null || B[1] === null || !(along > 0) ? 0 : (B[1] - A[1]) / along
  return out
}

// ---------------------------------------------------------------- the nearest lane (§1.22)

export interface OnLane { i: number; k: number; at: V3; distance: number; across: number }

/** The point of a lane's line nearest to `p`: the segment i, k along it, the point, the straight distance, how far across (positive right). On a tie the first segment wins. */
export function nearestOnLane(lane: Lane, p: readonly number[]): OnLane {
  let best: Omit<OnLane, 'across'> | null = null
  for (let i = 0; i < lane.points.length - 1; i++) {
    const a = lane.points[i], d = sub(lane.points[i + 1], a)
    const k = Math.max(0, Math.min(1, dot(sub(p, a), d) / dot(d, d)))
    const at = lerp(a, lane.points[i + 1], k)
    const distance = len(sub(p, at))
    if (best === null || distance < best.distance) best = { i, k, at, distance }
  }
  const b = best as Omit<OnLane, 'across'>
  return { ...b, across: dot(sub(p, b.at), laneFrame(lane, b.i, b.k).right) }
}

/**
 * Which lane a rider at `p` is on: among the lanes whose up, at their nearest point, is on the rider's side (dot with
 * `riderUp` over 0; every lane without one), the one whose line is nearest; the first on a tie; null when none is on
 * the rider's side. So on a two-sided sheet (the Pane) the rider's up picks the face's lane.
 */
export function nearestLane(lanes: readonly Lane[], p: readonly number[], riderUp?: readonly number[]): ({ lane: number } & OnLane) | null {
  let best: ({ lane: number } & OnLane) | null = null
  lanes.forEach((lane, index) => {
    const near = nearestOnLane(lane, p)
    if (riderUp && !(dot(riderUp, laneFrame(lane, near.i, near.k).up) > 0)) return
    if (best === null || near.distance < best.distance) best = { lane: index, ...near }
  })
  return best
}

// ---------------------------------------------------------------- the kit's own lanes

/** Where a section's two edges are the same line (a closed tube, welded), within this, gibsons. */
export const WELD_G = 1.2
const spL = new Float64Array(6), spR = new Float64Array(6)
/** Whether a section's two edges meet: a closed section, one continuous surface, no edge either side. */
export function sectionClosed(sec: Section): boolean {
  if (sec.lL < 1 || sec.lR < 1) return false
  sectionPoint(sec, edgeL(sec), spL)
  sectionPoint(sec, edgeR(sec), spR)
  return Math.hypot(spL[0] - spR[0], spL[1] - spR[1]) < WELD_G
}

const secT: Section = { aL: 0, aR: 0, lL: 0, lR: 0, rL: 0, rR: 0, tL: 0, tR: 0, th: 0 }
const tick = (g: number): number => { const t = Math.round(g * TICKS); return t === 0 ? 0 : t }

/**
 * A kit piece's lane as its shard would publish it (whole ticks, canonical ups), in the piece's own space: down the
 * middle of its deck, a point at every frame, its half-widths its section's own edges there (the flat and any curl:
 * lib/track/pieces.ts edgeL and edgeR), or null where the section is closed (its edges welded) or the piece says that
 * side has none (lane.open), its strength the piece's own if it has one. `under`: the lane of its underside (a sheet
 * with two faces, the Pane): the same line on the other face, its up turned over, so its left is the top's right.
 */
export function pieceLane(def: PieceDef, under = false, exact = true): Lane {
  const f = pieceFrames(def, exact)
  const lane: Lane = { points: [], up: [], halfWidths: [] }
  const openL = def.lane?.open === 'L' || def.lane?.open === 'LR', openR = def.lane?.open === 'R' || def.lane?.open === 'LR'
  for (let i = 0; i < f.n; i++) {
    const a = i * 3
    sectionOf(f.sec, i, secT)
    const sg = under ? -1 : 1, th = under ? secT.th : 0
    lane.points.push([tick(f.p[a] - f.U[a] * th), tick(f.p[a + 1] - f.U[a + 1] * th), tick(f.p[a + 2] - f.U[a + 2] * th)])
    lane.up.push([f.U[a] * sg, f.U[a + 1] * sg, f.U[a + 2] * sg])
    const closed = sectionClosed(secT)
    const l: HalfWidth = closed || openL ? null : tick(secT.aL + secT.lL), r: HalfWidth = closed || openR ? null : tick(secT.aR + secT.lR)
    lane.halfWidths.push(under ? [r, l] : [l, r])
  }
  if (def.lane?.strength !== undefined) lane.strength = def.lane.strength
  return canonicalLane(lane)
}

/** A piece's lanes, as its shard would publish them: the top's, and its underside's on a sheet with two faces. */
export function pieceLanes(def: PieceDef): Lane[] {
  return def.twoFace ? [pieceLane(def), pieceLane(def, true)] : [pieceLane(def)]
}

const v = new Vector3()

/**
 * A published lane (ticks) laid with its shard, read back as a rider reads it: in gibsons, moved and turned by `M`
 * (course space), ridden the other way (`rev`: the points in reverse, so left and right swap) and or mirrored
 * (`mirror`: left and right swap again), each up made unit. Into a new lane.
 */
export function placeLane(lane: Lane, M: Matrix4, rev: boolean, mirror: boolean): Lane {
  const n = lane.points.length
  const swap = rev !== mirror
  const out: Lane = { points: [], up: [], halfWidths: [] }
  const g = (x: HalfWidth): HalfWidth => (x === null ? null : x / TICKS)
  for (let i = 0; i < n; i++) {
    const j = rev ? n - 1 - i : i
    out.points.push(v.fromArray(lane.points[j]).multiplyScalar(1 / TICKS).applyMatrix4(M).toArray() as V3)
    out.up.push(v.fromArray(lane.up[j]).normalize().transformDirection(M).toArray() as V3)
    const [l, r] = lane.halfWidths[j]
    out.halfWidths.push(swap ? [g(r), g(l)] : [g(l), g(r)])
  }
  if (lane.strength !== undefined) out.strength = lane.strength
  return out
}
