/**
 * goldEnv.ts - the polished gold a hyperjump block not selected is made of
 * (scene/StopCubes.tsx; owner, 2026-12-14: "Can we make the Bitcoin block
 * properly metallic golden? ... The reflection can be a static image that
 * isn't dynamic, or a very low-res dynamic image. Whatever keeps the perf.").
 *
 * A dark studio with hard bright softboxes, baked once into a 256 x 128
 * equirectangular texture the first time a gold cube is drawn and shared by
 * every cube: near-black bronze all round, a thin bright line on the horizon,
 * hard-edged horizontal softboxes above it at different headings, a bright
 * panel overhead, every texel already gold (a light's core pale gold, never
 * white). The cube reflects it per pixel (GOLD_METAL with GOLD_DEFINES, a
 * few lines added to the MeshBasicMaterial's shader), so each face shows a sharp highlight streak
 * that slides as the view turns, a face turned away goes near black, a face
 * seen edge on brightens (fresnel), and a thin bright bevel runs round every
 * face's edge. No lights, no render target, nothing per frame: one texture
 * lookup and a little arithmetic per pixel.
 *
 * The colour is clamped under GOLD_HOT, never white; the cube is drawn past
 * the tone map (so gold stays gold) and keeps its blend that writes no alpha,
 * so the bloom passes it by and it never blows out.
 */
import { DataTexture, EquirectangularReflectionMapping, LinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType, type WebGLProgramParametersWithUniforms } from 'three'

export const GOLD_ENV_W = 256
export const GOLD_ENV_H = 128

/** Gold lit by white light (linear): deep, warm and saturated, not brass or beige. */
const GOLD: readonly [number, number, number] = [1.0, 0.6, 0.13]
/** A light's hot core: pale gold, still clearly gold (linear). The shader clamps to it too. */
export const GOLD_HOT: readonly [number, number, number] = [1.0, 0.72, 0.28]

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** A hard-edged panel of light: 1 inside, 0 outside, over `soft` at its edges. Angles in radians; azimuth wraps. */
function panel(az: number, el: number, azMid: number, azHalf: number, el0: number, el1: number, soft: number): number {
  const d = Math.abs(Math.atan2(Math.sin(az - azMid), Math.cos(az - azMid)))
  const inAz = 1 - smooth(azHalf, azHalf + soft, d)
  const inEl = smooth(el0 - soft, el0, el) * (1 - smooth(el1, el1 + soft, el))
  return inAz * inEl
}

/**
 * How much light comes from (azimuth, elevation), before it is gold: near 0 the dark studio, 1 full gold, over 1 a
 * light's core. The same in every quarter, so a block is metal from any side.
 */
export function goldStudioLight(az: number, el: number): number {
  const deg = Math.PI / 180
  // The dark: near-black bronze, a touch lighter up high.
  let l = 0.025 + 0.05 * smooth(0, 90 * deg, el)
  // A thin bright line on the horizon, all the way round: the classic polished edge.
  l += 0.85 * panel(az, el, 0, Math.PI, -1.2 * deg, 1.2 * deg, 0.8 * deg)
  for (let i = 0; i < 4; i++) {
    const q = i * 90 * deg
    // Hard horizontal softboxes at staggered heights and headings.
    l += 1.5 * panel(az, el, q + 25 * deg, 28 * deg, 9 * deg, 17 * deg, 1.2 * deg)
    l += 1.2 * panel(az, el, q + 70 * deg, 16 * deg, 26 * deg, 32 * deg, 1.2 * deg)
    l += 0.9 * panel(az, el, q + 50 * deg, 22 * deg, -16 * deg, -12 * deg, 1.2 * deg)
  }
  // A bright panel overhead, for faces turned up.
  l += 0.85 * smooth(52 * deg, 56 * deg, el)
  return l
}

/** One texel's colour (linear 0..1): gold times the light, going toward pale gold past full, never past GOLD_HOT. */
export function goldOf(light: number): [number, number, number] {
  const base = Math.min(light, 1)
  const hot = smooth(1.0, 1.5, light)
  return [0, 1, 2].map((i) => Math.min(GOLD_HOT[i], GOLD[i] * base * (1 - hot) + GOLD_HOT[i] * hot)) as [number, number, number]
}

/** Linear to sRGB, 0..255. */
function srgb8(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
}

/** The studio's texels, RGBA sRGB bytes, row 0 the bottom (straight down), as the shader reads them. */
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

const vec3 = (c: readonly number[]): string => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`

/** The vertex lines: where the pixel is in the world, its face's normal and its place on the face, for the fragment. */
const VERTEX = `
  #ifdef ONOSENDAI_GOLD
  vGoldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vGoldNormal = normalize(mat3(modelMatrix) * normal);
  vGoldUv = uv;
  #endif`

/**
 * The fragment lines, after the basic material has its colour: the studio reflected per pixel (a sharp streak, not a
 * blur across the face), fresnel toward pale gold at grazing angles, a thin bright bevel round the face's edge,
 * times the material's colour (white), clamped under GOLD_HOT.
 */
const FRAGMENT = `
  #ifdef ONOSENDAI_GOLD
  {
    vec3 gN = normalize(vGoldNormal);
    vec3 gI = normalize(vGoldPos - cameraPosition);
    vec3 gR = reflect(gI, gN);
    vec2 gUv = vec2(atan(gR.z, gR.x) * RECIPROCAL_PI2 + 0.5, asin(clamp(gR.y, -1.0, 1.0)) * RECIPROCAL_PI + 0.5);
    vec3 gold = texture2D(goldEnvMap, gUv).rgb;
    float fres = pow(1.0 - clamp(dot(-gI, gN), 0.0, 1.0), 5.0);
    float edge = min(min(vGoldUv.x, 1.0 - vGoldUv.x), min(vGoldUv.y, 1.0 - vGoldUv.y));
    float bevel = 1.0 - smoothstep(0.012, 0.045, edge);
    gold = mix(gold, ${vec3(GOLD)}, fres * 0.6);
    gold = mix(gold, ${vec3(GOLD_HOT)}, bevel * 0.75);
    outgoingLight = min(gold * diffuseColor.rgb, ${vec3(GOLD_HOT)});
  }
  #endif`

/**
 * A MeshBasicMaterial's shader with the gold in it, drawn only with GOLD_DEFINES set: off, it is the plain basic
 * shader. The uniform is added on every compile, gold or plain, because three keeps the uniforms of a material's
 * LAST compile when it switches back to a program it compiled before (WebGLRenderer getProgram, r169): a material
 * that went gold, plain, then gold again would otherwise draw the gold program with no studio bound.
 */
function goldMetal(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.goldEnvMap = { value: goldEnv() }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vGoldPos;\nvarying vec3 vGoldNormal;\nvarying vec2 vGoldUv;')
    .replace('#include <project_vertex>', `#include <project_vertex>${VERTEX}`)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform sampler2D goldEnvMap;\nvarying vec3 vGoldPos;\nvarying vec3 vGoldNormal;\nvarying vec2 vGoldUv;')
    .replace('#include <envmap_fragment>', `#include <envmap_fragment>${FRAGMENT}`)
}

/**
 * Assign once to a MeshBasicMaterial that is sometimes gold: the shader that can be (goldMetal). Then set its
 * `defines` to GOLD_DEFINES for gold or to {} for plain (with needsUpdate); three keeps one program for each.
 */
export const GOLD_METAL = {
  onBeforeCompile: goldMetal,
  customProgramCacheKey: (): string => 'onosendai-gold-metal-2',
} as const

/** The define that turns the gold on in GOLD_METAL's shader. */
export const GOLD_DEFINES: Readonly<Record<string, string>> = { ONOSENDAI_GOLD: '' }
