/**
 * craftMaterial.ts - how the crafted materials look (design: the materials lab, round two, 2026-12-22): the Skiff's
 * black metal, a chrome of its own for Chromeblade, and smoked glass. The pieces are flat facets
 * (lib/materials/craft/build.ts); every panel, seam, cut and winding is drawn here from where the corner is in
 * cyberspace, so a pattern runs on across blocks and chunks.
 *
 * All of it is worked out in the blocks' own axes and in blocks, +Y up, whichever way the view is turned: a mirror's
 * horizon stays level with the ground. The mirror shows the Skiff's three small baked pictures (ships/skiff/sky.ts),
 * one set shared with every ship; a weak phone gets a sky worked out in a few lines and no pictures (chosen as the
 * Skiff's is, ships/skiff/quality.ts, and by any phone that does not say its memory; one uniform, so nothing is compiled again when it changes).
 *
 * In the field (`forChunk`, called by terrainMaterial.ts) a piece wears what the rock round it wears: the chunk's
 * light, a glowing block in hand, the fog, the headlamp's fall, the drop at the edge of the blocks held round you, and
 * the coming in of a new chunk. On its own (`craftMaterials`, the hand, the prize, the ghost) it wears none of them.
 *
 * It writes linear colour and the bloom's tag, alpha 1 on a light and 0 elsewhere, as the rock does. And only ever
 * numbers: it takes no bare power, normalize or backwards smoothstep, and leaves through the Skiff's guard
 * (ships/skiff/sound.ts: a phone's chip once made black squares of the ship).
 */

import { AddEquation, BufferAttribute, BufferGeometry, CustomBlending, DoubleSide, FrontSide, InterleavedBuffer, InterleavedBufferAttribute, Matrix3, Matrix4, Mesh, NoBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SrcAlphaFactor, Vector4, ZeroFactor, type CubeTexture, type IUniform, type Object3D, type Quaternion } from 'three'
import { STENCIL_MARK } from '../scene/shardFaces'
import { BRIGHT_MAX, LIGHT_SIDE } from '../lib/terrain/light'
import { HELD_SIDE } from '../lib/terrain/heldLight'
import { DROP_GROUP } from '../lib/terrain/mesh'
import { DISTANCE_FLOOR, FALL_SHARE, NEAR_SHARE } from '../scene/headlamp'
import { BYTES, EMIT_SCALE, FLOATS, LAMP_REACH, LAMP_SCALE, SIGNED, type CraftFacets } from '../lib/materials/craft/kit'
import { CUBE_CUT, CUBE_DUSK, CUBE_SIDE } from '../lib/materials/craft/forms'
import type { CraftPiece } from '../lib/materials/craft/build'
import { bakeSky, releaseSky } from '../lib/ships/skiff/sky'
import { skiffQuality, skiffStruggles } from '../lib/ships/skiff/quality'
import { touchFirst } from '../lib/frameGate'
import { SOUND } from '../lib/ships/skiff/sound'
import { TV_CUT_DISCARD_GLSL, TV_CUT_UNIFORMS_GLSL } from './tvCutGlsl'

/** The least a piece shows of its mirror where no light reaches: dimmed, never black, as the Genesis shard's gold is. */
export const CRAFT_DARK_FLOOR = 0.22

const vertex = (edgeHash: string): string => /* glsl */ `
attribute vec4 aCol; attribute vec4 aFx; attribute vec2 aUv;
attribute vec4 aL1; attribute vec4 aC1; attribute vec4 aL2; attribute vec4 aC2;
varying vec3 vP; varying vec3 vLocal; varying vec2 vU; varying vec3 vL1; varying vec3 vL2;
flat varying vec3 vN; flat varying vec4 vC; flat varying vec3 vF; flat varying vec4 vC1; flat varying vec4 vC2;
#ifdef FIELD
uniform vec3 chunkRel; uniform vec3 lookRel; uniform vec3 chunkFold; uniform float edgeNear; uniform float edgeFar; uniform float appear;
varying float vDist; varying float vEdge;
${edgeHash}
#ifdef TV_CUTAWAY
varying vec3 vCutWorld;
#endif
#endif
void main() {
  float gz = floor(aFx.y / 8.0);
#ifdef FIELD
  vec3 inChunk = vec3(mod(aFx.w, 8.0), floor(aFx.w / 8.0), gz);
  vec3 gd = abs(chunkRel + (inChunk + 0.5) * ${DROP_GROUP.toFixed(1)});
  vec3 gl = abs(lookRel + (inChunk + 0.5) * ${DROP_GROUP.toFixed(1)});
  float share = edgeHash(chunkFold + inChunk);
  // Dropped with the rock round it (terrainMaterial.ts groupDropped).
  if (min(max(gd.x, max(gd.y, gd.z)), max(gl.x, max(gl.y, gl.z))) > edgeNear + (edgeFar - edgeNear) * share || share >= appear) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec3 e1 = abs(chunkRel + position), e2 = abs(lookRel + position);
  vEdge = min(max(e1.x, max(e1.y, e1.z)), max(e2.x, max(e2.y, e2.z)));
#endif
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
#ifdef GLASSY
  // The Darkglass cube's dusk lies flat on the rock: drawn a hair nearer the eye, by a share of its distance, so the two never flicker.
  if (aFx.y - 8.0 * gz > 5.5) mv.xyz *= 0.997;
#endif
#ifdef FIELD
  vDist = length(mv.xyz);
#ifdef TV_CUTAWAY
  vCutWorld = (modelMatrix * vec4(position, 1.0)).xyz;
#endif
#endif
  // The eye in the blocks' own axes: the view matrix's own answer, so it holds in the hand's scene as in the world's.
  vP = position - (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vLocal = position; vU = aUv; vN = normal;
  vC = aCol;
  vF = vec3(aFx.x / ${EMIT_SCALE.toFixed(1)}, aFx.y - 8.0 * gz, aFx.z / 255.0);
  vL1 = aL1.xyz * ${LAMP_REACH.toFixed(1)}; vL2 = aL2.xyz * ${LAMP_REACH.toFixed(1)};
  vC1 = vec4(aC1.rgb / 255.0, aC1.a / ${LAMP_SCALE.toFixed(1)}); vC2 = vec4(aC2.rgb / 255.0, aC2.a / ${LAMP_SCALE.toFixed(1)});
  gl_Position = projectionMatrix * mv;
}
`

/** The Skiff's guard, its unit() called dirOf() here: the rock's uniforms have a `unit`. */
const GUARD = SOUND.replace(/\bunit\(/g, 'dirOf(')

const COMMON = /* glsl */ `
${GUARD}
varying vec3 vP; varying vec3 vLocal; varying vec2 vU; varying vec3 vL1; varying vec3 vL2;
flat varying vec3 vN; flat varying vec4 vC; flat varying vec3 vF; flat varying vec4 vC1; flat varying vec4 vC2;
uniform float uGround; uniform float uKey; uniform float uEnv; uniform float uSimple; uniform float uGhost;
#ifdef GHOST
// The ghost's own cell, its middle and half its side: a piece that begins or ends in a neighbour shows only here.
uniform vec4 uCell;
#endif
uniform samplerCube uSky0; uniform samplerCube uSky1; uniform samplerCube uSky2;
#ifdef FIELD
precision highp sampler3D;
uniform sampler3D light; uniform float shading; uniform float eyeLight; uniform float eyeReach;
uniform sampler3D held; uniform float heldOn; uniform vec3 heldRel; uniform vec3 chunkRel;
// Mossweave's lit footfalls: where from you (blocks) and how long ago (seconds); and where you stand on it, 1 or 0 (lib/materials/mossSteps.ts).
uniform vec4 uSteps[8]; uniform vec4 uStand;
uniform vec3 bg; uniform float fogNear; uniform float fogFar; uniform float unit; uniform float lampReach; uniform float edgeNear; uniform float edgeFar; uniform float glow;
varying float vDist; varying float vEdge;
#ifdef TV_CUTAWAY
varying vec3 vCutWorld;
${TV_CUT_UNIFORMS_GLSL}
#endif
#endif
float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gray(vec3 c) { return dot(c, vec3(0.3, 0.5, 0.2)); }
// An uneven row of bands: which one x is in, and how far to its two edges.
void part(float x, float f, float jit, float seed, out float id, out float lo, out float hi) {
  float i = floor(x * f);
  #define EDGE(j) (((j) + jit * (hash1((j) + seed) - 0.5)) / f)
  float b0 = EDGE(i), b1 = EDGE(i + 1.0);
  if (x < b0) { i -= 1.0; b1 = b0; b0 = EDGE(i); } else if (x >= b1) { i += 1.0; b0 = b1; b1 = EDGE(i + 1.0); }
  id = i; lo = x - b0; hi = b1 - x;
}
vec3 sky0(vec3 d) {
  if (uSimple > 0.5) { float t = (d.y - 0.3 - 0.2 * d.x) / 0.07; return vec3(0.01, 0.014, 0.025) + vec3(0.85, 0.92, 1.0) * max(0.0, 1.0 - t * t) * 1.9; }
  return textureLod(uSky0, d, 0.0).rgb;
}
// The sky, and under the horizon the rock the piece stands on: a mirror near the ground shows the ground.
vec3 env(vec3 d, float r) {
  vec3 c;
  if (uSimple > 0.5) {
    float up = d.y * 0.5 + 0.5, t = (d.y - 0.3 - 0.2 * d.x) / mix(0.07, 0.34, r), g = max(dot(d, vec3(-0.5, 0.75, -0.45)), 0.0);
    c = mix(vec3(0.004, 0.005, 0.01), vec3(0.02, 0.028, 0.045), up * up) + vec3(0.85, 0.92, 1.0) * max(0.0, 1.0 - t * t) * mix(1.9, 0.4, r) + vec3(0.42, 0.5, 0.62) * g * g * mix(0.45, 0.3, r);
  } else c = r < 0.3 ? mix(textureLod(uSky0, d, 0.0).rgb, textureLod(uSky1, d, 0.0).rgb, clamp((r - 0.05) / 0.25, 0.0, 1.0)) : mix(textureLod(uSky1, d, 0.0).rgb, textureLod(uSky2, d, 0.0).rgb, clamp((r - 0.3) / 0.7, 0.0, 1.0));
  c *= uEnv;
  c += uKey * vec3(0.46, 0.52, 0.64) * pw(max(dot(d, vec3(-0.5016, 0.6220, 0.6019)) * 0.5 + 0.5, 0.0), mix(9.0, 3.0, r)) * mix(0.8, 0.45, r);
  float g = down(-0.1 - 0.35 * r, 0.03, d.y);
  return mix(c, uGround * vec3(0.2, 0.215, 0.24), g * 0.85);
}
/** A direction as the pictures of the sky hold it: the default view's axes, out of the screen +Z. */
#ifdef FIELD
vec3 seen(vec3 d) { return vec3(d.xy, -d.z); }
#else
uniform mat3 uTurn;
#ifdef DROP
// A drop turns about its up axis as it floats (dropVertex): its own frame turned by its spin, then the field's.
flat varying float vSpin;
varying vec3 vDropLight;
vec3 seen(vec3 d) { float c = cos(vSpin), s = sin(vSpin); return dirOf(uTurn * vec3(c * d.x + s * d.z, d.y, -s * d.x + c * d.z)); }
#else
vec3 seen(vec3 d) { return dirOf(uTurn * d); }
#endif
#endif
#ifdef FIELD
void cutaway() {
#ifdef TV_CUTAWAY
${TV_CUT_DISCARD_GLSL}
#endif
}
/** The light that reaches the piece here: the chunk's, a glowing block in hand's, the lamp at your eye and its fall with distance (terrainMaterial.ts). */
vec3 lit(vec3 n) {
  float gib = vDist / unit;
  float lamp = lampReach < 0.0 ? 1.0
    : lampReach > 0.0 ? ${DISTANCE_FLOOR.toFixed(4)} + ${(1 - DISTANCE_FLOOR).toFixed(4)} * exp(-max(0.0, vDist - lampReach * ${NEAR_SHARE.toFixed(4)}) / (lampReach * ${FALL_SHARE.toFixed(4)}))
    : 0.5 + 0.5 * clamp(1.0 - gib / 30.0, 0.0, 1.0);
  vec3 shine = vec3(1.0);
  if (shading > 0.5) {
    // A little out from the facet, toward the side it is seen from: the open cells' light alone, so each side of a wall is lit by its own room.
    vec3 q = vLocal + 0.45 * n;
    vec3 p = (q + 1.0) / ${LIGHT_SIDE.toFixed(1)};
    vec4 l = texture(light, vec3(p.x, p.z, p.y));
    vec3 lv = l.rgb / max(l.a, 1.0 / 255.0);
    shine = lv * lv * ${BRIGHT_MAX.toFixed(2)};
    if (heldOn > 0.5) {
      vec3 hq = (chunkRel + q - heldRel) / ${HELD_SIDE.toFixed(1)};
      vec4 h = texture(held, vec3(hq.x, hq.z, hq.y));
      vec3 hv = min(h.rgb / max(h.a, 1.0 / 255.0), vec3(1.0));
      shine = max(shine, hv * hv * ${BRIGHT_MAX.toFixed(2)});
    }
    float near = clamp(1.0 - gib / eyeReach, 0.0, 1.0);
    shine = max(shine, vec3(eyeLight * near * near));
  }
  return lamp * mix(vec3(${CRAFT_DARK_FLOOR.toFixed(2)}), vec3(1.0), min(shine, vec3(1.2)));
}
float fogAt() { return max(smoothstep(fogNear, fogFar, vDist / unit), 0.7 * smoothstep(edgeNear, edgeFar, vEdge)); }
#endif
`

const METAL = /* glsl */ `
${COMMON}
#define SLP(j) ((hash1((j) * 5.1 + idv * 3.3 + 2.0) - 0.5) * 1.7)
#define CUT(j) (((j) + 0.55 * (hash1((j) * 1.3 + idv * 7.7) - 0.5)) / f + SLP(j) * off)
// Chrome's own picture, worked out in a few lines, for Chromeblade alone (nothing else is this mirror): a dim
// blue-violet ground, a soft bright horizon, the sky falling to a deep blue, one thin bright bar high up. No face of a
// mirror is ever flat black or flat white in it.
vec3 chrome(vec3 d) {
  float y = d.y + 0.04 * sin(atan(d.z, abs(d.x) + abs(d.z) < 1e-5 ? 1.0 : d.x) * 2.0 + 1.0);
  vec3 up = mix(vec3(0.02, 0.035, 0.1), vec3(0.012, 0.016, 0.055), smoothstep(0.03, 0.7, y)) + vec3(0.5, 0.54, 0.68) * exp(-max(y, 0.0) / 0.09);
  float bar = (y - 0.6) / 0.03;
  up += vec3(0.75, 0.85, 1.0) * exp(-bar * bar) * 0.6;
  vec3 dn = mix(vec3(0.075, 0.07, 0.16), vec3(0.018, 0.017, 0.05), smoothstep(0.0, 0.7, -y)) + vec3(0.3, 0.3, 0.5) * exp(-max(-y, 0.0) / 0.06);
  return mix(dn, up, smoothstep(-0.04, 0.04, y)) + sky0(d) * uEnv * smoothstep(0.0, 0.12, d.y);
}
// One number from two, sound far from the pattern's start (a sine of a large number is not).
float mossHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 lampAt(vec3 L, vec4 c, vec3 n, vec3 r, float rough) {
  float dd = dot(L, L); vec3 l = L * inversesqrt(dd + 1e-6);
  return c.rgb * c.a * (pw(max(dot(r, l), 0.0), mix(60.0, 6.0, rough)) * 1.6 + max(dot(n, l), 0.0) * 0.1) / (1.0 + dd * 2.0);
}
void main() {
#ifdef FIELD
  cutaway();
#endif
#ifdef GHOST
  if (any(greaterThan(abs(vLocal - uCell.xyz), vec3(uCell.w)))) discard;
#endif
  vec3 v = dirOf(-vP);
  vec3 n = dirOf(vN); if (dot(n, v) < 0.0) n = -n;
  vec3 side = n;
  float rough = vC.a; vec3 tint = vC.rgb; float seam = 0.0; vec3 line = vec3(0.0);
  int mode = int(vF.y + 0.5);
  // Which way the pattern's two directions run across this surface, outside any branch so every pixel agrees.
  vec3 dpx = dFdx(vLocal), dpy = dFdy(vLocal);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float sgn = sign(dot(dpx, r1));
  vec3 gU = (dFdx(vU.x) * r1 + dFdy(vU.x) * r2) * sgn, gV = (dFdx(vU.y) * r1 + dFdy(vU.y) * r2) * sgn;
  float lU = length(gU), lV = length(gV);
  vec3 tU = lU > 1e-20 ? gU / lU : vec3(0.0), tV = lV > 1e-20 ? gV / lV : vec3(0.0);
  // Held above nothing: they are the edges of smoothsteps, which may not meet.
  float fwU = max(fwidth(vU.x), 1e-5), fwV = max(fwidth(vU.y), 1e-5);
  if (mode == 1) {
    // Panels: bands of uneven height, each cut on slants of its own at uneven lengths, so nothing lines up and
    // nothing follows the blocks.
    float idv, a, b; part(vU.y, 1.9, 0.72, 31.0, idv, a, b);
    float off = (a - b) * 0.5, f = 0.62;
    float uu = vU.x + hash1(idv * 9.1) * 17.0;
    float j0 = floor(uu * f), b0 = CUT(j0), b1 = CUT(j0 + 1.0);
    if (uu < b0) { j0 -= 1.0; b1 = b0; b0 = CUT(j0); } else if (uu >= b1) { j0 += 1.0; b0 = b1; b1 = CUT(j0 + 1.0); }
    float s0 = SLP(j0), s1 = SLP(j0 + 1.0), k0 = sqrt(1.0 + s0 * s0), k1 = sqrt(1.0 + s1 * s1);
    float c = (uu - b0) / k0, d2 = (b1 - uu) / k1;
    float fwC0 = (fwU + abs(s0) * fwV) / k0, fwC1 = (fwU + abs(s1) * fwV) / k1;
    float dv = min(a, b), du = min(c, d2), fwC = c < d2 ? fwC0 : fwC1;
    float pid = hash2(vec2(idv * 13.7 + 3.0, j0 * 91.3 + 1.0)), pid2 = hash1(pid * 57.0), pid3 = hash1(pid * 113.0), pid4 = hash1(pid * 271.0);
    float shade = mix(0.36, 1.0, pid * pid);
    rough = mix(0.035, 0.24, pid2);
    if (pid3 > 0.9) { shade = 1.45; rough = 0.3; } else if (pid3 < 0.1) { shade = 0.3; rough = 0.55; }
    // A slow unevenness across everything, as worked metal has.
    tint *= shade * (1.0 + 0.04 * (sin(dot(vLocal, vec3(2.1, 3.3, 1.7))) + sin(dot(vLocal, vec3(-3.7, 1.9, 2.9)) + 1.3)));
    // Each seam measured along its own direction only, so it stays a clean machined line at any slant.
    float swV = max(0.0042, fwV * 0.55), swC = max(0.0042, fwC * 0.55);
    seam = max(1.0 - smoothstep(swV - fwV * 0.5, swV + fwV * 0.5, dv), 1.0 - smoothstep(swC - fwC * 0.5, swC + fwC * 0.5, du));
    // Far off, a seam thinner than a pixel fades instead of crawling.
    seam *= down(0.08, 0.35, max(fwV, fwC));
    bool band = dv < du;
    float d = min(dv, du), fw = band ? fwV : fwC, sw = band ? swV : swC;
    float slope = 0.8 * (1.0 - smoothstep(0.0, 0.03, d)) * down(0.008, 0.03, fw) * smoothstep(sw * 0.6, sw * 1.6, d);
    vec3 gdir = band ? tV * (a < b ? 1.0 : -1.0) : (c < d2 ? dirOf(tU - s0 * tV) : -dirOf(tU - s1 * tV));
    if (slope > 0.0) n = dirOf(n + gdir * slope);
    // One panel in twelve carries a hairline of light in a groove just inside its lower edge.
    if (pid4 < 0.085) {
      float gw = max(0.0035, fwV * 0.6);
      line = vec3(1.0, 0.5, 0.06) * 1.5 * (1.0 - smoothstep(gw - fwV * 0.5, gw + fwV * 0.5, abs(a - 0.07))) * smoothstep(0.1, 0.16, c) * smoothstep(0.1, 0.16, d2) * down(0.012, 0.05, fwV);
    }
  } else if (mode == 2) {
    // Diamond cut: long mirror facets, four to a diamond, each tilted its own way.
    vec2 qd = vec2(vU.x * 0.75 + vU.y * 2.0, vU.x * 0.75 - vU.y * 2.0), fq = fract(qd) - 0.5;
    vec3 d1 = dirOf(0.75 * tU + 2.0 * tV), d2 = dirOf(0.75 * tU - 2.0 * tV);
    bool fx = abs(fq.x) > abs(fq.y);
    float fid = hash2(floor(qd) + (fx ? (fq.x > 0.0 ? 1.3 : 2.7) : (fq.y > 0.0 ? 4.1 : 5.9)));
    n = dirOf(n + (fx ? d1 * sign(fq.x) : d2 * sign(fq.y)) * (0.06 + 0.4 * fid));
    float fe = abs(abs(fq.x) - abs(fq.y)) * 0.707, fwq = max(fwidth(qd.x), fwidth(qd.y));
    seam = 0.7 * (1.0 - smoothstep(0.0, max(0.004, fwq * 0.8), min(fe, 0.5 - max(abs(fq.x), abs(fq.y))))) * down(0.05, 0.2, fwq);
  } else if (mode == 3) {
    // Velvet (Mossweave): a deep green bed under a pile of fine needles brushed one way, drawn on the flat panel. Lanes
    // run along the brush, all but straight, with a hair of sway (a sway of the lane, never a turn of the whole pattern:
    // far from the pattern's start a turn packs a thousand lanes into a block and the pile is gone). Each lane is cut
    // into needles: wide and dark at the root, a point at the tip, each leaning its own little way, the tip in mint.
    vec2 q = vec2(vU.x * 0.814 + vU.y * 0.581, vU.y * 0.814 - vU.x * 0.581);
    float across = (q.y + 0.035 * sin(q.x * 1.3 + 0.8 * sin(q.y * 0.9))) * 64.0;
    // Too fine to draw (a few blocks off on a phone, or a facet with no pattern of its own, as the lone piece's): the
    // pile's mean colour, calm, with nothing in it that could crawl as you move.
    float fwRaw = fwidth(across), fwA = max(fwRaw, 1e-5), keep = down(0.22, 0.6, fwA) * step(1e-6, fwRaw);
    float lane = floor(across), fa = fract(across) - 0.5;
    float along = q.x * 8.0 + mossHash(vec2(lane, 1.5)) * 7.0, a = fract(along), hair = mossHash(vec2(lane, floor(along) + 7.0));
    float wide = 0.06 + 0.42 * (1.0 - a);
    float body = down(wide - fwA * 0.7, wide + fwA * 0.7, abs(fa + (hair - 0.5) * 0.35 * a)) * down(0.96, 1.0, a) * keep;
    float tipness = smoothstep(0.5, 0.92, a);
    // Dark seen face on, bright at a glance, brighter looking against the brush; each tip glints at an angle of its own, so a wall shimmers as you turn.
    float face = max(dot(side, v), 0.0), sheen = (1.0 - face) * (1.0 - face);
    float vb = dot(v, tU) * 0.814 + dot(v, tV) * 0.581, vc = dot(v, tV) * 0.814 - dot(v, tU) * 0.581;
    float tw = 0.5 + 0.5 * sin(6.283 * hair + 9.0 * vb + 7.0 * vc); tw *= tw; tw *= tw;
    vec3 bed = vec3(0.001, 0.02, 0.008), mint = vec3(0.205, 1.0, 0.623);
    vec3 green = vec3(0.0, 0.4, 0.125) * (0.06 + 1.4 * sheen) * (1.0 + 0.35 * vb);
    vec3 tips = mint * (0.05 + 1.55 * sheen);
    tint = mix(mix(bed, green, 0.3) + tips * 0.07, mix(bed, green * (0.55 + 0.9 * hair), body * (0.15 + 0.85 * a)) + tips * body * tipness * (0.25 + 0.9 * tw), keep);
    rough = 0.95;
#ifdef FIELD
    // Your footfalls stay lit a few seconds, and a ring shows where you stand: the tips there, not a band of light.
    // The ring is a gentle lift over the floor, still seen (owner, 2026-12-25: softened a little: three quarters of what it was).
    vec3 fromYou = chunkRel + vLocal;
    float foot = 0.0;
    for (int i = 0; i < 8; i++) { vec3 d = fromYou - uSteps[i].xyz; foot += down(0.025, 0.06, dot(d, d)) * down(0.0, 4.0, uSteps[i].w); }
    float ring = uStand.w * down(0.0, 0.045, abs(length(fromYou - uStand.xyz) - 0.5));
    line = mint * (ring * (body * smoothstep(0.3, 0.8, a) * 0.34 + 0.015 * (1.0 - keep)) + min(foot, 1.0) * (body * tipness * 0.6 + 0.012 + 0.05 * (1.0 - keep)));
#endif
  } else if (mode == 4) {
    // A winding: fine round turns, a helix round the part, each catching the light along its crown.
    float t = vU.x * 34.0 + vU.y * 2.0, ft = fract(t) - 0.5, fwt = fwU * 34.0, keep = down(0.25, 0.7, fwt);
    n = dirOf(n + tU * ft * 1.5 * keep);
    seam = 0.85 * keep * (1.0 - smoothstep(0.0, 0.1 + fwt, 0.5 - abs(ft)));
    tint *= mix(1.0, 0.8 + 0.4 * hash1(floor(t) * 1.7), keep);
  } else if (mode == 5) {
    n = dirOf(n + tV * sign(fract(vU.y) - 0.5) * 0.4);
  } else if (mode == 6) {
    n = dirOf(n + tU * sign(fract(vU.x) - 0.5) * 0.4);
  } else if (mode == 7) {
    // A curve on flat facets: the two numbers are how far the true surface leans from the facet here, each along the
    // way it grows, or against it where 4 was added (lib/materials/craft/forms.ts sq).
    float cu = step(2.0, vU.x), cv = step(2.0, vU.y), fl = dot(dirOf(vN), v) < 0.0 ? -1.0 : 1.0;
    n = dirOf(n + fl * (tU * (vU.x - 4.0 * cu) * (1.0 - 2.0 * cu) + tV * (vU.y - 4.0 * cv) * (1.0 - 2.0 * cv)));
  }
  rough = clamp(rough, 0.03, 1.0);
  vec3 r = reflect(-v, n);
  vec3 col;
  // A pile is no mirror: it is its own colour by the light that reaches it, a little more on a face turned up. Nothing of the sky is read for it.
  if (mode == 3) col = tint * (0.82 + 0.18 * side.y);
  else {
    float ndv = max(dot(n, v), 0.0);
    vec3 f0 = tint * 0.82;
    vec3 fres = f0 + (vec3(1.0) - f0) * pow5(1.0 - ndv) * (1.0 - rough * 0.7);
    vec3 mir, amb;
    // Chrome is a true mirror; everything else takes most of the colour out of what it mirrors.
    if (vF.z > 0.6) { mir = chrome(seen(r)); amb = vec3(0.0); }
    else { mir = env(seen(r), rough); amb = env(seen(n), 1.0); mir = mix(vec3(gray(mir)), mir, vF.z); amb = mix(vec3(gray(amb)), amb, vF.z); }
    col = mir * fres + amb * tint * 0.22;
  }
#ifdef FIELD
  col *= lit(side);
#endif
  if (vC1.a > 0.0) col += lampAt(vL1, vC1, n, r, rough) * tint;
  if (vC2.a > 0.0) col += lampAt(vL2, vC2, n, r, rough) * tint;
  col *= 1.0 - 0.93 * seam;
  // What glows does not also mirror: its own colour stays true.
  col *= 1.0 - min(1.0, vF.x * 1.5);
  col += line + vC.rgb * vF.x * 1.5;
  float alpha = max(step(0.3, vF.x), step(0.2, gray(line)));
#ifdef FIELD
  float fog = fogAt();
  col = mix(col, bg, fog);
  alpha *= glow * (1.0 - fog);
#endif
#ifdef DROP
  col *= vDropLight;
#endif
#ifdef DIRECT
  col = pow(clamp(col * 2.6 + 0.012, 1e-5, 1.0), vec3(1.0 / 2.2));
  alpha = 1.0;
#endif
#ifdef GHOST
  col = col * 1.4 + vec3(0.02, 0.05, 0.06); alpha = uGhost;
#endif
  gl_FragColor = vec4(sound(col), sound(alpha));
}
`

const GLASS = /* glsl */ `
${COMMON}
// ---- The lone Darkglass cube (lib/materials/craft/forms.ts glassCube): one pass over its front faces. For every pixel
// the ray is bent into the glass and followed to the face it leaves by (a box and one more plane, so a few lines), and
// three things are added: what the outer face mirrors, what the far face mirrors from inside, and the smoke the ray
// crossed. What is behind shows through by how little glass was in the way. Nothing is drawn twice.
#define CUBE_H ${(CUBE_SIDE / 2).toFixed(4)}
#define CUBE_GAIN 2.3
// Rock as a mirror low down sees it: flat tiles in the terrain's greys at the height the cube stands on, fading to haze.
vec3 rockBelow(vec3 d, vec3 from, float floorY) {
  float h = max(from.y - floorY, 0.02);
  vec2 run = d.xz * (h / max(-d.y, 0.02));
  vec2 p = from.xz + run; vec2 c = floor(p), f = fract(p);
  float k = hash2(c), k2 = hash2(c + 17.0);
  vec3 tile = k < 0.42 ? vec3(0.19, 0.2, 0.215) : k < 0.7 ? vec3(0.085, 0.135, 0.17) : k < 0.9 ? vec3(0.075, 0.075, 0.095) : vec3(0.13, 0.135, 0.15);
  tile *= 0.8 + 0.4 * k2;
  float far = clamp(dot(run, run) * 0.02, 0.0, 1.0);
  float seam = (1.0 - smoothstep(0.0, 0.035, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)))) * (1.0 - far);
  tile = mix(tile * (1.0 - 0.55 * seam), vec3(0.13, 0.14, 0.155), far);
  return uGround * 1.6 * mix(tile, vec3(0.03, 0.035, 0.05), 1.0 - exp(-sqrt(max(dot(run, run), 0.0)) * 0.1));
}
vec3 cubeEnv(vec3 d, vec3 from, float floorY, float r) {
  vec3 c = env(seen(d), r) * CUBE_GAIN;
#ifdef FIELD
  c = mix(c, rockBelow(d, from, floorY), 1.0 - smoothstep(-0.05, 0.02, d.y));
#endif
  return c;
}
float bar(float x, float w) { float q = x / w; return exp(-min(q * q, 40.0)); }
// The light of the lattice at large, as polished glass shows it: crisp bars, a bright horizon, and (for the cut) a pale
// glow overhead, so the cut is bright from wherever a walker sees it.
vec3 lattice(vec3 d, float soft) {
  float y = d.y;
  vec3 up = soft * mix(vec3(0.035, 0.05, 0.11), vec3(0.62, 0.7, 0.86), smoothstep(0.1, 0.95, y));
  up += vec3(0.9, 0.95, 1.0) * bar(y - 0.62 - 0.22 * d.x, 0.03) * 1.1;
  up += vec3(0.7, 0.8, 1.0) * bar(y - 0.27 + 0.3 * d.z, 0.018) * 0.7;
  up += vec3(0.75, 0.82, 1.0) * bar(y - 0.86 + 0.5 * d.z - 0.2 * d.x, 0.02) * 0.9;
  up += vec3(0.6, 0.66, 0.8) * exp(-max(y, 0.0) / 0.05) * 0.7;
  up += vec3(0.8, 0.86, 1.0) * bar(y - 0.5 + 0.4 * d.x + 0.16 * d.z, 0.045) * 0.55;
  return up * smoothstep(-0.01, 0.02, y);
}
void cube() {
  vec3 cell = floor(vC.rgb * 255.0 + 0.5) - 16.0;
  // Blocks look (forms.ts glassCube): a face that meets a block (a bit each, +x -x +y -y +z -z) runs out to the cell's own
  // face; the bit above them says the block has no cut corner.
  float jm = floor(clamp(vF.z, 0.0, 1.0) * 255.0 + 0.5);
  vec3 jp = vec3(mod(jm, 2.0), mod(floor(jm / 4.0), 2.0), mod(floor(jm / 16.0), 2.0)), jn = vec3(mod(floor(jm / 2.0), 2.0), mod(floor(jm / 8.0), 2.0), mod(floor(jm / 32.0), 2.0));
  float hasCut = 1.0 - mod(floor(jm / 64.0), 2.0);
  vec3 bhi = mix(vec3(CUBE_H), vec3(0.5, 1.0 - CUBE_H, 0.5), jp), blo = mix(vec3(-CUBE_H), vec3(-0.5, -CUBE_H, -0.5), jn);
  vec3 P = clamp(vLocal - (cell + vec3(0.5, CUBE_H, 0.5)), blo, bhi);
  vec3 d = dirOf(vP), n = dirOf(vN);
  // Front faces alone: the far ones are worked out, not drawn.
  if (dot(n, d) > 0.0) discard;
  float ndv = clamp(dot(n, -d), 0.0, 1.0), polish = clamp(vF.x, 0.0, 1.0);
  // The outer face as a mirror: weak head on, strong at a glance; the cut is polished far brighter.
  float f0 = mix(0.14, 0.6, polish), F = f0 + (1.0 - f0) * pow5(1.0 - ndv);
  // A polished cut is a hair domed, as a hand-polished face is: its mirror sweeps a width of sky, not one point of it.
  vec3 nr = dirOf(n + step(0.9, polish) * 0.5 * (P - n * dot(P, n)));
  vec3 rl = reflect(d, nr);
  vec3 refl = cubeEnv(rl, vLocal, cell.y, 0.02) + lattice(seen(rl), polish) * mix(0.8, 1.0, polish);
  // Into the glass, and to the face the ray leaves by.
  vec3 di = refract(d, n, 1.0 / 1.47);
  if (dot(di, di) < 0.5) di = d;
  vec3 sd = vec3(di.x < 0.0 ? -1.0 : 1.0, di.y < 0.0 ? -1.0 : 1.0, di.z < 0.0 ? -1.0 : 1.0);
  vec3 tb = max(mix(-blo, bhi, step(0.0, sd)) - sd * P, 0.0) / max(abs(di), 1e-5);
  float t = tb.x; vec3 ne = vec3(sd.x, 0.0, 0.0); float idx = sd.x < 0.0 ? 1.0 : 0.0;
  if (tb.y < t) { t = tb.y; ne = vec3(0.0, sd.y, 0.0); idx = sd.y < 0.0 ? 3.0 : 2.0; }
  if (tb.z < t) { t = tb.z; ne = vec3(0.0, 0.0, sd.z); idx = sd.z < 0.0 ? 5.0 : 4.0; }
  // A face that stands on rock is open: seen straight through.
  // A face that meets a block is seen straight through too: what is behind it is that block's own.
  float through = max(mod(floor(vC.a * 255.0 / exp2(idx) + 0.001), 2.0), mod(floor(jm / exp2(idx) + 0.001), 2.0)), cutOut = 0.0;
  vec4 cut = vec4(0.57735, 0.57735, 0.57735, (bhi.x + bhi.y + bhi.z - ${CUBE_CUT.toFixed(4)}) * 0.57735);
  float dc = dot(cut.xyz, di);
  if (dc > 1e-4 && hasCut > 0.5) { float tc = (cut.w - dot(cut.xyz, P)) / dc; if (tc < t) { t = max(tc, 0.0); ne = cut.xyz; through = 0.0; cutOut = 1.0; } }
  t = clamp(t, 0.0, 2.0);
  // Leaving too flat, the face is a perfect mirror from inside; otherwise a weak one.
  float ce = clamp(dot(di, ne), 0.0, 1.0);
  float tir = 1.0 - smoothstep(0.7, 0.76, ce);
  float weak = 0.05 + 0.95 * pow5(1.0 - clamp((ce - 0.733) / 0.267, 0.0, 1.0));
  float back = max((1.0 - through) * max(tir, weak), cutOut * 0.5);
  vec3 inner = cubeEnv(reflect(di, ne), vLocal + di * t, cell.y, 0.05);
  // Smoke: grey that takes more blue than red, so thin glass is warm and thick glass is night.
  vec3 K = 1.8 * vec3(1.1, 1.0, 0.86);
  vec3 T = 0.62 * exp(-K * t), T2 = 0.62 * exp(-K * (t + 0.45));
  vec3 haze = (cubeEnv(vec3(0.0, 1.0, 0.0), vLocal, cell.y, 1.0) + vec3(0.012, 0.013, 0.016)) * (vec3(1.0) - T) * 0.0425;
  vec3 col = refl * F + (1.0 - F) * (inner * back * T2 + haze);
  // Blended over what is behind by how much of it the glass lets through.
  float a = clamp(1.0 - (1.0 - F) * (1.0 - back) * dot(T, vec3(0.3333)), 0.03, 1.0);
  col = clamp(col, 0.0, 64.0) / a;
#ifdef FIELD
  col = mix(col * lit(n), bg, fogAt());
#endif
#ifdef DROP
  col *= vDropLight;
#endif
#ifdef DIRECT
  col = pow(clamp(col * 2.6 + 0.012, 1e-5, 1.0), vec3(1.0 / 2.2));
#endif
#ifdef GHOST
  a *= uGhost;
#endif
  gl_FragColor = vec4(sound(col), sound(a));
}
// What lies on the rock under the cube: the dusk a block of smoked glass throws, darkest at its foot.
void dusk() {
  vec3 cell = floor(vC.rgb * 255.0 + 0.5) - 16.0;
  vec2 e = abs(vLocal.xz - (cell.xz + 0.5)) - CUBE_H;
  float s = 1.0 - smoothstep(0.0, ${CUBE_DUSK.toFixed(2)}, length(max(e, 0.0))), a = 0.5 * s * s;
#ifdef FIELD
  a *= 1.0 - fogAt();
#endif
#ifdef GHOST
  a *= uGhost;
#endif
  gl_FragColor = vec4(0.0, 0.0, 0.0, sound(a));
}
void main() {
#ifdef FIELD
  cutaway();
#endif
#ifdef GHOST
  if (any(greaterThan(abs(vLocal - uCell.xyz), vec3(uCell.w)))) discard;
#endif
  if (vF.y > 5.5) { dusk(); return; }
  if (vF.y > 4.5) { cube(); return; }
  vec3 v = dirOf(-vP);
  vec3 n = dirOf(vN); if (dot(n, v) < 0.0) n = -n;
  vec3 side = n;
  float line = 0.0;
  vec3 dpx = dFdx(vLocal), dpy = dFdy(vLocal);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float sgn = sign(dot(dpx, r1));
  vec3 gU = (dFdx(vU.x) * r1 + dFdy(vU.x) * r2) * sgn, gV = (dFdx(vU.y) * r1 + dFdy(vU.y) * r2) * sgn;
  // Large triangular facets that run across blocks, each tilted a little so reflections break.
  vec2 p = vec2(vU.x * 0.47 + vU.y * 0.3, vU.y * 0.58 - vU.x * 0.07), ip = floor(p), fp = fract(p);
  float fw = max(fwidth(p.x), fwidth(p.y));
  if (int(vF.y + 0.5) == 3) {
    vec3 tU = gU / max(length(gU), 1e-20), tV = gV / max(length(gV), 1e-20);
    float up = step(fp.x + fp.y, 1.0), id = hash2(ip + up * 17.3);
    n = dirOf(n + tU * (hash1(id * 7.0) - 0.5) * 0.42 + tV * (hash1(id * 13.0) - 0.5) * 0.42);
    line = 1.0 - smoothstep(0.0, fw * 1.2 + 0.004, min(min(fp.x, fp.y), abs(fp.x + fp.y - 1.0) * 0.707));
  }
  float fres = pw(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 r = reflect(-v, n);
  vec3 col = env(seen(r), 0.03) * (0.14 + 0.86 * fres) * 1.25;
  col = mix(vec3(gray(col)), col, 0.6);
#ifdef FIELD
  col *= lit(side);
#endif
  for (int i = 0; i < 2; i++) {
    vec3 L = i == 0 ? vL1 : vL2; vec4 c = i == 0 ? vC1 : vC2;
    float dd = dot(L, L); vec3 l = L * inversesqrt(dd + 1e-6);
    col += c.rgb * c.a * pw(max(dot(r, l), 0.0), 50.0) * 1.2 / (1.0 + dd * 2.0);
  }
  col += vec3(0.006, 0.012, 0.03) + vec3(0.3, 0.42, 0.7) * line * 0.3;
  float a = min(mix(0.74, 0.95, fres) + line * 0.2, 1.0);
#ifdef FIELD
  col = mix(col, bg, fogAt());
#endif
#ifdef DROP
  col *= vDropLight;
#endif
#ifdef DIRECT
  col = pow(clamp(col * 2.6 + 0.012, 1e-5, 1.0), vec3(1.0 / 2.2));
#endif
#ifdef GHOST
  a *= uGhost;
#endif
  gl_FragColor = vec4(sound(col), sound(a));
}
`

export interface CraftPair { solid: ShaderMaterial; glass: ShaderMaterial }

/**
 * The pictures of the sky, one set for every craft material there is: worked out a little at a time from the first one
 * made (lib/ships/skiff/sky.ts bakeSky), with the simple look until they are in, and kept for the rest of the visit.
 */
const sky = { uSky0: { value: null as CubeTexture | null }, uSky1: { value: null as CubeTexture | null }, uSky2: { value: null as CubeTexture | null }, uSimple: { value: 1 } }
let asked = false
/** A device worked by touch that does not say how much memory it has keeps the simple look for the blocks; the ship on it goes by the Skiff's own rule. `?skiff=full` shows it the full one. */
function unsaid(): boolean {
  try { return touchFirst() && !(navigator as unknown as { deviceMemory?: number }).deviceMemory && new URLSearchParams(window.location.search).get('skiff') !== 'full' } catch { return false }
}
function takeSky(): void {
  if (asked || skiffQuality() === 'simple' || unsaid()) return
  asked = true
  bakeSky((maps) => {
    if (skiffQuality() === 'simple') { releaseSky(); return }
    sky.uSky0.value = maps[0]; sky.uSky1.value = maps[1]; sky.uSky2.value = maps[2]
    sky.uSimple.value = 0
  })
}
function dropSky(): void {
  if (sky.uSimple.value === 1) return
  sky.uSimple.value = 1
  sky.uSky0.value = sky.uSky1.value = sky.uSky2.value = null
  releaseSky()
}

/** A frame's time while crafted pieces are drawn: a device that struggles is moved to the simple look for the visit, with the Skiff's own rule. */
export function craftStruggles(dt: number): void {
  if (sky.uSimple.value === 0 && skiffStruggles(dt, 'full')) dropSky()
}

/** How bright the mirror's sky, its key light and the ground in it are, by where the piece is seen. */
export interface CraftLook { env: number; key: number; earth: number }
export const FIELD_LOOK: CraftLook = { env: 0.6, key: 0.25, earth: 0.5 }
export const HAND_LOOK: CraftLook = { env: 1.2, key: 1.1, earth: 0.6 }

export interface CraftOptions {
  look?: CraftLook
  /** Drawn part clear, this much of it there: the placing ghost. */
  ghost?: number
  /** Straight to a picture with no pass after it: encoded here, all of it opaque. */
  direct?: boolean
}

/**
 * `front`: the solid pieces' front faces only. Every facet of the field's pieces faces out of its piece (craft/kit.ts
 * Kit.face), so their backs are never seen and cost nothing; glass, the placing ghost and the TV's cutaway (which opens a
 * piece up) still draw both.
 */
function pair(uniforms: Record<string, IUniform>, defines: Record<string, string>, edgeHash: string, blend: { ghost?: boolean; direct?: boolean; front?: boolean }): CraftPair {
  const base = { vertexShader: vertex(edgeHash), uniforms, defines, side: DoubleSide }
  const over = { transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor }
  // Blended over what is behind; the bloom's tag is left as it was, as the rock's see-through pass does.
  const kept = { blendSrcAlpha: blend.direct ? OneFactor : ZeroFactor, blendDstAlpha: blend.direct ? OneMinusSrcAlphaFactor : OneFactor }
  const solid = new ShaderMaterial({ ...base, ...(blend.front && !blend.ghost ? { side: FrontSide } : {}), fragmentShader: METAL, ...(blend.ghost ? { ...over, ...kept } : { blending: NoBlending }) })
  if (!blend.ghost && !blend.direct) Object.assign(solid, STENCIL_MARK)
  const glass = new ShaderMaterial({ ...base, defines: { ...defines, GLASSY: '' }, fragmentShader: GLASS, ...over, ...kept, depthWrite: false })
  return { solid, glass }
}

const lookUniforms = (l: CraftLook, ghost = 1): Record<string, IUniform> => ({ uEnv: { value: l.env }, uKey: { value: l.key }, uGround: { value: l.earth }, uGhost: { value: ghost }, ...sky })

export interface LooseCraft extends CraftPair {
  /** Which way the world lies from the piece as it is now turned, so its mirror shows the world's sky and level ground; `camera` where it is drawn by a camera of its own that never turns (the hand). Call it before each draw. */
  turnTo: (piece: Object3D, camera?: Quaternion) => void
  /** A ghost's: show only what is within `half` of a point in the piece's own frame. */
  showCell: (x: number, y: number, z: number, half: number) => void
  dispose: () => void
}

const cameraTurn = new Matrix4()
const turn = new Matrix4()

/** The materials for a piece on its own: held, floating as a prize, or the placing ghost. Dispose them with it. */
export function craftMaterials(o: CraftOptions = {}): LooseCraft {
  takeSky()
  const defines: Record<string, string> = {}
  if (o.ghost !== undefined) defines.GHOST = ''
  if (o.direct) defines.DIRECT = ''
  const uTurn = { value: new Matrix3() }, uCell = { value: new Vector4(0.5, 0.5, 0.5, 9) }
  const p = pair({ ...lookUniforms(o.look ?? HAND_LOOK, o.ghost), uTurn, uCell }, defines, '', { ghost: o.ghost !== undefined, direct: o.direct })
  const turnTo = (piece: Object3D, camera?: Quaternion): void => {
    turn.copy(piece.matrixWorld)
    if (camera) turn.premultiply(cameraTurn.makeRotationFromQuaternion(camera))
    uTurn.value.setFromMatrix4(turn)
    p.solid.uniformsNeedUpdate = p.glass.uniformsNeedUpdate = true
  }
  return { ...p, turnTo, showCell: (x, y, z, half) => { uCell.value.set(x, y, z, half) }, dispose: () => { p.solid.dispose(); p.glass.dispose() } }
}

/**
 * A crafted material's drop (owner, 2027-01-01: "the block that pops out is the small version of the material block
 * model"): the piece it places, in its own metal, glass and glow as the field draws it, made small and moved as every
 * drop is (`motion`: scene/quarryDrops.ts DROP_MOTION, its turning, bob, fade and flight, from each instance). Its frame
 * is the piece's own turned by its spin, so the mirror's sky stays level; the light of its cell dims it as it dims the
 * tiled drops. The Darkglass cube's dusk on the rock is not drawn: a drop floats over nothing of its own.
 */
const dropVertex = (motion: string): string => /* glsl */ `
${motion}
attribute vec4 aCol; attribute vec4 aFx; attribute vec2 aUv;
attribute vec4 aL1; attribute vec4 aC1; attribute vec4 aL2; attribute vec4 aC2;
varying vec3 vP; varying vec3 vLocal; varying vec2 vU; varying vec3 vL1; varying vec3 vL2;
flat varying vec3 vN; flat varying vec4 vC; flat varying vec3 vF; flat varying vec4 vC1; flat varying vec4 vC2;
flat varying float vSpin; varying vec3 vDropLight;
void main() {
  float gz = floor(aFx.y / 8.0);
  DropPose d = dropPose();
#ifdef GLASSY
  if (aFx.y - 8.0 * gz > 5.5) d.level = 0.0;
#endif
  if (d.level <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // The piece's cell about its middle, one cell a side, turned and made small.
  vec4 w = vec4(d.mid + dropTurn(position - 0.5, d.spin) * d.size, 1.0);
  vec4 wp = modelMatrix * w;
  vec4 mv = viewMatrix * wp;
  // The eye in the piece's own frame: from the field's, back by the drop's spin and size.
  vec3 eye = (inverse(modelViewMatrix) * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 rel = dropTurn(eye - d.mid, -d.spin) / max(d.size, 1e-4) + 0.5;
  vP = position - rel;
  vLocal = position; vU = aUv; vN = normal;
  vC = aCol;
  vF = vec3(aFx.x / ${EMIT_SCALE.toFixed(1)}, aFx.y - 8.0 * gz, aFx.z / 255.0);
  vL1 = aL1.xyz * ${LAMP_REACH.toFixed(1)}; vL2 = aL2.xyz * ${LAMP_REACH.toFixed(1)};
  vC1 = vec4(aC1.rgb / 255.0, aC1.a / ${LAMP_SCALE.toFixed(1)}); vC2 = vec4(aC2.rgb / 255.0, aC2.a / ${LAMP_SCALE.toFixed(1)});
  vSpin = d.spin;
  vDropLight = dropLight(wp, mv, dropTurn(normal, d.spin));
  gl_Position = projectionMatrix * mv;
}
`

export interface DropCraft extends CraftPair {
  /** Which way the world lies from the drops' field (their mesh), so every mirror shows the world's sky; call it before each draw. */
  turnTo: (mesh: Object3D) => void
  dispose: () => void
}

/**
 * The materials for crafted drops, one pair for every kind: `uniforms` are the drops' own (their time, body, lamp and
 * ship's glow, shared with the tiled kinds), `motion` their motion's GLSL. In the field's look, as the placed pieces are.
 */
export function dropCraft(uniforms: Record<string, IUniform>, motion: string): DropCraft {
  takeSky()
  const uTurn = { value: new Matrix3() }
  const all = { ...lookUniforms(FIELD_LOOK), ...uniforms, uTurn }
  const vertexShader = dropVertex(motion)
  // Front faces only: every facet of a piece faces out (craft/kit.ts Kit.face). Opaque and tagged for the bloom as the placed metal is.
  const solid = new ShaderMaterial({ vertexShader, fragmentShader: METAL, uniforms: all, defines: { DROP: '' }, side: FrontSide, blending: NoBlending })
  const glass = new ShaderMaterial({
    vertexShader, fragmentShader: GLASS, uniforms: all, defines: { DROP: '', GLASSY: '' }, side: DoubleSide, depthWrite: false,
    transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
  const turnTo = (mesh: Object3D): void => {
    uTurn.value.setFromMatrix4(mesh.matrixWorld)
    solid.uniformsNeedUpdate = glass.uniformsNeedUpdate = true
  }
  return { solid, glass, turnTo, dispose: () => { solid.dispose(); glass.dispose() } }
}

/**
 * The field's craft materials, sharing the rock's uniforms (terrainMaterial.ts): made with the first crafted chunk, so
 * a world with none compiles and bakes nothing.
 */
export function fieldCraft(shared: Record<string, IUniform>, edgeHash: string, cutaway: boolean): { forChunk: (own: Record<string, IUniform>) => CraftPair; dispose: () => void } {
  takeSky()
  const look = lookUniforms(FIELD_LOOK)
  const first = pair({ ...shared, ...look }, { FIELD: '', ...(cutaway ? { TV_CUTAWAY: '' } : {}) }, edgeHash, { front: !cutaway })
  return {
    // A clone shares the program; its uniforms are put back to the shared ones.
    forChunk: (own) => {
      const solid = first.solid.clone(), glass = first.glass.clone()
      solid.uniforms = glass.uniforms = { ...shared, ...look, ...own }
      return { solid, glass }
    },
    dispose: () => { first.solid.dispose(); first.glass.dispose() },
  }
}

/** Facets as a geometry the craft materials read. */
export function craftGeometry(f: CraftFacets): BufferGeometry {
  const g = new BufferGeometry()
  const f32 = new InterleavedBuffer(f.floats, FLOATS), i8 = new InterleavedBuffer(f.signed, SIGNED), u8 = new InterleavedBuffer(f.bytes, BYTES)
  g.setAttribute('position', new InterleavedBufferAttribute(f32, 3, 0))
  g.setAttribute('aUv', new InterleavedBufferAttribute(f32, 2, 3))
  g.setAttribute('normal', new InterleavedBufferAttribute(i8, 3, 0, true))
  g.setAttribute('aL1', new InterleavedBufferAttribute(i8, 4, 4, true))
  g.setAttribute('aL2', new InterleavedBufferAttribute(i8, 4, 8, true))
  g.setAttribute('aCol', new InterleavedBufferAttribute(u8, 4, 0, true))
  g.setAttribute('aFx', new InterleavedBufferAttribute(u8, 4, 4))
  g.setAttribute('aC1', new InterleavedBufferAttribute(u8, 4, 8))
  g.setAttribute('aC2', new InterleavedBufferAttribute(u8, 4, 12))
  g.setIndex(new BufferAttribute(f.indices, 1))
  return g
}

/** Whether a mesh is a crafted chunk's, and which: its glass or its metal. */
export interface CraftMark { glass: boolean }
export const craftMark = (m: Mesh): CraftMark | null => (m.userData.craft as CraftMark | undefined) ?? null

/** A piece's meshes: its metal, and its glass, drawn after everything solid. */
export function craftMeshes(piece: CraftPiece, wear: CraftPair): Mesh[] {
  const out: Mesh[] = []
  for (const [facets, material, glass] of [[piece.solid, wear.solid, false], [piece.glass, wear.glass, true]] as const) {
    if (!facets.indices.length) continue
    const g = craftGeometry(facets)
    g.computeBoundingSphere()
    const m = new Mesh(g, material)
    m.userData.craft = { glass } satisfies CraftMark
    m.renderOrder = glass ? 1 : 0
    out.push(m)
  }
  return out
}
