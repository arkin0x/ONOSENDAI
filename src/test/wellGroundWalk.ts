/**
 * wellGroundWalk.ts - walks ground toward a gravity well and measures how far the walker gets (owner, 2026-12-20: "I
 * should be able to step-up on a mostly-flat plane. schedule some tests with landscape kit pieces and walking toward a
 * gravity well"). For tests: the test file owns the mocks (vi.mock) and the clock; this places the ground and the well,
 * holds W with the camera turned as the rig turns it, and records each frame.
 */
import type { ShardModel } from 'sno-core/shards'
import { useCyberspace } from '../store/useCyberspace'
import { fallState, useWalk } from '../store/useWalk'
import { useShards, type WorldItem } from '../store/useShards'
import { fluidState, footHeight } from '../store/walkFluid'
import { wellField, wellHold, wellWalker } from '../store/wellHold'
import { walkFacing } from '../lib/walkEye'
import type { Position, ViewAxes } from '../lib/space'

export type V3 = [number, number, number]

const VIEW: ViewAxes = { right: { axis: 'x', dir: 1 }, up: { axis: 'y', dir: 1 }, out: { axis: 'z', dir: 1 } }

/** A shard's faces, shard units from its origin. */
export function trianglesOf(s: ShardModel): V3[][] {
  const v = s.vertices.map((q) => [0, 1, 2].map((i) => q.p[i] + (q.t ? q.t[i] / 120 : 0)) as V3)
  return s.faces.map((f) => [v[f[0]], v[f[1]], v[f[2]]])
}

/** The highest face over the point (x, z), or null over none. */
export function topAt(tris: V3[][], x: number, z: number): number | null {
  let top: number | null = null
  for (const [a, b, c] of tris) {
    const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
    if (Math.abs(d) < 1e-9) continue
    const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d
    const w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d
    if (u < -1e-9 || w < -1e-9 || u + w > 1 + 1e-9) continue
    const y = u * a[1] + w * b[1] + (1 - u - w) * c[1]
    if (top === null || y > top) top = y
  }
  return top
}

export interface Approach {
  shards: Array<{ shard: ShardModel; at: V3 }>
  tris: V3[][]
  /** The well's place on the ground (x, z) and its centre's height over the ground there; null well: the same walk without one. */
  well: { x: number; z: number; over: number; cores: number; strength: number } | null
  /** Where the walk is toward, and where it starts: `from` gibsons off, `deg` round. */
  to: { x: number; z: number }
  from: number
  deg: number
  seconds: number
  /** One frame of the walk at 60 a second. */
  frame: () => void
  now: () => number
  /** Called each frame, for a recording. */
  each?: (t: number, feet: V3) => void
}

export interface Walked {
  /** How far from the start the walk began and ended, level, and where the feet were at the end. */
  began: number
  ended: number
  /** The nearest it came to `to`, level, and when it was there (s). */
  nearest: number
  /** Seconds from the start in which it came less than 0.05 gibsons nearer over the half second before, more than `ARRIVED` from the well. */
  stuckAt: { t: number; left: number; feet: V3; held: string[]; grounded: boolean; sliding: boolean } | null
  /** The seconds spent stuck so. */
  stuckS: number
  /** Frames in contact with the ground that were not on foot, out of all the frames held by the well before arriving. */
  airShare: number
  /** Seconds to within ARRIVED, or null. */
  arrived: number | null
  /** The most the drawn feet stood over or under the ground while on foot, gibsons. */
  floatMost: number
}

/** How near the well's middle, level, counts as there: at its core (its radius) and a step. */
export const ARRIVED = 2.5

/** Face level toward (dx, dz), as the camera does: turned with the walker's up (scene/wellRoll.ts). */
function faceToward(dx: number, dz: number): void {
  const l = Math.hypot(dx, dz) || 1
  const f: V3 = [dx / l, 0, dz / l]
  const r: V3 = [-f[2], 0, f[0]]
  const u = wellWalker.up
  const turn = (v: V3): { x: number; y: number; z: number } => {
    // The shortest arc from +Y onto up, applied to v.
    const c = u[1]
    const ax = u[2], az = -u[0]
    const k = c > -0.999 ? 1 / (1 + c) : 0
    const dot = ax * v[0] + az * v[2]
    return { x: v[0] * c + (-az * v[1]) + ax * dot * k, y: v[1] * c + (az * v[0] - ax * v[2]), z: v[2] * c + ax * v[1] + az * dot * k }
  }
  walkFacing.forward = turn(f)
  walkFacing.right = turn(r)
  walkFacing.valid = true
}

/** The walk, keys already held by the caller (`hold` presses them once the walker stands). */
export function approach(a: Approach, hold: () => void, start: Position): Walked {
  const r = (a.deg * Math.PI) / 180
  const sx = Math.round(a.to.x + Math.cos(r) * a.from)
  const sz = Math.round(a.to.z + Math.sin(r) * a.from)
  const top = topAt(a.tris, sx + 0.5, sz + 0.5)
  if (top === null) throw new Error('no ground at the start')
  // The world placed so the walker's start gibson is over (sx, sz), its middle at x + 0.5, a gibson or two over the ground.
  const sy = Math.floor(top) + 2
  const plane = useCyberspace.getState().plane as WorldItem['plane']
  const items: WorldItem[] = a.shards.map(({ shard, at }, n) => ({
    key: `g${n}-${shard.id}`, type: 'shard', plane, height: 84, mine: false, shard,
    at: { x: start.x + BigInt(at[0] - sx), y: start.y + BigInt(at[1] - sy), z: start.z + BigInt(at[2] - sz) },
  }))
  useShards.setState({ worldItems: () => items })
  const feet = (): V3 => {
    const c = useCyberspace.getState().cursor
    const f = fluidState().frac
    return [Number(c.x - start.x) + sx + 0.5 + f.x, Number(c.y - start.y) + sy + 0.5 + f.y, Number(c.z - start.z) + sz + 0.5 + f.z]
  }
  useWalk.getState().setGravity(true)
  useWalk.getState().enter()
  useCyberspace.setState({ screenAxes: VIEW })
  faceToward(a.to.x + 0.5 - (sx + 0.5), a.to.z + 0.5 - (sz + 0.5))
  for (let i = 0; i < 60; i++) a.frame()
  if (a.well) {
    const under = topAt(a.tris, a.well.x + 0.5, a.well.z + 0.5) ?? 0
    const at = { x: start.x + BigInt(a.well.x - sx), y: start.y + BigInt(Math.floor(under) + a.well.over - sy), z: start.z + BigInt(a.well.z - sz) }
    wellField.set([{ key: 'w', at, plane: plane as 0 | 1, cores: a.well.cores, strength: a.well.strength }], a.now(), true)
  }
  for (let i = 0; i < 30; i++) a.frame()
  const goal: V3 = [a.to.x + 0.5, 0, a.to.z + 0.5]
  const left = (p: V3): number => Math.hypot(p[0] - goal[0], p[2] - goal[2])
  const began = left(feet())
  hold()
  const n = Math.round(a.seconds * 60)
  const lefts: number[] = []
  let arrived: number | null = null
  let stuckAt: Walked['stuckAt'] = null
  let stuck = 0
  let air = 0
  let heldFrames = 0
  let nearest = began
  let floatMost = 0
  for (let i = 0; i < n; i++) {
    const p0 = feet()
    if (arrived === null) faceToward(goal[0] - p0[0], goal[2] - p0[2])
    a.frame()
    const p = feet()
    const d = left(p)
    lefts.push(d)
    nearest = Math.min(nearest, d)
    a.each?.(i / 60, p)
    if (d <= ARRIVED) { if (arrived === null) arrived = i / 60; break }
    if (wellHold.active) { heldFrames++; if (!wellWalker.grounded) air++ }
    const h = footHeight()
    if (h !== null && fallState() === null) {
      const g = topAt(a.tris, p[0], p[2])
      const c = useCyberspace.getState().cursor
      const y = Number(c.y - start.y) + sy + 0.5 + h
      if (g !== null) floatMost = Math.max(floatMost, Math.abs(y - g))
    }
    if (i >= 30 && lefts[i - 30] - d < 0.05) {
      stuck++
      if (!stuckAt) stuckAt = { t: i / 60, left: d, feet: p, held: [...fluidState().held.entries()].map(([k, v]) => `${k}@${v.limit.toFixed(2)}`), grounded: wellWalker.grounded, sliding: wellWalker.sliding }
    }
  }
  return { began, ended: lefts[lefts.length - 1] ?? began, nearest, stuckAt, stuckS: stuck / 60, airShare: heldFrames ? air / heldFrames : 0, arrived, floatMost }
}
