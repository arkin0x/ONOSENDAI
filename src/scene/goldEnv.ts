/**
 * goldEnv.ts - the polished gold a hyperjump block not selected is made of
 * (scene/StopCubes.tsx; owner, 2026-12-14: "Can we make the Bitcoin block
 * properly metallic golden? ... The reflection can be a static image that
 * isn't dynamic, or a very low-res dynamic image. Whatever keeps the perf.").
 *
 * What it reflects is this world's own sky, baked once into a 256 x 128
 * equirectangular texture the first time a gold cube is drawn and shared by
 * every cube (owner, 2026-12-15: the studio's bands looked stripey; the cubes
 * should read as part of this world):
 *
 * | Part of the sky | In cyberspace's frame | In the gold |
 * |---|---|---|
 * | the black sun | +Z_cs, a dark disc in its purple ring, as scene/BlackSun.tsx draws it (radii 372 and 450 at 4000); drawn by the shader, not baked, so it is crisp at any size, inside a blurred dark spot and a broad violet halo | a black hole ringed in violet, seen from well off the mirror angle |
 * | soft light overhead | a broad glow toward +Y_cs | faces turned up bright gold |
 * | a dim horizon glow | round the XZ plane, gently brighter away from the sun | faces seen level a deep warm bronze |
 * | the dark below | -Y_cs | faces turned down near black bronze |
 * | glints | a dense scatter of tiny points of light all over, made by the shader from the reflected direction (GLINT_OCTAVES), never baked | crisp pin points on every face at any distance, sliding as the view turns |
 *
 * The baked sky is only the soft glow: no bands, nothing stripey. It is baked in
 * cyberspace's frame and the shader turns each reflected ray into it with
 * GOLD_SKY_FRAME (setGoldSkyAxes), a 3 x 3 matrix set only when the view's
 * axes change, so the sun in the gold stands where the sun in the sky does.
 *
 * The cube reflects it per pixel (GOLD_METAL with GOLD_DEFINES, a few lines
 * added to the MeshBasicMaterial's shader), with fresnel toward gold at
 * grazing angles and a thin gold rim round every face's edge. No lights, no
 * render target, nothing per frame: one texture lookup and a little
 * arithmetic per pixel. The gold is clamped under GOLD_HOT and the ring is
 * BLACK_SUN's purple, so nothing is ever white;
 * the cube is drawn past the tone map (so gold stays gold) and keeps its
 * blend that writes no alpha, so the bloom passes it by and it never blows
 * out.
 */
import { DataTexture, EquirectangularReflectionMapping, LinearFilter, Matrix3, RGBAFormat, SRGBColorSpace, UnsignedByteType, type WebGLProgramParametersWithUniforms } from 'three'
import { BLACK_SUN } from '../lib/palette'
import type { ViewAxes } from '../lib/space'

export const GOLD_ENV_W = 256
export const GOLD_ENV_H = 128

/** Gold lit by white light (linear): deep, warm and saturated, not brass or beige. */
const GOLD: readonly [number, number, number] = [1.0, 0.6, 0.13]
/** Gold in little light (linear): deep bronze, warmer still, never olive. */
const GOLD_DEEP: readonly [number, number, number] = [1.0, 0.42, 0.05]
/** A light's hot core: pale gold, still clearly gold (linear). The shader clamps to it too. */
export const GOLD_HOT: readonly [number, number, number] = [1.0, 0.72, 0.28]

/** The black sun's radii as scene/BlackSun.tsx draws them (INNER, OUTER at DISTANCE 4000), as angles in radians. */
export const SUN_INNER = Math.atan(372 / 4000)
export const SUN_OUTER = Math.atan(450 / 4000)

/**
 * The sun as a slightly rough metal shows it, around the crisp disc (owner, 2026-12-15: "i also dont see the black sun
 * in the reflection"): a blurred dark spot of about 7 degrees fading out between these angles from +Z_cs, and a thin
 * soft violet fringe round it, centred at the first angle with the second its width (radians), so a face turned
 * toward the sun shows a dark spot with a violet edge on gold, never a violet face.
 */
export const SUN_ROUGH_DARK: readonly [number, number] = [0.06, 0.13]
export const SUN_ROUGH_HALO: readonly [number, number] = [0.13, 0.012]
/** How much of the halo's violet goes into the gold at its peak: a fringe, never a violet face. */
export const SUN_ROUGH_HALO_STRENGTH = 0.1
/** How far the reflected sun's violet rim goes over the gold: a violet edge on gold, never a flat violet slab. */
export const SUN_RING_MIX = 0.6

/** How soft the sun's edges are, in radians. */
export const SUN_SOFT = '0.004'
/** The sun's ring in the gold (linear): BLACK_SUN's purple, as the scene draws it, a breath of the gold under it. */
export const SUN_RING: readonly [number, number, number] = (() => {
  const hex = parseInt(BLACK_SUN.slice(1), 16)
  const lin = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
  return [lin((hex >> 16) & 255) * 0.9 + 0.04, lin((hex >> 8) & 255) * 0.9 + 0.02, lin(hex & 255) * 0.9]
})()

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * The sky's light in one direction of cyberspace (a unit vector, +Y_cs up, +Z_cs the black sun), before it is gold.
 * The black sun is not in it: the shader draws it (FRAGMENT), crisp at any size.
 */
export function skyAt(x: number, y: number, z: number): number {
  void x
  const el = Math.asin(Math.max(-1, Math.min(1, y)))
  // Dark space, a little lighter up high.
  let light = 0.03 + 0.03 * smooth(-0.2, 1.2, el)
  // Soft light overhead: a broad glow, strongest straight up.
  light += 1.0 * Math.pow(Math.max(0, y), 1.5)
  // A dim horizon glow round the XZ plane, wide and soft, a little brighter away from the sun.
  const band = Math.exp(-(((el - 0.05) / 0.22) ** 2))
  light += band * (0.13 + 0.14 * (1 - z) / 2)
  // Below the horizon, a fall into the dark.
  if (el < 0) light *= 0.3 + 0.7 * smooth(-0.45, 0, el)
  return light
}

/** One texel's colour (linear 0..1): deep bronze in little light, gold in full, pale gold past it; never past GOLD_HOT. */
export function goldSkyColour(light: number): [number, number, number] {
  const base = Math.min(light, 1)
  const t = smooth(0.15, 0.85, light)
  const hot = smooth(1.0, 1.5, light)
  return [0, 1, 2].map((i) => {
    const tint = GOLD_DEEP[i] * (1 - t) + GOLD[i] * t
    return Math.min(GOLD_HOT[i], tint * base * (1 - hot) + GOLD_HOT[i] * hot)
  }) as [number, number, number]
}

/** Linear to sRGB, 0..255. */
function srgb8(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return Math.round(Math.min(1, Math.max(0, v)) * 255)
}

/** Direction (cyberspace frame) of texel (x, y): u round +Y_cs from +X_cs toward +Z_cs, v from straight down (row 0) to straight up, as the shader reads it. */
export function texelDirection(x: number, y: number): [number, number, number] {
  const az = ((x + 0.5) / GOLD_ENV_W - 0.5) * Math.PI * 2
  const el = ((y + 0.5) / GOLD_ENV_H - 0.5) * Math.PI
  return [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)]
}

/** The sky's texels, RGBA sRGB bytes, row 0 the bottom: skyAt made gold (goldSkyColour). The glints are not here: the shader makes them, crisp at any size. */
export function goldEnvPixels(): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(GOLD_ENV_W * GOLD_ENV_H * 4)
  for (let y = 0; y < GOLD_ENV_H; y++) {
    for (let x = 0; x < GOLD_ENV_W; x++) {
      const [r, g, b] = goldSkyColour(skyAt(...texelDirection(x, y)))
      const i = (y * GOLD_ENV_W + x) * 4
      data[i] = srgb8(r)
      data[i + 1] = srgb8(g)
      data[i + 2] = srgb8(b)
      data[i + 3] = 255
    }
  }
  return data
}

/**
 * The glints (owner, 2026-12-15: "more dense and chaotic. maybe put some dots"): two octaves of a grid over the
 * reflected direction, `cells` cells per unit, a point in each cell kept with chance `keep`, its radius between the
 * two given (radians) and its brightness its own. A point is a fixed direction, so it is as sharp on a far face as on
 * a near one (a flat mirror shows a direction at the same size on screen), edged by the pixel's own footprint
 * (fwidth): crisp, never a blur. Pale gold, never white; under the black sun's dark spot, dark like the rest.
 */
export const GLINT_OCTAVES: ReadonlyArray<{ cells: number; keep: number; radius: readonly [number, number]; bright: number }> = [
  { cells: 60, keep: 0.55, radius: [0.0012, 0.0026], bright: 1.0 },
  { cells: 150, keep: 0.45, radius: [0.0008, 0.0013], bright: 0.7 },
]

let env: DataTexture | null = null

/**
 * A gold sky texture of its own, for a canvas that comes and goes (terrain/HeldGenesis.tsx): its owner disposes it
 * with its renderer. The shared one (goldEnv) lives as long as the page, and every renderer that ever draws it adds a
 * dispose listener to it that renderer.dispose() never takes off (three r169), so a canvas made and let go would leave
 * its renderer's state hanging on it.
 */
export function makeGoldEnv(): DataTexture {
  const t = new DataTexture(goldEnvPixels(), GOLD_ENV_W, GOLD_ENV_H, RGBAFormat, UnsignedByteType)
  t.mapping = EquirectangularReflectionMapping
  t.colorSpace = SRGBColorSpace
  t.magFilter = LinearFilter
  t.minFilter = LinearFilter
  t.generateMipmaps = false
  t.needsUpdate = true
  return t
}

/** The one gold sky texture, made the first time it is asked for and shared by every gold cube from then on. */
export function goldEnv(): DataTexture {
  env ??= makeGoldEnv()
  return env
}

/** Render space to cyberspace's frame for a direction, shared by every gold program (a uniform's value): set by setGoldSkyAxes. */
export const GOLD_SKY_FRAME = new Matrix3()

/**
 * Point the baked sky the way the scene's sky stands: render x, y, z are the view's right, up and out, each a signed
 * cyberspace axis (lib/space.ts renderDirection), so a reflected ray in render space is turned into cyberspace's
 * frame by this signed permutation. Called when the view's axes change, never per frame.
 */
export function setGoldSkyAxes(axes: ViewAxes): void {
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0]
  const basis = [axes.right, axes.up, axes.out]
  const row = { x: 0, y: 1, z: 2 } as const
  for (let i = 0; i < 3; i++) m[row[basis[i].axis] * 3 + i] = basis[i].dir
  GOLD_SKY_FRAME.set(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8])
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
 * The fragment lines, after the basic material has its colour: the sky reflected per pixel and turned into
 * cyberspace's frame, clamped under GOLD_HOT; the glints (GLINT_OCTAVES) toward pale gold; fresnel toward gold at grazing angles; a thin gold rim round the face's
 * edge; then the black sun where the reflected ray meets +Z_cs: first as rough metal shows it, a blurred dark spot
 * in a broad violet halo (SUN_ROUGH_DARK, SUN_ROUGH_HALO), then crisp: dark inside its inner radius, its ring
 * BLACK_SUN's purple, a faint corona; times the material's colour (white).
 */
/** The glint function, declared before main: GLINT_OCTAVES as GLSL. */
export const GLINT_FUNCTIONS = `
float goldHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
vec3 goldHash3(vec3 p) { return vec3(goldHash(p), goldHash(p + 17.31), goldHash(p + 41.17)); }
float goldGlintOctave(vec3 d, float cells, float keep, float r0, float r1, float bright, float w) {
  vec3 q = d * cells;
  vec3 cell = floor(q);
  vec3 h = goldHash3(cell);
  vec3 at = cell + 0.2 + 0.6 * h;
  // Radians from the point (cells are 1 / cells radians across near the sphere).
  float dist = length(q - at) / cells;
  float r = mix(r0, r1, goldHash(cell + 7.7));
  float on = step(goldHash(cell + 3.3), keep);
  return on * bright * (0.45 + 0.55 * h.x) * (1.0 - smoothstep(r - w, r + w, dist));
}
// w: the pixel's footprint on the smooth ray, max(length(fwidth(d)), 1e-5) (not dist, which jumps at a cell's edge): a
// hard edge, no seams. The caller works it out where derivatives are defined (uniform control flow), never in a branch.
float goldGlints(vec3 d, float w) {
  float g = 0.0;
${GLINT_OCTAVES.map((o) => `  g = max(g, goldGlintOctave(d, ${o.cells.toFixed(1)}, ${o.keep.toFixed(3)}, ${o.radius[0].toFixed(4)}, ${o.radius[1].toFixed(4)}, ${o.bright.toFixed(2)}, w));`).join('\n')}
  return g;
}`

const FRAGMENT = `
  #ifdef ONOSENDAI_GOLD
  {
    vec3 gN = normalize(vGoldNormal);
    vec3 gI = normalize(vGoldPos - cameraPosition);
    vec3 gR = goldSkyFrame * reflect(gI, gN);
    float w = max(length(fwidth(normalize(gR))), 1e-5);
    vec2 gUv = vec2(atan(gR.z, gR.x) * RECIPROCAL_PI2 + 0.5, asin(clamp(gR.y, -1.0, 1.0)) * RECIPROCAL_PI + 0.5);
    vec3 gold = min(texture2D(goldEnvMap, gUv).rgb, ${vec3(GOLD_HOT)});
    gold = mix(gold, ${vec3(GOLD_HOT)}, goldGlints(normalize(gR), w));
    float fres = pow(1.0 - clamp(dot(-gI, gN), 0.0, 1.0), 5.0);
    float edge = min(min(vGoldUv.x, 1.0 - vGoldUv.x), min(vGoldUv.y, 1.0 - vGoldUv.y));
    float rim = 1.0 - smoothstep(0.012, 0.045, edge);
    gold = mix(gold, ${vec3(GOLD)}, fres * 0.5);
    gold = mix(gold, ${vec3(GOLD_HOT)}, rim * 0.7);
    float sunA = acos(clamp(gR.z, -1.0, 1.0));
    float roughDark = 1.0 - smoothstep(${SUN_ROUGH_DARK[0].toFixed(3)}, ${SUN_ROUGH_DARK[1].toFixed(3)}, sunA);
    float roughHalo = exp(-pow((sunA - ${SUN_ROUGH_HALO[0].toFixed(3)}) / ${SUN_ROUGH_HALO[1].toFixed(4)}, 2.0));
    gold *= 1.0 - 0.9 * roughDark;
    gold = mix(gold, ${vec3(SUN_RING.map((v) => v * 0.75))}, ${SUN_ROUGH_HALO_STRENGTH.toFixed(2)} * roughHalo);
    float sunIn = smoothstep(${SUN_INNER.toFixed(5)} - ${SUN_SOFT}, ${SUN_INNER.toFixed(5)} + ${SUN_SOFT}, sunA);
    float sunRing = sunIn * (1.0 - smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA));
    float corona = 0.12 * exp(-max(0.0, sunA - ${SUN_OUTER.toFixed(5)}) / 0.012) * smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA);
    gold *= mix(0.04, 1.0, sunIn);
    gold = mix(gold, ${vec3(SUN_RING)}, ${SUN_RING_MIX.toFixed(2)} * min(1.0, sunRing + corona));
    outgoingLight = gold * diffuseColor.rgb;
  }
  #endif`

/**
 * The same gold as a GLSL function for a shader of its own, the terrain's Genesis shard (terrain/terrainMaterial.ts;
 * owner, 2026-12-16: "can you make the gold on the genesis block have the same gold look as the hyperspace blocks?"):
 * `goldAt(gI, gN, edge, w)`, the eye's ray to the pixel and the face's normal in render space, how far the pixel is
 * from its face's nearest edge (0 to 0.5), and the glints' footprint (goldGlints: worked out by the caller before any
 * branch, as derivatives are undefined inside one), gives the linear colour FRAGMENT gives a cube, step for step: the
 * sky, the glints, fresnel, the rim and the black sun. Declares its own uniforms (goldEnvMap, goldSkyFrame): bind them
 * with goldUniforms(). The cubes' own program (FRAGMENT) is not changed by it.
 */
export const GOLD_FUNCTIONS = `
uniform sampler2D goldEnvMap;
uniform mat3 goldSkyFrame;
${GLINT_FUNCTIONS}
vec3 goldAt(vec3 gI, vec3 gN, float edge, float w) {
  vec3 gR = goldSkyFrame * reflect(gI, gN);
  vec2 gUv = vec2(atan(gR.z, gR.x) * 0.15915494309189535 + 0.5, asin(clamp(gR.y, -1.0, 1.0)) * 0.3183098861837907 + 0.5);
  // Level 0 always: the sky has no mipmaps, and an implicit-gradient lookup in a branch is undefined on some drivers.
  vec3 gold = min(textureLod(goldEnvMap, gUv, 0.0).rgb, ${vec3(GOLD_HOT)});
  gold = mix(gold, ${vec3(GOLD_HOT)}, goldGlints(normalize(gR), w));
  float fres = pow(1.0 - clamp(dot(-gI, gN), 0.0, 1.0), 5.0);
  float rim = 1.0 - smoothstep(0.012, 0.045, edge);
  gold = mix(gold, ${vec3(GOLD)}, fres * 0.5);
  gold = mix(gold, ${vec3(GOLD_HOT)}, rim * 0.7);
  float sunA = acos(clamp(gR.z, -1.0, 1.0));
  float roughDark = 1.0 - smoothstep(${SUN_ROUGH_DARK[0].toFixed(3)}, ${SUN_ROUGH_DARK[1].toFixed(3)}, sunA);
  float roughHalo = exp(-pow((sunA - ${SUN_ROUGH_HALO[0].toFixed(3)}) / ${SUN_ROUGH_HALO[1].toFixed(4)}, 2.0));
  gold *= 1.0 - 0.9 * roughDark;
  gold = mix(gold, ${vec3(SUN_RING.map((v) => v * 0.75))}, ${SUN_ROUGH_HALO_STRENGTH.toFixed(2)} * roughHalo);
  float sunIn = smoothstep(${SUN_INNER.toFixed(5)} - ${SUN_SOFT}, ${SUN_INNER.toFixed(5)} + ${SUN_SOFT}, sunA);
  float sunRing = sunIn * (1.0 - smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA));
  float corona = 0.12 * exp(-max(0.0, sunA - ${SUN_OUTER.toFixed(5)}) / 0.012) * smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA);
  gold *= mix(0.04, 1.0, sunIn);
  gold = mix(gold, ${vec3(SUN_RING)}, ${SUN_RING_MIX.toFixed(2)} * min(1.0, sunRing + corona));
  return gold;
}`

/** GOLD_FUNCTIONS' uniforms, for a material's `uniforms`: the shared sky and its frame (set by setGoldSkyAxes). */
export function goldUniforms(): { goldEnvMap: { value: DataTexture }; goldSkyFrame: { value: Matrix3 } } {
  return { goldEnvMap: { value: goldEnv() }, goldSkyFrame: { value: GOLD_SKY_FRAME } }
}

/**
 * A MeshBasicMaterial's shader with the gold in it, drawn only with GOLD_DEFINES set: off, it is the plain basic
 * shader. The uniforms are added on every compile, gold or plain, because three keeps the uniforms of a material's
 * LAST compile when it switches back to a program it compiled before (WebGLRenderer getProgram, r169): a material
 * that went gold, plain, then gold again would otherwise draw the gold program with no sky bound.
 */
function goldMetal(shader: WebGLProgramParametersWithUniforms): void {
  shader.uniforms.goldEnvMap = { value: goldEnv() }
  shader.uniforms.goldSkyFrame = { value: GOLD_SKY_FRAME }
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vGoldPos;\nvarying vec3 vGoldNormal;\nvarying vec2 vGoldUv;')
    .replace('#include <project_vertex>', `#include <project_vertex>${VERTEX}`)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\nuniform sampler2D goldEnvMap;\nuniform mat3 goldSkyFrame;\nvarying vec3 vGoldPos;\nvarying vec3 vGoldNormal;\nvarying vec2 vGoldUv;${GLINT_FUNCTIONS}`)
    .replace('#include <envmap_fragment>', `#include <envmap_fragment>${FRAGMENT}`)
}

/**
 * Assign once to a MeshBasicMaterial that is sometimes gold: the shader that can be (goldMetal). Then set its
 * `defines` to GOLD_DEFINES for gold or to {} for plain (with needsUpdate); three keeps one program for each.
 */
export const GOLD_METAL = {
  onBeforeCompile: goldMetal,
  customProgramCacheKey: (): string => 'onosendai-gold-metal-4',
} as const

/** The define that turns the gold on in GOLD_METAL's shader. */
export const GOLD_DEFINES: Readonly<Record<string, string>> = { ONOSENDAI_GOLD: '' }
