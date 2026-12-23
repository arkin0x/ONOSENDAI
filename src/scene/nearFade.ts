/**
 * nearFade.ts: what fades out as the camera comes right up to it.
 *
 * After the tutorial's first hop the camera eases in over the avatar's
 * shoulder, a few cells from where it spawned, and the spawn marker's shells
 * (scene/SpawnMarker.tsx, open tubes six gibsons wide, glowing under bloom)
 * passed beside the lens as wide magenta, purple, red and white bars across
 * the frame (owner, 2026-11-13). Found by hiding the scene a kind at a time in
 * a headless re-shot: with every line hidden the bars stayed; with every mesh
 * hidden they went; the rays through them hit the marker. So anything drawn
 * here gets an alpha that ramps from 0 at `from` to its own at `to`, by the
 * distance of each fragment from the eye (render cells), and the eye passes
 * through it instead of into a wall of light. Further off nothing changes.
 *
 * | Wears it | From, to | Why there |
 * |---|---|---|
 * | the spawn marker | one and three of its ring radii (3 and 9 cells at 2^0, scaled with it) | the bars, at 2.4 to 5 cells in the re-shot |
 * | the spawn marker with the eye on the avatar (WALK, GO) | 1.6 and 2.5 of its ring radii | all of it is within 1.4 radii of its centre, so an eye inside it sees none of it |
 * | the world's shard lines (the tutorial's lime box among them) and the rooms' outlines | half a cell and 2 (the closest orbit) | the edges a close camera crosses |
 *
 * The lines' is off in WALK, where the eye is on the avatar and a few cells is
 * how far anything is: one shared gate (`lineFade.on`). The spawn marker's
 * stays on there and reaches a little further: somebody who opens GO at their
 * own spawn stands inside the marker, and its lower bar filled the view, white
 * under the glow (owner, 2026-12-22). What is close to the eye fades as they
 * come near, all of it is gone at the centre, and it comes back as they walk away.
 *
 * Cost: a varying and a few lines of fragment math on materials that already
 * compile their own program. No pass, draw call or per-vertex work on the CPU.
 * The ranges are uniforms, one shared object per kind, so a zoom changes a
 * number, never a program; the WALK gate is one shared uniform that
 * scene/Scene.tsx HeadlampRig writes once a frame.
 *
 * The alpha is scaled after three's `opaque_fragment`, which sets alpha to 1
 * for a material compiled opaque. Three does not recompile when `transparent`
 * flips (the spawn marker flips it as the camera comes near), so the scale
 * must stay after that include, or a marker first compiled opaque would
 * never fade.
 */

import { Vector2, type WebGLProgramParametersWithUniforms } from 'three'
import { ORBIT_MIN_DISTANCE } from './camera'

/**
 * The lines' ramp, in render cells: invisible within LINE_FADE_FROM, whole
 * from LINE_FADE_TO. Whole by the closest orbit (and a stopped VIEW's
 * centre, the same 2 cells ahead), so what the camera looks at is never
 * faded, only what passes between it and the lens (review of #704).
 */
export const LINE_FADE_FROM = 0.5
export const LINE_FADE_TO = ORBIT_MIN_DISTANCE

/** The spawn marker's ramp, in its own ring radii (a model unit). */
export const MARKER_FADE_FROM_RADII = 1
export const MARKER_FADE_TO_RADII = 3
/** How far the marker's shells reach from its centre, in ring radii: the corners of its front and back rings (spawn.glb, 1.39). */
export const MARKER_REACH_RADII = 1.4
/**
 * Its ramp with the eye on the avatar. It starts past the marker's own reach with room for a head's height (the eye
 * stands 0.4 of a cell off the centre of the cell at 2^0), so from inside none of it is seen; it ends sooner than the
 * orbiting camera's, so a few steps out the far side of it is back.
 */
export const MARKER_FADE_FROM_RADII_EYE = 1.6
export const MARKER_FADE_TO_RADII_EYE = 2.5
/** How long the ramp takes to move between the two, in seconds, so a change of mode never pops. */
export const MARKER_FADE_EASE_S = 0.4

/** The marker's ramp, in ring radii, `eye` of the way (0 to 1) from the orbiting camera's to the one for an eye on the avatar. */
export function markerFade(eye: number): [from: number, to: number] {
  const t = Math.min(1, Math.max(0, eye))
  return [MARKER_FADE_FROM_RADII + (MARKER_FADE_FROM_RADII_EYE - MARKER_FADE_FROM_RADII) * t, MARKER_FADE_TO_RADII + (MARKER_FADE_TO_RADII_EYE - MARKER_FADE_TO_RADII) * t]
}

/** `now` (0 to 1) a step of `dt` seconds on its way to `want` (0 or 1): at an even pace, never past it. */
export function easeMarkerEye(now: number, want: number, dt: number): number {
  const step = Math.max(0, dt) / MARKER_FADE_EASE_S
  return Math.abs(want - now) <= step ? want : now + Math.sign(want - now) * step
}

/** One range a material reads: `value.x` from, `value.y` to, render cells. */
export type NearFadeRange = { value: Vector2 }

/** The lines' range, and the WALK gate every near fade reads (`on` is 0 in WALK). */
export const lineFade = {
  range: { value: new Vector2(LINE_FADE_FROM, LINE_FADE_TO) } as NearFadeRange,
  on: { value: 1 },
}

/** Always on: the gate of a fade that never stands down. */
const ALWAYS = { value: 1 }

/** The share of its alpha a fragment `d` cells from the eye keeps. Mirrors the shader (GLSL smoothstep). */
export function nearFadeShare(d: number, from: number, to: number): number {
  if (!(to > from)) return d >= to ? 1 : 0
  const t = Math.min(1, Math.max(0, (d - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

const MARK = '// near fade'
const VARYING = 'varying vec3 vNearFade;'
let warned = false

/**
 * Patches a three shader (basic or standard: both have these includes once)
 * so its alpha keeps nearFadeShare of itself, by `range`, while `on` is 1, and
 * a fragment faded to nothing is dropped, depth and all. Applied once; if
 * three's includes are not the expected ones, the shader is left as it was.
 */
export function patchNearFade(shader: Pick<WebGLProgramParametersWithUniforms, 'vertexShader' | 'fragmentShader' | 'uniforms'>, range: NearFadeRange, on: { value: number } = ALWAYS): boolean {
  if (shader.fragmentShader.includes(MARK)) return true
  const once = (src: string, anchor: string): boolean => src.split(anchor).length === 2
  if (!(once(shader.vertexShader, '#include <common>') && once(shader.vertexShader, '#include <project_vertex>') && once(shader.fragmentShader, '#include <common>') && once(shader.fragmentShader, '#include <opaque_fragment>'))) {
    if (!warned) console.warn('[nearFade] three\'s shader is not the one expected; nothing fades near the camera')
    warned = true
    return false
  }
  shader.uniforms.uNearFade = range
  shader.uniforms.uNearFadeOn = on
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VARYING}`)
    .replace('#include <project_vertex>', '#include <project_vertex>\n\tvNearFade = mvPosition.xyz;')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${MARK}\n${VARYING}\nuniform vec2 uNearFade;\nuniform float uNearFadeOn;`)
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>
\tif (uNearFadeOn > 0.5) {
\t\tgl_FragColor.a *= smoothstep(uNearFade.x, uNearFade.y, length(vNearFade));
\t\tif (gl_FragColor.a <= 0.0) discard;
\t}`)
  return true
}

/** The compile hook and program key for a line material outside the headlamp (the rooms' outlines), as props. */
export const NEAR_FADE_LINES = {
  onBeforeCompile: (shader: WebGLProgramParametersWithUniforms) => { patchNearFade(shader, lineFade.range, lineFade.on) },
  customProgramCacheKey: () => 'near-fade-lines-1',
} as const
