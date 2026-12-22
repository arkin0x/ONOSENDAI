/**
 * silverEnv.ts - the polished silver a gravity well's core is made of (owner, 2026-12-18: "need to make the gravity well
 * have a look. I suggest a silver metallic look, akin to the bitcoin blocks").
 *
 * The same metal as the hyperjump blocks' gold (scene/goldEnv.ts), so the two read as one family: this world's own sky
 * baked once into a 256 x 128 equirectangular texture (skyAt, the gold's own), turned by the gold's GOLD_SKY_FRAME so
 * the black sun in the silver stands where the sky's does, the glints made per pixel by the gold's own GLINT_FUNCTIONS,
 * fresnel toward bright silver at grazing angles, and the black sun drawn crisp by the shader, a dark disc in its violet
 * ring. Only the colours are silver: a cool grey in little light, bright silver in full, never white (SILVER_HOT), so
 * nothing blooms. No lights, nothing per frame: one texture lookup and a little arithmetic per pixel.
 *
 * The core's own shader (scene/GravityWells.tsx) adds, for the one well near enough to show it, a low resolution live
 * reflection of what is in front of it, your avatar included (scene/wellMirror.ts).
 */
import { DataTexture, EquirectangularReflectionMapping, LinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three'
import {
  GLINT_FUNCTIONS, GOLD_ENV_H, GOLD_ENV_W, GOLD_SKY_FRAME, SUN_INNER, SUN_OUTER, SUN_RING, SUN_RING_MIX, SUN_ROUGH_DARK,
  SUN_ROUGH_HALO, SUN_ROUGH_HALO_STRENGTH, SUN_SOFT, skyAt, texelDirection,
} from './goldEnv'

/** Silver lit by white light (linear): a cool bright grey, a breath of blue. */
const SILVER: readonly [number, number, number] = [0.74, 0.77, 0.82]
/** Silver in little light (linear): a deep cool grey, never black. */
const SILVER_DEEP: readonly [number, number, number] = [0.2, 0.22, 0.26]
/** A light's hot core: pale silver, still clearly metal (linear). The shader clamps to it too. */
export const SILVER_HOT: readonly [number, number, number] = [0.9, 0.92, 0.95]

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** One texel's colour (linear 0..1), as goldSkyColour makes gold: deep grey in little light, silver in full, pale past it. */
export function silverSkyColour(light: number): [number, number, number] {
  const base = Math.min(light, 1)
  const t = smooth(0.15, 0.85, light)
  const hot = smooth(1.0, 1.5, light)
  return [0, 1, 2].map((i) => {
    const tint = SILVER_DEEP[i] * (1 - t) + SILVER[i] * t
    // A floor of the deep grey: a silver ball in dark space still reads as metal, not a hole.
    return Math.min(SILVER_HOT[i], Math.max(SILVER_DEEP[i] * 0.35, tint * base * (1 - hot) + SILVER_HOT[i] * hot))
  }) as [number, number, number]
}

function srgb8(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
}

/** The silver sky's texels, RGBA sRGB bytes, row 0 the bottom: the gold's sky (skyAt) made silver. */
export function silverEnvPixels(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(GOLD_ENV_W * GOLD_ENV_H * 4)
  for (let y = 0; y < GOLD_ENV_H; y++) {
    for (let x = 0; x < GOLD_ENV_W; x++) {
      const [r, g, b] = silverSkyColour(skyAt(...texelDirection(x, y)))
      const i = (y * GOLD_ENV_W + x) * 4
      data[i] = srgb8(r)
      data[i + 1] = srgb8(g)
      data[i + 2] = srgb8(b)
      data[i + 3] = 255
    }
  }
  return data
}

let env: DataTexture | null = null

/** The one silver sky texture, made the first time a well is drawn and shared by every well from then on. */
export function silverEnv(): DataTexture {
  if (env) return env
  const t = new DataTexture(silverEnvPixels(), GOLD_ENV_W, GOLD_ENV_H, RGBAFormat, UnsignedByteType)
  t.mapping = EquirectangularReflectionMapping
  t.colorSpace = SRGBColorSpace
  t.magFilter = LinearFilter
  t.minFilter = LinearFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  env = t
  return t
}

const vec3 = (c: readonly number[]): string => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`

/**
 * `silverAt(gI, gN, w)`: the eye's ray to the pixel and the surface's normal in render space, and the glints' footprint
 * (max(length(fwidth(normalize(goldSkyFrame * reflect(gI, gN)))), 1e-5), worked out by the caller outside any branch),
 * give the linear silver colour: the sky, the glints, fresnel and the black sun, step for step as the gold's goldAt.
 * Declares its uniforms (silverEnvMap, goldSkyFrame): bind them with silverUniforms().
 */
export const SILVER_FUNCTIONS = `
uniform sampler2D silverEnvMap;
uniform mat3 goldSkyFrame;
${GLINT_FUNCTIONS}
vec3 silverAt(vec3 gI, vec3 gN, float w) {
  vec3 gR = goldSkyFrame * reflect(gI, gN);
  vec2 gUv = vec2(atan(gR.z, gR.x) * 0.15915494309189535 + 0.5, asin(clamp(gR.y, -1.0, 1.0)) * 0.3183098861837907 + 0.5);
  vec3 s = min(textureLod(silverEnvMap, gUv, 0.0).rgb, ${vec3(SILVER_HOT)});
  // A ball squeezes the whole sky into a few hundred pixels: once a pixel's footprint is wider than a glint (w past a few
  // thousandths of a radian), every pixel would catch part of one and the silver would crawl like static. They fade out
  // instead, and a far or small ball is smooth polished metal.
  s = mix(s, ${vec3(SILVER_HOT)}, goldGlints(normalize(gR), w) * (1.0 - smoothstep(0.0025, 0.008, w)));
  float fres = pow(1.0 - clamp(dot(-gI, gN), 0.0, 1.0), 5.0);
  s = mix(s, ${vec3(SILVER)}, fres * 0.5);
  float sunA = acos(clamp(gR.z, -1.0, 1.0));
  float roughDark = 1.0 - smoothstep(${SUN_ROUGH_DARK[0].toFixed(3)}, ${SUN_ROUGH_DARK[1].toFixed(3)}, sunA);
  float roughHalo = exp(-pow((sunA - ${SUN_ROUGH_HALO[0].toFixed(3)}) / ${SUN_ROUGH_HALO[1].toFixed(4)}, 2.0));
  s *= 1.0 - 0.9 * roughDark;
  s = mix(s, ${vec3(SUN_RING.map((v) => v * 0.75))}, ${SUN_ROUGH_HALO_STRENGTH.toFixed(2)} * roughHalo);
  float sunIn = smoothstep(${SUN_INNER.toFixed(5)} - ${SUN_SOFT}, ${SUN_INNER.toFixed(5)} + ${SUN_SOFT}, sunA);
  float sunRing = sunIn * (1.0 - smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA));
  float corona = 0.12 * exp(-max(0.0, sunA - ${SUN_OUTER.toFixed(5)}) / 0.012) * smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA);
  s *= mix(0.04, 1.0, sunIn);
  s = mix(s, ${vec3(SUN_RING)}, ${SUN_RING_MIX.toFixed(2)} * min(1.0, sunRing + corona));
  return s;
}`

/** SILVER_FUNCTIONS' uniforms, for a material's `uniforms`: the shared silver sky and the gold's sky frame (setGoldSkyAxes). */
export function silverUniforms(): { silverEnvMap: { value: DataTexture }; goldSkyFrame: { value: typeof GOLD_SKY_FRAME } } {
  return { silverEnvMap: { value: silverEnv() }, goldSkyFrame: { value: GOLD_SKY_FRAME } }
}
