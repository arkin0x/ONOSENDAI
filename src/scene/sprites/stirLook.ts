/**
 * stirLook.ts - how a Stirring's lights look (lib/sprites/stirring.ts): each lit gibson one light, drawn as the dot
 * sprites' lights are (spriteLights.ts, the ember: a tight core in a soft halo) but small (owner, 2026-12-25: "the
 * size of the glowing dot should be only 2-4 times larger than a terrain dot. should get smaller with distance
 * (natural perspective)").
 *
 * A terrain dot is a fixed TERRAIN_DOT_PX across wherever it is (ShaderPointField.tsx uFarPx). A Stirring's light is a
 * size in the world, STIR_RADIUS gibsons of halo, so it is smaller the further off it is, as anything is. Its bright
 * dot, the part that reads as the light (STIR_DOT_SHARE of the halo's diameter, the core and the inner halo), is
 * STIR_NEAR_TIMES to STIR_FAR_TIMES a terrain dot across from the HOP camera's usual distance out to twice that.
 */

/** An ordinary terrain dot's diameter, CSS pixels (ShaderPointField.tsx uFarPx). */
export const TERRAIN_DOT_PX = 1.3
/** A light's halo radius, gibsons. */
export const STIR_RADIUS = 0.42
/** The share of a light's halo diameter that reads as its dot: the core and the brightest of the halo. */
export const STIR_DOT_SHARE = 0.18
/** Its halo as a share of a lone ember light's (spriteLights.ts haloShare): faint, so a cluster is dots, not a fog. */
export const STIR_HALO = 0.4
/** How bright a light is, on its colour (brightest channel 1): enough to read, never a bloom's blowout. */
export const STIR_LIGHT = 0.55
/** How many terrain dots across its dot is near (the camera's usual distance) and far (twice that). */
export const STIR_NEAR_TIMES = 4
export const STIR_FAR_TIMES = 2

/** A light's halo radius in render cells, at a zoom of `cell` gibsons a cell. */
export const stirRadiusCells = (cell: number): number => STIR_RADIUS / cell

/**
 * How many CSS pixels a light's dot is across, `depth` render cells from the camera at a zoom of `cell` gibsons a
 * cell, for a camera covering `pxPerUnit` CSS pixels a cell at a depth of one.
 */
export const stirDotPx = (depth: number, cell: number, pxPerUnit: number): number => (2 * stirRadiusCells(cell) * STIR_DOT_SHARE * pxPerUnit) / Math.max(depth, 1e-6)
