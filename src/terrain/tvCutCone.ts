/**
 * tvCutCone.ts - the size of Cyberspace TV's ant-farm cutaway cone, in blocks, with nothing imported: read by TV's
 * camera (lib/tv/terrainCamera.ts, which re-exports it) and by the shaders that wear the cut (tvCutGlsl.ts), so the
 * live game's Mossweave vines (mossVines.ts) carry the cut's GLSL without pulling TV's camera or director into the
 * live bundle (review of #1658).
 *
 * Its radius at the avatar, soft from CUT_SOFT of it outward.
 */
export const CUT_RADIUS = 1.6
export const CUT_SOFT = 0.45
