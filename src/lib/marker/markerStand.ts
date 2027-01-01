/**
 * markerStand.ts - how a placed Region Marker stands in its gibson (scene/RegionMarkers.tsx): the model's scale and
 * lift, as the Aurora's Sky Projector stands (lib/aurora/auroraStand.ts). A little taller than the Aurora, as a sign is:
 * the tablet reads at a glance from the walk's eye height.
 *
 * Every tier stands at the Grid's scale, so the seven keep their true relative size (the approved sheet, 2027-01-01):
 * the Chunk 0.42 wide and 0.55 tall, the Quarter 0.51 by 0.70, the Grid 0.58 by 0.96, the Strata 0.78 by 1.27, the
 * Lattice 0.94 by 1.71, the Nexus 1.43 by 2.38 and the Sector 1.87 by 3.35 gibsons. The Chunk to the Lattice stand on
 * their own gibson; the Nexus and the Sector stand over 3 by 3, placed on the middle one.
 */

import { MARKER_BOX, MARKER_MODEL_TIER, markerBoxOf, markerModelTier } from './markerModel'

/** How tall the Grid's Marker stands in its gibson, gibsons. */
export const MARKER_STANDS = 0.96
/** The model's scale in the gibson (every tier's), and how far up the Grid's foot is lifted so it stands on the gibson's floor. */
export const MARKER_SCALE = MARKER_STANDS / (MARKER_BOX.max[1] - MARKER_BOX.min[1])
export const MARKER_LIFT = -MARKER_BOX.min[1] * MARKER_SCALE

/** How a tier's Marker stands. */
export interface MarkerStand {
  /** The tier it is drawn as (the Grid's for one not known). */
  tier: number
  /** How tall and how wide it stands, gibsons. */
  stands: number
  wide: number
  /** Its model's scale in the gibson, and how far up its foot is lifted so it stands on the gibson's floor. */
  scale: number
  lift: number
  /** The gibsons of height it needs clear, from its own up. */
  clear: number
  /** The gibsons it stands over on a side, centred on its own: 1, or 3 (it overhangs its eight neighbours). */
  footprint: 1 | 3
}

/** The tiers that stand over 3 by 3 gibsons (the Nexus and the Sector). */
const WIDE_FROM = 24

const STANDS = new Map<number, MarkerStand>()

/** How a tier's Marker stands (the Grid's with no tier). */
export function markerStandOf(tier: number = MARKER_MODEL_TIER): MarkerStand {
  const t = markerModelTier(tier)
  let s = STANDS.get(t)
  if (!s) {
    const box = markerBoxOf(t)
    const stands = (box.max[1] - box.min[1]) * MARKER_SCALE
    const wide = Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2]) * MARKER_SCALE
    s = { tier: t, stands, wide, scale: MARKER_SCALE, lift: -box.min[1] * MARKER_SCALE, clear: Math.ceil(stands - 1e-9), footprint: t >= WIDE_FROM ? 3 : 1 }
    STANDS.set(t, s)
  }
  return s
}

/** The gibsons a tier's Marker stands over, as steps from its own along the floor's two axes: its own first. */
export function markerFootprint(tier: number = MARKER_MODEL_TIER): ReadonlyArray<readonly [number, number]> {
  if (markerStandOf(tier).footprint === 1) return [[0, 0]]
  const cells: Array<readonly [number, number]> = [[0, 0]]
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) cells.push([a, b])
  return cells
}

/** The turn about up, radians, that puts the carved face toward a point `dx`, `dz` from the gibson's middle (ShardMesh draws the face toward +Z). */
export function faceToward(dx: number, dz: number): number | null {
  return dx * dx + dz * dz < 1e-9 ? null : Math.atan2(dx, dz)
}

/** `from` eased toward `to` by share `k`, the short way round. */
export function easeAngle(from: number, to: number, k: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + d * k
}
