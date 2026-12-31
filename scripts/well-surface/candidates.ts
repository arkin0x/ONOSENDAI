/**
 * candidates.ts - the looks tried for a gravity well's surface (owner, 2026-12-22: "we need some texture when near the
 * surface that shows how fast youre moving"), each a `wellSurface` for scene/wellCore.ts coreFragment. The one picked
 * lives in src/scene/wellSurface.ts; the others are kept here so the pictures can be made again.
 */
import { WELL_SURFACE } from '../../src/scene/wellSurface'

/**
 * The lattice as it was first built (each mark's place worked out from its own cell's middle, the rose with a cell and
 * a hash of its own): the brushed look uses it, and `inlays-first` is the pick as first measured, kept to set beside
 * the lighter one that ships.
 */
const FIRST_LATTICE = `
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
  vec3 h1 = wsCellId(s, fN, rc, 0.6, 1.0, ci, count);
  vec3 h2 = fract(h1.yzx * vec3(47.31, 61.73, 53.97) + 0.123);
  float big = step(0.84, h2.x);
  float size = fract(h2.x * 31.0);
  float L = mix(mix(0.045, 0.1, size), mix(0.11, 0.155, size), big);
  vec2 off = (h1.xy - 0.5) * mix(0.45, 0.15, big);
  float aa = max(px, 1e-5);
  cov = 0.0;
  seat = 0.0;
  tint = vec3(0.0);
  // Most pixels are nowhere near their cell's mark, or their cell has none: nothing more is worked out for them.
  vec2 ds = abs((s * 0.5 + 0.5) * count - (ci + 0.5 + off));
  if (h2.z > 0.85 || max(ds.x, ds.y) * (rc * 1.5707963268 / count) * 0.65 > L * 1.06 + aa) return;
  vec2 q = wsFrom(n, fN, fU, fV, rc, ci, count, off);
  // Turned its own way: a point of the square |x| + |y| = 1 made a unit way (its length is never under 0.7).
  float ta = h2.y * 2.0 - 1.0;
  vec2 t = vec2(ta, 1.0 - abs(ta));
  t *= inversesqrt(max(dot(t, t), 0.25));
  q = vec2(t.x * q.x + t.y * q.y, t.x * q.y - t.y * q.x) / L;
  float sd = wsStar(q, mix(4.16667, 9.09091, big), mix(2.50000, 2.50000, big), mix(5.20833, 11.36364, big), mix(0.23337, 0.10934, big), mix(0.17309, 0.08594, big)) * L;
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
  vec3 h1 = wsCellId(s, fN, rc, 13.0, 9.0, ci, count);
  vec2 off = (h1.xy - 0.5) * 0.4;
  float aa = max(px, 1e-5);
  shade = 0.0;
  light = vec3(0.0);
  clear = 1.0;
  vec2 ds = abs((s * 0.5 + 0.5) * count - (ci + 0.5 + off));
  if (max(ds.x, ds.y) * (rc * 1.5707963268 / count) * 0.65 > 1.5 + aa) return;
  vec2 q = wsFrom(n, fN, fU, fV, rc, ci, count, off);
  float r = length(q);
  const float R1 = 1.15;
  const float R2 = 0.6;
  float star = min(wsStar(q / R1, 8.33333, 1.0, 8.33333, 0.11915, 0.11915) * R1,
    wsStar(vec2(q.x + q.y, q.y - q.x) * (0.70710678 / R2), 5.0, 1.0, 5.0, 0.19612, 0.19612) * R2);
  float outside = clamp(star / aa + 0.5, 0.0, 1.0);
  float rings = min(abs(r - 0.78), abs(r - 0.85));
  // The rose's outline, a smaller one inside it, and the two rings where they are not behind the rose.
  float d = min(min(abs(star), abs(star + 0.05)), mix(1000.0, rings, outside));
  const float HW = 0.009;
  float cov = clamp((HW - d) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * HW / aa);
  float amount = smoothstep(5.0, 9.0, rc) * (1.0 - smoothstep(18.0, 42.0, dist));
  float fine = (1.0 - smoothstep(0.03, 0.12, px)) * amount;
  float broad = (1.0 - smoothstep(0.2, 0.5, px)) * amount;
  float gem = clamp((0.06 - r) / aa + 0.5, 0.0, 1.0);
  shade = cov * fine * 0.55;
  light = vec3(0.025, 0.028, 0.035) * (1.0 - outside) * broad * (1.0 - cov) + vec3(0.25, 0.6, 0.7) * gem * fine;
  clear = mix(1.0, smoothstep(1.25, 1.5, r), step(0.001, amount));
}`


/** Today's ball: no marks. */
export const NONE = `
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) { shade = 0.0; light = vec3(0.0); }`

/**
 * A: engraved arcs. Three families of hair-fine double lines, each the level lines of a gently waved field in the
 * ball's own space, so they run round it as long arcs that cross and weave; no family is drawn near its own two poles.
 * The lines' footprint is the caller's `px` (no derivative in here).
 */
export const ARCS = `
void wsArcs(highp vec3 p, vec3 n, highp vec3 a, highp vec3 b, float ph, float far, float px, inout float groove, inout float lip) {
  highp float wv = dot(p, b) * 0.4 + ph;
  highp float f = dot(p, a) + 1.4 * sin(wv);
  vec3 G = a + b * (0.56 * cos(wv));
  vec3 Gt = G - n * dot(G, n);
  float gl = length(Gt);
  float wgt = smoothstep(0.4, 0.75, gl) * far;
  float g = max(gl, 0.3);
  float aa = max(px, 1e-5);
  const float SP = 3.4;
  highp float x = f / SP;
  float line = floor(x + 0.5);
  // Each line set a little off its even place, so the three families never make a regular net.
  float off = (goldHash(vec3(line, ph * 7.0, 3.0)) - 0.5) * 0.9;
  float sd = ((x - line) * SP - off) / g;
  float seen = 1.0 - smoothstep(0.03, 0.1, aa);
  const float HW = 0.008;
  float cov = clamp((HW - abs(abs(sd) - 0.06)) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * HW / aa);
  float covL = clamp((HW - abs(abs(sd - 0.018) - 0.06)) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * HW / aa);
  groove = max(groove, cov * seen * wgt);
  lip = max(lip, covL * seen * wgt);
}
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {
  float far = 1.0 - smoothstep(16.0, 40.0, dist);
  float groove = 0.0;
  float lip = 0.0;
  wsArcs(p, n, vec3(0.6124, 0.7071, 0.3536), vec3(-0.6124, 0.7071, -0.3536), 0.0, far, px, groove, lip);
  wsArcs(p, n, vec3(-0.6124, 0.7071, -0.3536), vec3(0.5, 0.0, -0.8660), 2.1, far, px, groove, lip);
  wsArcs(p, n, vec3(0.5, 0.0, -0.8660), vec3(0.6124, 0.7071, 0.3536), 4.2, far, px, groove, lip);
  shade = groove * 0.55;
  light = vec3(0.16, 0.18, 0.21) * lip * (1.0 - groove);
}`

/**
 * B: inlays (what ships; the roses it first had are `roses` below, the panels' seams took their place). Pointed grains and slim needle stars set into the metal a little under a gibson apart, each turned its
 * own way and catching the light as the eye passes, a few of them cyan or violet; and every dozen gibsons or so a
 * larger engraved rose.
 */
export const INLAYS = WELL_SURFACE

/**
 * C: brushed metal. Hair scratches fixed to the silver, each lit only from across it, and the same rare rose.
 */
export const BRUSHED = `
${FIRST_LATTICE}
float wsScratch(vec3 n, vec3 fN, vec3 fU, vec3 fV, vec2 s, float rc, float cell, float seed, float px, vec3 V) {
  vec2 ci; float count;
  vec3 h1 = wsCellId(s, fN, rc, cell, seed, ci, count);
  vec3 h2 = fract(h1.yzx * vec3(47.31, 61.73, 53.97) + 0.123);
  vec2 q = wsFrom(n, fN, fU, fV, rc, ci, count, (h1.xy - 0.5) * 0.3);
  float ang = h1.z * 3.14159265;
  vec2 dir = vec2(cos(ang), sin(ang));
  float alongL = dot(q, dir);
  float across = abs(dot(q, vec2(-dir.y, dir.x)));
  float reach = cell * mix(0.12, 0.3, h2.x);
  const float HW = 0.006;
  float aa = max(px, 1e-5);
  float cov = clamp((HW - across) / aa + 0.5, 0.0, 1.0) * min(1.0, 2.0 * HW / aa);
  float ends = 1.0 - smoothstep(reach * 0.6, reach, abs(alongL));
  // Lit from across it: by a way of its own, as the way to the eye swings.
  float lit = 0.5 + 0.5 * sin(dot(V, h1 - 0.5) * 7.0 + ang * 5.0);
  float seen = 1.0 - smoothstep(0.02, 0.06, px);
  return cov * ends * seen * (0.25 + 0.75 * lit * lit);
}
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {
  vec3 fN; vec3 fU; vec3 fV; vec2 s;
  wsFace(n, fN, fU, fV, s);
  float clear = 1.0;
  shade = 0.0;
  light = vec3(0.0);
  wsRose(n, fN, fU, fV, s, rc, dist, px, shade, light, clear);
  float near = 1.0 - smoothstep(6.0, 14.0, dist);
  float sc = max(wsScratch(n, fN, fU, fV, s, rc, 0.9, 1.0, px, V), max(wsScratch(n, fN, fU, fV, s, rc, 0.62, 2.0, px, V), wsScratch(n, fN, fU, fV, s, rc, 1.3, 3.0, px, V)));
  light += vec3(0.4, 0.43, 0.48) * sc * near * clear;
}`

/** B as first measured: the same marks at about twice the arithmetic. */
export const INLAYS_FIRST = `
${FIRST_LATTICE}
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {
  shade = 0.0;
  light = vec3(0.0);
  if (dist >= 42.0 || px >= 0.5) return;
  vec3 fN; vec3 fU; vec3 fV; vec2 s;
  wsFace(n, fN, fU, fV, s);
  float clear = 1.0;
  if (rc > 5.0) wsRose(n, fN, fU, fV, s, rc, dist, px, shade, light, clear);
  if (dist < 22.0 && px < 0.155) {
    float cov; float seat; vec3 tint;
    wsMarks(n, fN, fU, fV, s, rc, px, V, cov, seat, tint);
    float seen = (1.0 - smoothstep(9.0, 22.0, dist)) * clear;
    // Set in, not laid on: under a mark the silver itself gives way to it, so it shows on bright metal as on dark.
    shade = max(shade, (seat * 0.55 + cov * 0.88) * seen);
    light += tint * cov * seen * 0.88;
  }
}`


/*
 * Three more, for measuring only (scripts/well-surface-shots.mjs cost). Software drawing, which is all this server
 * has, never skips what a branch rules out: it works out both sides for every pixel and then pays again to keep the
 * side not taken from being written. A phone's graphics chip skips. So the pick is measured three ways:
 * `no-tests` is the same picture with every test taken out (all of the arithmetic, for every pixel: the most a chip
 * that skips nothing would pay); `between` is what a pixel out of reach of any mark pays (two cells and a hash);
 * `reach` marks the pixels that are in reach of one, to count them.
 */
const must = (from: string, to: string): string => { if (from === to) throw new Error('candidates.ts: the surface has changed under a measuring look'); return to }
/** What names the far marks of a surface (the panels of the pick, the roses before them), and the tests that skip their work. */
interface Far { name: string; call: string; tests: RegExp[]; between: string }
const PANELS: Far = { name: 'wsPanels', call: 'if (panels > 0.0) wsPanels(', between: '  shade = (dE + e + eB + ku.x + (slant ? 1.0 : 0.0)) * 0.00001;\n}\n',
  tests: [/  if \(min\(min\(dE, o\.x \* across\.x \+ o\.y \* across\.y - [0-9.]+\), min\(abs\(e\) \* \(slant \? k \* [0-9.]+ : ku\.x\), eB \* ku\.y\)\) > [0-9.]+ \+ aa\) return;\n/] }
const ROSE: Far = { name: 'wsRose', call: 'if (rose > 0.0) wsRose(', between: '  shade = r2 * 0.00001;\n}\n', tests: [/  if \(r2 > \(1\.5 \+ aa\) \* \(1\.5 \+ aa\)\) return;\n/] }
const untested = (surface: string, far: Far): string => {
  let t = surface
  t = must(t, t.replace(/  if \(dist >= [0-9.]+ \|\| px >= 0\.5\) return;\n/, ''))
  t = must(t, t.replace(far.call, `${far.name}(`))
  t = must(t, t.replace(/if \(dist < [0-9.]+ && px < [0-9.]+ && clear > 0\.0\) \{/, '{'))
  return t
}
const MARK_TEST = /  if \(h2\.z > ([0-9.]+) \|\| aa >= L \|\| max\(abs\(q\.x\), abs\(q\.y\)\) > L \* 1\.06 \+ aa\) return;\n/
/** From a far mark's first test to the end of its function. */
const rest = (far: Far, keep: boolean): RegExp => new RegExp(`${keep ? '(' : ''}${far.tests[0].source.replace(/\\n$/, keep ? '\\n)' : '')}[\\s\\S]*?\\n\\}\\n`)
const noTests = (surface: string, far: Far): string => {
  let t = untested(surface, far)
  for (const test of far.tests) t = must(t, t.replace(test, ''))
  t = must(t, t.replace(MARK_TEST, ''))
  return must(t, t.replace('float on = 1.0 - smoothstep(0.35, 1.0, aa * iL);', 'float on = (1.0 - smoothstep(0.35, 1.0, aa * iL)) * step(h2.z, 0.85);'))
}
const between = (surface: string, far: Far): string => {
  let t = untested(surface, far)
  t = must(t, t.replace(rest(far, false), far.between))
  return must(t, t.replace(new RegExp(`  if \\(h2\\.z > [\\s\\S]*?\\n\\}\\nvoid ${far.name}`), `  cov = (h2.z + L + q.x + q.y) * 0.00001;\n}\nvoid ${far.name}`))
}
const reach = (surface: string, far: Far): string => {
  let t = must(surface, surface.replace(rest(far, true), '$1  light = vec3(1.0);\n}\n'))
  t = must(t, t.replace(new RegExp(`(  if \\(h2\\.z > [^\\n]*\\n)[\\s\\S]*?\\n\\}\\nvoid ${far.name}`), `$1  cov = 1.0; tint = vec3(2.0);\n}\nvoid ${far.name}`))
  t = must(t, t.replace(/  shade = 0\.0;\n  light = vec3\(0\.0\);\n  if \(dist >= [0-9.]+ \|\| px >= 0\.5\) return;/, (m) => m.replace('shade = 0.0;', 'shade = 0.3;')))
  return must(t, t.replace('shade = max(shade, (seat * 0.55 + cov * 0.88) * seen);', 'shade = max(shade, 0.3);'))
}

/**
 * The surface as it shipped before the panels (2.44.0), word for word: grains and stars, and an engraved rose to each
 * cell of 13 gibsons in place of the panels' seams. Kept to set beside the panels and to measure their cost against.
 */
export const ROSES = `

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
  float big = step(0.84, h2.x);
  float size = fract(h2.x * 31.0);
  // Its long half arm, gibsons: a grain's or a star's, from its least to its most by the cell's own number.
  float L = 0.045 + 0.055 * size + big * (0.065 + -0.01 * size);
  cov = 0.0;
  seat = 0.0;
  tint = vec3(0.0);
  vec2 q = wsFlat(g - ci - 0.5 - (h1.xy - 0.5) * (0.45 + -0.3 * big), count, met);
  // Most pixels are nowhere near their cell's mark, or their cell has none, or the mark is under a pixel: nothing more is worked out for them.
  if (h2.z > 0.85 || aa >= L || max(abs(q.x), abs(q.y)) > L * 1.06 + aa) return;
  // Turned its own way: a point of the square |x| + |y| = 1 made a unit way (its length is never under 0.7).
  float ta = h2.y * 2.0 - 1.0;
  vec2 t = vec2(ta, 1.0 - abs(ta));
  t *= inversesqrt(max(dot(t, t), 0.25));
  float iL = 1.0 / L;
  vec2 r = abs(vec2(t.x * q.x + t.y * q.y, t.x * q.y - t.y * q.x)) * iL;
  // Two pointed lozenges crossed, a grain's or a star's slimness: what is below 0 is inside.
  vec4 sh = vec4(4.16667, 5.20833, 0.23337, 0.17309) + big * vec4(4.92424, 6.1553, -0.12403, -0.08715);
  float sd = min((r.x + r.y * sh.x - 1.0) * sh.z, (r.y * 2.5 + r.x * sh.y - 1.0) * sh.w) * L;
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
  vec2 off = (fract(ci * vec2(0.7548777, 0.5698403) + ci.yx * vec2(0.3819660, 0.2360680) + seed * vec2(0.4142136, 0.7320508) + count * 0.37) - 0.5) * 0.4;
  shade = 0.0;
  light = vec3(0.0);
  clear = 1.0;
  vec2 q = wsFlat(g - ci - 0.5 - off, count, met);
  float r2 = dot(q, q);
  if (r2 > (1.5 + aa) * (1.5 + aa)) return;
  float r = r2 * inversesqrt(max(r2, 1e-8));
  // Eight points: four long (ROSE_REACH) and, between them, four of 0.6.
  float star = min(wsStar4(q * 0.86957, 8.33333, 0.13702),
    wsStar4(vec2(q.x + q.y, q.y - q.x) * 1.17851, 5.0, 0.11767));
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
}
void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light) {
  shade = 0.0;
  light = vec3(0.0);
  if (dist >= 42.0 || px >= 0.5) return;
  // The lattice the mesh carries: the face's number is whole, and a count is never under 1.
  vec2 g01 = clamp(vLattice.xy, -1.0, 1.0) * 0.5 + 0.5;
  float seed = floor(vLattice.z + 0.5);
  vec3 met = vec3(vMeasure.xy, vMeasure.z * uLattice.x);
  float aa = max(px, 1e-5);
  float ia = 1.0 / aa;
  float clear = 1.0;
  float rose = clamp(uLattice.w, 0.0, 1.0) * (1.0 - smoothstep(18.0, 42.0, dist));
  if (rose > 0.0) wsRose(g01, seed, met, max(uLattice.z, 1.0), rose, px, aa, ia, shade, light, clear);
  if (dist < 22.0 && px < 0.155 && clear > 0.0) {
    float cov; float seat; vec3 tint;
    wsMarks(g01, seed, met, max(uLattice.y, 1.0), aa, ia, V, cov, seat, tint);
    float seen = (1.0 - smoothstep(9.0, 22.0, dist)) * clear;
    // Set in, not laid on: under a mark the silver itself gives way to it, so it shows on bright metal as on dark.
    shade = max(shade, (seat * 0.55 + cov * 0.88) * seen);
    light += tint * (cov * seen * 0.88);
  }
}`

export const NO_TESTS = noTests(WELL_SURFACE, PANELS)
export const BETWEEN = between(WELL_SURFACE, PANELS)
export const REACH = reach(WELL_SURFACE, PANELS)
const measuring: Record<string, string> = {
  'no-tests': NO_TESTS, between: BETWEEN, reach: REACH,
  'roses-no-tests': noTests(ROSES, ROSE), 'roses-between': between(ROSES, ROSE), 'roses-reach': reach(ROSES, ROSE),
}
for (const name of ['between', 'reach', 'roses-between', 'roses-reach']) if (measuring[name].includes('vec3 stone') || measuring[name].includes('float gem')) throw new Error(`candidates.ts: ${name} still draws the marks`)

export const CANDIDATES: Record<string, string> = { roses: ROSES, none: NONE, arcs: ARCS, inlays: INLAYS, brushed: BRUSHED, 'inlays-first': INLAYS_FIRST, ...measuring }
