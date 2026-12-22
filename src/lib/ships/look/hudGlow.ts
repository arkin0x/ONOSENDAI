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

import { FloatType, HalfFloatType, OneFactor, ZeroFactor } from 'three'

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
 * The same line blind to tagged texels (alpha nothing: shard faces), taking only `share` of a display's light
 * (alpha from -1 up to nothing), and the share its own alpha names of a light marked with bloomPart (alpha from -3 to
 * -2). Any other texel is read exactly as before.
 */
export const luminanceTagAware = (share: number = HUD_GLOW): string =>
  `float part=texel.a<-1.5?clamp(-texel.a-2.0,0.0,1.0):1.0;if(texel.a<-1.5)texel.a=part;float hud=step(texel.a,-0.0005);texel.a=abs(texel.a);float l=luminance(texel.rgb)*step(0.0005,texel.a);texel.rgb*=mix(1.0,${share.toFixed(4)},hud);texel.rgb*=part;`

/**
 * A light that takes only part of its bloom (a ship's lights that beat or ease, sailfin/lights.ts): `gl_FragColor.a =
 * bloomPart(share)`. A display's mark is an alpha from -1 up to nothing; this one is from -3 (all of the bloom) up to
 * -2 (none of it), which nothing else writes, and luminanceTagAware takes that share of the texel's light. No share
 * is the alpha every unlit thing has, nothing. Only where the frame holds an alpha below nothing (holdsBloomPart).
 */
export const BLOOM_PART = /* glsl */ `
float bloomPart(float share) { return share > 0.0005 ? -2.0 - clamp(share, 0.0, 1.0) : 0.0; }`

/**
 * Whether what this renderer is drawing into now can hold bloomPart's mark: a float colour buffer, as the world's own
 * frame is where the browser allows (scene/composerBudget.ts). Any other picture (a portal's, a mirror's, the canvas
 * itself) keeps an alpha between nothing and one, and is asked for none.
 */
export function holdsBloomPart(renderer: { getRenderTarget(): { texture: { type: number } } | null }): boolean {
  try { const t = renderer.getRenderTarget()?.texture.type; return t === HalfFloatType || t === FloatType } catch { return false }
}
