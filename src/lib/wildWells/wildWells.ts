/**
 * wildWells.ts - wild gravity wells (DECK-0013; onosendai/ideation/WILD-WELLS-PLAN.md, the owner's rulings of
 * 2026-12-25): wells nobody placed, which move through space on slow ellipses like celestial bodies.
 *
 * | Part | What |
 * |---|---|
 * | where | every aligned region of a size's height, in each plane, rolls once: D = SHA256(DOMAIN, byte(n), coord_bytes(base, plane)). Under the odds it holds one wild well, forever. Nothing about it reads time, so the region's base is its id |
 * | the odds | 2^-shift per region, times the travellers' habitat table at the region's middle for small and large wells (1x, 2x at hardness 5 and 6, 4x at 7 and 8; terrain K, as DECK-0011 reads it). Giants ignore terrain. Nothing lowers the odds |
 * | what it is | everything else from the same digest: its reach (and core, reach / 32), strength, whether it is a pair, its ellipse, speed, tilt, phase, and the slow turning of the ellipse |
 * | where it is now | the wall clock from the genesis block's header time (2009-01-03 18:15:05 UTC; owner, 2026-12-25), one step: two sines and two cosines. Its velocity is the exact derivative, never a difference |
 * | finding | every well stays inside its region and reaches no further than the region's side, so all that can pull you or be seen across a region is in the 27 regions round yours, for each size |
 *
 * Positions are gibsons from the region's base corner (a continuous coordinate: gibson g spans g to g + 1). The base
 * stays a bigint; offsets are numbers under 65,536, exact enough as floats.
 *
 * Client physics and drawing only: nothing here is published, signed or read from a relay, and nothing valid depends
 * on it. Ported from the throwaway prototype (ideation/wild-wells/wildWells.mjs), whose numbers the tests hold it to;
 * the only change is the hash's input, the spec's coord_bytes and terrain K, as DECK-0011 has them.
 */

import { sha256 } from '@noble/hashes/sha2.js'
import type { Plane } from 'cyberspace-core'
import { fastCoordBytes } from '../terrain/coords'
import { hardness as hardnessOf, kAt } from '../terrain/generate'

const enc = new TextEncoder()
/**
 * The hash domain of a region's roll: the V1 name (owner, 2026-12-30: "ship wells v1"; 2.66.0). Until then it was
 * CYBERSPACE_WILD_WELL_DRAFT, and every wild well moved when it changed: a watch kept from before is a draft-era watch
 * (lib/wildWells/watch.ts WELL_NAME), never read as a well of this name.
 */
export const DOMAIN = enc.encode('CYBERSPACE_WILD_WELL_V1')
/** Time zero: the genesis block's header time, ms. Every wild well has turned since then. */
export const T0_MS = 1231006505000
/** Odds multiplier by hardness at the region's middle: the travellers' T_HABITAT (DECK-0011 §3.8). Never below 1. */
export const HABITAT: readonly number[] = [1, 1, 1, 1, 1, 2, 2, 4, 4]

/** One of the three sizes. */
export interface Tier {
  tier: 0 | 1 | 2
  name: 'small' | 'large' | 'giant'
  /** The region's height: side 2^n gibsons. */
  n: number
  /** Base odds 2^-shift a region. */
  shift: number
  /** The reaches it may have, gibsons. Its core's radius is reach / 32. */
  reach: readonly number[]
  strength: readonly number[]
  /** The ellipse's long radius, gibsons, from and to. */
  a: readonly [number, number]
  /** Its speed along the ellipse, gibsons a second, from and to. */
  v: readonly [number, number]
  /** How many in 256 are pairs. */
  pair: number
  /** Ignores terrain. */
  flat: boolean
}

export const TIERS: readonly Tier[] = [
  { tier: 0, name: 'small', n: 12, shift: 3, reach: [128, 256, 512], strength: [0.5, 1], a: [256, 1024], v: [2, 6], pair: 32, flat: false },
  { tier: 1, name: 'large', n: 14, shift: 3, reach: [1024, 2048], strength: [1], a: [1024, 4096], v: [1.5, 4], pair: 32, flat: false },
  { tier: 2, name: 'giant', n: 16, shift: 2, reach: [4096, 8192], strength: [1], a: [4096, 16384], v: [1, 2.5], pair: 0, flat: true },
]

/** How far each size is plainly seen, gibsons; it is drawn faintly from twice as far (the plan's "seen"). */
export const SIGHT: readonly number[] = [2048, 8192, 32768]

/** A wild well's elements: everything it is, from its region's digest. */
export interface WildElements {
  reach: number
  /** Its solid core's radius, gibsons: reach / 32, as placed wells have it. */
  core: number
  strength: number
  /** Two wells of the same size circling each other on one ellipse at half size. */
  pair: boolean
  /** The ellipse's long and short radii, gibsons. */
  a: number
  b: number
  /** Its speed, gibsons a second. */
  v: number
  /** Seconds a lap. */
  P: number
  /** Seconds a turn of the ellipse in its own plane; its sign is which way. */
  Pp: number
  /** Radians off level, at most 30 degrees. */
  tilt: number
  node: number
  /** Where on the ellipse it was at time zero, a share of a lap. */
  phase: number
  /** Which way round, 1 or -1. */
  sense: number
  /** The ellipse's centre, gibsons from the region's base. */
  C: readonly [number, number, number]
  /** The ellipse's axes at time zero, unit vectors. */
  U0: readonly [number, number, number]
  V0: readonly [number, number, number]
  /** A byte of its own, for its look. */
  hue: number
}

/** A wild well: its region and its elements. */
export interface WildWell extends WildElements {
  tier: 0 | 1 | 2
  /** Its region's height and base corner, and plane. */
  n: number
  bx: bigint
  by: bigint
  bz: bigint
  plane: Plane
  /** The hardness its odds were read at (0 for a giant, which reads none). */
  hardness: number
  /** Its id: the size and the region (as a bookmark's `?well=`). */
  id: string
}

const u16 = (d: Uint8Array, i: number): number => (d[i] << 8) | d[i + 1]
const lerp = (lo: number, hi: number, t: number): number => lo + (hi - lo) * t
/** The first four bytes of a digest, big-endian, unsigned. */
export const rollOf = (d: Uint8Array): number => ((d[0] << 24) >>> 0) + (d[1] << 16) + (d[2] << 8) + d[3]

/** The region's digest: SHA256(DOMAIN || byte(n) || coord_bytes(base, plane)). */
export function digestOf(n: number, bx: bigint, by: bigint, bz: bigint, plane: Plane): Uint8Array {
  const msg = new Uint8Array(DOMAIN.length + 33)
  msg.set(DOMAIN, 0)
  msg[DOMAIN.length] = n
  msg.set(fastCoordBytes(bx, by, bz, plane), DOMAIN.length + 1)
  return sha256(msg)
}

/** The odds a region of `tier` holds a well at `hardness`, as a threshold on the roll. */
export function thresholdOf(tier: number, hardness: number): number {
  const T = TIERS[tier]
  return (T.flat ? 1 : HABITAT[hardness]) * 2 ** (32 - T.shift)
}

/** Everything a well of `tier` is, from its region's digest (the prototype's byte map, unchanged). */
export function elementsOf(tier: number, d: Uint8Array): WildElements {
  const T = TIERS[tier]
  const side = 2 ** T.n
  const reach = T.reach[d[4] < 128 ? 0 : d[4] < 224 ? 1 : Math.min(2, T.reach.length - 1)] ?? T.reach[T.reach.length - 1]
  const core = reach / 32
  const strength = T.strength[d[5] % T.strength.length]
  const pair = d[15] < T.pair
  const a = lerp(T.a[0], T.a[1], u16(d, 6) / 65535)
  const b = a * (0.55 + (0.45 * d[8]) / 255)
  const v = lerp(T.v[0], T.v[1], d[9] / 255)
  const P = Math.max(60, Math.round((2 * Math.PI * a) / v))
  const Pp = P * (6 + (d[10] % 15)) * (d[10] & 128 ? -1 : 1)
  const tilt = (Math.PI / 6) * (d[11] / 255)
  const node = (2 * Math.PI * u16(d, 12)) / 65536
  const phase = u16(d, 16) / 65536
  const sense = d[14] & 1 ? -1 : 1
  // Kept far enough from the walls that the whole orbit and its core stay inside the region.
  const m = a + core + 1
  const c = (i: number): number => m + (u16(d, 18 + 2 * i) / 65536) * (side - 2 * m)
  const C: [number, number, number] = [c(0), c(1), c(2)]
  const U0: [number, number, number] = [Math.cos(node), 0, Math.sin(node)]
  const V0: [number, number, number] = [-Math.sin(node) * Math.cos(tilt), Math.sin(tilt), Math.cos(node) * Math.cos(tilt)]
  return { reach, core, strength, pair, a, b, v, P, Pp, tilt, node, phase, sense, C, U0, V0, hue: d[24] }
}

/** Reads terrain K at a gibson (lib/terrain/generate.ts kAt; a test may give its own). */
export type KReader = (x: bigint, y: bigint, z: bigint, plane: Plane) => number

/** The wild well of the region of `tier` at base (bx, by, bz) in `plane`, or null for none. The base must be aligned. */
export function wellOf(tier: number, bx: bigint, by: bigint, bz: bigint, plane: Plane, k: KReader = kAt): WildWell | null {
  const T = TIERS[tier]
  const d = digestOf(T.n, bx, by, bz, plane)
  const roll = rollOf(d)
  if (roll >= thresholdOf(tier, 8)) return null
  let hard = 0
  if (!T.flat) {
    const half = 1n << BigInt(T.n - 1)
    hard = hardnessOf(k(bx + half, by + half, bz + half, plane))
    if (roll >= thresholdOf(tier, hard)) return null
  }
  return { ...elementsOf(tier, d), tier: T.tier, n: T.n, bx, by, bz, plane, hardness: hard, id: `${T.n}:${bx},${by},${bz}:${plane}` }
}

/** The elements stateAt reads: a well, or a test's own. */
export type Orbit = Pick<WildElements, 'a' | 'b' | 'P' | 'Pp' | 'phase' | 'sense' | 'pair' | 'C' | 'U0' | 'V0'>

/**
 * Where a well is at Unix time `tMs`, and how fast it goes, in one step: gibsons from its region's base, gibsons a
 * second. Member 0 into p[0..2] and vel[0..2]; the other of a pair (opposite on the same ellipse at half size) into
 * p[3..5] and vel[3..5]. Nothing allocated.
 */
export function stateAt(w: Orbit, tMs: number, p: Float64Array, vel: Float64Array): void {
  const Pms = w.P * 1000
  const Ppms = Math.abs(w.Pp) * 1000
  const dt = tMs - T0_MS
  const th = w.sense * 2 * Math.PI * ((((dt % Pms) + Pms) % Pms) / Pms + w.phase)
  const ps = Math.sign(w.Pp) * 2 * Math.PI * ((((dt % Ppms) + Ppms) % Ppms) / Ppms)
  const thd = (w.sense * 2 * Math.PI) / w.P
  const psd = (2 * Math.PI) / w.Pp
  const cp = Math.cos(ps), sp = Math.sin(ps), ct = Math.cos(th), st = Math.sin(th)
  const k = w.pair ? 0.5 : 1
  const A = w.a * k, B = w.b * k
  for (let i = 0; i < 3; i++) {
    const U = cp * w.U0[i] + sp * w.V0[i]
    const V = -sp * w.U0[i] + cp * w.V0[i]
    const e = A * ct * U + B * st * V
    // d/dt of U is psd V, of V is -psd U.
    const de = A * (-st * thd * U + ct * psd * V) + B * (ct * thd * V - st * psd * U)
    p[i] = w.C[i] + e
    vel[i] = de
    p[3 + i] = w.C[i] - e
    vel[3 + i] = -de
  }
}

/** The regions of every size round the gibson (x, y, z): the 27 of each, in order of size. */
export function regionsAround(x: bigint, y: bigint, z: bigint): Array<{ tier: number; bx: bigint; by: bigint; bz: bigint }> {
  const out: Array<{ tier: number; bx: bigint; by: bigint; bz: bigint }> = []
  for (const T of TIERS) {
    const s = BigInt(T.n)
    const rx = x >> s, ry = y >> s, rz = z >> s
    for (let i = -1n; i <= 1n; i++) for (let j = -1n; j <= 1n; j++) for (let l = -1n; l <= 1n; l++) {
      const ax = rx + i, ay = ry + j, az = rz + l
      if (ax < 0n || ay < 0n || az < 0n) continue
      out.push({ tier: T.tier, bx: ax << s, by: ay << s, bz: az << s })
    }
  }
  return out
}

/** Every wild well whose region is one of the 27 round the gibson (x, y, z), for every size: all that can reach or be seen. */
export function wellsNear(x: bigint, y: bigint, z: bigint, plane: Plane, k: KReader = kAt): WildWell[] {
  const out: WildWell[] = []
  for (const r of regionsAround(x, y, z)) {
    const w = wellOf(r.tier, r.bx, r.by, r.bz, plane, k)
    if (w) out.push(w)
  }
  return out
}

/** A key naming the regions of every size the gibson is in: it changes exactly when a lookup is due. */
export function regionKey(x: bigint, y: bigint, z: bigint, plane: number): string {
  let s = `${plane}`
  for (const T of TIERS) { const n = BigInt(T.n); s += `|${x >> n},${y >> n},${z >> n}` }
  return s
}

/** The field's key for one member of a wild well: never a placed well's (those are hex ids). */
export const wildKey = (w: Pick<WildWell, 'id'>, member: number): string => `wild:${w.id}:${member}`

/**
 * The nearest real small wild well to the gibson (x, y, z) at Unix time `tMs`, its core's distance by member 0, or null
 * when none is within `rings` small regions each way. Rings are searched outward and the search ends once no nearer
 * one can be left (`?wildnear=1`, lib/wildWells/switch.ts wildNearOn).
 */
export function nearestSmall(x: bigint, y: bigint, z: bigint, plane: Plane, tMs: number, rings = 8, k: KReader = kAt): WildWell | null {
  const s = BigInt(TIERS[0].n)
  const size = Number(1n << s)
  const rx = x >> s, ry = y >> s, rz = z >> s
  const p = new Float64Array(6), v = new Float64Array(6)
  let best: WildWell | null = null
  let bestD = Infinity
  for (let r = 0; r <= rings; r++) {
    if ((r - 1) * size > bestD) break
    const R = BigInt(r)
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let l = -R; l <= R; l++) {
      // The shell of ring r only: the inner rings were searched already.
      if (i !== -R && i !== R && j !== -R && j !== R && l !== -R && l !== R) continue
      const ax = rx + i, ay = ry + j, az = rz + l
      if (ax < 0n || ay < 0n || az < 0n) continue
      const w = wellOf(0, ax << s, ay << s, az << s, plane, k)
      if (!w) continue
      stateAt(w, tMs, p, v)
      const d = Math.hypot(Number(w.bx - x) + p[0], Number(w.by - y) + p[1], Number(w.bz - z) + p[2])
      if (d < bestD) { best = w; bestD = d }
    }
  }
  return best
}

/**
 * `w` whole, every element the same (size, reach, orbit, speed, pair, look), moved so its core (member 0) is at the
 * gibson (x, y, z) at Unix time `tMs`: only its region base changes, and its id, so it is never taken for `w` itself.
 */
export function recentred(w: WildWell, x: bigint, y: bigint, z: bigint, tMs: number): WildWell {
  const p = new Float64Array(6), v = new Float64Array(6)
  stateAt(w, tMs, p, v)
  // In whole gibsons from the target, so coordinates far past a float's whole numbers stay exact.
  const base = (c: bigint, o: number): bigint => { const b = c - BigInt(Math.round(o)); return b < 0n ? 0n : b }
  const bx = base(x, p[0]), by = base(y, p[1]), bz = base(z, p[2])
  return { ...w, bx, by, bz, id: `near:${w.id}@${bx},${by},${bz}` }
}
