/**
 * flarePlume.ts - a beacon flare's plume, made cheap (owner's rulings of
 * 2026-12-11; the look is the design page flare-colors/index.html, rev 6).
 *
 * A plume is three draws, whatever its block: the stick (one small mesh),
 * one Points (sparks, glyphs, phosphenes, particles) and one Mesh of quads
 * (the beam, the haze, the fog, the fan of light lines, and each effect's
 * own: rings, static, the cross, the beam of light, lightning, gold cubes).
 * Every quad and point is placed and moved in its shader from a handful of
 * uniforms: nothing is written per frame but those. One program each for
 * every flare (the effect is a uniform, never a define), so a second flare
 * compiles nothing.
 *
 * Units are gibsons in the flare's own frame (scene/Flares.tsx sets it from
 * the flare's cell, TerrainLayer originMatrix): y up, the stick's cell
 * spanning 0..1, the column FLARE_H tall. The page's column is 220 px for
 * 100 gibsons; its sizes are carried over at that rate (0.4545 gibson a
 * pixel), its counts tripled for depth (a column is round here, flat there).
 *
 * The light lines, the haze, the beam and the bolts face the camera (they
 * are drawn in view space, turned about the column), as the page draws them
 * flat: from any side the fan is a fan. The fog, the rings and the lens are
 * flat on the ground plane, as the page's ellipses stand for.
 *
 * Blending is premultiplied: light adds (alpha 0), and the few dark things
 * (Voidpearl's sparks and pit) cover what is behind them (alpha up to 1).
 *
 * Each material is drawn twice, split by the face stencil (shardFaces.ts
 * ADDITIVE_OFF_FACES / ADDITIVE_OVER_FACES): off the faces exactly as above;
 * over a tagged face (a shard's, or TERRAIN's rock) the same colour with the
 * alpha under it kept, so the face keeps its tag. The light's faint alpha
 * (LIT_ALPHA) erased it: the rock behind the fog, the haze or the beam bloomed,
 * and on a compositor that clamps colour to alpha it showed dark, cut off
 * along the fog's flat edge (owner, 2026-12-11: "something is cutting the chunk").
 */

import { BufferGeometry, Color, CustomBlending, DoubleSide, EqualStencilFunc, Float32BufferAttribute, NotEqualStencilFunc, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Uint16BufferAttribute, Uint32BufferAttribute, Vector4, ZeroFactor, type Texture } from 'three'
import { fxIndex, sparkCount, type FlareLook } from '../lib/flare/flareLook'
import { BOX_TRIANGLES, FLARE_PARTS, FLARE_TOP, paintOf } from '../lib/flare/flareModel'
import { RING_PLAIN } from '../lib/glyphRing'
import { ATLAS_COLS } from './glyphAtlas'
import { FACE_TAG_STENCIL } from './shardFaces'

/** Gibsons to the design page's pixel: its 220 px column stands for 100. */
const PX = 100 / 220
/** The column's height, gibsons: the page's 200 px beam. */
export const FLARE_H = 91
/** Where the plume rises from in the flare's cell: its striker cap's tip (lib/flare/flareModel.ts FLARE_TOP, in eighths). */
export const PLUME_BASE: readonly [number, number, number] = [0.5, FLARE_TOP / 8, 0.5]

/** Point roles (the `aRole` attribute). */
export const ROLE = { spark: 0, glyph: 1, phosphene: 2, intro: 4, jet: 5, fuse: 7, swarm: 9 } as const
/** Quad kinds (the `aKind` attribute). */
export const KIND = { fan: 0, beam: 1, haze: 2, fog: 3, bloom: 4, staticTv: 5, jet: 6, arm: 7, fuseGlow: 8, pure: 9, pit: 10, chronoRing: 11, bolt: 12, cube: 13, ring: 14 } as const

/** Fx numbers, as fxIndex gives them. */
const FX = { none: 0, heartbeat: 1, void: 2, auroric: 3, echo: 4, static: 5, singularity: 6, relic: 7, genesis: 8 } as const

/** Glowcore's ring slots, at most this many at once. */
export const RING_SLOTS = 6
/** Chronite's rings (design rev 7). */
export const CHRONO_RINGS = 64
/** The per-effect data each flare's shaders read: Glowcore's rings, Chronite's turns, Genesis's cubes and bolts. */
export const DATA_SLOTS = 96
/** Genesis's bolts drawn at once, and points to a bolt (design rev 7: conduit lightning, one strike every 140 to 360 ms). */
export const BOLTS = 2
export const BOLT_POINTS = 32
/** Genesis's cubes (rev 7: 18, half up the centre, half thrown wide), and where their bolts start in the data. */
export const CUBES = 18
export const BOLT_DATA = CUBES
/** Singularity's opening, s (the page's cycle), and its particles. */
export const INTRO_S = 3.6
const INTRO_PARTS = 64
const SWARM_PARTS = 72
/** The fuse's sparks while the work runs. */
const FUSE_SPARKS = 48

/** A seeded random, so a flare's plume is the same every time it is built. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** How many points of each role a look draws. */
export function pointCounts(look: FlareLook): Partial<Record<keyof typeof ROLE, number>> {
  const fx = fxIndex(look)
  if (fx === FX.static) return { glyph: 75, phosphene: 30 }
  // The swarm's particles three times each: the particle and two streaks behind it as it is consumed (rev 7).
  if (fx === FX.singularity) return { intro: INTRO_PARTS, swarm: SWARM_PARTS * 3 }
  if (fx === FX.echo) return {}
  if (fx === FX.relic) return { spark: 54, jet: 54 }
  if (fx === FX.genesis) return { spark: 90 }
  if (fx === FX.heartbeat) return { spark: 216 }
  if (fx === FX.void) return { spark: 132 }
  if (fx === FX.auroric) return { spark: 360 }
  return { spark: sparkCount(look) }
}

/** The plume's points: sparks and the rest, each with its seeds. The fuse's sparks are always there, drawn only while it mines. */
export function plumePoints(look: FlareLook, seed: number): BufferGeometry {
  const r = rng(seed)
  const counts = pointCounts(look)
  const roles: number[] = []
  const idx: number[] = []
  const seeds: number[] = []
  const add = (role: number, n: number): void => {
    for (let i = 0; i < n; i++) { roles.push(role); idx.push(i); seeds.push(r(), r(), r(), r()) }
  }
  add(ROLE.fuse, FUSE_SPARKS)
  for (const [k, n] of Object.entries(counts)) add(ROLE[k as keyof typeof ROLE], n ?? 0)
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array(roles.length * 3), 3))
  g.setAttribute('aRole', new Float32BufferAttribute(roles, 1))
  g.setAttribute('aIdx', new Float32BufferAttribute(idx, 1))
  g.setAttribute('aSeed', new Float32BufferAttribute(seeds, 4))
  return g
}

/** One quad: four corners, its kind, its index and two vectors of numbers. */
interface QuadOut { corner: number[]; kind: number[]; idx: number[]; p: number[]; q: number[]; r: number[]; index: number[] }
function quad(o: QuadOut, kind: number, i: number, p: readonly number[], q: readonly number[] = [0, 0, 0, 0], r: readonly number[] = [0, 0, 0, 0]): void {
  const base = o.kind.length
  for (const [cx, cy] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
    o.corner.push(cx, cy); o.kind.push(kind); o.idx.push(i); o.p.push(...p); o.q.push(...q); o.r.push(...r)
  }
  o.index.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

/** A Chronite ring: its arcs (up to three, as turns 0..1 from a start), radius and thickness (gibsons, at scale 1), brightness, brass or silver, and its tick (turns, signed). */
export interface ChronoRing { arcs: Array<[number, number]>; radius: number; thick: number; bright: number; brass: boolean; step: number }

/** Chronite's rings, the page's generator's own (rev 7): 1 to 3 arcs of 30 to 250 degrees, 12 to 42 px across a half, 0.7 to 2 px thick, one in five brass, each ticking 12 to 45 degrees, about a third the other way. */
export function chronoRings(seed: number): ChronoRing[] {
  const r = rng(seed ^ 0x51ed)
  return Array.from({ length: CHRONO_RINGS }, (_, i) => {
    const n = 1 + Math.floor(r() * 3)
    const arcs: Array<[number, number]> = []
    let at = r() * 360
    for (let k = 0; k < n; k++) {
      const len = 30 + r() * (n === 1 ? 220 : 110)
      arcs.push([(at % 360) / 360, (at % 360 + Math.min(len, 359)) / 360])
      at += len + 20 + r() * 60
    }
    while (arcs.length < 3) arcs.push([0, 0])
    const step = ((12 + r() * 33) * (r() < 0.35 ? -1 : 1)) / 360
    return { arcs, radius: (12 + r() * 30) * PX, thick: (0.7 + r() * 1.3) * PX, bright: 0.4 + r() * 0.6, brass: i % 5 === 2, step }
  })
}


/** The plume's quads, for a look: only those its effect draws. */
export function plumeQuads(look: FlareLook, seed: number): BufferGeometry {
  const fx = fxIndex(look)
  const o: QuadOut = { corner: [], kind: [], idx: [], p: [], q: [], r: [], index: [] }
  // Fuse glow, always (drawn only while it mines).
  quad(o, KIND.fuseGlow, 0, [0.4, 0, 0, 0])
  // Fog at the foot, the haze and the beam: every flare.
  quad(o, KIND.fog, 0, [43, 0, 0, 0])
  quad(o, KIND.haze, 0, [look.rare ? 50 : 32, look.rare ? 0.7 : 0.6, 0, 0])
  quad(o, KIND.beam, 0, [0, 0.9, 0.55, 0])
  if (look.rare) {
    // The fan: five lines, 15 degrees each way, brightest and widest in the middle (page: 5 / 2.5 / 1.5 px).
    const gold = fx === FX.genesis
    const chrono = fx === FX.echo
    const widths = gold ? [1.1, 1.6, 3.2, 1.6, 1.1] : chrono ? [0.7, 1.1, 2.3, 1.1, 0.7] : fx === FX.void ? [0.7, 1.1, 3.6, 1.1, 0.7] : [0.7, 1.1, 2.3, 1.1, 0.7]
    const alphas = gold ? [0.4, 0.6, 0.95, 0.6, 0.4] : chrono ? [0.22, 0.32, 0.85, 0.32, 0.22] : fx === FX.static ? [0.32, 0.32, 0.55, 0.32, 0.32] : [0.26, 0.45, 0.85, 0.45, 0.26]
    for (let i = 0; i < 5; i++) quad(o, KIND.fan, i, [((i - 2) * 7.5 * Math.PI) / 180, widths[i], alphas[i], 0])
  }
  if (fx === FX.heartbeat) for (let i = 0; i < RING_SLOTS; i++) quad(o, KIND.ring, i, [0, 0, 3 + i, 0])
  if (fx === FX.void) quad(o, KIND.pit, 0, [9, 0, 0, 0])
  if (fx === FX.echo) {
    quad(o, KIND.bloom, 0, [32, FLARE_H - 8, 2, 0.22])
    chronoRings(seed).forEach((c, i) => quad(o, KIND.chronoRing, i, [c.arcs[0][0], c.arcs[0][1], c.arcs[1][0], c.arcs[1][1]], [c.arcs[2][0], c.arcs[2][1], c.radius, c.thick], [c.bright, c.brass ? 1 : 0, 0, 0]))
  }
  // Gibsonite's static: a faint cloud low round the foot, soft on every side (owner, 2026-12-11: "the white fuzz at the
  // bottom is a bit too much", "the flat bottom of the static makes this look cheap").
  if (fx === FX.static) quad(o, KIND.staticTv, 0, [13, 11, 0, 0])
  if (fx === FX.singularity) {
    quad(o, KIND.ring, 0, [25, 0.7, 0, 0.9])
    quad(o, KIND.ring, 1, [34, 0.7, 1, 0.3])
    quad(o, KIND.ring, 2, [13.6, 0.9, 2, 0.9])
    quad(o, KIND.bloom, 0, [20, 0, 0, 1])
    quad(o, KIND.pure, 0, [1.8, 0, 0, 0])
  }
  if (fx === FX.relic) {
    quad(o, KIND.jet, 0, [58, 1.4, 0, 0])
    quad(o, KIND.arm, 0, [1.8, 0, 0, 0])
    quad(o, KIND.bloom, 0, [4, FLARE_H * 0.75, 3, 1])
  }
  if (fx === FX.genesis) {
    quad(o, KIND.bloom, 0, [20, FLARE_H - 4, 1, 1])
    for (let b = 0; b < BOLTS; b++) for (let k = 0; k < BOLT_POINTS - 1; k++) quad(o, KIND.bolt, b, [b, k, 0, 0])
    const r = rng(seed ^ 0xc0be)
    for (let c = 0; c < CUBES; c++) {
      // The page's cubes: 6 to 9.5 px (2.7 to 4.3 gibsons), spinning in 0.45 to 0.85 s, tilted up to 90 degrees.
      const p2 = [(6 + r() * 3.5) * PX, 0.45 + r() * 0.4, r() * 1.5708]
      for (let f = 0; f < 6; f++) quad(o, KIND.cube, c, [f, ...p2])
    }
  }
  const g = new BufferGeometry()
  const n = o.kind.length
  g.setAttribute('position', new Float32BufferAttribute(new Float32Array(n * 3), 3))
  g.setAttribute('aCorner', new Float32BufferAttribute(o.corner, 2))
  g.setAttribute('aKind', new Float32BufferAttribute(o.kind, 1))
  g.setAttribute('aIdx', new Float32BufferAttribute(o.idx, 1))
  g.setAttribute('aP', new Float32BufferAttribute(o.p, 4))
  g.setAttribute('aQ', new Float32BufferAttribute(o.q, 4))
  g.setAttribute('aR', new Float32BufferAttribute(o.r, 4))
  g.setIndex(n > 65535 ? new Uint32BufferAttribute(o.index, 1) : new Uint16BufferAttribute(o.index, 1))
  return g
}

const COMMON = /* glsl */ `
uniform float uTime;
uniform float uIntro;
uniform float uK;
uniform float uPx;
uniform float uH;
uniform float uFx;
uniform float uMining;
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uThird;
uniform float uPulse;
uniform vec4 uData[${DATA_SLOTS}];
float h1(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec3 hue(float h) { return clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); }
// Singularity's opening, 0..1 through its one cycle, then 1 for good.
float introP() { return clamp(uIntro / ${INTRO_S.toFixed(1)}, 0.0, 1.0); }
// Its beat of darkness (the page's dimbeat), and the fan's (fanbeat).
float dimBeat() {
  if (uFx != 6.0) return 1.0;
  float p = introP();
  if (p >= 1.0) return 0.85;
  if (p < 0.46) return 0.5;
  if (p < 0.48) return mix(0.5, 0.05, (p - 0.46) / 0.02);
  if (p < 0.62) return 0.05;
  if (p < 0.70) return mix(0.05, 0.85, (p - 0.62) / 0.08);
  return 0.85;
}
// The column's up and across, in view space, at its foot and top (the frame's matrix brings gibsons to view).
vec3 viewAt(vec3 p) { return (modelViewMatrix * vec4(p, 1.0)).xyz; }
// Pixels to view units at a depth: for a floor on how thin a line may be.
float pxToView(float px, float z) { return px * max(-z, 1e-4) / uPx; }
`

const POINTS_VERT = /* glsl */ `
${COMMON}
attribute float aRole;
attribute float aIdx;
attribute vec4 aSeed;
varying vec3 vCol;
varying float vAlpha;
varying float vRole;
varying float vGlyph;
varying float vSquash;
varying float vGlitch;
varying float vDark;
void main() {
  vec3 base = vec3(${PLUME_BASE[0]}, ${PLUME_BASE[1]}, ${PLUME_BASE[2]});
  vec3 p = base;
  float size = 1.0;
  float a = 0.0;
  vec3 col = uColor;
  vRole = aRole;
  vGlyph = 0.0;
  vSquash = 1.0;
  vGlitch = 0.0;
  vDark = 0.0;
  bool viewSpace = false;
  vec3 vp = vec3(0.0);
  if (aRole == 7.0) {
    // The lit fuse: short sputtering sparks off the cap, white to the flare's colour.
    if (uMining > 0.5) {
      float life = mix(0.35, 0.7, aSeed.x);
      float t = fract(uTime / life + aSeed.y);
      float cyc = floor(uTime / life + aSeed.y);
      float ang = h1(aIdx * 7.1 + cyc) * 6.2832;
      float up = mix(0.9, 2.2, h1(aIdx * 3.3 + cyc * 1.7));
      float out1 = mix(0.3, 1.1, h1(aIdx * 5.9 + cyc * 2.3));
      p = base + vec3(cos(ang) * out1 * t, up * t - 2.4 * t * t, sin(ang) * out1 * t);
      size = mix(0.07, 0.15, aSeed.z) * (1.0 - 0.6 * t);
      a = (1.0 - t) * step(0.15, h1(aIdx + cyc * 9.1));
      col = mix(vec3(1.0, 0.95, 0.8), mix(vec3(1.0, 0.55, 0.15), uColor, 0.5), t);
    }
  } else if (uMining > 0.5) {
    a = 0.0;
  } else if (aRole == 0.0) {
    // A spark climbing the column (the page's rise: 196 px, drifting, shrinking to .45); Voidpearl's fall into the foot.
    bool relic = uFx == 7.0;
    float d = mix(2.6, 4.2, aSeed.x) * (relic ? 1.8 : 1.0);
    float t = fract(uTime / d + aSeed.y);
    float e = 1.0 - pow(1.0 - t, 1.6);
    float ang = aSeed.z * 6.2832 + t * 1.3;
    float r0 = aSeed.w * 6.0;
    float drift = (h1(aIdx * 1.7) - 0.5) * 14.0;
    float y = uFx == 2.0 ? (1.0 - t * t * (3.0 - 2.0 * t)) * 89.0 : e * 89.0;
    p = base + vec3(cos(ang) * (r0 + drift * t), y, sin(ang) * (r0 + drift * t));
    if (relic) p.x += sin(uTime * 1.3 + aSeed.x * 20.0) * 2.2 * t;
    size = mix(0.9, 1.9, h1(aIdx * 2.9)) * mix(1.0, 0.45, t);
    a = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.7, 1.0, t));
    if (uFx == 3.0) col = hue(fract(aSeed.x + uTime / 4.0 + t * 0.3));
    if (uFx == 2.0) { vDark = 1.0; size += 0.7; }
    if (relic) {
      size = mix(2.4, 4.0, aSeed.w);
      a *= 0.75 + 0.25 * sin(uTime * 11.0 + aIdx);
      if (aSeed.z > 0.7) { col = vec3(1.0); size *= 0.6; }
      // The arm above the cross burns brighter.
      if (y > uH * 0.75) a *= 1.5;
    }
    if (uFx == 1.0) {
      // A ring passing makes the sparks flare.
      float boost = 0.0;
      for (int i = 0; i < ${RING_SLOTS}; i++) boost += uData[i].z * (1.0 - smoothstep(0.0, 6.0, abs(y - uData[i].x)));
      a = min(1.0, a * (1.0 + 2.5 * boost));
      size *= 1.0 + 0.6 * boost;
    }
    if (uFx == 8.0) col = mix(uColor, uAccent, 0.35);
  } else if (aRole == 1.0) {
    // Gibsonite's band: 15 rows of five, each rising 80 gibsons in 6 s from 20 up, turning 540 degrees as it rises.
    float row = floor(aIdx / 5.0);
    float c = mod(aIdx, 5.0);
    float t = fract(uTime / 6.0 + row / 15.0);
    float th = t * 9.4248;
    vec3 dir = vec3(cos(th), 0.0, sin(th));
    p = base + vec3(0.0, 20.0 + t * 80.0, 0.0) + dir * (c - 2.0) * 5.45;
    // Glitch: now and then a jump sideways with a split of cyan and magenta (the page's gglitch).
    float gd = mix(2.0, 3.8, aSeed.x);
    float gp = fract(uTime / gd + aSeed.y);
    vGlitch = gp > 0.86 && gp < 0.93 ? 1.0 : 0.0;
    if (gp > 0.87 && gp < 0.9) p += dir * 1.4;
    else if (gp > 0.9 && gp < 0.92) p -= dir * 1.4;
    // A glyph changes now and then: one of the ring's own, a block shade now and then (the page's 6%).
    float step1 = floor(uTime / mix(1.6, 4.0, aSeed.z) + aSeed.w * 7.0);
    float hg = h1(aIdx * 13.7 + step1 * 3.1);
    float hb = h1(aIdx * 5.3 + step1 * 7.7);
    vGlyph = hb < 0.06 ? ${RING_PLAIN}.0 + floor(hg * 3.0) : floor(hg * ${RING_PLAIN}.0);
    size = 5.45;
    a = t < 0.06 ? t / 0.06 * 0.95 : t < 0.75 ? mix(0.95, 0.8, (t - 0.06) / 0.69) : mix(0.8, 0.0, (t - 0.75) / 0.25);
    col = aSeed.w > 0.85 ? uAccent : uColor;
    // Turned edge-on, a glyph narrows, as the page's rotateY does; from behind it reads mirrored.
    vec3 vd = normalize((modelViewMatrix * vec4(dir, 0.0)).xyz);
    vSquash = vd.x;
  } else if (aRole == 2.0) {
    // A silver phosphene, anywhere up the stream, flickering (the page's phos).
    float fl = mix(1.2, 3.2, aSeed.x);
    float f = fract(uTime / fl + aSeed.y);
    a = f > 0.3 && f < 0.38 ? 1.0 : f > 0.62 && f < 0.7 ? 0.7 : 0.0;
    float ang = aSeed.z * 6.2832;
    float rr = aSeed.w * 14.0;
    p = base + vec3(cos(ang) * rr, 4.0 + h1(aIdx * 3.7) * 86.0, sin(ang) * rr);
    size = 1.6;
    col = uAccent;
  } else if (aRole == 4.0) {
    // Singularity's opening: drawn in from far out, spiralling, sinking into the core by 46% of the cycle.
    float p0 = introP();
    float st = aSeed.x * 0.12;
    float s = clamp((p0 - st) / (0.46 - st), 0.0, 1.0);
    float rad = mix(36.0, 70.0, aSeed.y);
    float hh = mix(10.0, 70.0, aSeed.z);
    float turn = aSeed.w * 6.2832 + s * 8.03;
    float rr = rad * (s < 0.48 ? mix(1.0, 0.68, s / 0.48) : s < 0.78 ? mix(0.68, 0.3, (s - 0.48) / 0.3) : mix(0.3, 0.0, (s - 0.78) / 0.22));
    float y = hh * (1.0 - s * s * (3.0 - 2.0 * s));
    p = base + vec3(cos(turn) * rr, y, sin(turn) * rr);
    size = mix(1.0, 2.0, h1(aIdx * 4.1)) * (s < 0.5 ? mix(0.7, 1.0, s * 2.0) : mix(1.15, 0.6, (s - 0.5) * 2.0));
    a = p0 >= 0.48 || uIntro <= 0.0 ? 0.0 : smoothstep(st, st + 0.07, p0);
    col = vec3(1.0, 1.0, 1.0);
  } else if (aRole == 9.0) {
    // Singularity's swarm (rev 7), once the beam stands: each particle on an even slot of its own 2.3 to 2.8 s cycle,
    // plunging faster and faster down a tightening spiral (the page's swsink and swspiral), drawn out into a streak just
    // before the light takes it: two more points behind it, a moment back on its path.
    float lag = mod(aIdx, 3.0);
    float k = floor(aIdx / 3.0);
    float per = 2.3 + h1(k * 1.31) * 0.5;
    float t0 = 2.2 + k / ${SWARM_PARTS}.0 * per;
    float since = uIntro - t0 - lag * 0.03;
    float f = fract(since / per);
    float rad = (70.0 + h1(k * 2.17) * 80.0) * ${(100 / 220).toFixed(4)};
    float hh = (20.0 + h1(k * 3.71) * 130.0) * ${(100 / 220).toFixed(4)};
    // The page's keyframes: height left, turn (degrees) and radius left at 0, 30, 55, 72, 84, 93 and 100%.
    float sink = f < 0.3 ? mix(1.0, 0.92, f / 0.3) : f < 0.55 ? mix(0.92, 0.72, (f - 0.3) / 0.25) : f < 0.72 ? mix(0.72, 0.48, (f - 0.55) / 0.17) : f < 0.84 ? mix(0.48, 0.27, (f - 0.72) / 0.12) : f < 0.93 ? mix(0.27, 0.1, (f - 0.84) / 0.09) : mix(0.1, 0.0, (f - 0.93) / 0.07);
    float turnD = f < 0.3 ? mix(0.0, 22.0, f / 0.3) : f < 0.55 ? mix(22.0, 58.0, (f - 0.3) / 0.25) : f < 0.72 ? mix(58.0, 112.0, (f - 0.55) / 0.17) : f < 0.84 ? mix(112.0, 195.0, (f - 0.72) / 0.12) : f < 0.93 ? mix(195.0, 290.0, (f - 0.84) / 0.09) : mix(290.0, 400.0, (f - 0.93) / 0.07);
    float rl = f < 0.3 ? mix(1.0, 0.93, f / 0.3) : f < 0.55 ? mix(0.93, 0.78, (f - 0.3) / 0.25) : f < 0.72 ? mix(0.78, 0.57, (f - 0.55) / 0.17) : f < 0.84 ? mix(0.57, 0.34, (f - 0.72) / 0.12) : f < 0.93 ? mix(0.34, 0.13, (f - 0.84) / 0.09) : mix(0.13, 0.0, (f - 0.93) / 0.07);
    float turn = radians(mod(k * 137.5, 360.0) + turnD);
    p = base + vec3(cos(turn) * rad * rl, hh * sink, sin(turn) * rad * rl);
    size = (2.0 + h1(k * 5.3) * 2.2) * ${(100 / 220).toFixed(4)} * (lag > 0.0 ? 0.8 - lag * 0.2 : 1.0);
    a = smoothstep(0.0, 0.08, f) * 0.85 + (f > 0.72 ? 0.15 : 0.0);
    a *= 1.0 - smoothstep(0.96, 1.0, f);
    if (lag > 0.0) a *= smoothstep(0.7, 0.84, f) * (lag == 1.0 ? 0.55 : 0.3);
    if (since < 0.0) a = 0.0;
    col = vec3(1.0);
  } else if (aRole == 5.0) {
    // Relic's jet: sparks flung out both ways three quarters up (the page's jetout), across the view.
    float d = mix(1.0, 1.9, aSeed.x);
    float t = fract(uTime / d + aSeed.y);
    float side = mod(aIdx, 2.0) < 0.5 ? -1.0 : 1.0;
    float reach = mix(22.0, 58.0, aSeed.z) * (1.0 - pow(1.0 - t, 2.2));
    viewSpace = true;
    vec3 foot = viewAt(base);
    vec3 top = viewAt(base + vec3(0.0, uH, 0.0));
    vec2 up = normalize(top.xy - foot.xy);
    vec2 across = vec2(up.y, -up.x);
    vec3 at = mix(foot, top, 0.75);
    vp = at + vec3(across * side * reach + up * (aSeed.w - 0.5) * 3.0 * uK, 0.0) * 1.0;
    vp.xy = at.xy + (across * side * reach + up * (aSeed.w - 0.5) * 3.0) * uK;
    size = mix(0.8, 1.6, aSeed.w);
    a = smoothstep(0.0, 0.08, t) * (1.0 - t);
    col = aSeed.w > 0.6 ? vec3(1.0) : uColor;
  }
  if (!viewSpace) vp = viewAt(p);
  float dim = dimBeat();
  vCol = col;
  vAlpha = a * (aRole == 4.0 || aRole == 9.0 ? 1.0 : dim);
  gl_Position = projectionMatrix * vec4(vp, 1.0);
  gl_PointSize = vAlpha <= 0.001 ? 0.0 : clamp(size * uK * uPx / max(-vp.z, 1e-4), aRole == 1.0 ? 3.0 : 1.5, 96.0);
}
`

const POINTS_FRAG = /* glsl */ `
// Light writes a little alpha too: a texel of colour with alpha 0 is the shard faces' tag (scene/worldBloom.tsx), kept
// out of the bloom and made opaque on the canvas, which drew each plume's haze as a dark shape over what was behind.
const float LIT_ALPHA = 0.02;
// The bloom passes by a texel whose alpha is under BLOOM_CUT (worldBloom.tsx, the tag's test), and LIT_ALPHA times a
// soft falloff fell under it while the light was still bright, so the glow stopped along a hard edge round the haze and
// the fog (owner, 2026-12-11: "the bloom should smooth into the black background but it stops at a hard black edge").
// The light keeps its size: where its alpha w is over BLOOM_CUT it is exactly as it was; from there to half of it the
// light fades to nothing (litFade), and while it fades its alpha is held at LIT_FLOOR (one step of an 8-bit buffer, over
// the cut) so the bloom fades with it rather than stopping. Under half the cut there is no light, as near enough there
// was none before.
const float BLOOM_CUT = 0.0005;
const float LIT_FLOOR = 1.0 / 255.0;
float litFade(float w) { return smoothstep(0.5 * BLOOM_CUT, BLOOM_CUT, w); }
float litAlpha(float w) { return w >= 0.5 * BLOOM_CUT ? max(w, LIT_FLOOR) : w; }
uniform sampler2D uAtlas;
uniform float uCols;
varying vec3 vCol;
varying float vAlpha;
varying float vRole;
varying float vGlyph;
varying float vSquash;
varying float vGlitch;
varying float vDark;
float glyphAt(vec2 pc) {
  if (pc.x < 0.0 || pc.x > 1.0) return 0.0;
  float cx = mod(vGlyph, uCols);
  float cy = floor(vGlyph / uCols);
  vec2 uv = vec2((cx + pc.x) / uCols, 1.0 - (cy + pc.y) / uCols);
  return texture2D(uAtlas, uv).a;
}
void main() {
  if (vAlpha <= 0.001) discard;
  vec2 pc = gl_PointCoord;
  if (vRole == 1.0) {
    // A glyph: narrowed as its row turns edge-on, mirrored from behind, with a glow and, glitching, a split.
    float sq = max(abs(vSquash), 0.12);
    vec2 g = vec2(0.5 + (pc.x - 0.5) / sq * sign(vSquash + 1e-4), pc.y);
    float ink = glyphAt(g);
    float glow = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i == 0 ? 0.06 : i == 1 ? -0.06 : 0.0, i == 2 ? 0.06 : i == 3 ? -0.06 : 0.0);
      glow += glyphAt(g + o / sq);
    }
    vec3 c = vCol * ink + vCol * glow * 0.12;
    if (vGlitch > 0.5) c += vec3(0.0, 0.9, 1.0) * glyphAt(g + vec2(0.09, 0.0)) * 0.8 + vec3(1.0, 0.17, 0.84) * glyphAt(g - vec2(0.09, 0.0)) * 0.8;
    gl_FragColor = vec4(c * vAlpha * litFade(vAlpha * LIT_ALPHA), litAlpha(vAlpha * LIT_ALPHA));
    return;
  }
  float d = length(pc - 0.5) * 2.0;
  if (d > 1.0) discard;
  if (vDark > 0.5) {
    // Voidpearl: a dark core with a violet rim and a glow, covering what is behind.
    float core = 1.0 - smoothstep(0.5, 0.58, d);
    float rim = smoothstep(0.45, 0.6, d) * (1.0 - smoothstep(0.62, 1.0, d));
    vec3 dark = vec3(0.04, 0.024, 0.08);
    gl_FragColor = vec4((dark * core + vCol * rim) * vAlpha, core * vAlpha);
    return;
  }
  float heart = 1.0 - smoothstep(0.0, 0.45, d);
  float glow = pow(1.0 - d, 2.0);
  vec3 c = vCol * (glow * 0.9 + heart * 0.6) + vec3(1.0) * heart * 0.35;
  gl_FragColor = vec4(c * vAlpha * litFade(vAlpha * LIT_ALPHA), litAlpha(vAlpha * LIT_ALPHA));
}
`

const QUADS_VERT = /* glsl */ `
${COMMON}
attribute vec2 aCorner;
attribute float aKind;
attribute float aIdx;
attribute vec4 aP;
attribute vec4 aQ;
attribute vec4 aR;
varying vec2 vUv;
varying float vKind;
varying float vAlpha;
varying vec3 vCol;
varying vec4 vP;
varying vec4 vQ;
varying float vY;
varying vec3 vN;
varying vec2 vFace;
vec2 rot(vec2 v, float a) { float c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }
// A ring round the column, \`y\` gibsons up, \`r\` across: an ellipse in the view, tilted as the design page draws it
// (scaleY .32) from wherever the column is seen, so it reads as a ring from the ground as well as from above.
vec3 ringAt(vec3 foot, vec3 top, vec2 up, vec2 across, float y, float r) {
  vec3 c = mix(foot, top, y / uH);
  return c + vec3(across * aCorner.x * r * uK + up * (aCorner.y * 2.0 - 1.0) * r * 0.32 * uK, 0.0);
}
void main() {
  vec3 base = vec3(${PLUME_BASE[0]}, ${PLUME_BASE[1]}, ${PLUME_BASE[2]});
  vKind = aKind;
  vP = aP;
  vQ = aQ;
  vUv = aCorner;
  vAlpha = 1.0;
  vCol = uColor;
  vY = 0.0;
  vN = vec3(0.0, 0.0, 1.0);
  vFace = vec2(0.0);
  vec3 foot = viewAt(base);
  vec3 top = viewAt(base + vec3(0.0, uH, 0.0));
  vec2 upd = top.xy - foot.xy;
  float len = length(upd);
  vec2 up = len > 1e-6 ? upd / len : vec2(0.0, 1.0);
  vec2 across = vec2(up.y, -up.x);
  vec3 vp = foot;
  bool hide = false;
  float dim = dimBeat();
  if (uMining > 0.5 && aKind != 8.0) hide = true;
  if (aKind == 8.0) {
    // The fuse's glow at the cap, flickering.
    if (uMining < 0.5) hide = true;
    float r = aP.x * (0.8 + 0.3 * h1(floor(uTime * 24.0)));
    vp = foot + vec3((aCorner.x * r) * 1.0, (aCorner.y * 2.0 - 1.0) * r, 0.0) * uK;
    vCol = mix(vec3(1.0, 0.6, 0.2), uColor, 0.4);
  } else if (aKind == 0.0 || aKind == 1.0) {
    // A light line of the fan, or the beam: from the foot, turned in the view about the column.
    float w = aP.y * uK;
    vec2 dir = rot(up, aP.x);
    float wv = max(w, pxToView(aKind == 1.0 ? 1.2 : 1.0, foot.z));
    vp = foot + vec3(dir * len * aCorner.y + vec2(dir.y, -dir.x) * aCorner.x * wv * 0.5 * 2.2, 0.0);
    vp.z = mix(foot.z, top.z, aCorner.y);
    vAlpha = aP.z * (aKind == 0.0 && uFx == 6.0 ? (introP() >= 1.0 ? 1.0 : introP() < 0.62 ? 0.18 : mix(0.18, 1.0, clamp((introP() - 0.62) / 0.06, 0.0, 1.0))) : 1.0);
    if (aKind == 0.0 && uFx == 1.0 && aIdx == 2.0) vAlpha = min(1.0, vAlpha + uPulse * 0.6);
    if (aKind == 1.0 && uFx == 1.0) vAlpha = min(1.0, vAlpha + uPulse * 0.5);
    if (uFx == 3.0) vCol = hue(fract(uTime / 6.0 + 0.45));
    if (uFx == 8.0 && aIdx == 2.0) vCol = mix(uAccent, uColor, 0.4);
    vY = aCorner.y;
  } else if (aKind == 2.0) {
    // The haze: a soft upright glow round the column.
    vp = foot + vec3(across * aCorner.x * aP.x * 0.5 * uK + up * aCorner.y * len * 1.05, 0.0);
    vp.z = mix(foot.z, top.z, aCorner.y);
    vAlpha = aP.y * dim;
    if (uFx == 3.0) vCol = hue(fract(uTime / 6.0 + 0.45));
    if (uFx == 4.0) {
      // Chronite's haze hangs at the top.
      vp = mix(foot, top, 0.86) + vec3(across * aCorner.x * 45.0 * uK + up * (aCorner.y - 0.5) * 60.0 * uK, 0.0);
    }
  } else if (aKind == 3.0 || aKind == 10.0) {
    // The fog, or Voidpearl's pit: flat on the ground round the foot, breathing.
    float r = aP.x * (aKind == 3.0 ? 1.0 + 0.04 * sin(uTime * 1.2566) : 1.0 + 0.06 * sin(uTime * 2.856));
    vec3 lp = vec3(base.x + aCorner.x * r, 0.15, base.z + (aCorner.y * 2.0 - 1.0) * r);
    vp = viewAt(lp);
    vAlpha = (aKind == 3.0 ? 0.88 + 0.12 * sin(uTime * 1.2566) : 1.0) * dim;
    if (uFx == 3.0) vCol = hue(fract(uTime / 6.0 + 0.1));
  } else if (aKind == 4.0) {
    // A bloom: the flash at Singularity's core, Genesis's crown, Chronite's top haze, Relic's heart of the cross.
    float which = aP.z;
    vec3 at = mix(foot, top, aP.y / uH);
    float r = aP.x;
    if (which == 0.0) {
      float p0 = introP();
      float f = p0 < 0.45 || p0 >= 0.53 ? 0.0 : p0 < 0.47 ? (p0 - 0.45) / 0.02 : 1.0 - (p0 - 0.47) / 0.06;
      r *= p0 < 0.47 ? mix(0.3, 1.0, clamp((p0 - 0.45) / 0.02, 0.0, 1.0)) : mix(1.0, 1.3, clamp((p0 - 0.47) / 0.06, 0.0, 1.0));
      vAlpha = f;
      vCol = vec3(1.0);
    } else if (which == 1.0) {
      float b = fract(uTime / 3.2);
      vAlpha = 1.0 - 0.45 * b;
      r *= 0.9 + 0.25 * (1.0 - b);
    } else if (which == 3.0) {
      float j = 0.5 + 0.5 * sin(uTime * 6.2832 / 2.4);
      vAlpha = 0.6 + 0.4 * j;
      r *= 1.0 + 0.3 * j;
    } else {
      vAlpha = aP.w * dim;
    }
    vp = at + vec3(aCorner.x * r * uK, (aCorner.y * 2.0 - 1.0) * r * uK, 0.0);
  } else if (aKind == 5.0) {
    // Gibsonite's dead channel: a faint cloud of grey static round the foot, upright to the view, reaching a little
    // under the floor so its lower edge fades out rather than stops. Fainter still from close by, so a player at the
    // foot sees round it.
    vp = foot + vec3(across * aCorner.x * aP.x * uK + up * (aCorner.y - 0.3) * aP.y * uK, 0.0);
    vCol = uThird;
    float near = length(foot) / max(uK, 1e-6);
    vAlpha = mix(0.35, 1.0, smoothstep(3.0, 24.0, near));
  } else if (aKind == 6.0) {
    // Relic's jet, three quarters up, both ways across the view.
    vec3 at = mix(foot, top, 0.75);
    float j = 0.5 + 0.5 * sin(uTime * 6.2832 / 2.4);
    vp = at + vec3(across * aCorner.x * aP.x * (0.85 + 0.15 * j) * uK + up * (aCorner.y - 0.5) * max(aP.y * uK, pxToView(2.0, at.z)), 0.0);
    vAlpha = 0.75 + 0.25 * j;
  } else if (aKind == 7.0) {
    // Relic's upper arm, brighter: the cross.
    vec3 a0 = mix(foot, top, 0.75);
    float wv = max(aP.x * uK, pxToView(2.0, a0.z));
    vp = mix(a0, top, aCorner.y) + vec3(across * aCorner.x * wv * 0.5, 0.0);
    vY = aCorner.y;
  } else if (aKind == 9.0) {
    // Singularity's pure beam: it rises out of the dark beat and stays.
    float p0 = introP();
    float g = p0 < 0.62 ? 0.0 : p0 < 0.68 ? 1.0 - pow(1.0 - (p0 - 0.62) / 0.06, 3.0) : 1.0;
    if (g <= 0.0) hide = true;
    float wv = max(aP.x * uK, pxToView(2.5, foot.z));
    vp = foot + vec3(up * aCorner.y * len * 1.02 * g + across * aCorner.x * wv * 0.5 * 2.5, 0.0);
    vp.z = mix(foot.z, top.z, aCorner.y * g);
    vY = aCorner.y;
    vCol = vec3(1.0);
  } else if (aKind == 11.0) {
    // A ring of Chronite's clock (rev 7): 64 of them, each rising in 16 s, widening .55 to 1.7 and brightening to the top,
    // snapped round together each second and held between.
    float t = fract(uTime / 16.0 + aIdx / ${CHRONO_RINGS}.0);
    float sc = mix(0.55, 1.7, t);
    float r = (aQ.z + aQ.w) * sc;
    vp = ringAt(foot, top, up, across, 1.0 + t * 85.5, r);
    // Light adds up where 64 rings overlap, so each is fainter than the page's (which covers rather than adds).
    vAlpha = 0.6 * aR.x * (t < 0.06 ? t / 0.06 * 0.4 : t < 0.8 ? mix(0.4, 1.0, (t - 0.06) / 0.74) : t < 0.94 ? 1.0 : (1.0 - t) / 0.06);
    vCol = aR.y > 0.5 ? uAccent : uColor;
    vFace = uData[int(aIdx)].xy;
  } else if (aKind == 12.0) {
    // A segment of Genesis's conduit lightning (rev 7), its points laid on the CPU (GenesisRig): top, through the cubes, to the base.
    vec4 d0 = uData[${BOLT_DATA} + int(aP.x) * ${BOLT_POINTS} + int(aP.y)];
    vec4 d1 = uData[${BOLT_DATA} + int(aP.x) * ${BOLT_POINTS} + int(aP.y) + 1];
    if (d0.w < 0.5 || d1.w < 0.5) hide = true;
    vAlpha = d0.z;
    vec2 pt = mix(d0.xy, d1.xy, aCorner.y);
    vec2 seg = up * (d1.y - d0.y) / uH * len + across * (d1.x - d0.x) * uK;
    vec2 nrm = normalize(vec2(seg.y, -seg.x) + 1e-6);
    vec3 at = foot + vec3(across * pt.x * uK + up * (pt.y / uH) * len, 0.0);
    at.z = mix(foot.z, top.z, pt.y / uH);
    float wv = max(0.6 * uK, pxToView(1.6, at.z));
    vp = at + vec3(nrm * aCorner.x * wv, 0.0);
    vCol = mix(uAccent, vec3(1.0, 0.97, 0.88), 0.6);
  } else if (aKind == 13.0) {
    // A gold cube on its true ballistic arc (rev 7, GenesisRig lays where), spinning fast, its faces shaded and glinting;
    // brighter while a bolt runs through it.
    vec4 d = uData[int(aIdx)];
    vAlpha = d.z;
    if (vAlpha <= 0.0) hide = true;
    vec3 centre = foot + vec3(across * d.x * uK + up * (d.y / uH) * len, 0.0);
    centre.z = mix(foot.z, top.z, d.y / uH);
    // Its spin: about x by its tilt plus a turn, about y twice, about z half (the page's spin).
    float sp = fract(uTime / aP.z + aIdx * 0.37);
    float ax = aP.w + sp * 6.2832, ay = sp * 12.566, az = sp * 3.1416;
    mat3 rx = mat3(1.0, 0.0, 0.0, 0.0, cos(ax), sin(ax), 0.0, -sin(ax), cos(ax));
    mat3 ry = mat3(cos(ay), 0.0, -sin(ay), 0.0, 1.0, 0.0, sin(ay), 0.0, cos(ay));
    mat3 rz = mat3(cos(az), sin(az), 0.0, -sin(az), cos(az), 0.0, 0.0, 0.0, 1.0);
    mat3 R = rx * ry * rz;
    float face = aP.x;
    vec3 n = face == 0.0 ? vec3(0.0, 0.0, 1.0) : face == 1.0 ? vec3(1.0, 0.0, 0.0) : face == 2.0 ? vec3(0.0, 0.0, -1.0) : face == 3.0 ? vec3(-1.0, 0.0, 0.0) : face == 4.0 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, -1.0, 0.0);
    vec3 tu = abs(n.y) > 0.5 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), n));
    vec3 tv = cross(n, tu);
    vec2 c = vec2(aCorner.x, aCorner.y * 2.0 - 1.0);
    vec3 local = (n + tu * c.x + tv * c.y) * 0.5 * aP.y;
    vec3 rn = R * n;
    vN = rn;
    if (rn.z <= 0.0) hide = true;
    vp = centre + R * local * uK;
    vFace = vec2(face, fract(sp + face * 0.17));
    vUv = c * 0.5 + 0.5;
    vY = d.w;
  } else if (aKind == 14.0) {
    // A flat ring on the ground plane: Glowcore's racing rings, Singularity's lens and shockwave.
    float which = aP.z;
    float r = aP.x;
    float th = aP.y;
    float y = 0.0;
    float al = aP.w;
    if (which >= 3.0) {
      vec4 g = uData[int(which - 3.0)];
      y = g.x; r = g.y; al = g.z; th = g.w;
    } else {
      float p0 = introP();
      if (which < 2.0) {
        float q = clamp(p0 + (which == 1.0 ? 0.15 / ${INTRO_S.toFixed(1)} : 0.0), 0.0, 1.0);
        r *= q < 0.46 ? mix(1.0, 0.08, pow(q / 0.46, 1.6)) : 0.08;
        al *= q < 0.08 ? q / 0.08 : q < 0.46 ? 1.0 : q < 0.48 ? 1.0 - (q - 0.46) / 0.02 : 0.0;
      } else {
        r *= p0 < 0.46 ? 0.1 : p0 < 0.47 ? 0.3 : mix(0.3, 4.2, 1.0 - pow(1.0 - clamp((p0 - 0.47) / 0.11, 0.0, 1.0), 3.0));
        al *= p0 < 0.46 || p0 > 0.58 ? 0.0 : p0 < 0.47 ? 1.0 : 1.0 - (p0 - 0.47) / 0.11;
      }
      if (uIntro <= 0.0) al = 0.0;
      vCol = vec3(1.0);
    }
    if (al <= 0.0) hide = true;
    vp = ringAt(foot, top, up, across, y, r + th);
    vAlpha = al;
    vQ = vec4(r, th, 0.0, 0.0);
  }
  if (hide) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlpha = 0.0; return; }
  gl_Position = projectionMatrix * vec4(vp, 1.0);
}
`

const QUADS_FRAG = /* glsl */ `
// Light writes a little alpha too: a texel of colour with alpha 0 is the shard faces' tag (scene/worldBloom.tsx), kept
// out of the bloom and made opaque on the canvas, which drew each plume's haze as a dark shape over what was behind.
const float LIT_ALPHA = 0.02;
// The bloom passes by a texel whose alpha is under BLOOM_CUT (worldBloom.tsx, the tag's test), and LIT_ALPHA times a
// soft falloff fell under it while the light was still bright, so the glow stopped along a hard edge round the haze and
// the fog (owner, 2026-12-11: "the bloom should smooth into the black background but it stops at a hard black edge").
// The light keeps its size: where its alpha w is over BLOOM_CUT it is exactly as it was; from there to half of it the
// light fades to nothing (litFade), and while it fades its alpha is held at LIT_FLOOR (one step of an 8-bit buffer, over
// the cut) so the bloom fades with it rather than stopping. Under half the cut there is no light, as near enough there
// was none before.
const float BLOOM_CUT = 0.0005;
const float LIT_FLOOR = 1.0 / 255.0;
float litFade(float w) { return smoothstep(0.5 * BLOOM_CUT, BLOOM_CUT, w); }
float litAlpha(float w) { return w >= 0.5 * BLOOM_CUT ? max(w, LIT_FLOOR) : w; }
uniform float uTime;
uniform float uFx;
uniform vec3 uColor;
uniform vec3 uAccent;
uniform vec3 uThird;
varying vec2 vUv;
varying float vKind;
varying float vAlpha;
varying vec3 vCol;
varying vec4 vP;
varying vec4 vQ;
varying float vY;
varying vec3 vN;
varying vec2 vFace;
float h2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
bool inArc(float a, float s, float e) { float x = fract(a - s); return e > s && x < e - s; }
void main() {
  if (vAlpha <= 0.001) discard;
  // The kind, rounded: a varying the same at every corner can still come out a hair off between them (SwiftShader
  // does), and an exact compare then misses inside the quad.
  float kd = floor(vKind + 0.5);
  vec3 c = vCol;
  float a = vAlpha;
  float cover = 0.0;
  if (kd == 0.0 || kd == 1.0) {
    // Across: a soft core; along: the page's gradient, the colour to 35% at half way to nothing.
    float x = vUv.x;
    float across = exp(-x * x * 4.0);
    float along = vY < 0.5 ? mix(1.0, 0.35, vY / 0.5) : mix(0.35, 0.0, (vY - 0.5) / 0.5);
    if (kd == 1.0) along = vY < 0.55 ? mix(1.0, 0.3, vY / 0.55) : mix(0.3, 0.0, (vY - 0.55) / 0.45);
    a *= across * along;
    if (uFx == 2.0 && kd == 0.0) {
      // Voidpearl: dark bands climbing the fan.
      float band = fract(vY * 18.0 - uTime * 2.2);
      a *= band > 0.82 ? 1.0 : 0.12;
    }
    if (uFx == 8.0 && kd == 0.0) c = mix(uAccent, uColor, smoothstep(0.0, 0.3, vY));
  } else if (kd == 2.0) {
    float x = vUv.x;
    // Soft on every side: nothing of the quad's own edge shows.
    float y = vUv.y;
    a *= exp(-x * x * 4.0) * (1.0 - x * x) * (1.0 - y) * (1.0 - y) * smoothstep(0.0, 0.06, y) * 0.22;
    if (uFx == 4.0) { float r = length(vec2(vUv.x, (vUv.y - 0.5) * 2.0)); a = vAlpha * 0.2 * (1.0 - smoothstep(0.0, 1.0, r)); }
  } else if (kd == 3.0) {
    float r = length(vec2(vUv.x, vUv.y * 2.0 - 1.0));
    float f = 1.0 - smoothstep(0.0, 1.0, r);
    a *= 0.2 * f * f;
    if (uFx == 2.0) { cover = (1.0 - smoothstep(0.0, 0.3, r)) * 0.9; c = mix(c, vec3(0.0), 1.0 - smoothstep(0.3, 0.55, r)); }
  } else if (kd == 10.0) {
    float r = length(vec2(vUv.x, vUv.y * 2.0 - 1.0));
    if (r > 1.0) discard;
    cover = 1.0 - smoothstep(0.5, 0.6, r);
    float rim = smoothstep(0.55, 0.75, r) * (1.0 - smoothstep(0.75, 1.0, r));
    gl_FragColor = vec4(uColor * rim * 0.6 * a * litFade(max(cover, LIT_ALPHA) * a), litAlpha(max(cover, LIT_ALPHA) * a));
    return;
  } else if (kd == 4.0 || kd == 8.0) {
    float r = length(vec2(vUv.x, vUv.y * 2.0 - 1.0));
    // Chronite's top haze (which 2) is the page's soft glow of its own colour, no white heart.
    float core = kd == 4.0 && floor(vP.z + 0.5) == 2.0 ? 0.0 : 1.0 - smoothstep(0.0, 0.16, r);
    a *= (1.0 - smoothstep(0.0, 1.0, r)) * 0.7 + core * 0.6;
    c = mix(c, vec3(1.0, 0.97, 0.9), core);
  } else if (kd == 5.0) {
    // Dead-channel static, fine grained, stepped ten times a second: a faint cloud with no edge anywhere, densest just
    // over the floor and fading to nothing at the bottom, the sides and the top.
    vec2 cell = floor(vec2(vUv.x * 40.0, vUv.y * 22.0));
    float st = floor(uTime * 10.0);
    float n = h2(cell + st * 17.31) * 0.65 + h2(floor(cell / 2.0) + st * 5.7) * 0.35;
    float r = length(vec2(vUv.x, (vUv.y - 0.4) * 2.4));
    float m = 1.0 - smoothstep(0.0, 1.0, r);
    m *= m;
    c = mix(uThird * 0.6, vec3(0.85), n);
    a *= m * (0.3 + 0.7 * n) * 0.16;
  } else if (kd == 6.0) {
    float y = (vUv.y - 0.5) * 2.0;
    float x = abs(vUv.x);
    a *= exp(-y * y * 3.0) * (1.0 - smoothstep(0.6, 1.0, x));
    c = mix(vec3(1.0), uColor, smoothstep(0.0, 0.18, x));
  } else if (kd == 7.0) {
    float x = vUv.x;
    a *= exp(-x * x * 3.0) * mix(1.0, 0.55, vY);
    c = mix(vec3(1.0), uColor, smoothstep(0.0, 0.3, vY)) * 1.3;
  } else if (kd == 9.0) {
    float x = vUv.x;
    float core = exp(-x * x * 18.0);
    float glow = exp(-x * x * 2.5) * 0.35;
    a *= (core + glow) * (vY < 0.7 ? 1.0 : 1.0 - (vY - 0.7) / 0.3);
  } else if (kd == 11.0) {
    // Chronite: the ring's arcs where it stands, and a faint echo where it stood a tick before.
    vec2 p = vec2(vUv.x, vUv.y * 2.0 - 1.0);
    float r = length(p);
    float rr = vQ.z / (vQ.z + vQ.w);
    float th = vQ.w / (vQ.z + vQ.w);
    float band = smoothstep(rr - th, rr - th * 0.6, r) * (1.0 - smoothstep(rr - th * 0.2, rr + th * 0.2, r));
    if (band <= 0.0) discard;
    float ang = atan(p.y, p.x) / 6.2832;
    float now = ang - vFace.x;
    float was = ang - vFace.y;
    float on = (inArc(now, vP.x, vP.y) || inArc(now, vP.z, vP.w) || inArc(now, vQ.x, vQ.y)) ? 1.0 : 0.0;
    float echo = (inArc(was, vP.x, vP.y) || inArc(was, vP.z, vP.w) || inArc(was, vQ.x, vQ.y)) ? 0.22 : 0.0;
    a *= band * max(on, echo);
  } else if (kd == 12.0) {
    float x = vUv.x;
    a *= exp(-x * x * 3.0);
  } else if (kd == 13.0) {
    // A gold face: its own shade of the page's six, lit from the view, with a highlight sweeping across as it turns.
    float f = floor(vFace.x + 0.5);
    vec3 hi = f == 0.0 ? vec3(1.0, 0.89, 0.48) : f == 1.0 ? vec3(0.85, 0.6, 0.07) : f == 2.0 ? vec3(0.49, 0.3, 0.0) : f == 3.0 ? vec3(0.66, 0.42, 0.01) : f == 4.0 ? vec3(1.0, 0.81, 0.27) : vec3(0.35, 0.21, 0.0);
    float lit = 0.35 + 0.75 * max(vN.z, 0.0) + 0.25 * max(vN.y, 0.0);
    float diag = (vUv.x + vUv.y) * 0.5;
    c = hi * lit * mix(1.15, 0.7, diag);
    float g = fract(vFace.y);
    float sweep = g < 0.55 ? -1.0 : (g - 0.55) / 0.45 * 2.4 - 1.2;
    c += vec3(1.0, 0.98, 0.9) * (1.0 - smoothstep(0.0, 0.12, abs(vUv.x - vUv.y * 0.4 - 0.3 - sweep))) * 0.9;
    float edge = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    c = mix(vec3(0.48, 0.29, 0.0), c, smoothstep(0.0, 0.05, edge));
    c *= 1.0 + 0.9 * vY;
    gl_FragColor = vec4(c * a, a);
    return;
  } else if (kd == 14.0) {
    vec2 p = vec2(vUv.x, vUv.y * 2.0 - 1.0) * (vQ.x + vQ.y);
    float r = length(p);
    float d = abs(r - vQ.x);
    a *= 1.0 - smoothstep(vQ.y * 0.5, vQ.y * 1.6, d);
    a += vAlpha * 0.25 * (1.0 - smoothstep(0.0, vQ.y * 5.0, d));
  }
  gl_FragColor = vec4(c * a * litFade(max(cover, LIT_ALPHA) * a), litAlpha(max(cover, LIT_ALPHA) * a));
}
`

/** Which half of the face stencil a material draws: off the tagged faces, or over them (keeping their alpha). */
export type StencilHalf = 'off' | 'over'

/** Premultiplied blending: light adds, the dark covers. Over a face, the alpha under it is kept (the face's tag). */
function blended(m: ShaderMaterial, half: StencilHalf): ShaderMaterial {
  m.blending = CustomBlending
  m.blendSrc = OneFactor
  m.blendDst = OneMinusSrcAlphaFactor
  m.blendSrcAlpha = half === 'over' ? ZeroFactor : OneFactor
  m.blendDstAlpha = half === 'over' ? OneFactor : OneMinusSrcAlphaFactor
  // Tested, never written: the stencil under it stays as the faces left it.
  m.stencilWrite = true
  m.stencilRef = FACE_TAG_STENCIL
  m.stencilFunc = half === 'over' ? EqualStencilFunc : NotEqualStencilFunc
  m.transparent = true
  m.depthWrite = false
  m.depthTest = true
  m.toneMapped = false
  // Lines and rings laid in the view's own plane wind either way, as the column turns: never culled.
  m.side = DoubleSide
  return m
}

/** The uniforms one flare's two materials share. */
export interface PlumeUniforms {
  uTime: { value: number }
  uIntro: { value: number }
  uK: { value: number }
  uPx: { value: number }
  uH: { value: number }
  uFx: { value: number }
  uMining: { value: number }
  uColor: { value: Color }
  uAccent: { value: Color }
  uThird: { value: Color }
  uPulse: { value: number }
  uData: { value: Vector4[] }
  uAtlas: { value: Texture | null }
  uCols: { value: number }
}

/** A flare's uniforms, for its look. */
export function plumeUniforms(look: FlareLook, atlas: Texture | null): PlumeUniforms {
  return {
    uTime: { value: 0 },
    uIntro: { value: 0 },
    uK: { value: 1 },
    uPx: { value: 800 },
    uH: { value: FLARE_H },
    uFx: { value: fxIndex(look) },
    uMining: { value: 0 },
    uColor: { value: new Color(look.color) },
    uAccent: { value: new Color(look.accent ?? look.color) },
    uThird: { value: new Color(look.third ?? '#8a8f98') },
    uPulse: { value: 0 },
    uData: { value: Array.from({ length: DATA_SLOTS }, () => new Vector4(0, 0, 0, 0)) },
    uAtlas: { value: atlas },
    uCols: { value: ATLAS_COLS },
  }
}

/** The points' material for one flare, for one half of the face stencil (the two share `u`). */
export function pointsMaterial(u: PlumeUniforms, half: StencilHalf = 'off'): ShaderMaterial {
  return blended(new ShaderMaterial({ uniforms: u as unknown as Record<string, { value: unknown }>, vertexShader: POINTS_VERT, fragmentShader: POINTS_FRAG }), half)
}

/** The quads' material for one flare, for one half of the face stencil (the two share `u`). */
export function quadsMaterial(u: PlumeUniforms, half: StencilHalf = 'off'): ShaderMaterial {
  return blended(new ShaderMaterial({ uniforms: u as unknown as Record<string, { value: unknown }>, vertexShader: QUADS_VERT, fragmentShader: QUADS_FRAG }), half)
}


// ---- what moves on the CPU: Glowcore's rings, Chronite's ticks ----

/** The most a plume's clocks (Heartbeat, GenesisRig) make up after a gap, seconds: past it they start again from now. */
export const CATCH_UP_S = 2

/**
 * Glowcore's ring schedule, the page's own (rev 7): a ring about every 0.4 s,
 * sometimes two or three close together; each its own size, border and
 * brightness, every one rising at the same speed (1.1 s up the column).
 */
export class Heartbeat {
  rings: Array<{ at: number; w: number; b: number; o: number }> = []
  private next = 0
  private queued: number[] = []
  constructor(private r: () => number = Math.random) {}
  /** Move on to `t` (s), write the rings into `out` (y, radius, alpha, border) and return the beam's pulse. */
  tick(t: number, out: Vector4[], slots: number = RING_SLOTS): number {
    // Back from a hidden tab (or a clock set back): carry on from now, never thousands of beats made up in one frame.
    if (t < this.next - 5 || t - this.next > CATCH_UP_S) this.next = t
    while (t >= this.next) {
      this.launch(this.next)
      const n = this.r()
      if (n < 0.18) {
        this.queued.push(this.next + 0.07 + this.r() * 0.09)
        if (n < 0.06) this.queued.push(this.next + 0.17 + this.r() * 0.09)
      }
      this.next += Math.min(1.1, Math.max(0.09, -Math.log(1 - this.r()) * 0.4))
    }
    this.queued = this.queued.filter((q) => { if (q <= t) { this.launch(q); return false } return true })
    this.rings = this.rings.filter((g) => t - g.at < RING_RISE_S)
    let pulse = 0
    for (let i = 0; i < slots; i++) {
      const g = this.rings[this.rings.length - 1 - i]
      if (!g) { out[i].set(0, 0, 0, 1); continue }
      const p = (t - g.at) / RING_RISE_S
      // Up 196 px (89 gibsons), scale .7 to .35, opacity up to o by 5%, .4 o by 70%, gone at the top; linear.
      const al = p < 0.05 ? (p / 0.05) * g.o : p < 0.7 ? g.o - (g.o * 0.6 * (p - 0.05)) / 0.65 : g.o * 0.4 * (1 - (p - 0.7) / 0.3)
      out[i].set(p * 89, (g.w / 2) * (0.7 - 0.35 * p), al, g.b)
      const since = t - g.at
      if (since < 0.24) pulse = Math.max(pulse, g.o * (since < 0.036 ? since / 0.036 : 1 - (since - 0.036) / 0.204))
    }
    return pulse
  }
  private launch(at: number): void {
    // 30 to 94 px across, a border of 0.8 to 3.2 px, opacity .3 to 1.
    this.rings.push({ at, w: (30 + this.r() * 64) * PX, b: (0.8 + this.r() * 2.4) * PX, o: 0.3 + this.r() * 0.7 })
  }
}

/** How long a Glowcore ring takes up the column, s: one speed for all (rev 7). */
export const RING_RISE_S = 1.1

/** Chronite's clock: once a second every ring snaps round by its own tick, and holds; `was` is where it stood a tick before. */
export class ChronoClock {
  private turns: number[]
  private was: number[]
  private tickAt = -1
  constructor(private rings: readonly ChronoRing[]) {
    this.turns = rings.map(() => 0)
    this.was = this.turns.slice()
  }
  /** Move on to `t` (s) and write each ring's turn now and a tick before into `out` (x, y). */
  tick(t: number, out: Vector4[]): void {
    const n = Math.floor(t)
    if (this.tickAt < 0) this.tickAt = n
    if (n !== this.tickAt) {
      const ticks = Math.min(n - this.tickAt, 4)
      this.tickAt = n
      for (let i = 0; i < this.rings.length; i++) {
        this.was[i] = (this.turns[i] + (ticks - 1) * this.rings[i].step + 4) % 1
        this.turns[i] = (this.was[i] + this.rings[i].step + 1) % 1
      }
    }
    for (let i = 0; i < this.rings.length; i++) out[i].set(this.turns[i], this.was[i], 0, 0)
  }
}

/** Gravity for Genesis's cubes: the page's 320 px/s/s, in gibsons. */
const GOLD_G = 320 * PX

/**
 * Genesis's rig (rev 7): 18 gold cubes on true ballistic arcs, half up the
 * centre and half thrown wide both ways, and conduit lightning: every 140 to
 * 360 ms a bolt from the very top that jumps through up to four cubes where
 * they are now, each flashing, and always ends at the base. Laid on the CPU
 * (a few dozen numbers a frame), drawn in the shader. Coordinates are the
 * column's plane: x across the view, y up, gibsons from the column's foot.
 */
export class GenesisRig {
  private cubes: Array<{ x0: number; vx: number; vy: number; t0: number; T: number; x: number; y: number; o: number; hot: number }>
  private bolts: Array<{ pts: Array<[number, number]>; at: number; d: number; hops: number[] }> = []
  private nextStrike = 0.3
  constructor(private r: () => number = Math.random, now = 0) {
    this.cubes = Array.from({ length: CUBES }, (_, i) => this.launch(i, now - this.r() * 2.2))
  }
  private launch(i: number, t0: number): GenesisRig['cubes'][number] {
    const centre = i % 2 === 0
    const h = (centre ? 120 + this.r() * 75 : 90 + this.r() * 90) * PX
    const vy = Math.sqrt(2 * GOLD_G * h)
    const T = (2 * vy) / GOLD_G
    const vx = centre ? ((this.r() - 0.5) * 14 * PX) / T : ((i % 4 === 1 ? 1 : -1) * (50 + this.r() * 65) * PX) / T
    return { x0: (this.r() - 0.5) * 4 * PX, vx, vy, t0, T, x: 0, y: 0, o: 0, hot: 0 }
  }
  /** Move on to `t` (s) and write cubes then bolts into `out` (cubes: x, y, opacity, hot; bolt points: x, y, alpha, valid). */
  tick(t: number, out: Vector4[]): void {
    this.cubes.forEach((c, i) => {
      let u = t - c.t0
      if (u >= c.T || u < -1) { Object.assign(c, this.launch(i, t)); u = 0 }
      c.x = c.x0 + c.vx * u
      c.y = Math.max(0, c.vy * u - (GOLD_G * u * u) / 2)
      const k = u / c.T
      c.o = Math.max(0, Math.min(1, k / 0.08, (1 - k) / 0.12))
      c.hot = 0
    })
    // Back from a hidden tab: from now, never every bolt missed struck in one frame.
    if (t < this.nextStrike - 5 || t - this.nextStrike > CATCH_UP_S) this.nextStrike = t
    while (t >= this.nextStrike) {
      this.strike(this.nextStrike)
      this.nextStrike += 0.14 + this.r() * 0.22
    }
    this.bolts = this.bolts.filter((b) => t - b.at < b.d).slice(-BOLTS)
    for (const b of this.bolts) for (const h of b.hops) this.cubes[h].hot = 1
    this.cubes.forEach((c, i) => out[i].set(c.x, c.y, c.o, c.hot))
    for (let s = 0; s < BOLTS; s++) {
      const b = this.bolts[s]
      // The page's flicker: full, a fifth by 35%, nearly full again by 55%, out.
      const p = b ? (t - b.at) / b.d : 1
      const al = p < 0.35 ? 1 - 0.8 * (p / 0.35) : p < 0.55 ? 0.2 + 0.75 * ((p - 0.35) / 0.2) : 0.95 * (1 - (p - 0.55) / 0.45)
      for (let k = 0; k < BOLT_POINTS; k++) {
        const pt = b?.pts[k]
        out[BOLT_DATA + s * BOLT_POINTS + k].set(pt ? pt[0] : 0, pt ? pt[1] : 0, al, pt ? 1 : 0)
      }
    }
  }
  private strike(at: number): void {
    const top = FLARE_H
    const live = this.cubes.map((c, i) => ({ i, x: c.x, y: c.y, o: c.o })).filter((c) => c.o > 0.5 && c.y > 14 * PX && c.y < top - 8 * PX).sort((a, b) => b.y - a.y)
    let here: [number, number] = [(this.r() - 0.5) * 20 * PX, top]
    const pts: Array<[number, number]> = [here]
    const hops: number[] = []
    while (hops.length < 4) {
      let best = Infinity
      let next: typeof live[number] | null = null
      for (const q of live) {
        if (q.y < here[1] - 10 * PX && !hops.includes(q.i) && Math.abs(q.x - here[0]) < 70 * PX) {
          const d = Math.abs(q.x - here[0]) + (here[1] - q.y) * 0.35
          if (d < best) { best = d; next = q }
        }
      }
      if (!next) break
      this.jag(here, [next.x, next.y], pts)
      here = [next.x, next.y]
      hops.push(next.i)
    }
    this.jag(here, [0, 0], pts)
    pts[pts.length - 1] = [0, 0]
    // At most BOLT_POINTS points: a long path keeps its ends and drops from the middle evenly.
    const kept = pts.length <= BOLT_POINTS ? pts : Array.from({ length: BOLT_POINTS }, (_, k) => pts[Math.round((k * (pts.length - 1)) / (BOLT_POINTS - 1))])
    this.bolts.push({ pts: kept, at, d: 0.15 + this.r() * 0.07, hops })
  }
  private jag(a: [number, number], b: [number, number], out: Array<[number, number]>): void {
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (12 * PX)))
    for (let k = 1; k < n; k++) {
      const f = k / n
      out.push([a[0] + (b[0] - a[0]) * f + (this.r() - 0.5) * 10 * PX, a[1] + (b[1] - a[1]) * f + (this.r() - 0.5) * 4 * PX])
    }
    out.push(b)
  }
  /** For tests: the cubes as they stand, and the bolts' points. */
  peek(): { cubes: Array<{ x: number; y: number; o: number; hot: number }>; bolts: Array<{ pts: Array<[number, number]>; hops: number[] }> } {
    return { cubes: this.cubes.map((c) => ({ x: c.x, y: c.y, o: c.o, hot: c.hot })), bolts: this.bolts.map((b) => ({ pts: b.pts, hops: b.hops })) }
  }
}

// ---- the stick ----

/** The flare standing in its cell (lib/flare/flareModel.ts FLARE_PARTS, the same parts), as one small mesh with colours. */
export function flareStickGeometry(color: string): BufferGeometry {
  const c = new Color(color)
  const glow: [number, number, number] = [c.r, c.g, c.b]
  const pos: number[] = []
  const col: number[] = []
  const idx: number[] = []
  for (const part of FLARE_PARTS) {
    const b = pos.length / 3
    const paint = paintOf(part.paint, glow)
    for (let i = 0; i < 8; i++) {
      pos.push(0.5 + (i & 1 ? part.hi[0] : part.lo[0]) / 8, (i & 2 ? part.hi[1] : part.lo[1]) / 8, 0.5 + (i & 4 ? part.hi[2] : part.lo[2]) / 8)
      col.push(...paint)
    }
    for (const [x, y, z] of BOX_TRIANGLES) idx.push(b + x, b + y, b + z)
  }
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  return geo
}
