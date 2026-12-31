/**
 * metal.ts - the Skiff's black metal: the panels, the crisp black seams between them, the chamfer along each panel's
 * edge, the fasteners, and the mirror. All of it is one fragment shader over the model's own coordinates (skiff/kit.ts
 * aUv: how far round a part, how far along it), so the ship carries no texture of its own and no pixel art.
 *
 * Two looks:
 *   full    mirrors the baked sky (skiff/sky.ts, three small cube maps, three reads a pixel), tilts the surface along
 *           every panel edge so the edges catch light, and sets fasteners along some seams
 *   simple  for a weak phone: no texture at all. The same panels, shades and seams, lit by one bright streak and a soft
 *           glow worked out in a few lines; no edge tilt, no fasteners. Still black metal, a little flatter
 *
 * Two places it is drawn: in the world (the ship from outside), and in the eye's own space through a rig matrix (the
 * cockpit, skiff/cockpit.ts), where the mirror still shows the world's fixed sky as the ship turns.
 *
 * It writes linear colour (the scene's last pass encodes it) and tags what glows for the world's bloom: alpha 1 on a
 * light, 0 on everything else (scene/worldBloom.tsx).
 */

import { AddEquation, CustomBlending, DoubleSide, Matrix3, Matrix4, NoBlending, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SrcAlphaFactor, Vector3, ZeroFactor, type CubeTexture, type IUniform } from 'three'
import { acquireSky, releaseSky } from './sky'
import { SKIFF_CORE } from './model'
import { SOUND, probeDefines, type SoundProbe } from './sound'

export interface MetalOptions {
  /** Drawn in the eye's space through `uRig` (the cockpit), not in the world. */
  rig?: boolean
  /** The look for a weak phone. */
  simple?: boolean
  /** Seen from the seat: quieter metal, no fasteners. */
  inside?: boolean
  /** Straight to the screen with no pass after it (the hotbar picture's render): encoded and lifted here. */
  direct?: boolean
  /** No light of the Skiff's own falls on it (its core's violet, its rails' amber): another hull in the same metal. */
  bare?: boolean
  /** For the checks only (skiff/sound.ts). */
  probe?: SoundProbe
  /** The colour of the core's light on the metal, linear red, green, blue. Left out, the Skiff's violet. */
  core?: readonly [number, number, number]
  /** Whether the two rail lights shine on the metal. Left out, they do (the Skiff's). */
  rails?: boolean
}

export interface Metal {
  material: ShaderMaterial
  uniforms: Record<string, IUniform>
  dispose(): void
}

const VERT = /* glsl */ `
attribute vec3 aCol; attribute vec4 aFx; attribute vec3 aUv;
uniform vec3 uCoreAt;
#ifdef RIG
uniform mat4 uRig; uniform mat3 uCam;
#endif
varying vec3 vN; varying vec3 vNo; varying vec3 vP; varying vec3 vO; varying vec3 vC; varying vec4 vF; varying vec3 vU; varying vec3 vLc;
void main() {
  // vP: from the eye to the surface, in the world's axes, wherever it is drawn.
#ifdef RIG
  vec4 e = uRig * vec4(position, 1.0);
  mat3 turn = uCam * mat3(uRig);
  vP = uCam * e.xyz;
  gl_Position = projectionMatrix * e;
#else
  vec4 w = modelMatrix * vec4(position, 1.0);
  mat3 turn = mat3(modelMatrix);
  vP = w.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * w;
#endif
  vN = turn * normal; vLc = turn * (uCoreAt - position);
  vO = position; vNo = normal; vC = aCol; vF = aFx; vU = aUv;
}`

const ENV = /* glsl */ `
#ifdef SIMPLE
// A sky in a few lines: dark, one long bright streak, a soft glow from high on one side, a breath of violet.
vec3 env(vec3 d, float r) {
  float up = d.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.004, 0.005, 0.01), vec3(0.02, 0.028, 0.045), up * up);
  float t = (d.y - 0.3 - 0.2 * d.x) / mix(0.07, 0.34, r);
  c += vec3(0.85, 0.92, 1.0) * max(0.0, 1.0 - t * t) * mix(1.9, 0.4, r);
  float g = max(dot(d, vec3(-0.5, 0.75, -0.45)) * 0.99, 0.0);
  c += vec3(0.42, 0.5, 0.62) * g * g * mix(0.45, 0.3, r);
  float v = max(dot(d, vec3(-0.62, 0.3, -0.72)), 0.0);
  c += vec3(0.5, 0.13, 0.78) * v * v * 0.1;
  return c;
}
#else
uniform samplerCube uSky0; uniform samplerCube uSky1; uniform samplerCube uSky2;
vec3 env(vec3 d, float r) {
  if (r < 0.3) return mix(textureLod(uSky0, d, 0.0).rgb, textureLod(uSky1, d, 0.0).rgb, clamp((r - 0.05) / 0.25, 0.0, 1.0));
  return mix(textureLod(uSky1, d, 0.0).rgb, textureLod(uSky2, d, 0.0).rgb, clamp((r - 0.3) / 0.7, 0.0, 1.0));
}
#endif`

const FRAG = /* glsl */ `
uniform float uInside; uniform float uLit; uniform float uBurn; uniform vec3 uCoreAt; uniform vec3 uCore; uniform float uRails;
varying vec3 vN; varying vec3 vNo; varying vec3 vP; varying vec3 vO; varying vec3 vC; varying vec4 vF; varying vec3 vU; varying vec3 vLc;
${SOUND}
${ENV}
float hash1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// An uneven row of cells: which one x is in, and how far to its two edges. period > 0 wraps the row.
void part(float x, float f, float jit, float seed, float period, out float id, out float lo, out float hi) {
  float i = floor(x * f);
  #define EDGE(j) (((j) + jit * (hash1((period > 0.0 ? mod((j), period) : (j)) + seed) - 0.5)) / f)
  float b0 = EDGE(i), b1 = EDGE(i + 1.0);
  if (x < b0) { i -= 1.0; b1 = b0; b0 = EDGE(i); } else if (x >= b1) { i += 1.0; b0 = b1; b1 = EDGE(i + 1.0); }
  id = period > 0.0 ? mod(i, period) : i; lo = x - b0; hi = b1 - x;
}
void main() {
  vec3 v = unit(-vP);
  vec3 n = unit(vN); if (dot(n, v) < 0.0) n = -n;
  float rough = vF.y; vec3 tint = vC; float seam = 0.0, rivet = 0.0;
  float fwV = fwidth(vU.y), fwU = fwidth(vU.x) * vU.z;
#ifndef SIMPLE
  // Which way "along the part" and "round the part" run across this surface, taken outside any branch so every pixel agrees.
  vec3 dpx = dFdx(vP), dpy = dFdy(vP);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  float cu = vU.x * vU.z;
  vec3 gV = (dFdx(vU.y) * r1 + dFdy(vU.y) * r2) * sign(det);
  vec3 gU = (dFdx(cu) * r1 + dFdy(cu) * r2) * sign(det);
#endif
  // The part's seed is the same at every corner, but arrives a hair off from pixel to pixel; rounded, a panel is one panel.
  float seed = floor(vF.w + 0.5);
  if (vF.z > 0.0) {
    // Panels: rings along the part, each ring cut round its girth on its own, so no two rings line up.
    float idv, a, b, idu, c2, d2;
    part(vU.y, vF.z, 0.75, seed * 17.0, 0.0, idv, a, b);
    float hr = hash1(idv * 3.7 + seed * 5.1);
    float cuts = hr < 0.3 ? 3.0 : hr < 0.6 ? 4.0 : hr < 0.85 ? 5.0 : 7.0;
    part(vU.x + hash1(idv + seed) * 0.37, cuts, 0.55, idv * 7.0 + seed, cuts, idu, c2, d2);
    float dv = min(a, b), du = min(c2, d2) * vU.z;
    float pid = hash2(vec2(idv * 13.7 + seed * 3.0, idu * 91.3 + 1.0)), pid2 = hash1(pid * 57.0), pid3 = hash1(pid * 113.0);
    // Shades of gray: most panels black chrome, some satin, a few dull and dark.
    float shade = mix(0.4, 1.0, pid * pid);
    rough = mix(0.035, 0.24, pid2);
    if (pid3 > 0.92) { shade = 1.0; rough = 0.3; } else if (pid3 < 0.1) { shade = 0.3; rough = 0.55; }
    tint *= shade;
    // A slow unevenness across everything, as worked metal has.
    tint *= 0.92 + 0.04 * (sin(dot(vO, vec3(2.1, 3.3, 1.7))) + sin(dot(vO, vec3(-3.7, 1.9, 2.9)) + 1.3));
    // Each seam is measured along its own direction only. (Taking the larger of the two made a seam swell and
    // stair-step wherever the surface was seen at a slant, which close to the eye read as a bad weld.)
    float swV = max(0.0042, fwV * 0.55), swU = max(0.0042, fwU * 0.55);
    seam = max(down(swV - fwV * 0.5, swV + fwV * 0.5 + 1e-6, dv), down(swU - fwU * 0.5, swU + fwU * 0.5 + 1e-6, du));
#ifndef SIMPLE
    float d = min(dv, du);
    bool ring = dv < du;
    float fw = ring ? fwV : fwU;
    float sw = ring ? swV : swU;
    // The chamfer along every panel edge: the surface dips to the seam, so the edge catches light as the ship turns.
    // Its slope is known exactly (the edge's distance is one of the two smooth coordinates), so it is as clean as the seam.
    float slope = mix(0.55, 0.3, uInside) * down(0.0, 0.03, d) * down(0.008, 0.03, fw);
    float sgn = ring ? (a < b ? 1.0 : -1.0) : (c2 < d2 ? 1.0 : -1.0);
    vec3 gdir = ring ? gV : gU;
    // Inside the seam itself the surface is left alone: it is black there anyway.
    slope *= smoothstep(sw * 0.6, sw * 1.6, d);
    // The direction alone is wanted: scaled up first, so that a small one is not lost, and left out where there is none.
    vec3 gs = gdir * 4096.0; float g2 = dot(gs, gs);
    if (g2 > 1e-12) n = unit(n + gs * inversesqrt(g2) * sgn * slope);
    // Fasteners along the ring seams of some panels.
    vec2 rp = vec2(dv - 0.024, (fract(cu / 0.075) - 0.5) * 0.075);
    rivet = step(0.45, pid2) * down(0.0055, 0.0075, length(rp)) * down(0.004, 0.012, max(fwV, fwU)) * (1.0 - uInside);
#endif
  }
  rough = clamp(rough, 0.04, 1.0);
  vec3 r = reflect(-v, n);
  float ndv = clamp(dot(n, v), 0.0, 1.0);
  vec3 f0 = tint * 0.82;
  vec3 fres = f0 + (vec3(1.0) - f0) * pow5(1.0 - ndv) * (1.0 - rough * 0.7);
  // Black metal takes most of the colour out of what it mirrors: gray first, a breath of the sky's colour after.
  vec3 mir = env(r, rough), amb = env(n, 1.0);
  float ml = dot(mir, vec3(0.3, 0.5, 0.2));
  mir = mix(vec3(ml), mir, 0.3);
  amb = mix(vec3(dot(amb, vec3(0.3, 0.5, 0.2))), amb, 0.3);
  // Black, not silver: what the mirror shows dimly is let fall to black, and only the bright things in the sky are
  // kept whole, so the highlights do the shining.
  mir *= mix(0.12, 1.0, smoothstep(0.15, 0.9, ml));
  // The very brightest are eased down, so a flat plate under a bar of light is a gleam and not a white sheet.
  mir /= 1.0 + 0.3 * max(ml - 1.0, 0.0);
  vec3 col = mir * fres + amb * tint * 0.07;
  // The core's violet on what faces it, and the rail lights' amber along the rails.
#ifndef BARE
  vec3 toCore = uCoreAt - vO; float cd = dot(toCore, toCore); vec3 lc = unit(vLc);
  float cs = pw(clamp(dot(r, lc), 0.0, 1.0), mix(60.0, 6.0, rough));
  col += uCore * (cs * 1.6 + max(dot(n, lc), 0.0) * 0.06) * tint / (1.0 + cd * 3.0) * uLit;
  vec3 railP = vec3(sign(vO.x) * 1.12, 0.13, clamp(vO.z, -4.6, -1.2));
  vec3 toRail = railP - vO; float rd = dot(toRail, toRail);
  col += vec3(1.0, 0.5, 0.06) * tint * max(dot(unit(vNo), unit(toRail)), 0.0) * 0.018 / (0.02 + rd) * (1.0 - uInside * 0.5) * uLit * uRails;
#endif
  // The afterburner behind the seat throws its light forward along whatever faces back, and on nothing else (a floor
  // washed in it read as mustard).
  float back = smoothstep(0.55, 1.0, vNo.z);
  col += vec3(1.0, 0.55, 0.16) * tint * uBurn * back * back * 0.3 * (1.0 - 0.88 * uInside);
  // Inside the cockpit the metal is kept quiet.
  col *= mix(1.0, 0.75, uInside);
  col *= 1.0 - 0.93 * seam;
  col = mix(col, col * 0.25 + vec3(0.02), rivet * 0.8);
  float glow = vF.x * mix(0.25, 1.0, uLit);
  col += vC * glow * 1.5;
  float alpha = step(1.0, glow);
#ifdef DIRECT
  // A small picture on a dark plate, with no bloom to help: the hull is lifted to steel blue, its edges rimmed with
  // light, and its own lights made strong, so the shape reads at a hotbar slot's size.
  col = col * 2.5 + vec3(0.04, 0.048, 0.07) * (0.6 + tint.r) + vec3(0.26, 0.32, 0.46) * pw(1.0 - ndv, 2.5) + vC * glow * 1.2;
  col = pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)); alpha = 1.0;
#endif
  gl_FragColor = vec4(sound(col), alpha);
}`

const GLASS_FRAG = /* glsl */ `
varying vec3 vN; varying vec3 vP;
${SOUND}
${ENV}
void main() {
  vec3 v = unit(-vP);
  vec3 n = unit(vN); if (dot(n, v) < 0.0) n = -n;
  float fres = 1.0 - clamp(dot(n, v), 0.0, 1.0); fres *= fres; fres *= fres;
  vec3 col = env(reflect(-v, n), 0.05) * (0.08 + 0.92 * fres);
  col = mix(vec3(dot(col, vec3(0.3, 0.5, 0.2))), col, 0.5);
#ifdef DIRECT
  col = pow(clamp(col * 2.0, 0.0, 1.0), vec3(1.0 / 2.2));
#endif
  // Smoked glass with the sky in it.
  gl_FragColor = vec4(sound(col), 0.72);
}`

function make(opts: MetalOptions, fragmentShader: string, glass: boolean): Metal {
  const defines: Record<string, string> = {}
  if (opts.rig) defines.RIG = ''
  if (opts.simple) defines.SIMPLE = ''
  if (opts.direct) defines.DIRECT = ''
  if (opts.bare) defines.BARE = ''
  probeDefines(opts.probe, defines)
  const uniforms: Record<string, IUniform> = {
    uCoreAt: { value: new Vector3(...SKIFF_CORE) },
    uInside: { value: opts.inside ? 1 : 0 },
    uCore: { value: new Vector3(...(opts.core ?? [0.62, 0.3, 1.0])) }, uRails: { value: opts.rails === false ? 0 : 1 },
    uLit: { value: 1 },
    uBurn: { value: 0 },
    uRig: { value: new Matrix4() },
    uCam: { value: new Matrix3() },
  }
  let sky: CubeTexture[] | null = null
  if (!opts.simple) {
    sky = acquireSky()
    uniforms.uSky0 = { value: sky[0] }; uniforms.uSky1 = { value: sky[1] }; uniforms.uSky2 = { value: sky[2] }
  }
  const material = new ShaderMaterial({
    // Both faces in one pass: seen through (the glass, the cockpit, a ship fading in), three would else draw the mesh
    // twice a frame and look its shader up again each time (scene/__tests__/singlePass.test.ts has the story).
    vertexShader: VERT, fragmentShader, uniforms, defines, side: DoubleSide, forceSinglePass: true,
    ...(glass
      // Blended over what is behind; the bloom's tag (alpha) is left as it was, as the terrain's see-through pass does.
      ? { transparent: true, depthWrite: false, blending: CustomBlending, blendEquation: AddEquation, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: opts.direct ? OneFactor : ZeroFactor, blendDstAlpha: opts.direct ? OneMinusSrcAlphaFactor : OneFactor }
      // The cockpit is drawn after the world, in the see-through pass's turn; nothing is blended either way.
      : { transparent: !!opts.rig, blending: NoBlending }),
  })
  return { material, uniforms, dispose: () => { material.dispose(); if (sky) releaseSky() } }
}

/** The metal, for a solid mesh built by skiff/kit.ts. */
export const skiffMetal = (opts: MetalOptions = {}): Metal => make(opts, FRAG, false)

/** The canopy's glass, from outside. */
export const skiffGlass = (opts: MetalOptions = {}): Metal => make(opts, GLASS_FRAG, true)
