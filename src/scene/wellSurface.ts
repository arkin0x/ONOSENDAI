/**
 * wellSurface.ts - what belongs to a gravity well's metal (owner, 2026-12-22, after walking a core of 32 gibsons: "the
 * speckles in the well change relative to your angle, and when the well is large, the spekles move much slower than
 * you do walking, so it makes you feel like youre not moving ... we need some texture when near the surface that shows
 * how fast youre moving").
 *
 * The silver is a mirror: all it shows is the sky, by angle, and nothing of its own. These marks are set in the ball
 * itself, measured in gibsons, so one passes under your feet exactly as fast as you walk, on a ball of any size.
 *
 * | Mark | Size and spacing | Seen |
 * |---|---|---|
 * | grains and stars | one lattice of MARK_CELL gibsons, MARK_KEEP of its cells filled: most with a pointed grain a tenth to a fifth of a gibson long, one in six with a slim needle star up to three tenths long; each set and turned its own way; pale silver, one in eight a soft cyan or violet, a dark hairline seat round each so it shows on bright metal as on dark; each brightens and dims as the eye passes it | close: each goes as a pixel nears its own width, the grains first, and all are gone by MARK_FADE[1] gibsons from the eye |
 * | roses | an engraved eight pointed rose in two fine rings, about 2.3 gibsons across, one to each cell of about ROSE_CELL gibsons, a cyan stone at its heart; none on a core under ROSE_SMALL[0] gibsons | further: gone by ROSE_FADE[1] gibsons |
 *
 * Nothing repeats evenly, so nothing strobes at walking speed (9.5 gibsons a second is a third of a gibson a frame).
 *
 * Even all over (wsCell): the ball is cut as a cube pressed onto it, each face into square cells even by angle, a whole
 * number to a face, and a mark stays inside its own cell. No poles, and no seam a mark could cross.
 *
 * Still: each mark's edge is as soft as the pixel's footprint on the ball (the caller's `px`, from derivatives of the
 * smooth position, never of a cell's own coordinates, which jump), and each fades out as that footprint nears its size.
 * From far off the ball is plain polished silver.
 *
 * Phones (BUILDER-RULES, black squares): no pow; every normalize, inversesqrt and division is of something held away
 * from zero (a mark's arm is never under GRAIN_REACH[0]); every smoothstep has its lower edge first; what comes back is clamped by the caller.
 */

/** The lattices' cells, gibsons (each face of the cube takes the whole number of cells nearest to this). */
export const MARK_CELL = 0.6
export const ROSE_CELL = 13
/** The share of the marks' cells that carry one, and of all cells that carry a star, not a grain. */
export const MARK_KEEP = 0.85
export const STAR_SHARE = 0.16
/** A grain's and a star's long half arm, gibsons: least and most. */
export const GRAIN_REACH: readonly [number, number] = [0.045, 0.1]
export const STAR_REACH: readonly [number, number] = [0.11, 0.155]
export const ROSE_REACH = 1.15
/** How far a mark is set off its cell's middle at most, as a share of the cell (each way half of it): small enough that it stays inside its cell. */
export const GRAIN_JITTER = 0.45
export const STAR_JITTER = 0.15
export const ROSE_JITTER = 0.4
/**
 * A point `k` cells from a mark's place, by the larger of its two coordinates in the lattice, is never nearer to it on
 * the ball than this share of `k` cells (a cell at a face's corner is the most squeezed: 0.7). A pixel further than a
 * mark reaches, by this measure, skips the mark's arithmetic.
 */
export const CELL_LEAST = 0.65
/** Gibsons from the eye from which each begins to go, and at which it is gone. */
export const MARK_FADE: readonly [number, number] = [9, 22]
export const ROSE_FADE: readonly [number, number] = [18, 42]
/** A core under ROSE_SMALL[0] gibsons carries no rose (six of them would crowd it), one of ROSE_SMALL[1] or more all of them. */
export const ROSE_SMALL: readonly [number, number] = [5, 9]

const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v))

/** A needle star in arm lengths: its slimness, how long its cross arm is, and what turns each lozenge's own measure into a distance. */
const shape = (slim: number, cross: number): { invSlim: number; invCross: number; invSlim2: number; k1: number; k2: number } => ({
  invSlim: 1 / slim, invCross: 1 / cross, invSlim2: 1 / (slim * 0.8),
  k1: slim / Math.hypot(1, slim), k2: (cross * slim * 0.8) / Math.hypot(cross, slim * 0.8),
})
const GRAIN = shape(0.24, 0.4)
const STAR = shape(0.11, 0.4)
const mixed = (k: keyof typeof GRAIN): string => `mix(${GRAIN[k].toFixed(5)}, ${STAR[k].toFixed(5)}, big)`

/**
 * `wsFace`: the face of the lattice's cube the way `n` (unit) leaves by, and its two coordinates there, -1 to 1, even
 * by angle. Worked out once a pixel, for both lattices.
 * `wsCellId`: the cell of a lattice of about `cell` gibsons on a ball of `rc` the pixel is in, how many there are to a
 * face, and three numbers of the cell's own, 0 to 1.
 * `wsFrom`: the pixel's place in gibsons from that cell's mark, set `off` cells off its middle, along two axes square
 * to each other on the ball.
 * `wsStar`: a needle star of long half arm 1, two pointed lozenges crossed: below 0 inside.
 * `wsMarks`: the grains and stars: how much of the pixel one covers, its dark seat round it, and its light. A pixel
 * out of reach of its cell's mark (most are) stops after the cell's numbers: one hash, no more.
 * `wsRose`: the rare engraved rose, and `clear`, 0 within its rings, where no other mark is set.
 * No trigonometry: the arc tangent that makes the lattice even by angle is a short polynomial, and the way back from
 * a cell to its place on the ball is the tangent as a ratio of two (right to a millionth over the eighth of a turn it
 * is asked for). The two need not be exact inverses: a mark is only set a hair off its cell's middle.
 */
export const WELL_SURFACE_LATTICE = `
vec3 wsHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
void wsFace(vec3 n, out vec3 fN, out vec3 fU, out vec3 fV, out vec2 s) {
  // Which of the three axes n is most along (one of mx, my, mz is 1), with no branch; the other two, in turn, are the face's own.
  vec3 a = abs(n);
  float mx = step(max(a.y, a.z), a.x);
  float my = (1.0 - mx) * step(a.z, a.y);
  float mz = 1.0 - mx - my;
  fN = vec3(mx, my, mz) * (mx * n.x + my * n.y + mz * n.z < 0.0 ? -1.0 : 1.0);
  fU = vec3(mz, mx, my);
  fV = vec3(my, mz, mx);
  float m = max(dot(n, fN), 0.001);
  // Even by angle: the arc tangent of -1..1 (half a quarter turn either way) as a short polynomial, right to a hundred
  // thousandth of a radian, times 4 / pi.
  vec2 u = clamp(vec2(dot(n, fU), dot(n, fV)) / m, -1.0, 1.0);
  vec2 u2 = u * u;
  s = u * (1.2730689 + u2 * (-0.4205504 + u2 * (0.2293626 + u2 * (-0.1083947 + u2 * 0.0265281))));
}
vec3 wsCellId(vec2 s, vec3 fN, float rc, float cell, float seed, out vec2 ci, out float count) {
  count = max(1.0, floor(rc * 1.5707963268 / cell + 0.5));
  ci = clamp(floor((s * 0.5 + 0.5) * count), 0.0, count - 1.0);
  return wsHash3(vec3(ci, dot(fN, vec3(1.0, 2.0, 3.0)) + seed * 13.0 + count * 0.37));
}
vec2 wsFrom(vec3 n, vec3 fN, vec3 fU, vec3 fV, float rc, vec2 ci, float count, vec2 off) {
  vec2 x = clamp(((ci + 0.5 + off) / count) * 2.0 - 1.0, -1.0, 1.0) * 0.7853981634;
  vec2 x2 = x * x;
  // The tangent of x: the divisor is never under 690.
  vec2 uvc = x * (945.0 - x2 * (105.0 - x2)) / (945.0 - x2 * (420.0 - 15.0 * x2));
  vec3 dc = normalize(fN + fU * uvc.x + fV * uvc.y);
  // Two axes square to dc and to each other, with no square root (the divisor is 1 or more).
  float sg = dc.z < 0.0 ? -1.0 : 1.0;
  float ka = -1.0 / (sg + dc.z);
  float kb = dc.x * dc.y * ka;
  vec3 d = (n - dc) * rc;
  return vec2(dot(d, vec3(1.0 + sg * dc.x * dc.x * ka, sg * kb, -sg * dc.x)), dot(d, vec3(kb, sg + dc.y * dc.y * ka, -dc.y)));
}
float wsStar(vec2 q, float invSlim, float invCross, float invSlim2, float k1, float k2) {
  vec2 r = abs(q);
  return min((r.x + r.y * invSlim - 1.0) * k1, (r.y * invCross + r.x * invSlim2 - 1.0) * k2);
}
void wsMarks(vec3 n, vec3 fN, vec3 fU, vec3 fV, vec2 s, float rc, float px, vec3 V, out float cov, out float seat, out vec3 tint) {
  vec2 ci; float count;
  vec3 h1 = wsCellId(s, fN, rc, ${f(MARK_CELL)}, 1.0, ci, count);
  vec3 h2 = fract(h1.yzx * vec3(47.31, 61.73, 53.97) + 0.123);
  float big = step(${f(1 - STAR_SHARE)}, h2.x);
  float size = fract(h2.x * 31.0);
  float L = mix(mix(${f(GRAIN_REACH[0])}, ${f(GRAIN_REACH[1])}, size), mix(${f(STAR_REACH[0])}, ${f(STAR_REACH[1])}, size), big);
  vec2 off = (h1.xy - 0.5) * mix(${f(GRAIN_JITTER)}, ${f(STAR_JITTER)}, big);
  float aa = max(px, 1e-5);
  cov = 0.0;
  seat = 0.0;
  tint = vec3(0.0);
  // Most pixels are nowhere near their cell's mark, or their cell has none: nothing more is worked out for them.
  vec2 ds = abs((s * 0.5 + 0.5) * count - (ci + 0.5 + off));
  if (h2.z > ${f(MARK_KEEP)} || max(ds.x, ds.y) * (rc * 1.5707963268 / count) * ${f(CELL_LEAST)} > L * 1.06 + aa) return;
  vec2 q = wsFrom(n, fN, fU, fV, rc, ci, count, off);
  // Turned its own way: a point of the square |x| + |y| = 1 made a unit way (its length is never under 0.7).
  float ta = h2.y * 2.0 - 1.0;
  vec2 t = vec2(ta, 1.0 - abs(ta));
  t *= inversesqrt(max(dot(t, t), 0.25));
  q = vec2(t.x * q.x + t.y * q.y, t.x * q.y - t.y * q.x) / L;
  float sd = wsStar(q, ${mixed('invSlim')}, ${mixed('invCross')}, ${mixed('invSlim2')}, ${mixed('k1')}, ${mixed('k2')}) * L;
  // Gone as a pixel nears the mark's own size: the grains first.
  float on = 1.0 - smoothstep(0.35, 1.0, aa / L);
  float inner = clamp(0.5 - sd / aa, 0.0, 1.0);
  cov = inner * on;
  seat = (clamp(0.5 - (sd - L * 0.06) / aa, 0.0, 1.0) - inner) * on;
  // Each catches the light from its own side: brighter and dimmer as the way to the eye swings past it.
  float tw = abs(fract(dot(V, h1 - 0.5) * 1.5 + h2.z * 7.0) * 2.0 - 1.0);
  vec3 stone = h1.z < 0.07 ? vec3(0.5, 0.82, 0.9) : h1.z < 0.12 ? vec3(0.7, 0.6, 0.93) : vec3(0.84, 0.87, 0.92);
  tint = stone * (0.42 + 0.58 * tw * tw);
}
void wsRose(vec3 n, vec3 fN, vec3 fU, vec3 fV, vec2 s, float rc, float dist, float px, out float shade, out vec3 light, out float clear) {
  vec2 ci; float count;
  vec3 h1 = wsCellId(s, fN, rc, ${f(ROSE_CELL)}, 9.0, ci, count);
  vec2 off = (h1.xy - 0.5) * ${f(ROSE_JITTER)};
  float aa = max(px, 1e-5);
  shade = 0.0;
  light = vec3(0.0);
  clear = 1.0;
  vec2 ds = abs((s * 0.5 + 0.5) * count - (ci + 0.5 + off));
  if (max(ds.x, ds.y) * (rc * 1.5707963268 / count) * ${f(CELL_LEAST)} > 1.5 + aa) return;
  vec2 q = wsFrom(n, fN, fU, fV, rc, ci, count, off);
  float r = length(q);
  const float R1 = ${f(ROSE_REACH)};
  const float R2 = 0.6;
  float star = min(wsStar(q / R1, ${(1 / 0.12).toFixed(5)}, 1.0, ${(1 / 0.12).toFixed(5)}, ${(0.12 / Math.hypot(1, 0.12)).toFixed(5)}, ${(0.12 / Math.hypot(1, 0.12)).toFixed(5)}) * R1,
    wsStar(vec2(q.x + q.y, q.y - q.x) * (0.70710678 / R2), 5.0, 1.0, 5.0, ${(0.2 / Math.hypot(1, 0.2)).toFixed(5)}, ${(0.2 / Math.hypot(1, 0.2)).toFixed(5)}) * R2);
  float outside = clamp(star / aa + 0.5, 0.0, 1.0);
  float rings = min(abs(r - 0.78), abs(r - 0.85));
  // The rose's outline, a smaller one inside it, and the two rings where they are not behind the rose.
  float d = min(min(abs(star), abs(star + 0.05)), mix(1000.0, rings, outside));
  const float HW = 0.009;
  float cov = clamp((HW - d) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * HW / aa);
  float amount = smoothstep(${f(ROSE_SMALL[0])}, ${f(ROSE_SMALL[1])}, rc) * (1.0 - smoothstep(${f(ROSE_FADE[0])}, ${f(ROSE_FADE[1])}, dist));
  float fine = (1.0 - smoothstep(0.03, 0.12, px)) * amount;
  float broad = (1.0 - smoothstep(0.2, 0.5, px)) * amount;
  float gem = clamp((0.06 - r) / aa + 0.5, 0.0, 1.0);
  shade = cov * fine * 0.55;
  light = vec3(0.025, 0.028, 0.035) * (1.0 - outside) * broad * (1.0 - cov) + vec3(0.25, 0.6, 0.7) * gem * fine;
  clear = mix(1.0, smoothstep(1.25, 1.5, r), step(0.001, amount));
}`

/**
 * The surface picked: `wellSurface` for scene/wellCore.ts coreFragment. Each lattice is worked out only where it can
 * be seen (near enough, the pixel small enough): a far ball pays for none of it. No derivative is taken in here, so
 * the branches are safe.
 */
export const WELL_SURFACE = `
${WELL_SURFACE_LATTICE}
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {
  shade = 0.0;
  light = vec3(0.0);
  if (dist >= ${f(ROSE_FADE[1])} || px >= 0.5) return;
  vec3 fN; vec3 fU; vec3 fV; vec2 s;
  wsFace(n, fN, fU, fV, s);
  float clear = 1.0;
  if (rc > ${f(ROSE_SMALL[0])}) wsRose(n, fN, fU, fV, s, rc, dist, px, shade, light, clear);
  if (dist < ${f(MARK_FADE[1])} && px < ${f(STAR_REACH[1])}) {
    float cov; float seat; vec3 tint;
    wsMarks(n, fN, fU, fV, s, rc, px, V, cov, seat, tint);
    float seen = (1.0 - smoothstep(${f(MARK_FADE[0])}, ${f(MARK_FADE[1])}, dist)) * clear;
    // Set in, not laid on: under a mark the silver itself gives way to it, so it shows on bright metal as on dark.
    shade = max(shade, (seat * 0.55 + cov * 0.88) * seen);
    light += tint * cov * seen * 0.88;
  }
}`
