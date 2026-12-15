/**
 * goldEnv.ts - the polished gold a hyperjump block not selected is made of
 * (scene/StopCubes.tsx; owner, 2026-12-14: "Can we make the Bitcoin block
 * properly metallic golden? ... The reflection can be a static image that
 * isn't dynamic, or a very low-res dynamic image. Whatever keeps the perf.").
 *
 * What it reflects is this world's own sky, baked once into a 512 x 256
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
 * | sparkle | a seeded scatter of points of light, short streaks and broken glints all over (goldSkyLight) | every face full of glints that slide as the view turns |
 *
 * The sky under the sparkle is soft: no bands, nothing stripey. The sky is baked in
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

export const GOLD_ENV_W = 512
export const GOLD_ENV_H = 256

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
 * in the reflection"): a blurred dark spot fading out between these angles from +Z_cs, and a broad violet halo
 * centred at the first angle with the second its width (radians), so a face turned roughly toward the sun shows it.
 */
export const SUN_ROUGH_DARK: readonly [number, number] = [0.1, 0.3]
export const SUN_ROUGH_HALO: readonly [number, number] = [0.34, 0.09]

/** How soft the sun's edges are, in radians. */
const SUN_SOFT = '0.004'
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

/** A small seeded random source (mulberry32): the same sparkle on every device and every load. */
function seeded(seed: number): () => number {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

/** The sparkle's seed: change it and every gold cube's glints change. */
export const SPARKLE_SEED = 0x0b5e_da1
/** How many points of light, short streaks and broken glints the sparkle scatters over the sky. */
export const SPARKLE_COUNTS = { points: 9000, streaks: 900, glints: 260 } as const

/**
 * The sky's light, texel by texel (row 0 the bottom), before it is gold: skyAt, then the sparkle scattered over it (owner,
 * 2026-12-15: "more dense and chaotic. maybe put some dots"): points of light of every size and brightness, as the
 * scene's star and point field would show in the metal, short streaks, and broken glints (a streak with gaps). Seeded,
 * so the same everywhere; a point's width is widened toward the poles so it stays round on the sphere.
 */
export function goldSkyLight(seed = SPARKLE_SEED): Float32Array {
  const W = GOLD_ENV_W
  const H = GOLD_ENV_H
  const light = new Float32Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [dx, dy, dz] = texelDirection(x, y)
    light[y * W + x] = skyAt(dx, dy, dz)
  }
  const rand = seeded(seed)
  /** Add a soft round spot at texel (cx, cy), radius r texels (on the sphere), peak a. */
  const spot = (cx: number, cy: number, r: number, a: number): void => {
    const el = ((cy + 0.5) / H - 0.5) * Math.PI
    const rx = Math.min(W / 4, r / Math.max(0.15, Math.cos(el)))
    for (let y = Math.max(0, Math.floor(cy - r - 1)); y <= Math.min(H - 1, Math.ceil(cy + r + 1)); y++) {
      for (let xi = Math.floor(cx - rx - 1); xi <= Math.ceil(cx + rx + 1); xi++) {
        const ddx = (xi - cx) / rx
        const ddy = (y - cy) / r
        const d2 = ddx * ddx + ddy * ddy
        if (d2 > 2.2) continue
        const x = ((xi % W) + W) % W
        light[y * W + x] += a * Math.exp(-2.2 * d2)
      }
    }
  }
  /** Where a point falls: uniform over the sphere (equal area), as texel coordinates. */
  const where = (): [number, number] => [rand() * W, (Math.asin(rand() * 2 - 1) / Math.PI + 0.5) * H - 0.5]
  // Points: mostly faint and fine, a few large and bright (a heavy tail).
  for (let i = 0; i < SPARKLE_COUNTS.points; i++) {
    const [cx, cy] = where()
    const k = rand()
    spot(cx, cy, 0.32 + 0.9 * k ** 4, 0.25 + 1.4 * rand() ** 2.5)
  }
  // Short streaks: a line of spots at a random slant, brightest in the middle.
  const line = (cx: number, cy: number, len: number, ang: number, a: number, broken: boolean): void => {
    const steps = Math.max(2, Math.round(len * 1.5))
    for (let j = 0; j <= steps; j++) {
      const t = j / steps - 0.5
      if (broken && Math.floor((t + 0.5) * 7 + 0.5) % 2 === 1) continue
      spot(cx + Math.cos(ang) * len * t, cy + Math.sin(ang) * len * t * 0.6, 0.35, a * (1 - 1.6 * t * t))
    }
  }
  for (let i = 0; i < SPARKLE_COUNTS.streaks; i++) {
    const [cx, cy] = where()
    line(cx, cy, 3 + 10 * rand(), (rand() - 0.5) * 1.2, 0.3 + 1.0 * rand() ** 2, false)
  }
  // Broken glints: longer, dashed, a little brighter.
  for (let i = 0; i < SPARKLE_COUNTS.glints; i++) {
    const [cx, cy] = where()
    line(cx, cy, 10 + 18 * rand(), (rand() - 0.5) * 2.4, 0.5 + 1.0 * rand(), true)
  }
  return light
}

/** The sky's texels, RGBA sRGB bytes, row 0 the bottom: goldSkyLight made gold (goldSkyColour). */
export function goldEnvPixels(): Uint8Array<ArrayBuffer> {
  const light = goldSkyLight()
  const data = new Uint8Array(GOLD_ENV_W * GOLD_ENV_H * 4)
  for (let p = 0; p < light.length; p++) {
    const [r, g, b] = goldSkyColour(light[p])
    const i = p * 4
    data[i] = srgb8(r)
    data[i + 1] = srgb8(g)
    data[i + 2] = srgb8(b)
    data[i + 3] = 255
  }
  return data
}

let env: DataTexture | null = null

/** The one gold sky texture, made the first time it is asked for and shared by every gold cube from then on. */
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
 * cyberspace's frame, clamped under GOLD_HOT; fresnel toward gold at grazing angles; a thin gold rim round the face's
 * edge; then the black sun where the reflected ray meets +Z_cs: first as rough metal shows it, a blurred dark spot
 * in a broad violet halo (SUN_ROUGH_DARK, SUN_ROUGH_HALO), then crisp: dark inside its inner radius, its ring
 * BLACK_SUN's purple, a faint corona; times the material's colour (white).
 */
const FRAGMENT = `
  #ifdef ONOSENDAI_GOLD
  {
    vec3 gN = normalize(vGoldNormal);
    vec3 gI = normalize(vGoldPos - cameraPosition);
    vec3 gR = goldSkyFrame * reflect(gI, gN);
    vec2 gUv = vec2(atan(gR.z, gR.x) * RECIPROCAL_PI2 + 0.5, asin(clamp(gR.y, -1.0, 1.0)) * RECIPROCAL_PI + 0.5);
    vec3 gold = min(texture2D(goldEnvMap, gUv).rgb, ${vec3(GOLD_HOT)});
    float fres = pow(1.0 - clamp(dot(-gI, gN), 0.0, 1.0), 5.0);
    float edge = min(min(vGoldUv.x, 1.0 - vGoldUv.x), min(vGoldUv.y, 1.0 - vGoldUv.y));
    float rim = 1.0 - smoothstep(0.012, 0.045, edge);
    gold = mix(gold, ${vec3(GOLD)}, fres * 0.5);
    gold = mix(gold, ${vec3(GOLD_HOT)}, rim * 0.7);
    float sunA = acos(clamp(gR.z, -1.0, 1.0));
    float roughDark = 1.0 - smoothstep(${SUN_ROUGH_DARK[0].toFixed(3)}, ${SUN_ROUGH_DARK[1].toFixed(3)}, sunA);
    float roughHalo = exp(-pow((sunA - ${SUN_ROUGH_HALO[0].toFixed(3)}) / ${SUN_ROUGH_HALO[1].toFixed(3)}, 2.0));
    gold *= 1.0 - 0.9 * roughDark;
    gold = mix(gold, ${vec3(SUN_RING.map((v) => v * 0.75))}, 0.55 * roughHalo);
    float sunIn = smoothstep(${SUN_INNER.toFixed(5)} - ${SUN_SOFT}, ${SUN_INNER.toFixed(5)} + ${SUN_SOFT}, sunA);
    float sunRing = sunIn * (1.0 - smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA));
    float corona = 0.18 * exp(-max(0.0, sunA - ${SUN_OUTER.toFixed(5)}) / 0.02) * smoothstep(${SUN_OUTER.toFixed(5)} - ${SUN_SOFT}, ${SUN_OUTER.toFixed(5)} + ${SUN_SOFT}, sunA);
    gold *= mix(0.04, 1.0, sunIn);
    gold = mix(gold, ${vec3(SUN_RING)}, min(1.0, sunRing + corona));
    outgoingLight = gold * diffuseColor.rgb;
  }
  #endif`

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
    .replace('#include <common>', '#include <common>\nuniform sampler2D goldEnvMap;\nuniform mat3 goldSkyFrame;\nvarying vec3 vGoldPos;\nvarying vec3 vGoldNormal;\nvarying vec2 vGoldUv;')
    .replace('#include <envmap_fragment>', `#include <envmap_fragment>${FRAGMENT}`)
}

/**
 * Assign once to a MeshBasicMaterial that is sometimes gold: the shader that can be (goldMetal). Then set its
 * `defines` to GOLD_DEFINES for gold or to {} for plain (with needsUpdate); three keeps one program for each.
 */
export const GOLD_METAL = {
  onBeforeCompile: goldMetal,
  customProgramCacheKey: (): string => 'onosendai-gold-metal-3',
} as const

/** The define that turns the gold on in GOLD_METAL's shader. */
export const GOLD_DEFINES: Readonly<Record<string, string>> = { ONOSENDAI_GOLD: '' }
