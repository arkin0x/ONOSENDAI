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
 * | panels | the metal is cut into panels, their edges fine engraved seams: each cell of about PANEL_CELL gibsons is one plate cut in two by a seam with a slanted jog in it, and one half of most cut again, so panels of a few sizes, no two cells alike; PANEL_INSET_SHARE of the panels carry a second hairline just inside their edge; at PANEL_DIAMOND_SHARE of the corners where four cells meet the panels' corners are cut off round a small pointed diamond with a cyan stone at its heart; PANEL_TICK_SHARE of the cells carry a short comb of fine ticks along their seam; and in PANEL_GLOW_SHARE of the cells that seam is a groove with a hairline of cyan light in it, which stops short of the cell's edges (as the amber hairline of a Hullplate wall does, terrain/craftMaterial.ts); none on a core under PANEL_SMALL[0] gibsons | further: the engraving goes as a pixel nears its width and the light a little later, and all is gone by PANEL_FADE[1] gibsons |
 *
 * Nothing repeats evenly, so nothing strobes at walking speed (9.5 gibsons a second is a third of a gibson a frame):
 * the seams lie an uneven way apart (half a gibson to four), each cell's cuts are its own, and the light in a seam
 * is steady.
 *
 * Even all over (scene/wellCore.ts latticeAt): the ball is cut as a cube pressed onto it, each face into square cells even by angle, a whole
 * number to a face, and a mark stays inside its own cell. No poles, and no edge of the lattice a mark could cross. The
 * panels' cells meet edge to edge all round the ball (every face has the same count), so their seams run on from face
 * to face.
 *
 * Still: each mark's edge is as soft as the pixel's footprint on the ball (the caller's `px`, from derivatives of the
 * smooth position, never of a cell's own coordinates, which jump), and each fades out as that footprint nears its size.
 * From far off the ball is plain polished silver.
 *
 * Phones (BUILDER-RULES, black squares): no pow, no square root, no trigonometry; every inversesqrt and division is of
 * something held away from zero (the pixel's size, a mark's arm, never under GRAIN_REACH[0], a count, never under 1, a
 * lean, never under 1);
 * every smoothstep has its lower edge first; what comes back is clamped by the caller.
 *
 * Cost: the lattice comes with the mesh (scene/wellCore.ts latticeAt), so a pixel between marks pays for two cells and
 * two hashes, and most pixels are between marks (two in three to six in seven, standing on a core of 32); a mark under a pixel in size, or faded out by distance, is
 * skipped before any of its arithmetic. Measured in scripts/well-surface-shots.mjs cost,
 * beside the roses the panels took the place of: a pixel between marks pays about a fourteenth more than it did, and
 * a frame more where no rose was near and less where one lay underfoot.
 */

/** The lattices' cells, gibsons (each face of the cube takes the whole number of cells nearest to this). */
export const MARK_CELL = 0.6
export const PANEL_CELL = 6
/** The share of the marks' cells that carry one, and of all cells that carry a star, not a grain. */
export const MARK_KEEP = 0.85
export const STAR_SHARE = 0.16
/** A grain's and a star's long half arm, gibsons: least and most. */
export const GRAIN_REACH: readonly [number, number] = [0.045, 0.1]
export const STAR_REACH: readonly [number, number] = [0.11, 0.155]
/** How far a mark is set off its cell's middle at most, as a share of the cell (each way half of it): small enough that it stays inside its cell. */
export const GRAIN_JITTER = 0.45
export const STAR_JITTER = 0.15
/**
 * A cell's cuts, as shares of the cell. Its first seam runs right across it, somewhere in PANEL_CUT, and partway
 * (from PANEL_JOG_AT on, least and most) steps aside on a slant by PANEL_JOG, either way. One of its halves is cut
 * again across, somewhere in PANEL_CROSS; in PANEL_WHOLE of the cells neither is.
 */
export const PANEL_CUT: readonly [number, number] = [0.34, 0.6]
export const PANEL_JOG: readonly [number, number] = [0.07, 0.17]
export const PANEL_JOG_AT: readonly [number, number] = [0.3, 0.6]
export const PANEL_CROSS: readonly [number, number] = [0.28, 0.72]
export const PANEL_WHOLE = 0.2
/** Half the width of an engraved seam, gibsons (the roses' rings were as fine), and how far inside a panel's edge its second hairline runs. */
export const PANEL_LINE = 0.009
export const PANEL_INSET = 0.055
export const PANEL_INSET_SHARE = 0.3
/** The diamond where four cells meet: from its heart to each point along the seams, gibsons, and the share of those corners that carry one. */
export const PANEL_DIAMOND = 0.36
export const PANEL_DIAMOND_SHARE = 0.3
/** The comb of ticks: the share of cells with one, how many ticks, how far apart (a share of the cell), and how far each reaches from the seam, gibsons. */
export const PANEL_TICK_SHARE = 0.35
export const PANEL_TICKS = 5
export const PANEL_TICK_STEP = 0.02
export const PANEL_TICK_REACH = 0.07
/** The lit seams: the share of cells whose first seam is one, half the width of its groove and of the light in it, gibsons, and how far from the cell's edge (a share of the cell) the light comes up, from none to all. */
export const PANEL_GLOW_SHARE = 0.24
export const PANEL_GROOVE = 0.022
export const PANEL_GLOW_LINE = 0.008
export const PANEL_GLOW_ENDS: readonly [number, number] = [0.06, 0.1]
/**
 * The least a step of the lattice comes to across a slanted seam, as a share of `k` (the lattice's own second way): a
 * pixel is let go as out of reach of a slant by this measure, before the true one and its square root are worked out
 * (tested: no slant's measure is ever under it).
 */
export const PANEL_LEAST = 0.52
/** How far from a seam anything of the panels is drawn, gibsons: past it a pixel is plain silver, and the grains and stars begin again. */
export const PANEL_REACH = 0.09
/** Gibsons from the eye from which each begins to go, and at which it is gone. */
export const MARK_FADE: readonly [number, number] = [9, 22]
export const PANEL_FADE: readonly [number, number] = [18, 42]
/** A core under PANEL_SMALL[0] gibsons carries no panels (a face of it would be one cell: the cube would show), one of PANEL_SMALL[1] or more all of them. */
export const PANEL_SMALL: readonly [number, number] = [5, 9]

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
 * (the whole number nearest to a cell of MARK_CELL and of PANEL_CELL gibsons), and how much of the panels a core of its
 * size shows (PANEL_SMALL). Worked out once for the core, not by every pixel: a pixel's own measure of the radius
 * wavers by a hair across the mesh's flat triangles, and a count must not.
 */
export function latticeOf(rc: number): [number, number, number, number] {
  const cells = (cell: number): number => Math.max(1, Math.floor((rc * Math.PI) / 2 / cell + 0.5))
  const t = Math.min(1, Math.max(0, (rc - PANEL_SMALL[0]) / (PANEL_SMALL[1] - PANEL_SMALL[0])))
  return [rc, cells(MARK_CELL), cells(PANEL_CELL), t * t * (3 - 2 * t)]
}

/**
 * The lattice itself comes with the mesh (scene/wellCore.ts latticeAt): at every corner the cube face's number, the
 * two coordinates there, -1 to 1, even by angle, and the measure that turns a step of the lattice into gibsons on the
 * ball; the drawing spreads them over each small triangle (vLattice, vMeasure), so a pixel works none of it out. On a
 * triangle a twenty-fifth of a radian wide that is right to a few thousandths of a gibson (tested).
 * `wsFlat`: the pixel's place in gibsons from a mark `d` cells away on a lattice of `count` cells a face. It is the
 * lattice's own measure where the pixel is, so it is right next to the mark and a little off further out: a grain is
 * true to a hundredth of its size, a diamond the same (tested). No tangent, no normalize.
 * `wsStar4`: a needle star of four equal points.
 * `wsMarks`: the grains and stars: how much of the pixel one covers, its dark seat round it, and its light. A pixel
 * out of reach of its cell's mark (most are) stops after the cell's numbers: one hash, no more.
 * `wsPanels`: the panels' seams, and `clear`, 0 on a seam and within PANEL_REACH of it, where no other mark is set.
 * A seam lies along a line of the lattice or on a slant across it, and a pixel near one measures how far it is from
 * it across the seam, in gibsons, by the lattice's own measure where the pixel is: right to a hundredth (tested). A
 * pixel further than PANEL_REACH from every seam of its cell (most are) stops after the cell's numbers and that
 * measure, with a rough one for the slant (PANEL_LEAST).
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
void wsPanels(vec2 g01, float seed, vec3 met, float count, float amount, float px, float aa, float ia, out float shade, out vec3 light, out float clear) {
  vec2 g = g01 * count;
  vec2 ci = clamp(floor(g), 0.0, count - 1.0);
  vec2 f = g - ci;
  shade = 0.0;
  light = vec3(0.0);
  clear = 1.0;
  vec3 h = wsHash3(vec3(ci, seed + 29.0 + count * 0.61));
  vec3 h2 = fract(h * vec3(8.0, 16.0, 32.0));
  // The cell's first seam runs up it or across it: u is across the seam, v along it. Straight, then aside on a slant, then straight again.
  vec2 uv = h.z < 0.5 ? f : f.yx;
  float jogAt = uv.y - ${n5(PANEL_JOG_AT[0])} - ${n5(PANEL_JOG_AT[1] - PANEL_JOG_AT[0])} * h.y;
  float jog = clamp(jogAt, 0.0, ${n5(PANEL_JOG[0])} + ${n5(PANEL_JOG[1] - PANEL_JOG[0])} * h2.x);
  float s = h2.y < 0.5 ? -1.0 : 1.0;
  float e = uv.x - ${n5(PANEL_CUT[0])} - ${n5(PANEL_CUT[1] - PANEL_CUT[0])} * h.x - s * jog;
  // One half is cut again across, at its own place; in PANEL_WHOLE of the cells neither is.
  float cross = uv.y - ${n5(PANEL_CROSS[0])} - ${n5(PANEL_CROSS[1] - PANEL_CROSS[0])} * h2.z;
  float eB = e * (h2.x - 0.5) > 0.0 && h2.y > ${n5(PANEL_WHOLE * 0.5)} && h2.y < ${n5(1 - PANEL_WHOLE * 0.5)} ? abs(cross) : 1.0;
  // Gibsons to a step of the lattice across a seam along each of its two ways (the second way leans on the first: never under 1).
  float k = met.z / count;
  float lean = inversesqrt(1.0 + met.y * met.y);
  vec2 across = vec2(k * met.x * lean, k);
  vec2 ku = h.z < 0.5 ? across : across.yx;
  // How far the cell's own edges are, in steps (and so the nearest corner of four cells), then in gibsons.
  vec2 o = min(f, 1.0 - f);
  float dE = min(o.x * across.x, o.y * across.y);
  // Most pixels are nowhere near a seam (the slant by the least a step across one can come to) or a corner's diamond
  // (by a measure never over its own): nothing more is worked out for them.
  bool slant = jog > 0.0 && jogAt < jog + 1e-6;
  if (min(min(dE, o.x * across.x + o.y * across.y - ${n5(PANEL_DIAMOND)}), min(abs(e) * (slant ? k * ${n5(PANEL_LEAST)} : ku.x), eB * ku.y)) > ${n5(PANEL_REACH)} + aa) return;
  float dA = abs(e) * (slant ? k * met.x * inversesqrt((met.x * s + met.y) * (met.x * s + met.y) + 1.0) : ku.x);
  float dl = min(dE, min(dA, eB * ku.y));
  // The diamond at the nearest corner of four cells, if that corner has one (never on a face's own edge): its points lie on the seams.
  vec2 vi = floor(g + 0.5);
  float sd = 1000.0;
  if (min(vi.x, vi.y) > 0.5 && max(vi.x, vi.y) < count - 0.5 && fract(dot(vi, vec2(0.7548777, 0.5698403)) + seed * 0.4142136 + count * 0.37) < ${n5(PANEL_DIAMOND_SHARE)})
    sd = (o.x * k * met.x + o.y * k * (1.0 + met.y * met.y) * lean - ${n5(PANEL_DIAMOND)}) * 0.70711;
  float edge = min(dl, sd);
  float outside = clamp(sd * ia + 0.5, 0.0, 1.0);
  // Some panels carry a second hairline just inside their edge: which panel of the cell this is, and its own number.
  float h3 = fract(h2.z * 37.0);
  float own = fract((h.x * 3.1 + h.y * 5.3 + h3) * (3.0 + step(0.0, e) * 4.0 + step(0.0, cross) * step(eB, 0.99) * 8.0));
  float dIn = own < ${n5(PANEL_INSET_SHARE)} ? abs(edge - ${n5(PANEL_INSET)}) : 1000.0;
  // The seams where they are not cut off by a diamond, the diamond's outline and a smaller one inside it.
  float d = min(min(mix(1000.0, dl, outside), dIn), min(abs(sd), abs(sd + 0.05)));
  float cov = clamp((${n5(PANEL_LINE)} - d) * ia + 0.5, 0.0, 1.0);
  // A comb of fine ticks on one side of the seam, near one end of it.
  float tv = (uv.y - (fract(h3 * 3.0) < 0.5 ? 0.07 : ${n5(0.93 - PANEL_TICKS * PANEL_TICK_STEP)})) * ${n5(1 / PANEL_TICK_STEP)};
  if (h3 < ${n5(PANEL_TICK_SHARE)} && tv > 0.0 && tv < ${f(PANEL_TICKS)} && e * (fract(h3 * 11.0) - 0.5) > 0.0)
    cov = max(cov, clamp((${n5(PANEL_LINE)} - abs(fract(tv) - 0.5) * ${n5(PANEL_TICK_STEP)} * ku.y) * ia + 0.5, 0.0, 1.0) * clamp((${n5(PANEL_TICK_REACH)} - dA) * ia + 0.5, 0.0, 1.0));
  cov *= min(1.0, ${n5(PANEL_LINE * 2)} * ia);
  // A lit seam: a groove with a hairline of cyan light in it, which stops short of the cell's edges.
  float lit = step(fract(h3 * 19.0), ${n5(PANEL_GLOW_SHARE)}) * clamp((${n5(0.5 - PANEL_GLOW_ENDS[0])} - abs(uv.y - 0.5)) * ${n5(1 / (PANEL_GLOW_ENDS[1] - PANEL_GLOW_ENDS[0]))}, 0.0, 1.0);
  float groove = clamp((${n5(PANEL_GROOVE)} - dA) * ia + 0.5, 0.0, 1.0) * min(1.0, ${n5(PANEL_GROOVE * 2)} * ia) * lit;
  float core = clamp((${n5(PANEL_GLOW_LINE)} - dA) * ia + 0.5, 0.0, 1.0) * min(1.0, ${n5(PANEL_GLOW_LINE * 2)} * ia) * lit;
  float halo = clamp(1.0 - dA * ${n5(1 / PANEL_REACH)}, 0.0, 1.0) * lit;
  float fine = (1.0 - smoothstep(0.03, 0.12, px)) * amount;
  float broad = (1.0 - smoothstep(0.2, 0.5, px)) * amount;
  // The stone at a diamond's heart, pointed as the diamond is.
  float gem = clamp((${n5((0.07 - PANEL_DIAMOND) * Math.SQRT1_2)} - sd) * ia + 0.5, 0.0, 1.0);
  shade = max(cov * 0.55, groove * 0.7) * fine;
  light = vec3(0.025, 0.028, 0.035) * ((1.0 - outside) * broad * (1.0 - cov)) + vec3(0.25, 0.6, 0.7) * (gem * fine)
    + vec3(0.1, 0.82, 1.0) * (core * broad + halo * halo * fine * 0.14);
  clear = clamp((min(dl, abs(sd)) - ${n5(PANEL_REACH - 0.035)}) * ${n5(1 / 0.035)}, 0.0, 1.0) * outside;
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
  if (dist >= ${f(PANEL_FADE[1])} || px >= 0.5) return;
  // The lattice the mesh carries: the face's number is whole, and a count is never under 1.
  vec2 g01 = clamp(vLattice.xy, -1.0, 1.0) * 0.5 + 0.5;
  float seed = floor(vLattice.z + 0.5);
  vec3 met = vec3(vMeasure.xy, vMeasure.z * uLattice.x);
  float aa = max(px, 1e-5);
  float ia = 1.0 / aa;
  float clear = 1.0;
  float panels = clamp(uLattice.w, 0.0, 1.0) * (1.0 - smoothstep(${f(PANEL_FADE[0])}, ${f(PANEL_FADE[1])}, dist));
  if (panels > 0.0) wsPanels(g01, seed, met, max(uLattice.z, 1.0), panels, px, aa, ia, shade, light, clear);
  if (dist < ${f(MARK_FADE[1])} && px < ${f(STAR_REACH[1])} && clear > 0.0) {
    float cov; float seat; vec3 tint;
    wsMarks(g01, seed, met, max(uLattice.y, 1.0), aa, ia, V, cov, seat, tint);
    float seen = (1.0 - smoothstep(${f(MARK_FADE[0])}, ${f(MARK_FADE[1])}, dist)) * clear;
    // Set in, not laid on: under a mark the silver itself gives way to it, so it shows on bright metal as on dark.
    shade = max(shade, (seat * 0.55 + cov * 0.88) * seen);
    light += tint * (cov * seen * 0.88);
  }
}`
