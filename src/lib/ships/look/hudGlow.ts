/**
 * hudGlow.ts - how much a ship's display glows: one number for every ship.
 *
 * Owner, 2026-12-22: "i decided i dont like the bloom on the hud in the ships. its too strong and against a black BG
 * it makes it seem overpowering. reduce it to 10% of what it is now". Only the glow round a display: its lines and
 * digits are drawn as before, and nothing else that blooms is touched.
 *
 * A display's glow has two sources, and both take this one number:
 *   - the world's bloom (scene/worldBloom.tsx), which spreads every bright texel. A display marks its light in a second
 *     pass (HUD_TAG, HUD_TAG_BLEND): no colour written, alpha set below nothing where there is light. Nothing else in
 *     the frame writes an alpha below nothing, so the bloom's first step knows a display's texel by it and takes
 *     HUD_GLOW of its light (luminanceTagAware). Where the frame cannot hold an alpha below nothing (no float colour
 *     buffer), the mark reads as nothing and the display does not bloom at all.
 *   - a halo a display paints for itself (the Skiff's canvas lines): drawn at hudGlow.share of what it was.
 */

import { OneFactor, ZeroFactor } from 'three'

/** A display's glow, as a share of what the first ships flew with (the bloom on all of a display's light). */
export const HUD_GLOW = 0.1

/** What a display's own painted halo is drawn at. HUD_GLOW; only the look pages set another, for a picture from before. */
export const hudGlow = { share: HUD_GLOW }

/**
 * For a display's second pass, after SOUND (skiff/sound.ts): `gl_FragColor = vec4(0.0, 0.0, 0.0, hudTag(light));`.
 * Where there is light the alpha is set to less than nothing; where there is none the texel is left as it was.
 */
export const HUD_TAG = /* glsl */ `
float lit(vec3 c) { return smoothstep(0.06, 0.3, max(c.r, max(c.g, c.b))); }
float hudTag(vec3 light) { float l = sound(lit(light)); if (l < 0.0005) discard; return -l; }`

/** The second pass's blending: the colour untouched, the alpha set. */
export const HUD_TAG_BLEND = { blendSrc: ZeroFactor, blendDst: OneFactor, blendSrcAlpha: OneFactor, blendDstAlpha: ZeroFactor } as const

/** The luminance line the bloom ships with. */
export const LUMINANCE_LINE = 'float l=luminance(texel.rgb);'
/**
 * The same line blind to tagged texels (alpha nothing: shard faces), and taking only `share` of a display's light
 * (alpha below nothing). Any other texel is read exactly as before.
 */
export const luminanceTagAware = (share: number = HUD_GLOW): string =>
  `float hud=step(texel.a,-0.0005);texel.a=abs(texel.a);float l=luminance(texel.rgb)*step(0.0005,texel.a);texel.rgb*=mix(1.0,${share.toFixed(4)},hud);`
