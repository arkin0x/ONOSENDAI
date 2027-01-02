/**
 * tubeDim.ts - the other glass drawn quiet while you ride a closed glass ring (lib/track/glassTubes.ts, THE BORE, the
 * barrels), so your own tube reads clearly (owner, 2027-01-02: "when youre inside a tube, the tubes outside should look
 * diminished so they dont add visual confusion. same goes for a tube behind a tube youre on").
 *
 * | riding | what is drawn quiet |
 * |---|---|
 * | the inside of a ring (a drain's slotted ring too) | every stretch of glass but your own stretch of road: the pieces from DIM_BEHIND behind you to DIM_AHEAD ahead along your path |
 * | the outer skin | the stretches of glass seen through your ring from the camera: each stretch's line sampled, the share of it (as it looks on screen) whose sight line from the camera passes through your ring's axis within its outer radius |
 * | anything else (open road, a channel, the builder's overview) | nothing |
 *
 * One test per stretch a frame, on the CPU, in course space: a handful of segment distances, no extra pass and nothing
 * per pixel. Each stretch's quiet eases in and out (DIM_TAU). Plain numbers, nothing drawn, stored or sent.
 */

import type { Placed } from './course'
import type { Face, V3 } from './surface'
import { freshRing, ringAt } from './tubeCam'

/** Your own road that stays full, along your path: this far ahead and behind, gibsons. */
export const DIM_AHEAD = 192
export const DIM_BEHIND = 64
/** How fast a stretch goes quiet or comes back, seconds (time constant). */
export const DIM_TAU = 0.22
/** The axis of your ring is sampled this often along your path, gibsons (outside only). */
const AXIS_STEP = 16
/** A stretch's line is sampled about this often, gibsons, at most MAX_SAMPLES times. */
const SAMPLE_G = 24
const MAX_SAMPLES = 12

/** What the quiet is chosen for: a stretch of a laid piece (lib/track/mesh.ts PieceView) and whether its glass shows. */
export interface DimStretch { pl: Placed; s0: number; s1: number; glassNear: unknown; glassMid: unknown; level: 'near' | 'mid' | 'far' | null; dim: number }

/** The rider as the quiet needs it: which piece of `placed`, how far along, which face. */
export interface DimRider { piece: number; s: number; face: Face }

interface Span { pl: Placed; a: number; b: number }

const ring = freshRing()
const spans: Span[] = []
const axis: number[] = []
let rOut = 0

/** Your own road: the spans of pieces along your path from DIM_BEHIND behind you to DIM_AHEAD ahead. */
function ownRoad(placed: readonly Placed[], r: DimRider): void {
  spans.length = 0
  const pl = placed[r.piece]
  spans.push({ pl, a: Math.max(0, r.s - DIM_BEHIND), b: Math.min(pl.L, r.s + DIM_AHEAD) })
  let left = DIM_AHEAD - (pl.L - r.s), j = pl.next, n = 0
  while (left > 0 && j !== null && placed[j] && n++ < 16) { const q = placed[j]; spans.push({ pl: q, a: 0, b: Math.min(q.L, left) }); left -= q.L; j = q.next }
  left = DIM_BEHIND - r.s; j = pl.prev; n = 0
  while (left > 0 && j !== null && placed[j] && n++ < 16) { const q = placed[j]; spans.push({ pl: q, a: Math.max(0, q.L - left), b: q.L }); left -= q.L; j = q.prev }
}

function onOwnRoad(v: DimStretch): boolean {
  for (const sp of spans) if (sp.pl === v.pl && v.s1 >= sp.a && v.s0 <= sp.b) return true
  return false
}

/** Your ring's axis along your own road, as a polyline (NaN between runs where the ring opens). */
function ownAxis(): void {
  axis.length = 0
  rOut = 0
  for (const sp of spans) {
    const k = Math.max(1, Math.ceil((sp.b - sp.a) / AXIS_STEP))
    for (let i = 0; i <= k; i++) {
      const g = ringAt(sp.pl, sp.a + ((sp.b - sp.a) * i) / k, ring, true)
      if (g) { axis.push(g.c[0], g.c[1], g.c[2]); rOut = Math.max(rOut, g.rOut) } else if (axis.length && !Number.isNaN(axis[axis.length - 1])) axis.push(NaN, NaN, NaN)
    }
    if (axis.length && !Number.isNaN(axis[axis.length - 1])) axis.push(NaN, NaN, NaN)
  }
}

/** The least distance between segments p0-p1 and q0-q1 (Ericson, Real-Time Collision Detection 5.1.9), guarded. */
export function segSegDist(p0: V3, p1: V3, q0: V3, q1: V3): number {
  const d1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], d2 = [q1[0] - q0[0], q1[1] - q0[1], q1[2] - q0[2]]
  const r = [p0[0] - q0[0], p0[1] - q0[1], p0[2] - q0[2]]
  const a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2], e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2]
  const f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2]
  let s = 0, t = 0
  const EPS = 1e-9
  if (a <= EPS && e <= EPS) return Math.hypot(r[0], r[1], r[2])
  if (a <= EPS) t = Math.min(1, Math.max(0, f / e))
  else {
    const c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2]
    if (e <= EPS) s = Math.min(1, Math.max(0, -c / a))
    else {
      const b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]
      const den = a * e - b * b
      s = den > EPS ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0
      t = (b * s + f) / e
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)) } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)) }
    }
  }
  return Math.hypot(r[0] + d1[0] * s - d2[0] * t, r[1] + d1[1] * s - d2[1] * t, r[2] + d1[2] * s - d2[2] * t)
}

const P: V3 = [0, 0, 0], A: V3 = [0, 0, 0], B: V3 = [0, 0, 0]

/** Whether the sight line from `cam` to P passes through your ring (within its outer radius of its axis). */
function throughRing(cam: V3): boolean {
  for (let i = 0; i + 5 < axis.length; i += 3) {
    if (Number.isNaN(axis[i]) || Number.isNaN(axis[i + 3])) continue
    A[0] = axis[i]; A[1] = axis[i + 1]; A[2] = axis[i + 2]; B[0] = axis[i + 3]; B[1] = axis[i + 4]; B[2] = axis[i + 5]
    if (segSegDist(cam, P, A, B) < rOut) return true
  }
  return false
}

/**
 * How much of a stretch, as it looks on screen, is seen through your ring from `cam`: its line sampled, each sample
 * weighted by how big it looks (one over its distance), so the far end of a long stretch bunched by perspective behind
 * your ring does not quiet the near end in plain view.
 */
function shareBehind(v: DimStretch, cam: V3): number {
  const pl = v.pl
  const k = Math.min(MAX_SAMPLES, Math.max(2, Math.ceil((v.s1 - v.s0) / SAMPLE_G)))
  let hit = 0, all = 0
  for (let j = 0; j < k; j++) {
    const s = v.s0 + ((v.s1 - v.s0) * (j + 0.5)) / k
    const i = Math.min(pl.n - 1, Math.max(0, Math.round(s / pl.step)))
    P[0] = pl.p[i * 3]; P[1] = pl.p[i * 3 + 1]; P[2] = pl.p[i * 3 + 2]
    const w = 1 / Math.max(1, Math.hypot(P[0] - cam[0], P[1] - cam[1], P[2] - cam[2]))
    all += w
    if (throughRing(cam)) hit += w
  }
  return all > 0 ? hit / all : 0
}

/** Quiet from a share of SHARE_FROM seen through your ring, fully quiet from SHARE_FULL. */
const SHARE_FROM = 0.3
const SHARE_FULL = 0.7

/**
 * How quiet each stretch's glass should be now, 0 (full) to 1 (quiet), into `out` (one per stretch): for a rider on
 * `placed` (null: not riding, or the builder's overview up) and a camera at `cam`, both in course space.
 */
export function dimTargets(placed: readonly Placed[], rider: DimRider | null, cam: V3, views: readonly DimStretch[], out: Float32Array | number[]): void {
  for (let i = 0; i < views.length; i++) out[i] = 0
  if (!rider || (rider.face !== 'top' && rider.face !== 'under')) return
  const pl = placed[rider.piece]
  if (!pl) return
  const g = ringAt(pl, rider.s, ring, true)
  if (!g) return
  const inside = (rider.face === 'top') === g.innerTop
  ownRoad(placed, rider)
  if (!inside) ownAxis()
  for (let i = 0; i < views.length; i++) {
    const v = views[i]
    if (!v.glassNear && !v.glassMid) continue
    if (onOwnRoad(v)) continue
    // A stretch not showing its glass keeps what it had outside (no test spent on it); inside, all glass is quiet.
    if (inside) out[i] = 1
    else out[i] = v.level === 'near' || v.level === 'mid' ? Math.min(1, Math.max(0, (shareBehind(v, cam) - SHARE_FROM) / (SHARE_FULL - SHARE_FROM))) : v.dim
  }
}

/** Each stretch's quiet eased toward its target over `dt` seconds (DIM_TAU). */
export function easeDims(views: readonly DimStretch[], target: Float32Array | number[], dt: number): void {
  const k = 1 - Math.exp(-Math.max(0, dt) / DIM_TAU)
  for (let i = 0; i < views.length; i++) {
    const v = views[i]
    const d = v.dim + (target[i] - v.dim) * k
    v.dim = Math.abs(d - target[i]) < 1e-3 ? target[i] : d
  }
}
