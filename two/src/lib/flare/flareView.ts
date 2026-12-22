/**
 * flareView.ts - where a flare is drawn as a plume and where only as a line
 * on its marker (owner's rulings of 2026-12-11: "in-sector: the plume; out of
 * sector: a thin line with subtle sparks at or near the target marker").
 *
 * A plume is drawn in the scene for a flare in your plane and in your sector,
 * or nearer than PLUME_NEAR gibsons across a sector's edge. The marker's line
 * is drawn where the plume would be too small to see or is not drawn: out of
 * that reach, or another plane.
 *
 * Pure.
 */

import { sectorTag, xyzToSectorId } from 'cyberspace-core'
import type { Position } from '../space'

/** Nearer than this (gibsons, on every axis) a flare's plume is drawn across a sector's edge, and its marker needs no line. */
export const PLUME_NEAR = 4096n

const abs = (n: bigint): bigint => (n < 0n ? -n : n)

/** Whether two coordinates are within `reach` gibsons of each other on every axis. */
export function within(a: Position, b: Position, reach: bigint = PLUME_NEAR): boolean {
  return abs(a.x - b.x) < reach && abs(a.y - b.y) < reach && abs(a.z - b.z) < reach
}

/** Whether two coordinates are in the same sector. */
export function sameSector(a: Position, b: Position): boolean {
  return sectorTag(xyzToSectorId(a.x, a.y, a.z)) === sectorTag(xyzToSectorId(b.x, b.y, b.z))
}

/** Whether a flare at `at` in `plane` is drawn as a plume, seen from `from` in `fromPlane`. */
export function plumeShown(at: Position, plane: number, from: Position, fromPlane: number): boolean {
  return plane === fromPlane && (within(at, from) || sameSector(at, from))
}

/** Whether its marker draws the thin line: the plume is not drawn, or is too far to read. */
export function lineShown(at: Position, plane: number, from: Position, fromPlane: number): boolean {
  return !(plane === fromPlane && within(at, from))
}

/** Sum of the absolute differences, as a number: for choosing the nearest (gibsons; big ones lose digits, which is fine). */
export function roughDistance(a: Position, b: Position): number {
  const d = (x: bigint, y: bigint): number => Math.abs(Number(x - y))
  return d(a.x, b.x) + d(a.y, b.y) + d(a.z, b.z)
}

/** At most `n` of `items`, the nearest to `from` first. */
export function nearestFirst<T extends { at: Position }>(items: readonly T[], from: Position, n: number): T[] {
  return items.map((x) => ({ x, d: roughDistance(x.at, from) })).sort((a, b) => a.d - b.d).slice(0, n).map((e) => e.x)
}

/**
 * Where the burn's hum is heard from: your own head, or while you spectate,
 * where you are watching from, the avatar you spectate (owner, 2026-12-11:
 * "make it audible while spectating"). Read afresh each time the level is
 * set, so a spectation begun or ended mid-burn is heard at once.
 */
export function hearingFrom(s: { spectate: unknown; anchor: Position; anchorPlane: number; plane: number }, head: Position): { at: Position; plane: number } {
  return s.spectate ? { at: s.anchor, plane: s.anchorPlane } : { at: head, plane: s.plane }
}

/** Gibsons from `from` to the foot of the nearest flare burning (not still on its fuse) among `flares` on `plane`, or Infinity: what the burn's hum is loud by (lib/flare/flareSound.ts humLevel). */
export function nearestBurning(flares: readonly { at: Position; plane: number; mining?: boolean }[], from: Position, plane: number): number {
  let best = Infinity
  for (const f of flares) {
    if (f.mining || f.plane !== plane) continue
    const d = Math.hypot(Number(f.at.x - from.x), Number(f.at.y - from.y), Number(f.at.z - from.z))
    if (d < best) best = d
  }
  return best
}
