/**
 * tvCutGlsl.ts - Cyberspace TV's ant-farm cutaway (scene/tvTerrainCamera.ts tvCutaway) as a fragment shader reads it,
 * shared by what TV draws of its blocks besides the rock (terrainMaterial.ts has its own copy, term for term): the
 * crafted pieces (craftMaterial.ts) and Mossweave's vines (mossVines.ts).
 */

import { DITHER_GLSL } from '../game/occlusion'

/**
 * Cyberspace TV's ant-farm cutaway on a fragment (scene/tvTerrainCamera.ts tvCutaway, the game's cut-out term for
 * term, as the rock has it in terrainMaterial.ts): the uniforms it reads, and the test that discards a fragment cut
 * away, from the fragment's point in the render frame, `vCutWorld`. Under TV_CUTAWAY only. The crafted pieces and
 * Mossweave's vines (mossVines.ts) wear it, so nothing of a block cut away stays hanging in the cut.
 */
export const TV_CUT_UNIFORMS_GLSL = `uniform vec3 uCutEye; uniform vec3 uCutTarget; uniform float uCutRadius; uniform float uCutSoft; uniform float uCutKeep; uniform vec3 uCutParams;
${DITHER_GLSL}`
export const TV_CUT_DISCARD_GLSL = `  if (uCutParams.z > 0.0) {
    vec3 cutAb = uCutTarget - uCutEye;
    float cutLen = max(length(cutAb), 1e-6);
    vec3 cutP = vCutWorld - uCutEye;
    float cutS = dot(cutP, cutAb) / cutLen;
    float cutC = clamp(cutS, 0.0, cutLen) / cutLen;
    float cutD = length(cutP - cutAb * cutC);
    float cutR = max(uCutRadius * cutC, 1e-3);
    float cut = uCutParams.z * (1.0 - uCutKeep) * (1.0 - smoothstep(cutR * uCutSoft, cutR, cutD)) * (1.0 - smoothstep(uCutParams.x - 0.2, uCutParams.x, cutS)) * step(uCutParams.y, vCutWorld.y);
    if (cut > 0.0 && gfBayer4(gl_FragCoord.xy) + 0.03125 < cut) discard;
  }`
