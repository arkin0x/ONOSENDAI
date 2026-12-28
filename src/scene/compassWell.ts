/**
 * compassWell.ts - the 3D compass inside a gravity well's pull (owner, 2026-12-27: "inside a well's pull the 3D compass
 * changes entirely to a dark gray sphere that looks like a gravity well, with X/Y/Z and the black sun still in their
 * normal places, and a dot showing where you are on the well's surface. Idea: tint the sphere's surface by the axis it
 * is nearest (the six faces of ±X, ±Y, ±Z) for a quick read of where you are").
 *
 * | Part | What |
 * |---|---|
 * | when | a well pulls you (store/wellPull.ts `warned` with gravity on: the gravity chip's warning, lit) while you walk at your head (compassGravity.ts flow); the plain compass and TERRAIN's chunk cube alike ("changes entirely"), never the bench |
 * | the globe | a dark gray ball at the centre, WELL_GLOBE_R in radius (WELL_GLOBE_R_CHUNK in TERRAIN, in place of the cube, whose edges and dot fade out as it grows), laid along the cyberspace axes so it turns with the arrows: a cube pressed onto it, and each of its six faces tinted, faintly, by the colour of the axis it lies on (X red, Y green, Z blue), a + face fuller than its - face; a placed well's is cut into panels by fine seams with a hairline of the placed wells' cyan where two faces meet, a wild well's cracked by jagged crags with embers in some, as the wells themselves are (scene/wellSurface.ts, scene/wellCrags.ts) |
 * | the arrows, X Y Z, the black sun | where they always are: the arrows stand out of the ball (TERRAIN has none), the letters and the sun as before |
 * | your dot | the red dot TERRAIN's cube has, on the ball's surface the way you are from the well's centre (wellDotAt); drawn through the ball, dimmer, when that side is turned away |
 * | the swap | eased both ways over WELL_EASE_S: the ball grows out of the centre dot as the silver balls and the flow fade, and shrinks back into it; nothing jumps. It comes as the pull takes you and goes only after WELL_LEAVE_S out of every pull, so the edge of a reach never pulses it |
 *
 * The well is the one you stand on, or else the one pulling you hardest (mainBall). Read on the compass's own frames
 * into one object, written in place: nothing allocated.
 *
 * Phones (BUILDER-RULES, black squares): every normalize is an inversesqrt of something held above zero, every pow's
 * base is held at 0 or above, every division is by something held away from zero, every smoothstep has its lower edge
 * first, and the colour is clamped.
 */

import type { Vector3 } from 'three'
import { vec3, type V3 } from '../lib/gravityWell/wellField'
import type { CompassGravity } from './compassGravity'

/** The ball's radius in the compass's units: the arrowheads (from 0.7 out, with the sun) stand clear of it. */
export const WELL_GLOBE_R = 0.66
/** In TERRAIN, where the cube's letters sit on its faces 0.9 out: the ball a little larger, the letters just clear of it. */
export const WELL_GLOBE_R_CHUNK = 0.8
/** How long the swap takes either way, seconds. */
export const WELL_EASE_S = 0.45
/**
 * Out of every pull this long, seconds, before the ball goes (it comes at once): walking along the edge of a well's
 * reach, in and out of it, the compass stays the well instead of pulsing.
 */
export const WELL_LEAVE_S = 1.5
/** Your dot on it, and its dark rim. */
export const WELL_DOT_R = 0.1
export const WELL_DOT_RIM = WELL_DOT_R * 1.3

/** What the well compass shows, written in place on each compass frame. */
export interface WellGlobe {
  /** How far into the swap, 0 (the plain compass) to 1 (the well's), moving at 1 / WELL_EASE_S a second. */
  mix: number
  /** `mix` eased (smoothstep): what is drawn. */
  shown: number
  /** Whether `at` holds a place yet. */
  has: boolean
  /** You from the well's centre, gibsons, cyberspace axes. */
  at: V3
  /** The well is a wild one. */
  wild: boolean
  /** The well's key in the field ('' for none): what kind it is, and its cracks, follow the well, never a slot reused by another. */
  key: string
  /** The ball is wanted: a pull took you, and you have not been out of every pull for WELL_LEAVE_S since. */
  held: boolean
  /** How long you have been out of every pull while it is held, seconds. */
  out: number
}

export function noWellGlobe(): WellGlobe {
  return { mix: 0, shown: 0, has: false, at: vec3(0, 1, 0), wild: false, key: '', held: false, out: 0 }
}

/** Whether the well compass shows: a well pulls you (the chip's warning, lit, with gravity on) and you walk at your head. */
export function wellCompassOn(pull: { warned: ReadonlySet<string>; on: boolean }, walking: boolean): boolean {
  return walking && pull.on && pull.warned.size > 0
}

/** The ball of `g` that is your well: the core you stand on, else the strongest pull; -1 for none. */
export function mainBall(g: CompassGravity): number {
  let best = -1
  let most = -Infinity
  for (let k = 0; k < g.balls; k++) {
    if (g.ballLocked[k]) return k
    if (g.ballWeight[k] > most) { most = g.ballWeight[k]; best = k }
  }
  return best
}

const easeOf = (m: number): number => m * m * (3 - 2 * m)

/** What the compass knows of a field slot: its well's key, and whether that well is wild. */
export interface WellKinds { keyOf: (slot: number) => string; wild: (slot: number) => boolean }

/**
 * One compass frame, `dt` seconds after the last: the swap eased in at once when `on` (a well pulls you, wellCompassOn),
 * and out only once you have been out of every pull for WELL_LEAVE_S or stop walking at your head (g.flow); your place
 * on the well read from `g` (you from the main ball's centre: g.point less its ballAt, both from the anchor gibson).
 * While no ball is seen (just after the pull), the last place is kept. `kinds` tells the well of a slot. True when
 * anything drawn changed.
 */
export function stepWellGlobe(s: WellGlobe, on: boolean, g: CompassGravity, dt: number, kinds: WellKinds): boolean {
  const was = s.shown
  const step = dt > 0 ? dt / WELL_EASE_S : 0
  if (on) { s.held = true; s.out = 0 }
  else if (!g.flow) { s.held = false; s.out = 0 }
  else if (s.held) { s.out += Math.max(0, dt); if (s.out >= WELL_LEAVE_S) { s.held = false; s.out = 0 } }
  s.mix = s.held ? Math.min(1, s.mix + step) : Math.max(0, s.mix - step)
  s.shown = easeOf(s.mix)
  let moved = s.shown !== was
  const k = s.held ? mainBall(g) : -1
  if (k >= 0) {
    for (let c = 0; c < 3; c++) {
      const v = g.point[c] - g.ballAt[3 * k + c]
      if (v !== s.at[c]) { s.at[c] = v; moved = true }
    }
    s.has = true
    const slot = g.ballSlot[k]
    const key = slot >= 0 ? kinds.keyOf(slot) : ''
    if (key !== s.key) { s.key = key; s.wild = key !== '' && kinds.wild(slot); moved = true }
  }
  return moved
}

/**
 * Where your dot goes on the ball, in the compass's frame, written to `out`: `at` (you from the well's centre,
 * cyberspace axes) carried along the directions the axes point in the compass (`dirs`, as the arrows are), made unit
 * and set on the ball's surface at radius `r`. At the very centre, where there is no way out, the top (+Y).
 */
export function wellDotAt(dirs: Record<'x' | 'y' | 'z', Vector3>, at: ArrayLike<number>, r: number, out: Vector3): Vector3 {
  out.set(0, 0, 0).addScaledVector(dirs.x, at[0]).addScaledVector(dirs.y, at[1]).addScaledVector(dirs.z, at[2])
  const l = out.length()
  if (!(l > 1e-9)) return out.copy(dirs.y).multiplyScalar(r)
  return out.multiplyScalar(r / l)
}

/** The face of the ball a cyberspace direction lies on: the axis it is nearest, and which way. The shader's own rule. */
export function wellFaceOf(at: ArrayLike<number>): '+x' | '-x' | '+y' | '-y' | '+z' | '-z' {
  const ax = Math.abs(at[0]), ay = Math.abs(at[1]), az = Math.abs(at[2])
  if (ax >= ay && ax >= az) return at[0] >= 0 ? '+x' : '-x'
  if (ay >= az) return at[1] >= 0 ? '+y' : '-y'
  return at[2] >= 0 ? '+z' : '-z'
}

/** A number for a wild well's cracks from its key, so no two are cracked alike: 0 to 64. */
export function wellSeedOf(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619) }
  return ((h >>> 0) % 6400) / 100
}

export const WELL_GLOBE_VERTEX = /* glsl */ `
varying vec3 vLocal;
varying vec3 vView;
void main() {
  vLocal = normal;
  vec3 n = normalMatrix * normal;
  vView = n * inversesqrt(max(dot(n, n), 1e-8));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

/**
 * The ball's surface. uX, uY, uZ: the directions the cyberspace axes point in the compass (the arrows'), so a normal
 * read along them is a cyberspace direction; uWild 0 a placed well, 1 a wild one; uSeed its cracks; uFade its opacity.
 */
export const WELL_GLOBE_FRAGMENT = /* glsl */ `
uniform vec3 uX;
uniform vec3 uY;
uniform vec3 uZ;
uniform float uWild;
uniform float uSeed;
uniform float uFade;
varying vec3 vLocal;
varying vec3 vView;

// The compass's own light, from the upper left in front (already unit), and the highlight's half way.
const vec3 LIGHT = vec3(-0.3939, 0.5252, 0.7541);
const vec3 HALFWAY = vec3(-0.2103, 0.2804, 0.9366);
// The axis colours (Compass3D AXIS_COLOR), the placed wells' cyan, a wild well's ember.
const vec3 X_COL = vec3(1.0, 0.267, 0.267);
const vec3 Y_COL = vec3(0.267, 1.0, 0.267);
const vec3 Z_COL = vec3(0.267, 0.533, 1.0);
const vec3 CYAN = vec3(0.45, 0.9, 1.0);
const vec3 EMBER = vec3(1.0, 0.36, 0.12);

vec2 hash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

void main() {
  vec3 l = vLocal * inversesqrt(max(dot(vLocal, vLocal), 1e-8));
  vec3 c = vec3(dot(l, uX), dot(l, uY), dot(l, uZ));
  // The pixel's footprint on a face, from the smooth direction (never from the face's own coordinates, which jump at its edge).
  float px = max((fwidth(c.x) + fwidth(c.y) + fwidth(c.z)) * 1.6, 1e-4);
  vec3 v = vView * inversesqrt(max(dot(vView, vView), 1e-8));
  float diff = max(dot(v, LIGHT), 0.0);
  float spec = pow(max(dot(v, HALFWAY), 0.0), 28.0);
  float rim = pow(clamp(1.0 - v.z, 0.0, 1.0), 2.0);

  // The face: the axis the direction is nearest, and which way.
  vec3 a = abs(c);
  vec2 uv;
  vec3 tint;
  float sgn;
  float face;
  if (a.x >= a.y && a.x >= a.z) { uv = c.yz / max(a.x, 1e-3); tint = X_COL; sgn = c.x; face = 0.0; }
  else if (a.y >= a.z) { uv = c.xz / max(a.y, 1e-3); tint = Y_COL; sgn = c.y; face = 2.0; }
  else { uv = c.xy / max(a.z, 1e-3); tint = Z_COL; sgn = c.z; face = 4.0; }
  if (sgn < 0.0) face += 1.0;

  vec3 col = vec3(0.125, 0.13, 0.14) * (0.42 + 0.9 * diff);
  col += tint * (sgn >= 0.0 ? 0.15 : 0.07) * (0.55 + 0.45 * diff);
  // Where this face meets the next.
  float edge = 1.0 - max(abs(uv.x), abs(uv.y));
  float border = 1.0 - smoothstep(0.0, px, max(edge - 0.014, 0.0));
  if (uWild < 0.5) {
    // A placed well's panels: two by two a face, fine dark seams; a cyan hairline where two faces meet.
    vec2 d = abs(uv);
    float seam = 1.0 - smoothstep(0.0, px, max(min(d.x, d.y) - 0.01, 0.0));
    col *= 1.0 - 0.5 * seam;
    col = mix(col, CYAN * (0.3 + 0.35 * diff), border * 0.6);
  } else {
    // A wild well's crags: the edges of a jittered lattice of plates, each face its own, an ember in some.
    vec2 p = (uv + 1.0) * 1.7 + vec2(face * 7.0 + uSeed, uSeed * 0.5);
    vec2 cell = floor(p);
    vec2 fr = p - cell;
    float d1 = 8.0;
    float d2 = 8.0;
    vec2 id = cell;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 o = vec2(float(i), float(j));
        vec2 q = o + 0.15 + 0.7 * hash2(cell + o) - fr;
        float dd = dot(q, q);
        if (dd < d1) { d2 = d1; d1 = dd; id = cell + o; }
        else if (dd < d2) { d2 = dd; }
      }
    }
    float gap = sqrt(max(d2, 0.0)) - sqrt(max(d1, 0.0));
    float crag = 1.0 - smoothstep(0.0, px * 1.7, max(gap - 0.022, 0.0));
    float lit = step(0.7, hash2(id + 3.1).x);
    col *= 1.0 - 0.6 * max(crag, border);
    col += EMBER * crag * lit * 0.5;
  }
  col += vec3(0.85, 0.88, 0.95) * spec * 0.32;
  col += vec3(0.55, 0.6, 0.72) * rim * 0.22;
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), clamp(uFade, 0.0, 1.0));
}
`
