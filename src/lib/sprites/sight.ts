/**
 * sight.ts - DECK-0011 §8.1: within sight.
 *
 * A coordinate (x, y, z) in plane p is within sight of a sprite at centre P
 * when p is the sprite's plane and, on every axis,
 * | (coord - base) x 2^16 + 2^15 - P | <= R x 2^16: the centre of the
 * gibson the coordinate names lies within R gibsons of the sprite's centre
 * (Chebyshev), R being 2^n for a resident of class n and 192 for a traveller.
 * The difference from the base is a BigInt, since a coordinate
 * may lie anywhere on an 85-bit axis; it becomes a number only once it is
 * known to be small.
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../space'
import { BEAT, CURRENTS, HOME_BITS, PATCH_BITS, SWARM_SIGHT, T_SIGHT, TRAIL_LEG_BITS, TRAIL_SIGHT, WALL_SIGHT } from './constants'
import { allOffsets } from './currents'
import { ease } from './fixed'
import type { KReader, Sprite } from './resident'
import { findGlide, glideF, MtpBook, positionAt, spriteTimeMs, type BlockHash, type HeaderTime, type Units } from './motion'
import { residentsIn, sightBoxes, travellersNear } from './near'
import { hereAt, seasonAt } from './visitor'

/** The test of §8.1, with the deltas in sprite units on each axis (null for another plane, or a coordinate too far for a number). */
export interface SightCheck { inSight: boolean; delta: [number, number, number] | null }

/** How far off a sprite is within sight, gibsons on every axis (§8.1). */
export const sightRange = (s: Pick<Sprite, 'kind' | 'n'>): number => (s.kind === 'swarm' ? SWARM_SIGHT : s.kind === 'wall' ? WALL_SIGHT : s.kind === 'trail' ? TRAIL_SIGHT : s.kind === 'traveller' ? T_SIGHT : 2 ** s.n)

type Sighted = Pick<Sprite, 'kind' | 'n' | 'bx' | 'by' | 'bz' | 'plane'>

export function sightCheck(s: Sighted, P: ArrayLike<number>, at: Position, plane: Plane): SightCheck {
  if (plane !== s.plane) return { inSight: false, delta: null }
  const reach = sightRange(s) * 65536
  const base = [s.bx, s.by, s.bz]
  const c = [at.x, at.y, at.z]
  // A coordinate too far from the base on an axis is out of sight on it, and is never made a number: a resident's
  // centre is inside its region and sight reaches one region's width beyond it, so 2^(n + 2) is past that; a
  // traveller's is up to 2^(n - 1) gibsons from its home point, which is in its cell, and sight reaches 192 more.
  // A landfall swarm sits on its base gibson, and sight reaches SWARM_SIGHT from it.
  const far = s.kind === 'swarm' ? BigInt(SWARM_SIGHT + 1) : s.kind === 'wall' ? BigInt(2 ** PATCH_BITS + WALL_SIGHT + 1) : s.kind === 'trail' ? (1n << BigInt(TRAIL_LEG_BITS)) + BigInt(TRAIL_SIGHT + 1) : s.kind === 'traveller' ? (1n << BigInt(s.n - 1)) + (1n << BigInt(HOME_BITS)) + BigInt(T_SIGHT + 1) : 1n << BigInt(s.n + 2)
  const delta: [number, number, number] = [0, 0, 0]
  let inSight = true
  for (let a = 0; a < 3; a++) {
    const d = c[a] - base[a]
    if (d > far || d < -far) return { inSight: false, delta: null }
    delta[a] = Number(d) * 65536 + 32768 - P[a]
    if (Math.abs(delta[a]) > reach) inSight = false
  }
  return { inSight, delta }
}

/** Within sight (§8.1). */
export const withinSight = (s: Sighted, P: ArrayLike<number>, at: Position, plane: Plane): boolean => sightCheck(s, P, at, plane).inSight

/** A sprite within sight of an action, with its centre at the action's time. */
export interface SightedSprite { sprite: Sprite; P: Units; delta: [number, number, number] }

/** The 48 currents' offsets at wall time `tMs` for a reader at clock height `clock` (§5.7 to §5.9), or null when a header or hash is missing. */
export function offsetsAt(tMs: number, clock: number, hash: BlockHash, mtp: MtpBook, floor = 10): Float64Array | null {
  const sMs = spriteTimeMs(tMs)
  const g = findGlide(sMs, clock, mtp.beats, floor + BEAT - 1)
  if (g.state === 'missing' || g.state === 'before') return null
  const ha = hash(g.kLo - 1)
  if (ha === undefined) return null
  const out = allOffsets(g.kLo - 1, ha)
  if (g.state === 'hold') return out
  const hb = hash(g.k)
  if (hb === undefined) return null
  const B = allOffsets(g.k, hb)
  const e = ease(glideF(sMs, g.m0, g.m1))
  for (let i = 0; i < CURRENTS * 3; i++) out[i] += Math.floor(((B[i] - out[i]) * e) / 65536)
  return out
}

/**
 * Every sprite within sight of `at` in `plane` at wall time `tMs` (§8.2 asks
 * this of an action, at `t = 1000 x created_at`): the residents of §7.1's
 * regions and the travellers of §7.2's cells, each at its centre then (§5.6,
 * §5.9). Null when a header or block hash the time needs is missing: no answer
 * rather than a wrong one.
 */
export function spritesInSight(at: Position, plane: Plane, tMs: number, clock: number, time: HeaderTime, hash: BlockHash, k?: KReader, floor = 10): SightedSprite[] | null {
  const out: SightedSprite[] = []
  const mtp = new MtpBook(time)
  const offsets = offsetsAt(tMs, clock, hash, mtp, floor)
  if (!offsets) return null
  // The season the currents' glide heads into then: its visitors are the ones there are (visitor.ts, §3.9).
  const g = findGlide(spriteTimeMs(tMs), clock, mtp.beats, floor + BEAT - 1)
  const seasons = g.state === 'glide' || g.state === 'hold' ? [seasonAt(g.k)] : []
  const near: Sprite[] = [...residentsIn(sightBoxes(at), plane, k), ...travellersNear(at, plane, T_SIGHT, offsets, k, seasons)]
  for (const s of near) {
    const p = positionAt(s, tMs, clock, time, hash, k, mtp, floor)
    if (!p) return null
    if (!hereAt(s, p.k)) continue
    const c = sightCheck(s, p.P, at, plane)
    if (c.inSight && c.delta) out.push({ sprite: s, P: p.P, delta: c.delta })
  }
  return out
}
