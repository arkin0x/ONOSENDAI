/**
 * tvCutGlsl.ts - Cyberspace TV's ant-farm cutaway (scene/tvTerrainCamera.ts tvCutaway) as a fragment shader reads it,
 * shared by what TV draws of its blocks besides the rock (terrainMaterial.ts has its own copy, term for term): the
 * crafted pieces (craftMaterial.ts) and Mossweave's vines (mossVines.ts).
 */

import { DITHER_GLSL } from '../game/occlusion'
import { CUT_RADIUS, CUT_SOFT } from '../lib/tv/terrainCamera'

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

/**
 * Mossweave's vines on TV never stand in the way of what TV follows (coordinator, 2026-12-28, look review of #1658:
 * the chase camera hugging a Mossweave wall had loops filling half the screen over the walker and its name). Two
 * rules, TV only (the live field's vines are as approved):
 * - near the camera they fade out: gone within VINE_NEAR[0] blocks of it, whole from VINE_NEAR[1];
 * - while TV's chase runs (`uCutLine`, scene/tvTerrainCamera.ts), the vines in the cone from the camera to the walker
 *   are cut away as the blocks' cutaway cuts blocks, whether or not blocks hide the walker: never thinner than
 *   VINE_LINE_MIN, CUT_RADIUS wide at the walker, and stopping VINE_LINE_PAST blocks past it.
 * vineNearFade and vineLineCut are the same sums on the page, for tests.
 */
export const VINE_NEAR: readonly [number, number] = [1.5, 2.5]
export const VINE_LINE_MIN = 1
export const VINE_LINE_PAST = 0.4

/** Under TV_CUTAWAY, in the vine's vertex shader once `p0` (view space) and `scale` are known: the fade near the camera. */
export const TV_VINE_NEAR_GLSL = `  vAlpha *= smoothstep(${VINE_NEAR[0].toFixed(2)}, ${VINE_NEAR[1].toFixed(2)}, length(p0.xyz) / max(scale, 1e-9));`

/** Under TV_CUTAWAY, in the vine's fragment shader (after TV_CUT_UNIFORMS_GLSL): the cut along the line to the walker. */
export const TV_VINE_LINE_GLSL = `  if (uCutLine > 0.5) {
    vec3 lineAb = uCutTarget - uCutEye;
    float lineLen = max(length(lineAb), 1e-6);
    vec3 lineP = vCutWorld - uCutEye;
    float lineS = dot(lineP, lineAb) / lineLen;
    float lineC = clamp(lineS, 0.0, lineLen) / lineLen;
    float lineR = max(uCutRadius * lineC, ${VINE_LINE_MIN.toFixed(2)});
    float lineCut = (1.0 - smoothstep(lineR * uCutSoft, lineR, length(lineP - lineAb * lineC))) * (1.0 - smoothstep(lineLen, lineLen + ${VINE_LINE_PAST.toFixed(2)}, lineS)) * step(0.0, lineS);
    if (lineCut > 0.0 && gfBayer4(gl_FragCoord.xy) + 0.03125 < lineCut) discard;
  }`

const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** How much of a vine is drawn `d` blocks from TV's camera (TV_VINE_NEAR_GLSL): 0 to 1. */
export function vineNearFade(d: number): number {
  return smooth(VINE_NEAR[0], VINE_NEAR[1], d)
}

/** How much of a vine at `p` is cut away by the line from TV's camera `eye` to the walker `target` (TV_VINE_LINE_GLSL): 0 to 1. */
export function vineLineCut(eye: readonly number[], target: readonly number[], p: readonly number[], radius = CUT_RADIUS, soft = CUT_SOFT): number {
  const ab = [target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]
  const len = Math.max(Math.hypot(ab[0], ab[1], ab[2]), 1e-6)
  const q = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]]
  const s = (q[0] * ab[0] + q[1] * ab[1] + q[2] * ab[2]) / len
  const c = Math.min(Math.max(s, 0), len) / len
  const r = Math.max(radius * c, VINE_LINE_MIN)
  const d = Math.hypot(q[0] - ab[0] * c, q[1] - ab[1] * c, q[2] - ab[2] * c)
  return (1 - smooth(r * soft, r, d)) * (1 - smooth(len, len + VINE_LINE_PAST, s)) * (s >= 0 ? 1 : 0)
}
