/**
 * walkSidestep.ts: which action a WALK step signs (arkinox, RULED
 * 2026-12-06: "since the app already scans h12 passively, maybe hops above
 * h12 should default to sidestep in first person mode").
 *
 * His block 101 build sits on a 2^17 grid line. One WALK step across it was
 * an h17 hop, 12 to 16 s in the proof worker on his phone (PR #1173), while a
 * sidestep across the same line is about 0.3 M SHA-256 hashes. So in WALK,
 * and only in WALK, a hop is capped at WALK_HOP_MAX:
 *
 * | The step | What WALK signs |
 * |---|---|
 * | every axis's LCA height at most WALK_HOP_MAX (and this machine's hop ceiling) | a hop, as before |
 * | taller, and every axis that moves moves 1 gibson (spec 6.3: a 1-gibson move is always a crossing of the wall between the two leaves) | one sidestep for the whole step, down the lanes like a hop (spec 6.9 for a diagonal) |
 * | taller, and longer than 1 gibson on some axis | a route, the old way (lib/movePlan.ts with the hop ceiling at WALK_HOP_MAX): hops up to the wall, the sidestep, hops on |
 *
 * HOP, hyperjump and every other move are unchanged: they keep full proofs.
 * So is a wall above this machine's own hop ceiling: it was never a WALK hop,
 * and under LOOT or TIME the walk still stops there for HOP to offer the paid
 * hop that leaves the key (walkCeilings).
 *
 * What a sidestep does not leave behind (spec 6.12): the key of the box the
 * hop would have crossed, and under the LOOT profile the destination cubes
 * above h12 that a hop computes after it lands. The passive scan
 * (hooks/useDiscovery.ts) computes the cubes of heights 0 to 12 around you
 * from where you stand, however you got there, so nothing up to h12 is lost.
 */

import { findLcaHeight, terrainK, TEMPORAL_MAX_COMPUTE_HEIGHT, type Plane } from 'cyberspace-core'
import { isSpecSidestepMove } from './movePlan'
import type { Ceilings } from './movePlan'
import type { Position } from './space'

/** The tallest hop WALK signs: the passive scan's ceiling (store/useShards.ts SCAN_MAX_HEIGHT, lib/scanCube.ts SCAN_MIN_HEIGHT). */
export const WALK_HOP_MAX = 12

/** WALK's hop ceiling: WALK_HOP_MAX, or this machine's own ceiling when that is lower. */
export function walkHopCeiling(machineCeiling: number): number {
  return Math.min(WALK_HOP_MAX, machineCeiling)
}

/** The step's tallest axis LCA height. */
export function stepHeight(from: Position, to: Position): number {
  return Math.max(findLcaHeight(from.x, to.x), findLcaHeight(from.y, to.y), findLcaHeight(from.z, to.z))
}

/**
 * What a WALK step from `from` to `to` signs: 'hop' within WALK's hop
 * ceiling, 'sidestep' when one sidestep is the whole step and this machine
 * computes it, else 'route' (several events, or none this machine can make:
 * the store's commit says which).
 */
export function walkStepKind(from: Position, to: Position, plane: Plane, hopCeiling: number, sidestepCeiling: number): 'hop' | 'sidestep' | 'route' {
  const h = stepHeight(from, to)
  // A sidestep proves the same temporal tree a hop does (spec 6.7), so a K past the worker's cap is a route either way.
  if (terrainK(to.x, to.y, to.z, plane) > TEMPORAL_MAX_COMPUTE_HEIGHT) return 'route'
  if (h <= hopCeiling) return 'hop'
  if (h <= sidestepCeiling && isSpecSidestepMove(from, to)) return 'sidestep'
  return 'route'
}

/** Whether a WALK segment from `from` to `to` stays one hop WALK signs: false once it would cross a line above WALK_HOP_MAX. */
export function withinWalkHop(from: Position, to: Position): boolean {
  return stepHeight(from, to) <= WALK_HOP_MAX
}

/**
 * The route ceilings a WALK step plans with: the hop ceiling at WALK's
 * (walkHopCeiling), and the profile's offload height kept, but never below
 * one above this machine's own hop ceiling. The walls the ruling turned into
 * sidesteps (h13 up to the machine's ceiling) are never handed to HOSAKA;
 * the walls above it stop the walk as they always did.
 */
export function walkCeilings(c: Ceilings, walkHop: number): Ceilings {
  return { ...c, hop: walkHop, offloadFrom: Math.max(c.offloadFrom ?? Infinity, c.hop + 1) }
}
