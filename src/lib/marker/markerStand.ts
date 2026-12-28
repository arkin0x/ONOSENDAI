/**
 * markerStand.ts - how a placed Region Marker stands in its gibson (scene/RegionMarkers.tsx): the model's scale and
 * lift, as the Aurora's Sky Projector stands (lib/aurora/auroraStand.ts). A little taller than the Aurora, as a sign is:
 * the tablet reads at a glance from the walk's eye height.
 */

import { MARKER_BOX } from './markerModel'

/** How tall the Marker stands in its gibson, gibsons. */
export const MARKER_STANDS = 0.96
/** The model's scale in the gibson, and how far up its foot is lifted so it stands on the gibson's floor. */
export const MARKER_SCALE = MARKER_STANDS / (MARKER_BOX.max[1] - MARKER_BOX.min[1])
export const MARKER_LIFT = -MARKER_BOX.min[1] * MARKER_SCALE
