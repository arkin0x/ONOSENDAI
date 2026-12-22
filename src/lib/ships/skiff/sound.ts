/**
 * sound.ts - what every one of the Skiff's shaders leaves with: numbers, and no more light than the world's bloom can
 * take. A phone's chip gives no answer (not a number) to things a desktop's lets pass: a power of a number a hair under
 * zero, a length of nothing divided by, a smoothstep with its edges the wrong way round. One such pixel, shrunk and
 * blurred by the bloom, is a black square a hundred pixels wide (owner, 2026-12-22: "i cant see the skiff! black
 * squares"; the same as the sprites' tails, PR #1365). So no shader here takes a bare power, a bare normalize or a bare
 * division, and each one's last line is `sound()`.
 */

/** The most light a pixel of the ship may write, per channel. */
export const LIGHT_MOST = 64

export const SOUND = /* glsl */ `
// Not a number, or without end: read from the bits (every exponent bit set), which no compiler may reason away as it
// may a comparison or isnan (scene/sprites/spriteLights.ts has the same test).
bool unsound(float v) { return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
// A colour as it may leave: black where any of it is not a number, and held between nothing and LIGHT_MOST.
vec3 sound(vec3 c) {
#ifdef BREAK
  // The checks' own fault, put in by hand: the headless renderer makes none by itself.
  c.r = uintBitsToFloat(0x7fc00000u); c.g = uintBitsToFloat(0x7f800000u);
#endif
#ifndef UNGUARDED
  if (unsound(c.r) || unsound(c.g) || unsound(c.b)) return vec3(0.0);
  c = clamp(c, vec3(0.0), vec3(${LIGHT_MOST.toFixed(1)}));
#endif
  return c;
}
float sound(float a) {
#ifndef UNGUARDED
  if (unsound(a)) return 0.0;
  a = clamp(a, 0.0, 1.0);
#endif
  return a;
}
// A direction of length one, and straight up where there is none to give.
vec3 unit(vec3 v) { float l = dot(v, v); return l > 1e-12 ? v * inversesqrt(l) : vec3(0.0, 1.0, 0.0); }
// A power of a number held above nothing: a power of a number under zero has no answer.
float pw(float b, float e) { return pow(max(b, 1e-5), e); }
// The fifth power, by multiplying.
float pow5(float b) { float x = clamp(b, 0.0, 1.0), x2 = x * x; return x2 * x2 * x; }
// smoothstep running down from 1 at 'low' to 0 at 'high' (its edges the wrong way round have no defined answer).
float down(float low, float high, float x) { return 1.0 - smoothstep(low, high, x); }
`

/** Defines for the checks: BREAK puts a fault into every pixel, UNGUARDED takes the guard away (to show the checks can see one). */
export interface SoundProbe { broken?: boolean; unguarded?: boolean }
export function probeDefines(p: SoundProbe | undefined, into: Record<string, string>): Record<string, string> {
  if (p?.broken) into.BREAK = ''
  if (p?.unguarded) into.UNGUARDED = ''
  return into
}
