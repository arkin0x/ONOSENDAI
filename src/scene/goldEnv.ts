/**
 * goldEnv.ts - the polished gold a hyperjump block not selected is made of
 * (scene/StopCubes.tsx; owner, 2026-12-14: "Can we make the Bitcoin block
 * properly metallic golden? ... The reflection can be a static image that
 * isn't dynamic, or a very low-res dynamic image. Whatever keeps the perf.").
 *
 * A tiny studio, baked once into a 64 x 32 equirectangular texture the first
 * time a gold cube is drawn and shared by every cube: a warm bright sky, two
 * softboxes and a strip light above, a dark band just under the horizon and a
 * deep bronze floor, every colour already gold (the reflectance of gold,
 * cream where a light is brightest). The cube's MeshBasicMaterial reflects
 * it (envMap, its colour white, so the texture is the whole colour): each
 * face catches a different part of the studio and turns from deep bronze to
 * pale highlight as the view moves, which is what reads as metal. No lights,
 * no render target, nothing per frame: one texture, one lookup per pixel.
 *
 * Its brightest texel stays under white, it is drawn past the tone map (so
 * gold stays gold, not the beige ACES makes of it), and the cube keeps its
 * blend that writes no alpha, so the bloom passes it by and it never blows
 * out.
 */
import { DataTexture, EquirectangularReflectionMapping, LinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three'

export const GOLD_ENV_W = 64
export const GOLD_ENV_H = 32

/** Gold lit by white light (linear): deep and warm, not brass. */
const GOLD: readonly [number, number, number] = [1.0, 0.56, 0.12]
/** Where a light is brightest gold goes pale, toward cream (linear). */
const CREAM: readonly [number, number, number] = [1.0, 0.78, 0.4]

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** A soft rectangle of light: 1 inside, falling to 0 over `soft` at its edges. Angles in radians; azimuth wraps. */
function box(az: number, el: number, azMid: number, azHalf: number, el0: number, el1: number, soft: number): number {
  const d = Math.abs(Math.atan2(Math.sin(az - azMid), Math.cos(az - azMid)))
  const inAz = 1 - smooth(azHalf, azHalf + soft, d)
  const inEl = smooth(el0 - soft, el0, el) * (1 - smooth(el1, el1 + soft, el))
  return inAz * inEl
}

/**
 * How much light comes from (azimuth, elevation), before it is gold: 0 black, 1 full, over 1 a light's hot core.
 * The same all the way round, so a block looks like metal from any side: above the horizon a sky that brightens to
 * the top, four softboxes and four strip lights between them; just under it a dark band, the line a polished edge
 * shows; under that a dim warm floor.
 */
export function goldStudioLight(az: number, el: number): number {
  const deg = Math.PI / 180
  let l = el >= 0
    ? 0.5 + 0.35 * smooth(0, 80 * deg, el)
    : 0.1 + 0.2 * smooth(-30 * deg, -85 * deg, el)
  // The horizon is a soft edge, not a cut: a few degrees of blend.
  if (Math.abs(el) < 3 * deg) l = 0.1 + (0.5 - 0.1) * smooth(-3 * deg, 3 * deg, el)
  for (let i = 0; i < 4; i++) {
    l += 0.75 * box(az, el, (i * 90 + 20) * deg, 16 * deg, 6 * deg, 40 * deg, 8 * deg)
    l += 0.55 * box(az, el, (i * 90 + 65) * deg, 3 * deg, -12 * deg, 70 * deg, 3 * deg)
  }
  return l
}

/** One texel's colour (linear 0..1): gold times the light, going toward cream past full. */
export function goldOf(light: number): [number, number, number] {
  const base = Math.min(light, 1)
  const hot = smooth(1.0, 1.6, light)
  return [0, 1, 2].map((i) => Math.min(0.97, GOLD[i] * base * (1 - hot) + CREAM[i] * hot)) as [number, number, number]
}

/** Linear to sRGB, 0..255. */
function srgb8(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
}

/** The studio's texels, RGBA sRGB bytes, row 0 the bottom (straight down), as three reads an equirect DataTexture. */
export function goldEnvPixels(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(GOLD_ENV_W * GOLD_ENV_H * 4)
  for (let y = 0; y < GOLD_ENV_H; y++) {
    const el = ((y + 0.5) / GOLD_ENV_H - 0.5) * Math.PI
    for (let x = 0; x < GOLD_ENV_W; x++) {
      const az = ((x + 0.5) / GOLD_ENV_W) * Math.PI * 2
      const [r, g, b] = goldOf(goldStudioLight(az, el))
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

/** The one gold studio texture, made the first time it is asked for and shared by every gold cube from then on. */
export function goldEnv(): DataTexture {
  if (env) return env
  const t = new DataTexture(goldEnvPixels(), GOLD_ENV_W, GOLD_ENV_H, RGBAFormat, UnsignedByteType)
  t.mapping = EquirectangularReflectionMapping
  t.colorSpace = SRGBColorSpace
  t.magFilter = LinearFilter
  t.minFilter = LinearFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  env = t
  return t
}
