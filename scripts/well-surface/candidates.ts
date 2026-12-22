/**
 * candidates.ts - the looks tried for a gravity well's surface (owner, 2026-12-22: "we need some texture when near the
 * surface that shows how fast youre moving"), each a `wellSurface` for scene/wellCore.ts coreFragment. The one picked
 * lives in src/scene/wellSurface.ts; the others are kept here so the pictures can be made again.
 */
import { WELL_SURFACE, WELL_SURFACE_LATTICE } from '../../src/scene/wellSurface'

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
 * B: inlays. Pointed grains and slim needle stars set into the metal a little under a gibson apart, each turned its
 * own way and catching the light as the eye passes, a few of them cyan or violet; and every dozen gibsons or so a
 * larger engraved rose.
 */
export const INLAYS = WELL_SURFACE

/**
 * C: brushed metal. Hair scratches fixed to the silver, each lit only from across it, and the same rare rose.
 */
export const BRUSHED = `
${WELL_SURFACE_LATTICE}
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

export const CANDIDATES: Record<string, string> = { none: NONE, arcs: ARCS, inlays: INLAYS, brushed: BRUSHED }
