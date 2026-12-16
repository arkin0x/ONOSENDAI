/**
 * FarShardGlints.tsx: one glint for each world shard too small to draw at
 * this zoom (owner, 2026-12-15: "one glint per shard since their geometry
 * won't be drawn (too small to see)").
 *
 * Zoomed far enough out, WorldShards stops drawing a shard at all
 * (culledForSize: its far cull, TapTarget farCullDoublings, about 22 doublings
 * past its unit), where until then the size cull drew it as a dot
 * (scene/farCull.ts, FarShardDots.tsx). Past that line it is drawn here, at
 * rest as the same dot at its smallest: the far dots' disc, its mean vertex
 * colour, DOT_STEPS_MIN steps wide (2 CSS px), the same glow, fog and
 * headlamp.
 *
 * As you turn, each glint catches the light like a lens (owner, 2026-12-16:
 * "a point of light, but then blow up into a four-pointed star and then
 * collapse back to a point depending on your rotation. This chain should be
 * smooth. I wanted to feel like a lens flare or lens effect." and "that
 * should be organic such that the rotation is different for each glint").
 * Each glint has one to three catch lines of its own across the screen, drawn
 * from a hash of its shard's key (glintCatches): a line's direction, its
 * place, its width and its strength. Where the glint stands on screen near
 * one of its lines, it swells smoothly into a thin four-pointed star and
 * shrinks back to the point as it moves off (GLINT_FLARE_GLSL). Turning the
 * view moves every glint across the screen, each crossing its own lines at
 * its own moments, so no two flare together and nothing falls on a grid.
 *
 * Every glint is one point in one points draw. The flare is worked out in the
 * vertex shader from where the glint lands on screen, which three's matrices
 * already give: no uniform and no buffer is written for it in a frame. The
 * list (with each glint's catch lines) is written only when it changes
 * (WorldShards works it out when the anchor, the zoom, the view or the world
 * changes), and only the part of each buffer in use is sent. The buffers grow
 * by doubling and are never made smaller, so shards coming and going reuse
 * them.
 */

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { BufferAttribute, DynamicDrawUsage, Vector2, type BufferGeometry, type Points, type ShaderMaterial, type WebGLRenderer } from 'three'
import { createDiscMaterial, sizeDisc } from './pointDisc'
import { DOTS_ORDER } from './shardFaces'
import { DOT_STEP_PX, DOT_STEPS_MIN } from './farCull'
import { DISC_SIZE_LINE, FAR_SHARD_DOT, dotBuffers, type DotBuffers } from './FarShardDots'

/** One shard drawn as a glint: where it stands in the render frame, and its colour (farCull shardColour), 0..1. */
export interface GlintShard {
  key: string
  centre: readonly [number, number, number]
  color: readonly [number, number, number]
}

/** The first number of glints the buffers hold. */
export const FIRST_GLINTS = 64

/** The most catch lines a glint has. */
export const MAX_CATCHES = 3
/** How wide a full star is, CSS px, tip to tip (held under the GPU's largest point). */
export const STAR_PX = 28
/** A catch line's half-width, in screen heights over two (the screen is 2 tall), narrowest and widest: about 16 to 32 px on a 900 px tall screen. */
export const CATCH_WIDTH_MIN = 0.035
export const CATCH_WIDTH_MAX = 0.07
/** How far a catch line's middle sits from the screen's centre, at most, in the same units: on screen at every aspect. */
export const CATCH_OFFSET_MAX = 0.8
/** The weakest catch: a glint's first catch is a full star, its others from this to full. */
export const CATCH_STRENGTH_MIN = 0.45

/** FNV-1a of a string, 32 bits. */
function fnv1a(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** A small generator seeded with `seed`: numbers 0 (inclusive) to 1, the same run for the same seed (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * A glint's catch lines, from its shard's key alone, so a shard catches the
 * light at the same turns every time: one to three of them, each four numbers
 * (its normal's angle, radians; its distance from the screen's centre along
 * that normal; its half-width; its strength), in screen units where the
 * screen is 2 tall and as wide as its aspect makes it. The first is a full
 * star; a missing one is all zeros but its width (strength 0, never catches).
 */
export function glintCatches(key: string): Float32Array {
  const next = seeded(fnv1a(key))
  const out = new Float32Array(MAX_CATCHES * 4)
  const n = 1 + Math.floor(next() * MAX_CATCHES)
  for (let k = 0; k < MAX_CATCHES; k++) {
    const j = k * 4
    if (k >= n) { out[j + 2] = 1; continue }
    out[j] = next() * Math.PI
    out[j + 1] = (next() * 2 - 1) * CATCH_OFFSET_MAX
    out[j + 2] = CATCH_WIDTH_MIN + next() * (CATCH_WIDTH_MAX - CATCH_WIDTH_MIN)
    out[j + 3] = k === 0 ? 1 : CATCH_STRENGTH_MIN + next() * (1 - CATCH_STRENGTH_MIN)
  }
  return out
}

/**
 * The flare, 0 (a point) to 1 (a full star), for a glint at `p` on screen
 * (x times the aspect, y; the screen 2 tall) with catch lines `a`, `b`, `c`
 * (glintCatches). Each line gives a smooth bump, its strength where the glint
 * is on the line and 0 from its width out; the bumps combine as lights do
 * (one less the product of what each leaves), so two catching at once never
 * pass 1 and nothing pops. The one source of the rule: the shader is this
 * text, and glintFlare below is held to it by a test (farGlints.test.ts).
 */
export const GLINT_FLARE_GLSL = /* glsl */ `
float glintCatch(vec2 p, vec4 c) {
  float u = abs(p.x * cos(c.x) + p.y * sin(c.x) - c.y) / c.z;
  return c.w * (1.0 - smoothstep(0.0, 1.0, u));
}
float glintFlare(vec2 p, vec4 a, vec4 b, vec4 c) {
  return 1.0 - (1.0 - glintCatch(p, a)) * (1.0 - glintCatch(p, b)) * (1.0 - glintCatch(p, c));
}
`

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** GLINT_FLARE_GLSL's glintFlare, for a glint at (`x`, `y`) on screen with catches `c` (glintCatches). */
export function glintFlare(x: number, y: number, c: ArrayLike<number>): number {
  let left = 1
  for (let k = 0; k < MAX_CATCHES; k++) {
    const j = k * 4
    const u = Math.abs(x * Math.cos(c[j]!) + y * Math.sin(c[j]!) - c[j + 1]!) / c[j + 2]!
    left *= 1 - c[j + 3]! * (1 - smoothstep(0, 1, u))
  }
  return 1 - left
}

/** The far dot's size line, as dotMaterial writes it: the glint's core is the dot at its smallest, to the pixel. */
const CORE_PX = `clamp(aSteps * ${DOT_STEP_PX.toFixed(4)}, uMinPx, uMaxPx) * uDpr`

/**
 * The glints' material: the far dots' disc (pointDisc.ts, as dotMaterial),
 * with the flare. At flare 0 every line of the disc is as it was, the point
 * as wide as the dot, so a glint at rest is the far dot. As the flare grows
 * the point grows to STAR_PX (held under the GPU's largest, `uPointMax`), the
 * disc stays its own size in the middle, and two thin crossed spikes, tapering
 * to their tips, and a soft core fade in, in the glint's colour, whitened a
 * little at the centre, as a lens's star is. The fog and the headlamp dim it
 * all as they dim the dot.
 */
export function glintMaterial(): ShaderMaterial {
  const m = createDiscMaterial(FAR_SHARD_DOT, 1, true)
  m.uniforms.uStarPx = { value: STAR_PX }
  m.uniforms.uPointMax = { value: 64 }
  const vs = m.vertexShader
    .replace('attribute vec3 aColor;', `attribute vec3 aColor;
  attribute float aSteps;
  attribute vec4 aCatch0;
  attribute vec4 aCatch1;
  attribute vec4 aCatch2;
  uniform float uStarPx;
  uniform float uPointMax;
  varying float vFlare;
  varying float vCorePx;
${GLINT_FLARE_GLSL}`)
    .replace(DISC_SIZE_LINE, `float corePx = ${CORE_PX};
    vec4 glintClip = projectionMatrix * mv;
    float flare = 0.0;
    if (glintClip.w > 0.0) {
      vec2 ndc = glintClip.xy / glintClip.w;
      flare = glintFlare(vec2(ndc.x * projectionMatrix[1][1] / projectionMatrix[0][0], ndc.y), aCatch0, aCatch1, aCatch2);
    }
    vFlare = flare;
    vCorePx = corePx;
    vPx = flare > 0.0 ? max(corePx, min(mix(corePx, uStarPx * uDpr, flare), uPointMax)) : corePx;`)
  const fs = m.fragmentShader
    .replace('uniform float uOpacity;', 'uniform float uOpacity;\n  uniform float uDpr;\n  varying float vFlare;\n  varying float vCorePx;')
    // The disc measured against the core, not the whole point: the same numbers when the point is the core.
    .replace('float d = length(gl_PointCoord - vec2(0.5)) * 2.0;', 'float d = length(gl_PointCoord - vec2(0.5)) * 2.0 * (vPx / vCorePx);')
    .replace('float edge = clamp(2.0 / max(vPx, 1.0), 0.04, 0.5);', 'float edge = clamp(2.0 / max(vCorePx, 1.0), 0.04, 0.5);')
    .replace('if (alpha < 0.02) discard;', `float glintCore = 0.0;
    if (vFlare > 0.0) {
      vec2 q = (gl_PointCoord - vec2(0.5)) * vPx;
      vec2 a = abs(q);
      float hs = 0.5 * vPx;
      float lx = max(1.0 - a.x / hs, 0.0);
      float ly = max(1.0 - a.y / hs, 0.0);
      float wx = uDpr * (0.2 + 0.55 * lx);
      float wy = uDpr * (0.2 + 0.55 * ly);
      float arms = max(lx * lx * exp(-(a.y * a.y) / (wx * wx)), ly * ly * exp(-(a.x * a.x) / (wy * wy)));
      float r = length(q) / (uDpr * (1.0 + 2.0 * vFlare));
      glintCore = exp(-r * r);
      alpha = max(alpha, vFlare * min(arms + 0.5 * glintCore, 1.0) * uOpacity);
    }
    if (alpha < 0.02) discard;`)
    .replace('vec3 color = vColor * (1.0 + uGlow * (1.0 - smoothstep(0.0, 0.8, d)));', 'vec3 color = vColor * (1.0 + uGlow * (1.0 - smoothstep(0.0, 0.8, d)));\n    color = mix(color, vec3(1.0), 0.35 * vFlare * glintCore);')
  for (const [was, now] of [[m.vertexShader, vs], [m.fragmentShader, fs]]) if (was === now) throw new Error('glintMaterial: the disc shader changed under it')
  m.vertexShader = vs
  m.fragmentShader = fs
  m.customProgramCacheKey = () => 'far-glints-1'
  return m
}

/** The glints' buffers: the far dots' (dotBuffers) and each glint's catch lines, with how many glints were last written. */
export interface GlintBuffers extends DotBuffers {
  catches: [Float32Array, Float32Array, Float32Array]
  count: number
}

export function glintBuffers(capacity: number): GlintBuffers {
  const dots = dotBuffers(capacity)
  const catches: [Float32Array, Float32Array, Float32Array] = [new Float32Array(capacity * 4), new Float32Array(capacity * 4), new Float32Array(capacity * 4)]
  catches.forEach((arr, k) => dots.geometry.setAttribute(`aCatch${k}`, new BufferAttribute(arr, 4).setUsage(DynamicDrawUsage)))
  return { ...dots, catches, count: 0 }
}

/** The attributes the glints write, by name. */
const ATTRS = ['position', 'aColor', 'aSteps', 'aCatch0', 'aCatch1', 'aCatch2'] as const

/** Sends the first `n` glints' part of each attribute, and nothing past it. */
function sendUsed(geometry: BufferGeometry, n: number): void {
  for (const name of ATTRS) {
    const attr = geometry.getAttribute(name) as BufferAttribute
    attr.clearUpdateRanges()
    attr.addUpdateRange(0, n * attr.itemSize)
    attr.needsUpdate = true
  }
}

/** Each key's catch lines, kept for as long as the key is drawn, so a landing (every glint written again) works none out again. */
const catchCache = new Map<string, Float32Array>()
function catchesOf(key: string): Float32Array {
  let c = catchCache.get(key)
  if (!c) {
    if (catchCache.size > 8192) catchCache.clear()
    catchCache.set(key, (c = glintCatches(key)))
  }
  return c
}

/**
 * `glints` written into `buf`: places, colours, widths and catch lines, the
 * used part of each attribute sent, and the draw range set to their count.
 * Nothing at all when there were none and are none. Returns the buffers to
 * draw: `buf` itself while the glints fit, new ones of twice the room or more
 * (the old geometry disposed) when they outgrow it.
 */
export function writeGlints(glints: readonly GlintShard[], buf: GlintBuffers): GlintBuffers {
  const n = glints.length
  if (n === 0 && buf.count === 0) return buf
  if (n > buf.capacity) {
    let capacity = buf.capacity
    while (capacity < n) capacity *= 2
    buf.geometry.dispose()
    buf = glintBuffers(capacity)
  }
  const pos = buf.positions
  const col = buf.colors
  const sizes = buf.sizes
  const [c0, c1, c2] = buf.catches
  for (let i = 0; i < n; i++) {
    const g = glints[i]!
    const j = i * 3
    pos[j] = g.centre[0]; pos[j + 1] = g.centre[1]; pos[j + 2] = g.centre[2]
    col[j] = g.color[0]; col[j + 1] = g.color[1]; col[j + 2] = g.color[2]
    sizes[i] = DOT_STEPS_MIN
    const c = catchesOf(g.key)
    const k = i * 4
    c0.set(c.subarray(0, 4), k)
    c1.set(c.subarray(4, 8), k)
    c2.set(c.subarray(8, 12), k)
  }
  if (n > 0) sendUsed(buf.geometry, n)
  buf.geometry.setDrawRange(0, n)
  buf.count = n
  return buf
}

/** A glint takes no taps: the shard it stands for is too small to aim at (TapTarget MIN_VISIBLE_PX). */
function noRaycast(): void {}

/** The canvas's CSS size, read into one vector. */
const canvasSize = new Vector2()

export function FarShardGlints({ glints }: { glints: readonly GlintShard[] }): JSX.Element {
  const points = useRef<Points>(null)
  const buf = useRef<GlintBuffers | null>(null)
  buf.current ??= glintBuffers(FIRST_GLINTS)
  const material = useMemo(glintMaterial, [])
  // The canvas's size each frame, as the far dots'; the GPU's largest point once.
  const fit = useMemo(() => {
    let asked = false
    return (renderer: WebGLRenderer) => {
      sizeDisc(material, renderer.getPixelRatio(), renderer.getSize(canvasSize).y)
      if (asked) return
      asked = true
      const range = renderer.getContext().getParameter(0x846d /* ALIASED_POINT_SIZE_RANGE */) as Float32Array | null
      if (range && range[1]! > 0) material.uniforms.uPointMax!.value = range[1]
    }
  }, [material])

  useLayoutEffect(() => {
    const now = writeGlints(glints, buf.current!)
    buf.current = now
    const p = points.current
    if (!p) return
    if (p.geometry !== now.geometry) p.geometry = now.geometry
    p.visible = glints.length > 0
  }, [glints])

  useEffect(() => () => { buf.current?.geometry.dispose() }, [])
  useEffect(() => () => material.dispose(), [material])

  return <points ref={points} name="far-shard-glints" geometry={buf.current.geometry} material={material} visible={false} frustumCulled={false} renderOrder={DOTS_ORDER} raycast={noRaycast} onBeforeRender={fit} />
}
