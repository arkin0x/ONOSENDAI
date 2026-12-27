/**
 * wellCrags.ts - a wild gravity well's surface (owner, 2026-12-26: "give the wild wells a cracked and random looking
 * texture instead of a plated texture ... basically look the same as the plates but have random crags instead of nice
 * orderly lines and instead of blue, glows will have orange or red glows").
 *
 * The same polished silver ball as a placed well (scene/wellCore.ts), the same engraving and the same grains and
 * stars (scene/wellSurface.ts). Where a placed well is cut into panels by straight seams, a wild one is cracked: a
 * network of jagged crags, and in some of them an ember glows, orange to red. WELL_CRAGS takes the place of
 * WELL_SURFACE in coreFragment, and nothing else of the core changes: the mirror and the lens see it as they see a
 * placed core.
 *
 * | Part | What | Seen |
 * |---|---|---|
 * | rifts | the whole ball is cracked into a few dozen great plates (RIFT_CELLS to a face of the lattice's cube, 4 to 6 by the well): every width is a share of the plate's size, so a small well and a giant are cracked alike; RIFT_LIT of them glow, a dark groove with an ember in it, red at its edges and hotter at its heart | from far off, and close on a small core: close a rift is as fine as engraving; further off it keeps about a pixel's width until that is a share of its plate, then dims, and a ball a few dozen pixels across is plain silver |
 * | crags | on a core large enough to have room between its rifts, a finer network, a crag about every CRAG_CELL gibsons: engraved hairlines as fine as a placed well's seams, CRAG_LIT of them with a hairline ember | close, where they take the rifts' place (CRAG_SWAP): standing on a large core these are what you walk over, and the rifts come up as you leave it |
 * | grains and stars | a placed well's own, unchanged, and none on a crag | close |
 *
 * How a network is made, on the lattice the mesh carries (scene/wellCore.ts latticeAt). Each cell has a node, set its
 * own way off the middle. Each edge between two cells has one place where a crag may cross it, and a slant it crosses
 * at; the two cells read the same numbers for it, so the crag runs straight through. In a cell, a crag goes from the
 * node by a turn set to one side to a joint a little inside the edge, and on to the crossing: three straight strokes,
 * so every crag is a run of sharp turns, no curve and no step. A node takes its up-and-down crag upward or downward, never both, so
 * three crags meet at a node and never four in a cross, as real cracks meet. CRAG_DROP of the crossings carry no
 * crag: plates of many sizes, and where a node is left with one crag it ends there in a point. At some turns the
 * crag forks: a pointed splinter runs on the way it came.
 *
 * No edge of the cube shows: across a face's own edge the two faces read the same crossing (it is numbered by the
 * pair of faces and its place along the edge, which both count alike), and it crosses square to the edge, where the
 * two faces' lattices mirror each other.
 *
 * No two wells alike: every number above comes from a hash salted with the well's own number (cragSeed of its id).
 *
 * Still, and sharp: every stroke is measured exactly, in gibsons, by the lattice's own measure where the pixel is
 * (wsFlat), and its edge is as soft as the pixel's footprint (`px`); a stroke thinner than a pixel dims by its share
 * of the pixel, never flickers. Nothing moves and nothing pulses.
 *
 * Phones (BUILDER-RULES, black squares): no pow, no square root, no trigonometry; every inversesqrt and division is of
 * something held away from zero; every smoothstep has its lower edge first; what comes back is clamped by the caller.
 * No derivative is taken in here, so the branches are safe.
 *
 * Cost: a pixel sees one network, never both, pays for its cell's
 * five hashes, looks at two crags of the cell's four, and pays for the strokes of only those whose box it is in, most
 * often none. Measured in scripts/wild-crags-shots.mjs cost, beside a placed core.
 */
import { MARK_FADE, PANEL_CELL, PANEL_LINE, PANEL_REACH, STAR_REACH, WELL_SURFACE_LATTICE } from './wellSurface'

/** How many rift cells a face of the cube has: one of these, by the well's own number. */
export const RIFT_CELLS: readonly number[] = [4, 5, 6]
/** The finer crags' cell, gibsons. */
export const CRAG_CELL = 3.5
/** Gibsons from the eye from which the finer crags begin to go, at which they are gone and the rifts begin, and at which the rifts are whole. */
export const CRAG_SWAP: readonly [number, number, number] = [23, 30, 37]
/** A core has the finer crags only if a face has at least this many times more of their cells than of rift cells; a smaller core shows its rifts close too. */
export const CRAG_ROOM = 2
/** How far off its cell's middle a node is set at most, and a crossing off its edge's middle, as shares of the cell (each way half of it). */
export const CRAG_NODE = 0.4
export const CRAG_CROSS = 0.36
/** The most a crag slants as it crosses an edge: sideways for each step across. */
export const CRAG_SLANT = 0.8
/** How far inside the edge a crag's joint is, a share of the cell: least and most. */
export const CRAG_JOINT: readonly [number, number] = [0.1, 0.24]
/** The share of crossings that carry no crag. */
export const CRAG_DROP = 0.24
/** A crag's first turn, between its node and its joint: how far aside it is set, as a share of that run, least and most. */
export const CRAG_JOG: readonly [number, number] = [0.12, 0.3]
/** The share of first turns with a splinter, and its length as a share of the run from the node to the turn: least and most. */
export const CRAG_FORK_SHARE = 0.5
export const CRAG_FORK: readonly [number, number] = [0.45, 0.9]
/** A crag's width is its network's width times this: least and most. */
export const CRAG_STOUT: readonly [number, number] = [0.65, 1.45]
/** The share of crags with an ember in them: of the rifts, and of the finer ones. */
export const RIFT_LIT = 0.55
export const CRAG_LIT = 0.35
/**
 * A rift's widths. Close, it is as fine as engraving (RIFT_NEAR, gibsons: half the width of its engraved line, of
 * the ember in it, and how far its glow reaches). Further off it keeps a width on the screen (RIFT_HELD, pixels, the
 * same three), so the cracks still show on a ball a hundred pixels across, up to a share of its plate's size
 * (RIFT_MOST, for a rift cell of PANEL_CELL gibsons; each grows with the cell), past which it dims and goes. Its
 * groove is RIFT_GROOVE times as wide as its ember.
 */
export const RIFT_NEAR: readonly [number, number, number] = [0.012, 0.012, 0.16]
export const RIFT_HELD: readonly [number, number, number] = [0.4, 0.6, 3.5]
export const RIFT_MOST: readonly [number, number, number] = [0.02, 0.05, 0.3]
export const RIFT_GROOVE = 1.7
/** The pixel's footprint, in those same units, from which a rift's engraving begins to go and is gone, and its ember. */
export const RIFT_FINE: readonly [number, number] = [0.05, 0.2]
export const RIFT_BROAD: readonly [number, number] = [0.35, 0.9]
/** An ember's colours: the cooler and the warmer a crag may be, and its heart where it is wide enough to show one. */
export const EMBER_RED: readonly [number, number, number] = [1.0, 0.1, 0.03]
export const EMBER_ORANGE: readonly [number, number, number] = [1.0, 0.42, 0.05]
export const EMBER_HEART: readonly [number, number, number] = [1.0, 0.74, 0.3]
/** The finer crags' ember: half the width of its groove and of the light in it, gibsons (a placed well's lit seam is PANEL_GROOVE and PANEL_GLOW_LINE). */
export const CRAG_GROOVE = 0.024
export const CRAG_EMBER = 0.01
/** The well's own number is one of this many, from 0 up to CRAG_SEEDS / CRAG_SEED_STEPS. */
export const CRAG_SEEDS = 32768
export const CRAG_SEED_STEPS = 64

const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v))
const n5 = (v: number): string => { const t = v.toFixed(5).replace(/0+$/, ''); return t.endsWith('.') ? `${t}0` : t }
const v3 = (c: readonly [number, number, number]): string => `vec3(${c.map(n5).join(', ')})`

/** A 32 bit number from a well's id (FNV-1a over its characters). */
function idHash(id: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  // Stirred once more, so ids that differ in their last character alone are far apart.
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12
  return h >>> 0
}

/** A wild well's own number for its crags, from its id: the same id gives the same crags, on every screen. */
export function cragSeed(id: string): number {
  return (idHash(id) % CRAG_SEEDS) / CRAG_SEED_STEPS
}

/**
 * A wild core's own numbers for the shader's `uCrag`: how many rift cells a face has, how many of the finer crags'
 * cells, whether a core of its size has the finer crags (1 or 0), and the well's own number. Worked out once for the
 * well, as latticeOf is (scene/wellSurface.ts): `new Vector4().fromArray(cragsOf(well.id, well.core))`.
 */
export function cragsOf(id: string, rc: number): [number, number, number, number] {
  const rifts = RIFT_CELLS[(idHash(id) >>> 16) % RIFT_CELLS.length]
  const crags = Math.max(1, Math.floor((rc * Math.PI) / 2 / CRAG_CELL + 0.5))
  return [rifts, crags, crags / rifts >= CRAG_ROOM ? 1 : 0, cragSeed(id)]
}

const fr = (v: number): number => v - Math.floor(v)

/** The shader's wsHash3 (scene/wellSurface.ts), in step with it. */
export function cragHash(x: number, y: number, z: number): [number, number, number] {
  let p = [fr(x * 0.1031), fr(y * 0.103), fr(z * 0.0973)]
  const d = p[0] * (p[1] + 33.33) + p[1] * (p[0] + 33.33) + p[2] * (p[2] + 33.33)
  p = [p[0] + d, p[1] + d, p[2] + d]
  return [fr((p[0] + p[1]) * p[2]), fr((p[0] + p[0]) * p[1]), fr((p[1] + p[0]) * p[0])]
}

/** What a crag does at one edge of the lattice: where along the edge it crosses (0 to 1), its slant, whether there is one, and its own number. */
export interface CragEdge { at: number; slant: number; on: boolean; number: number }

/**
 * The shader's cgEdge, in step with it: the edge of face `face` (scene/wellCore.ts latticeAt's `seed`) whose low
 * corner is the lattice corner `ex`, `ey`, of `count` cells a face, for the salt `salt`. `way` 0 is an edge crossed
 * going along the lattice's first way, 1 along its second. Here so a test can read what the shader will draw.
 */
export function cragEdge(ex: number, ey: number, way: 0 | 1, face: number, salt: number, count: number): CragEdge {
  const line = way === 0 ? ex : ey
  const k = way === 0 ? ey : ex
  const rim = line < 0.5 || line > count - 0.5
  const other = (((Math.abs(face) - 1 + 1 + way) % 3) + 1) * (line < 0.5 ? -1 : 1)
  const h = rim
    ? cragHash(k, face * other * 1.7 + (face + other) * 0.61 + 40, salt + 5)
    : cragHash(ex, ey, salt + face * 3.3 + way * 1.9)
  const kept = h[1] >= CRAG_DROP
  const brick = way === 0 || (ex + ey) % 2 < 0.5
  return {
    at: 0.5 + (h[0] - 0.5) * CRAG_CROSS,
    slant: rim ? 0 : (h[2] - 0.5) * 2 * CRAG_SLANT,
    on: rim ? kept : brick && kept,
    number: fr(h[0] * 61 + h[2] * 17),
  }
}

/**
 * `cgSeg`: the pixel is the origin; how far the stroke from `a` to `b` is from it, and how far along the stroke its
 * nearest point is (0 at `a`, 1 at `b`).
 * `cgLine`: how much of the pixel a stroke of half width `w` covers, `d` away: as soft as the pixel, and dimmer by
 * its share of the pixel once it is thinner than one.
 * `cgEdge`: an edge's numbers, the same from both its cells (cragEdge above).
 * `cgStroke`: cgSeg for a stroke between two places of the cell, worked out only for a pixel in reach of its box.
 * `cgInk`: keeps the stroke whose edge is nearest the pixel.
 * `cgLink`: one crag of a cell, from its node `N` out to the edge on its `side`, by its turn, its joint and its
 * crossing, with its splinter.
 * `cgCrags`: a whole network: the pixel's cell, its node, its four edges, the two crags on the pixel's side of the
 * node, and what the other two show at the node itself; then the engraving and the ember, once.
 * `wd`: half the width of the engraved line, of a groove, of the ember, and the glow's reach, gibsons. `fd`: how much
 * of the engraving and of the light shows, the share of crags lit, and how much of the glow.
 */
export const WELL_CRAGS_LATTICE = `
uniform vec4 uCrag;
vec2 cgSeg(vec2 a, vec2 b) {
  vec2 ba = b - a;
  float t = clamp(-dot(a, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  vec2 c = a + ba * t;
  float d2 = dot(c, c);
  return vec2(d2 * inversesqrt(max(d2, 1e-10)), t);
}
float cgLine(float d, float w, float ia) {
  return clamp((w - d) * ia + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w * ia);
}
vec4 cgEdge(vec2 e, float way, float face, float salt, float count) {
  float line = way < 0.5 ? e.x : e.y;
  float k = way < 0.5 ? e.y : e.x;
  float rim = step(line, 0.5) + step(count - 0.5, line);
  // The face over the rim: both faces number the crossing by the pair of them and its place along the edge.
  float other = (mod(abs(face) + way, 3.0) + 1.0) * (line < 0.5 ? -1.0 : 1.0);
  vec3 h = wsHash3(rim > 0.5 ? vec3(k, face * other * 1.7 + (face + other) * 0.61 + 40.0, salt + 5.0) : vec3(e, salt + face * 3.3 + way * 1.9));
  // A node takes its up-and-down crag upward or downward, never both: three meet at a node, never four in a cross.
  float brick = way < 0.5 ? 1.0 : step(mod(e.x + e.y, 2.0), 0.5);
  return vec4(0.5 + (h.x - 0.5) * ${n5(CRAG_CROSS)}, (h.z - 0.5) * ${n5(2 * CRAG_SLANT)} * (1.0 - min(rim, 1.0)), step(${n5(CRAG_DROP)}, h.y) * max(brick, min(rim, 1.0)), fract(h.x * 61.0 + h.z * 17.0));
}
vec2 cgStroke(vec2 f, vec2 a, vec2 b, vec2 pad, float count, vec3 met) {
  vec2 lo = min(a, b) - pad;
  vec2 hi = max(a, b) + pad;
  vec2 far = vec2(1000.0, 0.0);
  // Most pixels are in no stroke's box: nothing more is worked out for them.
  if (f.x >= lo.x && f.y >= lo.y && f.x <= hi.x && f.y <= hi.y) far = cgSeg(wsFlat(a - f, count, met), wsFlat(b - f, count, met));
  return far;
}
void cgInk(float d, float w, inout vec3 ink) {
  if (d - w < ink.x) ink.xy = vec2(d - w, w);
  ink.z = min(ink.z, d);
}
void cgLink(vec2 f, vec2 N, vec2 side, vec4 E, float L, float lone, vec2 pad, float count, vec3 met, float line, float share, inout vec3 ink, inout vec4 hot) {
  // Its crossing on the edge that way, and its joint a little inside: the crag runs straight through the crossing at the edge's slant.
  vec2 way = abs(side).yx;
  vec2 C = max(side, 0.0) + way * E.x;
  vec2 M = C - side * L - way * (E.y * L * (side.x + side.y));
  // Its first turn, set aside from the straight run to the joint, and never more aside than out: a crag leaves its node within its own quarter.
  vec2 run = M - N;
  float jn = fract(E.w * 47.0 + L * 29.0);
  vec2 J = N + run * (0.35 + 0.3 * jn) + vec2(-run.y, run.x) * ((fract(jn * 7.0) < 0.5 ? -1.0 : 1.0) * (${n5(CRAG_JOG[0])} + ${n5(CRAG_JOG[1] - CRAG_JOG[0])} * fract(jn * 13.0)));
  J += side * max(abs(dot(J - N, way)) + 0.02 - dot(J - N, side), 0.0);
  J = clamp(J, 0.07, 0.93);
  vec2 s0 = cgStroke(f, N, J, pad, count, met);
  vec2 s1 = cgStroke(f, J, M, pad, count, met);
  vec2 s2 = cgStroke(f, M, C, pad, count, met);
  float d12 = min(s1.x, s2.x);
  float d = min(s0.x, d12);
  float stout = ${n5(CRAG_STOUT[0])} + ${n5(CRAG_STOUT[1] - CRAG_STOUT[0])} * fract(E.w * 5.0);
  // A crag that ends at its node comes to a point there.
  float taper = mix(1.0, clamp(s0.y * 1.3, 0.0, 1.0), lone * step(s0.x, d12));
  if (d < 999.0) {
    cgInk(d, stout * taper * line, ink);
    if (fract(E.w * 13.0) < share && d < hot.x) hot = vec4(d, stout * taper, E.w, taper);
  }
  // At some turns it forks: a pointed splinter runs on the way the crag came.
  if (fract(E.w * 23.0 + L * 41.0) < ${n5(CRAG_FORK_SHARE)}) {
    vec2 sb = cgStroke(f, J, clamp(J + (J - N) * (${n5(CRAG_FORK[0])} + ${n5(CRAG_FORK[1] - CRAG_FORK[0])} * fract(jn * 19.0)), 0.05, 0.95), pad, count, met);
    if (sb.x < 999.0) cgInk(sb.x, stout * (1.0 - sb.y) * line, ink);
  }
}
void cgCrags(vec2 g01, float face, float salt, vec3 met, float count, vec4 wd, vec4 fd, float aa, float ia, inout float shade, inout vec3 light, inout float clear) {
  vec2 g = g01 * count;
  vec2 ci = clamp(floor(g), 0.0, count - 1.0);
  vec2 f = g - ci;
  // Gibsons to a step of the lattice along each of its two ways (the second leans on the first: never under 1), and so the reach in steps.
  float k = met.z / count;
  float lean = inversesqrt(1.0 + met.y * met.y);
  vec2 pad = (wd.w + aa) / max(vec2(k * met.x * lean, k), 1e-4);
  vec3 hN = wsHash3(vec3(ci, salt + face * 3.3 + 0.7));
  vec2 N = 0.5 + (hN.xy - 0.5) * ${n5(CRAG_NODE)};
  // A crag leaves its node within its own quarter, so a pixel has two to look at: the one to its side of the node, and the one above or below.
  vec2 o = f - N;
  vec2 hi = step(0.0, o);
  vec4 eX = cgEdge(ci + vec2(hi.x, 0.0), 0.0, face, salt, count);
  vec4 eY = cgEdge(ci + vec2(0.0, hi.y), 1.0, face, salt, count);
  vec4 eX2 = cgEdge(ci + vec2(1.0 - hi.x, 0.0), 0.0, face, salt, count);
  vec4 eY2 = cgEdge(ci + vec2(0.0, 1.0 - hi.y), 1.0, face, salt, count);
  float lone = step(eX.z + eY.z + eX2.z + eY2.z, 1.5);
  // Each joint's depth inside its edge, the cell's own for that edge.
  vec2 L = ${n5(CRAG_JOINT[0])} + ${n5(CRAG_JOINT[1] - CRAG_JOINT[0])} * fract(vec2(eX.w, eY.w) * 37.0 + hN.z * (vec2(3.0, 7.0) + hi * vec2(2.0, 4.0)));
  // The ink nearest the pixel (how far past its edge, its half width, how far its middle) and the nearest ember (how far, its width, its number, its taper).
  vec3 ink = vec3(1000.0, 0.0, 1000.0);
  vec4 hot = vec4(1000.0, 0.0, 0.0, 0.0);
  if (eX.z > 0.5) cgLink(f, N, vec2(hi.x * 2.0 - 1.0, 0.0), eX, L.x, lone, pad, count, met, wd.x, fd.z, ink, hot);
  if (eY.z > 0.5) cgLink(f, N, vec2(0.0, hi.y * 2.0 - 1.0), eY, L.y, lone, pad, count, met, wd.x, fd.z, ink, hot);
  // Round the node itself the crags on its other sides show too (one that ends there has come to a point).
  if (abs(o.x) < pad.x + 0.03 && abs(o.y) < pad.y + 0.03 && lone < 0.5) {
    vec2 n = wsFlat(-o, count, met);
    float n2 = dot(n, n);
    float dN = n2 * inversesqrt(max(n2, 1e-10));
    vec2 stout = (${n5(CRAG_STOUT[0])} + ${n5(CRAG_STOUT[1] - CRAG_STOUT[0])} * fract(vec2(eX2.w, eY2.w) * 5.0)) * vec2(eX2.z, eY2.z);
    cgInk(dN, max(stout.x, stout.y) * wd.x, ink);
    vec2 lit = step(fract(vec2(eX2.w, eY2.w) * 13.0), vec2(fd.z)) * stout;
    if (max(lit.x, lit.y) > 0.0 && dN < hot.x) hot = vec4(dN, max(lit.x, lit.y), lit.x >= lit.y ? eX2.w : eY2.w, 1.0);
  }
  // In reach of a stroke (most pixels are not): the engraving, and an ember: a groove, the light in the groove, hotter at its heart where it is wide enough to show one, and a glow round it.
  if (ink.z < wd.w + aa) {
    float cov = clamp(0.5 - ink.x * ia, 0.0, 1.0) * min(1.0, 2.0 * ink.y * ia);
    float we = hot.y * wd.z;
    float groove = cgLine(hot.x, hot.y * wd.y, ia);
    float ember = cgLine(hot.x, we, ia);
    float heart = clamp(1.0 - hot.x / max(we, 1e-5), 0.0, 1.0);
    float halo = clamp(1.0 - hot.x / max(wd.w, 1e-5), 0.0, 1.0) * hot.w;
    vec3 tone = mix(${v3(EMBER_RED)}, ${v3(EMBER_ORANGE)}, fract(hot.z * 29.0));
    shade = max(shade, max(max(cov * 0.55, groove * 0.7) * fd.x, ember * 0.9 * fd.y));
    light = max(light, mix(tone, ${v3(EMBER_HEART)}, heart * heart * 0.45) * (ember * fd.y) + tone * (halo * halo * fd.w));
    clear = min(clear, clamp((ink.z - wd.w * 0.6) / max(wd.w * 0.4, 1e-5), 0.0, 1.0));
  }
}`

/**
 * The wild surface: `wellSurface` for scene/wellCore.ts coreFragment, in the place of WELL_SURFACE. It reads the
 * lattice the mesh carries and `uLattice` as a placed core's surface does, and one uniform of its own, `uCrag`
 * (cragsOf). The finer crags and the grains are worked out only close, the rifts only further off or on a small core,
 * and only where a pixel is small enough beside them to show one: a ball far off pays for nothing.
 */
export const WELL_CRAGS = `
${WELL_SURFACE_LATTICE}
${WELL_CRAGS_LATTICE}
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {
  shade = 0.0;
  light = vec3(0.0);
  // A rift's widths grow with its cell: unit is what a gibson of a PANEL_CELL cell comes to on this ball.
  float rifts = clamp(uCrag.x, 1.0, 64.0);
  float unit = max(uLattice.x, 0.5) * ${n5(Math.PI / 2 / PANEL_CELL)} / rifts;
  float upx = px / unit;
  if (upx >= ${f(RIFT_BROAD[1])}) return;
  vec2 g01 = clamp(vLattice.xy, -1.0, 1.0) * 0.5 + 0.5;
  float face = floor(vLattice.z + 0.5);
  vec3 met = vec3(vMeasure.xy, vMeasure.z * uLattice.x);
  float aa = max(px, 1e-5);
  float ia = 1.0 / aa;
  float clear = 1.0;
  float salt = clamp(uCrag.w, 0.0, ${f(CRAG_SEEDS / CRAG_SEED_STEPS)});
  // Close on a core with room for them, the finer crags; further off the rifts: one network to a pixel, each gone where the other begins.
  float close = step(0.5, uCrag.z) * step(dist, ${f(CRAG_SWAP[1])});
  float amount = mix(smoothstep(${f(CRAG_SWAP[1])}, ${f(CRAG_SWAP[2])}, dist), 1.0 - smoothstep(${f(CRAG_SWAP[0])}, ${f(CRAG_SWAP[1])}, dist), close);
  amount = mix(amount, 1.0, 1.0 - step(0.5, uCrag.z));
  // A rift close is as fine as engraving; further off its width is held on the screen, up to its share of the plate.
  vec3 held = min(max(vec3(${RIFT_NEAR.map(n5).join(', ')}), px * vec3(${RIFT_HELD.map(n5).join(', ')})), unit * vec3(${RIFT_MOST.map(n5).join(', ')}));
  vec4 wd = mix(vec4(held.x, held.y * ${n5(RIFT_GROOVE)}, held.y, held.z), vec4(${n5(PANEL_LINE)}, ${n5(CRAG_GROOVE)}, ${n5(CRAG_EMBER)}, ${n5(PANEL_REACH)}), close);
  float fine = mix(1.0 - smoothstep(${n5(RIFT_FINE[0])}, ${n5(RIFT_FINE[1])}, upx), 1.0 - smoothstep(0.03, 0.12, px), close) * amount;
  float broad = mix(1.0 - smoothstep(${n5(RIFT_BROAD[0])}, ${n5(RIFT_BROAD[1])}, upx), 1.0 - smoothstep(0.2, 0.5, px), close) * amount;
  if (broad > 0.0) cgCrags(g01, face, salt + close * 517.3, met, mix(rifts, max(uCrag.y, 1.0), close), wd, vec4(fine, broad, mix(${n5(RIFT_LIT)}, ${n5(CRAG_LIT)}, close), mix(fine * 0.16 + broad * 0.1, fine * 0.3, close)), aa, ia, shade, light, clear);
  if (dist < ${f(MARK_FADE[1])} && px < ${f(STAR_REACH[1])} && clear > 0.0) {
    float cov; float seat; vec3 tint;
    wsMarks(g01, face, met, max(uLattice.y, 1.0), aa, ia, V, cov, seat, tint);
    float seen = (1.0 - smoothstep(${f(MARK_FADE[0])}, ${f(MARK_FADE[1])}, dist)) * clear;
    shade = max(shade, (seat * 0.55 + cov * 0.88) * seen);
    light += tint * (cov * seen * 0.88);
  }
}`
