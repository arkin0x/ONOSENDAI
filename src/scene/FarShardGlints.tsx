/**
 * FarShardGlints.tsx: one glint for each world shard too small to draw at
 * this zoom (owner, 2026-12-15: "one glint per shard since their geometry
 * won't be drawn (too small to see)").
 *
 * A shard is a glint from the moment it is under 2 px across on screen
 * (owner, 2026-12-17: "the shards are too small to draw at 2^14"): the size
 * cull (scene/farCull.ts) hides its drawing there, from where the camera is
 * now, and the far pass (FarShardDots.tsx) draws its glint in the same frame.
 * Zoomed further out, WorldShards stops mounting it at all (culledForSize: its
 * far cull, TapTarget farCullDoublings, about 22 doublings past its unit) and
 * hands it over itself (culledGlints); the far pass draws both kinds in one
 * draw. A town's kit pieces (unit 0, extents 2 to 46) are under 2 px from a
 * VIEW orbit by about 2^7 to 2^12, so at 2^13 and 2^14 a town is glints, where
 * it used to be plain dots until 2^22. At rest a glint is the far dot: the
 * disc, its mean vertex colour, as wide as its shard is on screen (2 to 4 CSS
 * px), the same glow, fog and headlamp.
 *
 * A hyperjump block's cube (one cell across near the camera, scene/StopCubes)
 * stands round every shard at its port, so a glint inside one is drawn at the
 * cube's near side (blockShells.ts): a lens effect over the block, still
 * behind anything else in front of it.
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
 * Nothing pops. A glint that appears (its shard just too small, or just
 * found), and every glint when the zoom changes (each jumps to a new place on
 * screen), eases its flare in from nothing over GLINT_RAMP_MS: a dot does not
 * turn into a star in one frame. And glints stacked on one spot (a whole town
 * a few pixels across) share one flare: only the first of them has catch
 * lines (groupGlints), so the stack is a point, then a star, then a point, as
 * one glint is, and never a star for good.
 *
 * Every glint is one point in one points draw. The flare is worked out in the
 * vertex shader from where the glint lands on screen, which three's matrices
 * already give, and the time: the one thing written in a frame is the time
 * uniform, whole ms since the list was last written (glintClock; no
 * allocation, and exact however long the view is up). The glints are
 * written in full (with each glint's catch lines, birth time and group) only
 * when WorldShards' own list changes (the anchor, the zoom, the view or the
 * world); a shard hidden or shown again changes its own slot alone, and a
 * hidden shard's glint is moved with it (a landing), only the slots changed
 * sent (FarGlints). The buffers grow by doubling and are never made smaller,
 * so shards coming and going reuse them.
 */

import { BufferAttribute, DynamicDrawUsage, Vector2, type BufferGeometry, type ShaderMaterial, type WebGLRenderer } from 'three'
import { createDiscMaterial, sizeDisc } from './pointDisc'
import { DOT_STEP_PX, DOT_STEPS_MIN, type FarCull, type FarCullEntry } from './farCull'
import { DISC_SIZE_LINE, FAR_SHARD_DOT, dotBuffers, type DotBuffers } from './FarShardDots'
import { glintsRampUntil } from './glintRamp'
import { GLINT_LIFT_GLSL, blockShells } from './blockShells'

/** One shard drawn as a glint: where it stands in the render frame, and its colour (farCull shardColour), 0..1. */
export interface GlintShard {
  key: string
  centre: readonly [number, number, number]
  color: readonly [number, number, number]
  /** Its core's width in steps of DOT_STEP_PX, as its shard is on screen (farCull dotSteps); DOT_STEPS_MIN when not given. */
  steps?: number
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
/**
 * How far a catch line's middle sits from the screen's centre, at most, as a
 * share of how far the screen reaches along the line's normal (its half-width
 * times the aspect along x, 1 along y): so every line crosses the screen at
 * every aspect, a tall phone's included, and every glint can flare.
 */
export const CATCH_OFFSET_MAX = 0.8
/** The weakest catch: a glint's first catch is a full star, its others from this to full. */
export const CATCH_STRENGTH_MIN = 0.45
/** How long a glint's flare takes to ease in after it appears or the zoom changes, ms. */
export const GLINT_RAMP_MS = 350
/** Glints closer together than this on screen, CSS px, share one flare (groupGlints). */
export const GROUP_PX = 4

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
 * that normal, as a share of the screen's reach that way; its half-width; its
 * strength), in screen units where the screen is 2 tall and as wide as its
 * aspect makes it. The first is a full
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
 * (x times the aspect, y; the screen 2 tall) of aspect `aspect` (width over
 * height) with catch lines `a`, `b`, `c` (glintCatches). A line's place is a
 * share of the screen's reach along its normal (|cos| times the aspect plus
 * |sin|), so it crosses the screen at every aspect. Each line gives a smooth bump, its strength where the glint
 * is on the line and 0 from its width out; the bumps combine as lights do
 * (one less the product of what each leaves), so two catching at once never
 * pass 1 and nothing pops. The one source of the rule: the shader is this
 * text, and glintFlare below is held to it by a test (farGlints.test.ts).
 */
export const GLINT_FLARE_GLSL = /* glsl */ `
float glintCatch(vec2 p, vec4 c, float aspect) {
  float reach = abs(cos(c.x)) * aspect + abs(sin(c.x));
  float u = abs(p.x * cos(c.x) + p.y * sin(c.x) - c.y * reach) / c.z;
  return c.w * (1.0 - smoothstep(0.0, 1.0, u));
}
float glintFlare(vec2 p, vec4 a, vec4 b, vec4 c, float aspect) {
  return 1.0 - (1.0 - glintCatch(p, a, aspect)) * (1.0 - glintCatch(p, b, aspect)) * (1.0 - glintCatch(p, c, aspect));
}
`

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

/** GLINT_FLARE_GLSL's glintFlare, for a glint at (`x`, `y`) on a screen of `aspect` with catches `c` (glintCatches). */
export function glintFlare(x: number, y: number, c: ArrayLike<number>, aspect = 1): number {
  let left = 1
  for (let k = 0; k < MAX_CATCHES; k++) {
    const j = k * 4
    const reach = Math.abs(Math.cos(c[j]!)) * aspect + Math.abs(Math.sin(c[j]!))
    const u = Math.abs(x * Math.cos(c[j]!) + y * Math.sin(c[j]!) - c[j + 1]! * reach) / c[j + 2]!
    left *= 1 - c[j + 3]! * (1 - smoothstep(0, 1, u))
  }
  return 1 - left
}

/**
 * How much of its flare a glint `ageMs` old shows: 0 at its birth, all of it
 * from GLINT_RAMP_MS, eased between. The shader's ramp, in its words:
 * smoothstep(0.0, uRampMs, uNow - aBirth).
 */
export function glintRamp(ageMs: number): number {
  return smoothstep(0, GLINT_RAMP_MS, ageMs)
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
  m.uniforms.uNow = { value: 0 }
  m.uniforms.uRampMs = { value: GLINT_RAMP_MS }
  // The blocks' shells, shared with StopCubes, which writes them each frame; the count is set as the glints are drawn.
  m.uniforms.uBlockBoxes = { value: blockShells.boxes }
  m.uniforms.uBlockTurns = { value: blockShells.turns }
  m.uniforms.uBlockCount = { value: 0 }
  const vs = m.vertexShader
    .replace('attribute vec3 aColor;', `attribute vec3 aColor;
  attribute float aSteps;
  attribute vec4 aCatch0;
  attribute vec4 aCatch1;
  attribute vec4 aCatch2;
  attribute float aBirth;
  uniform float uNow;
  uniform float uRampMs;
  uniform float uStarPx;
  uniform float uPointMax;
  varying float vFlare;
  varying float vCorePx;
${GLINT_FLARE_GLSL}
${GLINT_LIFT_GLSL}`)
    .replace(DISC_SIZE_LINE, `float corePx = ${CORE_PX};
    vec4 glintClip = projectionMatrix * mv;
    float flare = 0.0;
    if (glintClip.w > 0.0) {
      vec2 ndc = glintClip.xy / glintClip.w;
      float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
      flare = glintFlare(vec2(ndc.x * aspect, ndc.y), aCatch0, aCatch1, aCatch2, aspect) * smoothstep(0.0, uRampMs, uNow - aBirth);
    }
    vFlare = flare;
    vCorePx = corePx;
    vPx = flare > 0.0 ? max(corePx, min(mix(corePx, uStarPx * uDpr, flare), uPointMax)) : corePx;
    // Over a hyperjump block's cube it stands in (blockShells.ts): drawn at the cube's near side, on the same pixel.
    // A free slot (width 0, FarGlints) is put past the far plane: not drawn.`)
    .replace('gl_Position = projectionMatrix * mv;', 'gl_Position = aSteps > 0.0 ? projectionMatrix * vec4(mv.xyz * glintLift((modelMatrix * vec4(position, 1.0)).xyz), 1.0) : vec4(0.0, 0.0, 2.0, 1.0);')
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
  m.customProgramCacheKey = () => 'far-glints-4'
  return m
}

/**
 * The glints' buffers: the far dots' (dotBuffers), each glint's catch lines
 * and birth time, how many glints were last written, when each shard's glint
 * was born (by key, the glints last written only), and the zoom they were
 * written for.
 */
export interface GlintBuffers extends DotBuffers {
  catches: [Float32Array, Float32Array, Float32Array]
  births: Float32Array
  count: number
  born: Map<string, number>
  /** Whether each shard's glint led its group (had catch lines) when last written: a change is a new birth. */
  led: Map<string, boolean>
  /** performance.now() when last written: the births and the shader's clock count from it (glintClock). */
  base: number
  zoom: unknown
  /** Each glint's group leader as last written in full (groupGlints). */
  lead?: Int32Array
}

export function glintBuffers(capacity: number, from?: Pick<GlintBuffers, 'born' | 'led' | 'base' | 'zoom'>): GlintBuffers {
  const dots = dotBuffers(capacity)
  const catches: [Float32Array, Float32Array, Float32Array] = [new Float32Array(capacity * 4), new Float32Array(capacity * 4), new Float32Array(capacity * 4)]
  catches.forEach((arr, k) => dots.geometry.setAttribute(`aCatch${k}`, new BufferAttribute(arr, 4).setUsage(DynamicDrawUsage)))
  const births = new Float32Array(capacity)
  dots.geometry.setAttribute('aBirth', new BufferAttribute(births, 1).setUsage(DynamicDrawUsage))
  return { ...dots, catches, births, count: 0, born: from?.born ?? new Map(), led: from?.led ?? new Map(), base: from?.base ?? 0, zoom: from?.zoom }
}

/** The attributes the glints write, by name. */
const ATTRS = ['position', 'aColor', 'aSteps', 'aCatch0', 'aCatch1', 'aCatch2', 'aBirth'] as const

/** Where the camera stands when the glints are written, and radians per CSS px at the screen's centre: what groupGlints groups by. */
export interface GlintEye {
  x: number
  y: number
  z: number
  radPerPx: number
}

/** The lowest key first: the order groupGlints makes leaders in. */
function byKey(glints: readonly GlintShard[]): Int32Array {
  const order = Int32Array.from({ length: glints.length }, (_, i) => i)
  order.sort((a, b) => { const ka = glints[a]!.key, kb = glints[b]!.key; return ka < kb ? -1 : ka > kb ? 1 : a - b })
  return order
}

/**
 * Each glint's group leader (its own index when it leads): glints within
 * GROUP_PX of a leader as seen from `eye` (the angle between their directions
 * from the eye) follow it. Glints are taken lowest key first, each following
 * the first leader near enough or else leading, so a group's leader is its
 * lowest key, and the same stack keeps the same leader however the list is
 * ordered or written again. Directions are put on a grid of that angle (cells
 * numbered, every leader in a cell kept), and each glint looks in its own
 * cell and the cells round it, so a stack across a cell's edge is still one
 * group. Only a leader has catch lines (writeGlints), so a stack of glints on
 * one spot flares as one glint. Without an eye every glint leads itself.
 * Worked out when the glints are written, never in a frame.
 */
export function groupGlints(glints: readonly GlintShard[], eye: GlintEye | undefined): Int32Array {
  const n = glints.length
  const lead = new Int32Array(n)
  for (let i = 0; i < n; i++) lead[i] = i
  if (!eye || !(eye.radPerPx > 0) || n < 2) return lead
  const cell = eye.radPerPx * GROUP_PX
  // Cells along each axis of the unit sphere, so a cell's number is exact (under 2^53) in a double.
  const side = 2 * Math.ceil(1 / cell) + 5
  if (!(side ** 3 < Number.MAX_SAFE_INTEGER)) return lead
  const half = (side - 1) / 2
  // Within `cell` of each other: the cosine of the angle between them at least this.
  const near = Math.cos(cell)
  const dirs = new Float64Array(n * 3)
  const cells = new Map<number, number[]>()
  const order = byKey(glints)
  for (let o = 0; o < n; o++) {
    const i = order[o]!
    const c = glints[i]!.centre
    const dx = c[0] - eye.x, dy = c[1] - eye.y, dz = c[2] - eye.z
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (!(len > 0)) continue
    const ux = dx / len, uy = dy / len, uz = dz / len
    dirs[i * 3] = ux; dirs[i * 3 + 1] = uy; dirs[i * 3 + 2] = uz
    const ix = Math.floor(ux / cell) + half, iy = Math.floor(uy / cell) + half, iz = Math.floor(uz / cell) + half
    let found = -1
    for (let a = -1; a <= 1 && found < 0; a++) for (let b = -1; b <= 1 && found < 0; b++) for (let d = -1; d <= 1 && found < 0; d++) {
      const there = cells.get(((ix + a) * side + (iy + b)) * side + (iz + d))
      if (!there) continue
      for (const j of there) if (ux * dirs[j * 3]! + uy * dirs[j * 3 + 1]! + uz * dirs[j * 3 + 2]! >= near) { found = j; break }
    }
    if (found >= 0) { lead[i] = found; continue }
    const own = (ix * side + iy) * side + iz
    const there = cells.get(own)
    if (there) there.push(i)
    else cells.set(own, [i])
  }
  return lead
}

/**
 * The furthest the glints' clock and births reach from the base, ms: far
 * more than an ease (GLINT_RAMP_MS) needs, and small enough to be whole in
 * a float and a 32-bit integer.
 */
export const GLINT_CLOCK_SPAN = 1_000_000

/**
 * The shader's clock (uNow) at `now` (performance.now()): ms since the
 * glints were last written (`base`), whole, and held to GLINT_CLOCK_SPAN. A
 * view up for weeks (the 24/7 stream) keeps it small, so an ease is as exact
 * on its thirtieth day as on its first.
 */
export function glintClock(now: number, base: number): number {
  const t = now - base
  return t < 0 ? 0 : t > GLINT_CLOCK_SPAN ? GLINT_CLOCK_SPAN : t | 0
}

/** No catch line at all: a glint that is not its group's leader. */
const NO_CATCH = new Float32Array([0, 0, 1, 0])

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
 * `glints` written into `buf`: places, colours, widths, catch lines (a
 * group's leader's only, groupGlints from `eye`) and birth times, the used
 * part of each attribute sent, and the draw range set to their count. A glint
 * already there keeps its birth; a new one is born `now` (performance.now()),
 * and so is every glint when `zoom` is not the zoom last written, and one
 * that leads its group now and did not then, or the other way (its catch
 * lines are new to it). Births are written as ms from `now`, the new base of
 * the shader's clock (glintClock).
 * Nothing at all when there were none and are none. Returns the buffers to
 * draw: `buf` itself while the glints fit, new ones of twice the room or more
 * (the old geometry disposed) when they outgrow it.
 */
export function writeGlints(glints: readonly GlintShard[], buf: GlintBuffers, { now = 0, zoom, eye }: { now?: number; zoom?: unknown; eye?: GlintEye } = {}): GlintBuffers {
  const n = glints.length
  if (n === 0 && buf.count === 0) return buf
  if (n > buf.capacity) {
    let capacity = buf.capacity
    while (capacity < n) capacity *= 2
    buf.geometry.dispose()
    buf = glintBuffers(capacity, buf)
  }
  const rezoomed = zoom !== buf.zoom
  buf.zoom = zoom
  const was = buf.born
  const wasLed = buf.led
  const born = new Map<string, number>()
  const led = new Map<string, boolean>()
  buf.base = now
  const births = buf.births
  const lead = groupGlints(glints, eye)
  buf.lead = lead
  let fresh = false
  const pos = buf.positions
  const col = buf.colors
  const sizes = buf.sizes
  const [c0, c1, c2] = buf.catches
  for (let i = 0; i < n; i++) {
    const g = glints[i]!
    const j = i * 3
    pos[j] = g.centre[0]; pos[j + 1] = g.centre[1]; pos[j + 2] = g.centre[2]
    col[j] = g.color[0]; col[j + 1] = g.color[1]; col[j + 2] = g.color[2]
    sizes[i] = g.steps ?? DOT_STEPS_MIN
    const leads = lead[i] === i
    const kept = rezoomed || wasLed.get(g.key) !== leads ? undefined : was.get(g.key)
    const at = kept ?? now
    if (kept === undefined && leads) fresh = true
    born.set(g.key, at)
    led.set(g.key, leads)
    // From the base, held to the clock's span: as whole and as small as the clock.
    births[i] = Math.max(-GLINT_CLOCK_SPAN, at - now)
    const c = leads ? catchesOf(g.key) : null
    const k = i * 4
    c0.set(c ? c.subarray(0, 4) : NO_CATCH, k)
    c1.set(c ? c.subarray(4, 8) : NO_CATCH, k)
    c2.set(c ? c.subarray(8, 12) : NO_CATCH, k)
  }
  buf.born = born
  buf.led = led
  // Frames while one eases in (frameDriver viewBusy).
  if (fresh && n > 0) glintsRampUntil(now + GLINT_RAMP_MS)
  if (n > 0) sendUsed(buf.geometry, n)
  buf.geometry.setDrawRange(0, n)
  buf.count = n
  return buf
}

/**
 * The glints WorldShards works out (farGlintShards: the shards past its size
 * cull, never mounted), the zoom they were worked out for, and a count that
 * moves on each time they are handed over. The far pass (FarShardDots) draws
 * them with the shards it hides itself (FarGlints).
 */
export const culledGlints: { list: readonly GlintShard[]; zoom: unknown; version: number } = { list: [], zoom: undefined, version: 0 }

/** WorldShards hands over its glints for zoom `zoom`; frames run while they are picked up and ease in. */
export function publishCulledGlints(list: readonly GlintShard[], zoom: unknown): void {
  culledGlints.list = list
  culledGlints.zoom = zoom
  culledGlints.version++
  glintsRampUntil(performance.now() + GLINT_RAMP_MS)
}

/** Over this many glints coming or going in one frame, the glints are written again in full (rare: a jump of the camera). */
export const GLINT_CHANGES_MAX = 64

/**
 * The far glints, kept slot by slot (owner, 2026-12-17; review of 0b6c2e42:
 * rebuilding the whole list each frame a shard crossed 2 px cost 24 KB to
 * 830 KB a frame, GC pauses on a phone in the town zooms).
 *
 * Two paths:
 * - The slow one, when WorldShards hands over its glints (the anchor, the
 *   zoom, the view or the world changed), when the clock needs a new base,
 *   when the slots run out, or when more than GLINT_CHANGES_MAX glints come
 *   or go at once: every glint written again in one go (writeGlints), grouped
 *   (groupGlints), compact from slot 0.
 * - The fast one, each frame the size cull's set of hidden world shards
 *   changes: only the shards that came and went. One that is shown again
 *   frees its slot (its width set to 0, which the shader skips); if it led a
 *   group, the lowest key left in the group leads it now and eases its flare
 *   in. Its own star goes at once: its shard is drawn again in that frame (4
 *   px across), as when zooming in hands a glint back, and a fade would keep
 *   a slot alive after its shard is gone. One that is hidden takes a free
 *   slot and joins the group of the first glint within GROUP_PX of it, or
 *   leads itself and eases in. Nothing is grouped again, nothing is sorted,
 *   no list is built; groups follow the camera only on the slow path.
 *
 * Each frame the hidden shards' glints follow their shards (a landing), and
 * only the slots that changed are sent, merged with any not sent yet (three
 * sends nothing for points it does not draw, so the points are drawn while
 * any slot is in use: `slots`). A frame where nothing changed writes and
 * allocates nothing.
 */
export class FarGlints {
  buf: GlintBuffers
  /** Each slot's shard key, or null when free. */
  private keys: Array<string | null> = []
  /** Each slot's hidden shard (its size cull entry), or null: free, or one of WorldShards' own glints. */
  private owners: Array<FarCullEntry | null> = []
  /** Each slot's group leader (its own slot when it leads). */
  private lead: Int32Array
  private free: Int32Array
  private freeCount = 0
  /** Slots in use, and the end of the used part (the draw range). */
  used = 0
  private high = 0
  /** WorldShards' own glints' keys as last written in full: a hidden shard among them is drawn already. */
  private culledKeys = new Set<string>()
  private version = -1
  /** The slots changed this frame, in all their attributes, in place, and in width. */
  private lo = 0
  private hi = -1
  private posLo = 0
  private posHi = -1
  private sizeLo = 0
  private sizeHi = -1

  constructor(capacity = FIRST_GLINTS) {
    this.buf = glintBuffers(capacity)
    this.lead = new Int32Array(capacity)
    this.free = new Int32Array(capacity)
  }

  /** One frame, after the size cull's (`cull`): see the class. Returns the buffers to draw. */
  frame(cull: Pick<FarCull, 'entries' | 'glintsChanged'>, eye: GlintEye, now: number): GlintBuffers {
    if (this.version !== culledGlints.version) return this.rebuild(cull, eye, now)
    if (cull.glintsChanged) {
      if (now - this.buf.base > GLINT_CLOCK_SPAN / 2 || this.changes(cull) > GLINT_CHANGES_MAX) return this.rebuild(cull, eye, now)
      if (!this.update(cull, eye, now)) return this.rebuild(cull, eye, now)
    }
    this.move()
    this.flush()
    return this.buf
  }

  /** How many hidden shards came or went since the last frame. */
  private changes(cull: Pick<FarCull, 'entries'>): number {
    let n = 0
    for (let i = 0; i < this.high; i++) {
      const e = this.owners[i]
      if (e && (!e.dotted || e.glintSlot !== i)) n++
    }
    const list = cull.entries
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!
      if (e.glint && e.dotted && e.glintSlot < 0 && e.at && !this.culledKeys.has(e.key)) n++
    }
    return n
  }

  /** Every glint written again: the hidden shards', then WorldShards' own not among them. Allocates; never in a steady frame. */
  private rebuild(cull: Pick<FarCull, 'entries'>, eye: GlintEye, now: number): GlintBuffers {
    const list: GlintShard[] = []
    const owners: Array<FarCullEntry | null> = []
    const hidden = new Set<string>()
    for (const e of cull.entries) {
      const p = e.at?.position
      if (!e.glint || !e.dotted || !p) continue
      hidden.add(e.key)
      list.push({ key: e.key, centre: [p.x, p.y, p.z], color: [e.r, e.g, e.b], steps: e.dotSteps })
      owners.push(e)
    }
    for (const g of culledGlints.list) if (!hidden.has(g.key)) { list.push(g); owners.push(null) }
    // Each glint's birth and group as they stand now (the fast path keeps them in the slots alone), so writeGlints keeps them.
    const born = new Map<string, number>(), led = new Map<string, boolean>()
    for (let i = 0; i < this.high; i++) {
      const k = this.keys[i]
      if (k === null || k === undefined) continue
      born.set(k, this.buf.base + this.buf.births[i]!)
      led.set(k, this.lead[i] === i)
      const e = this.owners[i]
      if (e && e.glintSlot === i) e.glintSlot = -1
    }
    if (this.high > 0) { this.buf.born = born; this.buf.led = led }
    const buf = writeGlints(list, this.buf, { now, zoom: culledGlints.zoom, eye })
    this.buf = buf
    const n = list.length
    if (this.lead.length < buf.capacity) { this.lead = new Int32Array(buf.capacity); this.free = new Int32Array(buf.capacity) }
    this.keys.length = n
    this.owners.length = n
    this.culledKeys.clear()
    for (let i = 0; i < n; i++) {
      this.keys[i] = list[i]!.key
      const e = owners[i]!
      this.owners[i] = e
      if (e) e.glintSlot = i
      else this.culledKeys.add(list[i]!.key)
      this.lead[i] = buf.lead ? buf.lead[i]! : i
    }
    this.freeCount = 0
    this.used = n
    this.high = n
    this.version = culledGlints.version
    this.hi = this.posHi = this.sizeHi = -1
    return buf
  }

  /** The fast path: frees the slots of shards shown again and fills slots for shards hidden. False when the slots ran out. */
  private update(cull: Pick<FarCull, 'entries'>, eye: GlintEye, now: number): boolean {
    for (let i = 0; i < this.high; i++) {
      const e = this.owners[i]
      if (e && (!e.dotted || e.glintSlot !== i)) this.release(i, now)
    }
    const list = cull.entries
    for (let k = 0; k < list.length; k++) {
      const e = list[k]!
      if (!e.glint || !e.dotted || e.glintSlot >= 0 || !e.at || this.culledKeys.has(e.key)) continue
      const i = this.freeCount > 0 ? this.free[--this.freeCount]! : this.high < this.buf.capacity ? this.high++ : -1
      if (i < 0) return false
      this.place(i, e, eye, now)
    }
    if (this.buf.geometry.drawRange.count !== this.high) this.buf.geometry.setDrawRange(0, this.high)
    this.buf.count = this.high
    return true
  }

  /** Slot `i` given up: its width 0 (not drawn), and its group handed to the lowest key left in it if it led. */
  private release(i: number, now: number): void {
    const e = this.owners[i]
    if (e && e.glintSlot === i) e.glintSlot = -1
    this.keys[i] = null
    this.owners[i] = null
    this.buf.sizes[i] = 0
    this.mark(i)
    this.free[this.freeCount++] = i
    this.used--
    if (this.lead[i] !== i) return
    let next = -1
    for (let j = 0; j < this.high; j++) {
      const kj = this.keys[j]
      if (kj !== null && this.lead[j] === i && (next < 0 || kj < this.keys[next]!)) next = j
    }
    if (next < 0) return
    for (let j = 0; j < this.high; j++) if (this.keys[j] !== null && this.lead[j] === i) this.lead[j] = next
    this.leads(next, now)
  }

  /** Slot `i` leads its group from `now`: its catch lines, its flare easing in. */
  private leads(i: number, now: number): void {
    const key = this.keys[i]!
    const c = catchesOf(key)
    const k = i * 4
    this.buf.catches[0].set(c.subarray(0, 4), k)
    this.buf.catches[1].set(c.subarray(4, 8), k)
    this.buf.catches[2].set(c.subarray(8, 12), k)
    this.buf.births[i] = now - this.buf.base
    this.mark(i)
    glintsRampUntil(now + GLINT_RAMP_MS)
  }

  /** A hidden shard's glint in slot `i`: where it is, its colour and width, and its group (that of the first glint within GROUP_PX, or its own). */
  private place(i: number, e: FarCullEntry, eye: GlintEye, now: number): void {
    const b = this.buf
    const p = e.at!.position
    const j = i * 3
    b.positions[j] = p.x; b.positions[j + 1] = p.y; b.positions[j + 2] = p.z
    b.colors[j] = e.r; b.colors[j + 1] = e.g; b.colors[j + 2] = e.b
    b.sizes[i] = e.dotSteps
    this.keys[i] = e.key
    this.owners[i] = e
    e.glintSlot = i
    this.used++
    let leader = -1
    if (eye.radPerPx > 0) {
      const near = Math.cos(eye.radPerPx * GROUP_PX)
      let dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (len > 0) {
        dx /= len; dy /= len; dz /= len
        const pos = b.positions
        for (let o = 0; o < this.high; o++) {
          if (o === i || this.keys[o] === null || this.keys[o] === undefined) continue
          const ox = pos[o * 3]! - eye.x, oy = pos[o * 3 + 1]! - eye.y, oz = pos[o * 3 + 2]! - eye.z
          const ol = Math.sqrt(ox * ox + oy * oy + oz * oz)
          if (ol > 0 && (dx * ox + dy * oy + dz * oz) / ol >= near) { leader = this.lead[o]!; break }
        }
      }
    }
    if (leader >= 0) {
      this.lead[i] = leader
      const k = i * 4
      b.catches[0].set(NO_CATCH, k)
      b.catches[1].set(NO_CATCH, k)
      b.catches[2].set(NO_CATCH, k)
      b.births[i] = now - b.base
      this.mark(i)
    } else {
      this.lead[i] = i
      this.leads(i, now)
    }
  }

  /** Each hidden shard's glint moved to where its shard is now, and sized as it is on screen. */
  private move(): void {
    const pos = this.buf.positions
    const sizes = this.buf.sizes
    for (let i = 0; i < this.high; i++) {
      const e = this.owners[i]
      const p = e?.at?.position
      if (!e || !p) continue
      const j = i * 3
      if (pos[j] !== Math.fround(p.x) || pos[j + 1] !== Math.fround(p.y) || pos[j + 2] !== Math.fround(p.z)) {
        pos[j] = p.x; pos[j + 1] = p.y; pos[j + 2] = p.z
        if (i < this.posLo || this.posHi < 0) this.posLo = i
        this.posHi = i
      }
      if (sizes[i] !== e.dotSteps) {
        sizes[i] = e.dotSteps
        if (i < this.sizeLo || this.sizeHi < 0) this.sizeLo = i
        this.sizeHi = i
      }
    }
  }

  private mark(i: number): void {
    if (this.hi < 0 || i < this.lo) this.lo = i
    if (i > this.hi) this.hi = i
  }

  /** Sends the slots changed this frame: one range per attribute, nothing when nothing changed. */
  private flush(): void {
    const g = this.buf.geometry
    if (this.hi >= 0) for (const name of ATTRS) sendRange(g, name, this.lo, this.hi)
    if (this.posHi >= 0 && (this.hi < 0 || this.posLo < this.lo || this.posHi > this.hi)) sendRange(g, 'position', this.hi < 0 ? this.posLo : Math.min(this.lo, this.posLo), Math.max(this.hi, this.posHi))
    if (this.sizeHi >= 0 && (this.hi < 0 || this.sizeLo < this.lo || this.sizeHi > this.hi)) sendRange(g, 'aSteps', this.hi < 0 ? this.sizeLo : Math.min(this.lo, this.sizeLo), Math.max(this.hi, this.sizeHi))
    this.hi = this.posHi = this.sizeHi = -1
  }

  /** The end of the used part: the points are drawn while it is over 0, so freed slots are sent too. */
  get slots(): number {
    return this.high
  }

  /** Slot `i`'s key, or null (for the tests). */
  keyAt(i: number): string | null {
    return this.keys[i] ?? null
  }

  /** Slot `i`'s leader (for the tests). */
  leaderOf(i: number): number {
    return this.lead[i]!
  }
}

/** Each attribute's one update range, reused frame to frame (BufferAttribute.addUpdateRange makes a new one each call). */
const ranges = new WeakMap<BufferAttribute, { start: number; count: number }>()

/** Sends slots `lo` to `hi` of attribute `name`, and only those. */
function sendRange(geometry: BufferGeometry, name: string, lo: number, hi: number): void {
  const attr = geometry.getAttribute(name) as BufferAttribute
  let r = ranges.get(attr)
  if (!r) ranges.set(attr, (r = { start: 0, count: 0 }))
  let start = lo * attr.itemSize
  let end = (hi + 1) * attr.itemSize
  // Ranges not sent yet (three sends them, then clears them, only while the points are drawn): merged in, never dropped.
  const list = attr.updateRanges
  for (let k = 0; k < list.length; k++) {
    const p = list[k]!
    if (p.start < start) start = p.start
    if (p.start + p.count > end) end = p.start + p.count
  }
  r.start = start
  r.count = end - start
  if (list.length !== 1 || list[0] !== r) { list.length = 0; list.push(r) }
  attr.needsUpdate = true
}

/**
 * What the glints set as they are drawn: the canvas's size (as the disc's),
 * the ramp's clock (whole ms from the last write, glintClock), how many
 * block shells there are (blockShells.ts), and once, the GPU's largest point.
 */
export function glintFitter(material: ShaderMaterial, glints: { readonly current: FarGlints | null }): (renderer: WebGLRenderer) => void {
  let asked = false
  const clock = material.uniforms.uNow!
  const shells = material.uniforms.uBlockCount!
  return (renderer: WebGLRenderer) => {
    sizeDisc(material, renderer.getPixelRatio(), renderer.getSize(canvasSize).y)
    clock.value = glintClock(performance.now(), glints.current?.buf.base ?? 0)
    shells.value = blockShells.count
    if (asked) return
    asked = true
    const range = renderer.getContext().getParameter(0x846d /* ALIASED_POINT_SIZE_RANGE */) as Float32Array | null
    if (range && range[1]! > 0) material.uniforms.uPointMax!.value = range[1]
  }
}

/** The canvas's CSS size, read into one vector. */
const canvasSize = new Vector2()
