/**
 * ringLook.ts - how Salvage's rings are lit, wherever a tool wears them: the one look for the Compiler's rings in the
 * hand (terrain/HeldCompiler.tsx) and the Brawler's launchers' (lib/ships/brawler/rings.ts), so the two are the same
 * (owner, 2026-12-28: "they should be identical", "glow like they do in the item").
 *
 * In the hand the rings are three's Lambert with the rings' own colours on their corners, flat faces, both sides, no tone
 * curve, under the shard lights (scene/shardLight.tsx): no emissive and no bloom. Their glow is their colours taken as
 * light just as they are written, each face lit by the ambient, key and fill shares, and drawn bright. SALVAGE_RING_LAMBERT
 * is that material's settings. SALVAGE_RING_GLSL is the very same sum for a shader of its own (the Brawler's, drawn in
 * the eye's space where three's lights do not reach): the colour as written, never squared, times the face's light share,
 * held between nothing and full as the hand's 8-bit canvas holds it.
 */

import { DoubleSide } from 'three'
import { SHARD_FACES_TONE_MAPPED, SHARD_FACE_GLSL } from '../../scene/shardLight'
import { litFaceProps } from '../../scene/shardFaces'

/** The props of the rings' meshLambertMaterial (the Compiler's in the hand). */
export const SALVAGE_RING_LAMBERT: Readonly<Record<string, unknown>> = {
  vertexColors: true, flatShading: true, side: DoubleSide, forceSinglePass: true, toneMapped: SHARD_FACES_TONE_MAPPED, ...litFaceProps(1, false),
}

/**
 * `vec3 salvageRingLit(vec3 colour, vec3 n)`: a ring face's colour as the Lambert above draws it, for a face of unit
 * normal `n` (toward the eye, in the eye's space, where the shard lights stand as they do round the held tools).
 */
export const SALVAGE_RING_GLSL = /* glsl */ `${SHARD_FACE_GLSL}
vec3 salvageRingLit(vec3 colour, vec3 n) {
  return clamp(clamp(colour, vec3(0.0), vec3(1.0)) * shardFace(n), vec3(0.0), vec3(1.0));
}
`

/** The same in plain numbers, for the tests: a colour channel and the face's light share (scene/shardLight.ts faceShare). */
export const salvageRingLit = (colour: number, share: number): number => Math.min(1, Math.max(0, Math.min(1, Math.max(0, colour)) * share))
