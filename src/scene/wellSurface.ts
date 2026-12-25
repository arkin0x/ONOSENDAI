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
 * Even all over (scene/wellCore.ts latticeAt): the ball is cut as a cube pressed onto it, each face into square cells even by angle, a whole
 * number to a face, and a mark stays inside its own cell. No poles, and no seam a mark could cross.
 *
 * Still: each mark's edge is as soft as the pixel's footprint on the ball (the caller's `px`, from derivatives of the
 * smooth position, never of a cell's own coordinates, which jump), and each fades out as that footprint nears its size.
 * From far off the ball is plain polished silver.
 *
 * Phones (BUILDER-RULES, black squares): no pow, no square root, no trigonometry; every inversesqrt and division is of
 * something held away from zero (the pixel's size, a mark's arm, never under GRAIN_REACH[0], a count, never under 1);
 * every smoothstep has its lower edge first; what comes back is clamped by the caller.
 *
 * Cost: the lattice comes with the mesh (scene/wellCore.ts latticeAt), so a pixel between marks pays for two cells and
 * one hash, and nine pixels in ten are between marks; a mark under a pixel in size, or faded out by distance, is
 * skipped before any of its arithmetic. Measured in scripts/well-surface-shots.mjs cost.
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
/** A number as GLSL, to five places (the shader is handed plain numbers: nothing is left for a phone's compiler to fold). */
const n5 = (v: number): string => { const t = v.toFixed(5).replace(/0+$/, ''); return t.endsWith('.') ? `${t}0` : t }
type Shape = ReturnType<typeof shape>
const shapeOf = (a: Shape): string => [a.invSlim, a.invSlim2, a.k1, a.k2].map(n5).join(', ')
const shapeLess = (a: Shape, b: Shape): string => [a.invSlim - b.invSlim, a.invSlim2 - b.invSlim2, a.k1 - b.k1, a.k2 - b.k2].map(n5).join(', ')

/**
 * A core's own numbers for the shader's `uLattice`: its radius in gibsons, how many cells a face of each lattice has
 * (the whole number nearest to a cell of MARK_CELL and of ROSE_CELL gibsons), and how much of the roses a core of its
 * size shows (ROSE_SMALL). Worked out once for the core, not by every pixel: a pixel's own measure of the radius
 * wavers by a hair across the mesh's flat triangles, and a count must not.
 */
export function latticeOf(rc: number): [number, number, number, number] {
  const cells = (cell: number): number => Math.max(1, Math.floor((rc * Math.PI) / 2 / cell + 0.5))
  const t = Math.min(1, Math.max(0, (rc - ROSE_SMALL[0]) / (ROSE_SMALL[1] - ROSE_SMALL[0])))
  return [rc, cells(MARK_CELL), cells(ROSE_CELL), t * t * (3 - 2 * t)]
}

/**
 * The lattice itself comes with the mesh (scene/wellCore.ts latticeAt): at every corner the cube face's number, the
 * two coordinates there, -1 to 1, even by angle, and the measure that turns a step of the lattice into gibsons on the
 * ball; the drawing spreads them over each small triangle (vLattice, vMeasure), so a pixel works none of it out. On a
 * triangle a twenty-fifth of a radian wide that is right to a few thousandths of a gibson (tested).
 * `wsFlat`: the pixel's place in gibsons from a mark `d` cells away on a lattice of `count` cells a face. It is the
 * lattice's own measure where the pixel is, so it is right next to the mark and a little off further out: a grain is
 * true to a hundredth of its size, a rose's outer ring to a few hundredths on a core of 9 gibsons and less on a larger
 * one (tested). No tangent, no normalize.
 * `wsStar4`: a needle star of four equal points.
 * `wsMarks`: the grains and stars: how much of the pixel one covers, its dark seat round it, and its light. A pixel
 * out of reach of its cell's mark (most are) stops after the cell's numbers: one hash, no more.
 * `wsRose`: the rare engraved rose, and `clear`, 0 within its rings, where no other mark is set. Its place in its cell
 * is two fractions, not a hash: no two roses are ever seen near enough to tell.
 * No trigonometry and no square root in the pixel's work.
 */
export const WELL_SURFACE_LATTICE = `
vec3 wsHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
vec2 wsFlat(vec2 d, float count, vec3 met) {
  return (met.z / count) * vec2(met.x * d.x + met.y * d.y, d.y);
}
// A needle star of four equal points, long half arm 1: below 0 inside (times k, which makes it a distance).
float wsStar4(vec2 q, float invSlim, float k) {
  vec2 r = abs(q);
  return (max(r.x, r.y) + min(r.x, r.y) * invSlim - 1.0) * k;
}
void wsMarks(vec2 g01, float seed, vec3 met, float count, float aa, float ia, vec3 V, out float cov, out float seat, out vec3 tint) {
  vec2 g = g01 * count;
  vec2 ci = clamp(floor(g), 0.0, count - 1.0);
  vec3 h1 = wsHash3(vec3(ci, seed + 13.0 + count * 0.37));
  vec3 h2 = fract(h1.yzx * vec3(47.31, 61.73, 53.97) + 0.123);
  float big = step(${f(1 - STAR_SHARE)}, h2.x);
  float size = fract(h2.x * 31.0);
  // Its long half arm, gibsons: a grain's or a star's, from its least to its most by the cell's own number.
  float L = ${n5(GRAIN_REACH[0])} + ${n5(GRAIN_REACH[1] - GRAIN_REACH[0])} * size + big * (${n5(STAR_REACH[0] - GRAIN_REACH[0])} + ${n5(STAR_REACH[1] - STAR_REACH[0] - GRAIN_REACH[1] + GRAIN_REACH[0])} * size);
  cov = 0.0;
  seat = 0.0;
  tint = vec3(0.0);
  vec2 q = wsFlat(g - ci - 0.5 - (h1.xy - 0.5) * (${n5(GRAIN_JITTER)} + ${n5(STAR_JITTER - GRAIN_JITTER)} * big), count, met);
  // Most pixels are nowhere near their cell's mark, or their cell has none, or the mark is under a pixel: nothing more is worked out for them.
  if (h2.z > ${f(MARK_KEEP)} || aa >= L || max(abs(q.x), abs(q.y)) > L * 1.06 + aa) return;
  // Turned its own way: a point of the square |x| + |y| = 1 made a unit way (its length is never under 0.7).
  float ta = h2.y * 2.0 - 1.0;
  vec2 t = vec2(ta, 1.0 - abs(ta));
  t *= inversesqrt(max(dot(t, t), 0.25));
  float iL = 1.0 / L;
  vec2 r = abs(vec2(t.x * q.x + t.y * q.y, t.x * q.y - t.y * q.x)) * iL;
  // Two pointed lozenges crossed, a grain's or a star's slimness: what is below 0 is inside.
  vec4 sh = vec4(${shapeOf(GRAIN)}) + big * vec4(${shapeLess(STAR, GRAIN)});
  float sd = min((r.x + r.y * sh.x - 1.0) * sh.z, (r.y * ${n5(GRAIN.invCross)} + r.x * sh.y - 1.0) * sh.w) * L;
  // Gone as a pixel nears the mark's own size: the grains first.
  float on = 1.0 - smoothstep(0.35, 1.0, aa * iL);
  float inner = clamp(0.5 - sd * ia, 0.0, 1.0);
  cov = inner * on;
  seat = (clamp(0.5 - (sd - L * 0.06) * ia, 0.0, 1.0) - inner) * on;
  // Each catches the light from its own side: brighter and dimmer as the way to the eye swings past it.
  float tw = abs(fract(dot(V, h1 - 0.5) * 1.5 + h2.z * 7.0) * 2.0 - 1.0);
  vec3 stone = h1.z < 0.07 ? vec3(0.5, 0.82, 0.9) : h1.z < 0.12 ? vec3(0.7, 0.6, 0.93) : vec3(0.84, 0.87, 0.92);
  tint = stone * (0.42 + 0.58 * tw * tw);
}
void wsRose(vec2 g01, float seed, vec3 met, float count, float amount, float px, float aa, float ia, out float shade, out vec3 light, out float clear) {
  vec2 g = g01 * count;
  vec2 ci = clamp(floor(g), 0.0, count - 1.0);
  vec2 off = (fract(ci * vec2(0.7548777, 0.5698403) + ci.yx * vec2(0.3819660, 0.2360680) + seed * vec2(0.4142136, 0.7320508) + count * 0.37) - 0.5) * ${f(ROSE_JITTER)};
  shade = 0.0;
  light = vec3(0.0);
  clear = 1.0;
  vec2 q = wsFlat(g - ci - 0.5 - off, count, met);
  float r2 = dot(q, q);
  if (r2 > (1.5 + aa) * (1.5 + aa)) return;
  float r = r2 * inversesqrt(max(r2, 1e-8));
  // Eight points: four long (ROSE_REACH) and, between them, four of 0.6.
  float star = min(wsStar4(q * ${n5(1 / ROSE_REACH)}, ${n5(1 / 0.12)}, ${n5((0.12 / Math.hypot(1, 0.12)) * ROSE_REACH)}),
    wsStar4(vec2(q.x + q.y, q.y - q.x) * ${n5(Math.SQRT1_2 / 0.6)}, 5.0, ${n5((0.2 / Math.hypot(1, 0.2)) * 0.6)}));
  float outside = clamp(star * ia + 0.5, 0.0, 1.0);
  float rings = min(abs(r - 0.78), abs(r - 0.85));
  // The rose's outline, a smaller one inside it, and the two rings where they are not behind the rose.
  float d = min(min(abs(star), abs(star + 0.05)), mix(1000.0, rings, outside));
  float cov = clamp((0.009 - d) * ia + 0.5, 0.0, 1.0) * min(1.0, 0.018 * ia);
  float fine = (1.0 - smoothstep(0.03, 0.12, px)) * amount;
  float broad = (1.0 - smoothstep(0.2, 0.5, px)) * amount;
  float gem = clamp((0.06 - r) * ia + 0.5, 0.0, 1.0);
  shade = cov * fine * 0.55;
  light = vec3(0.025, 0.028, 0.035) * ((1.0 - outside) * broad * (1.0 - cov)) + vec3(0.25, 0.6, 0.7) * (gem * fine);
  clear = smoothstep(1.25, 1.5, r);
}`

/**
 * The surface picked: `wellSurface` for scene/wellCore.ts coreFragment. Each lattice is worked out only where it can
 * be seen (near enough, the pixel small enough, the core large enough): a far ball pays for none of it, and a pixel
 * between marks for two cells and one hash. No derivative is taken in here, so the branches are safe.
 */
export const WELL_SURFACE = `
${WELL_SURFACE_LATTICE}
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {
  shade = 0.0;
  light = vec3(0.0);
  if (dist >= ${f(ROSE_FADE[1])} || px >= 0.5) return;
  // The lattice the mesh carries: the face's number is whole, and a count is never under 1.
  vec2 g01 = clamp(vLattice.xy, -1.0, 1.0) * 0.5 + 0.5;
  float seed = floor(vLattice.z + 0.5);
  vec3 met = vec3(vMeasure.xy, vMeasure.z * uLattice.x);
  float aa = max(px, 1e-5);
  float ia = 1.0 / aa;
  float clear = 1.0;
  float rose = clamp(uLattice.w, 0.0, 1.0) * (1.0 - smoothstep(${f(ROSE_FADE[0])}, ${f(ROSE_FADE[1])}, dist));
  if (rose > 0.0) wsRose(g01, seed, met, max(uLattice.z, 1.0), rose, px, aa, ia, shade, light, clear);
  if (dist < ${f(MARK_FADE[1])} && px < ${f(STAR_REACH[1])} && clear > 0.0) {
    float cov; float seat; vec3 tint;
    wsMarks(g01, seed, met, max(uLattice.y, 1.0), aa, ia, V, cov, seat, tint);
    float seen = (1.0 - smoothstep(${f(MARK_FADE[0])}, ${f(MARK_FADE[1])}, dist)) * clear;
    // Set in, not laid on: under a mark the silver itself gives way to it, so it shows on bright metal as on dark.
    shade = max(shade, (seat * 0.55 + cov * 0.88) * seen);
    light += tint * (cov * seen * 0.88);
  }
}`
