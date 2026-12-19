/**
 * sight.ts - DECK-0011 §8.1: within sight.
 *
 * A coordinate (x, y, z) in plane p is within sight of a class-n sprite at
 * centre P when p is the sprite's plane and, on every axis,
 * | (coord - base) x 2^16 + 2^15 - P | <= 2^(n + 16): the centre of the
 * gibson the coordinate names lies within 2^n gibsons of the sprite's centre
 * (Chebyshev). The difference from the base is a BigInt, since a coordinate
 * may lie anywhere on an 85-bit axis; it becomes a number only once it is
 * known to be small.
 */

import type { Plane } from 'cyberspace-core'
import type { Position } from '../space'
import type { KReader, Sprite } from './resident'
import { MtpBook, positionAt, type BlockHash, type HeaderTime, type Units } from './motion'
import { residentsIn, sightBoxes } from './near'

/** The test of §8.1, with the deltas in sprite units on each axis (null for another plane, or a coordinate too far for a number). */
export interface SightCheck { inSight: boolean; delta: [number, number, number] | null }

export function sightCheck(s: Pick<Sprite, 'n' | 'bx' | 'by' | 'bz' | 'plane'>, P: ArrayLike<number>, at: Position, plane: Plane): SightCheck {
  if (plane !== s.plane) return { inSight: false, delta: null }
  const reach = 2 ** (s.n + 16)
  const base = [s.bx, s.by, s.bz]
  const c = [at.x, at.y, at.z]
  // A coordinate further than 2^(n + 2) gibsons from the base on an axis is out of sight on it: the
  // centre is inside the region, and sight reaches one region's width beyond it.
  const far = 1n << BigInt(s.n + 2)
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
export const withinSight = (s: Pick<Sprite, 'n' | 'bx' | 'by' | 'bz' | 'plane'>, P: ArrayLike<number>, at: Position, plane: Plane): boolean => sightCheck(s, P, at, plane).inSight

/** A sprite within sight of an action, with its centre at the action's time. */
export interface SightedSprite { sprite: Sprite; P: Units; delta: [number, number, number] }

/**
 * Every sprite within sight of `at` in `plane` at wall time `tMs` (§8.2 asks
 * this of an action, at `t = 1000 x created_at`): the residents of the 351
 * regions of §7, each at its centre then (§5.6). Null when a header or block
 * hash the time needs is missing: no answer rather than a wrong one.
 */
export function spritesInSight(at: Position, plane: Plane, tMs: number, clock: number, time: HeaderTime, hash: BlockHash, k?: KReader): SightedSprite[] | null {
  const out: SightedSprite[] = []
  const mtp = new MtpBook(time)
  for (const s of residentsIn(sightBoxes(at), plane, k)) {
    const p = positionAt(s, tMs, clock, time, hash, k, mtp)
    if (!p) return null
    const c = sightCheck(s, p.P, at, plane)
    if (c.inSight && c.delta) out.push({ sprite: s, P: p.P, delta: c.delta })
  }
  return out
}
