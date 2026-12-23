/**
 * material.ts: what the Voidsiren is made of: old dark stone and metal rubbed to silver where hands go, pearl with its
 * slow cloud and wet coat, crystal with a bright spine, and the void under the pearls.
 *
 * It mirrors a sky of its own (nebulas, the black sun, bars of lattice light), fixed in the world: as you turn, the
 * light runs over it. That sky is drawn once into a small picture (bakeSky), sharp to blurred in SKY_ROWS rows, and read
 * from there, so a pixel costs a few reads and not hundreds of sums.
 *
 * The held things' canvas has no bloom: the only parts that shine past their own edges are the small lights in the frame
 * and a tine that is ringing, and each of those is a soft quad of its own (glowMaterial).
 *
 * A pixel must never come out as no number: it draws black on some phones. So no power of a negative (sq), no
 * division or square root of nothing, no smoothstep run backwards, and the colour is held in range at the end.
 */

import { AddEquation, ClampToEdgeWrapping, CustomBlending, DataTexture, DoubleSide, LinearFilter, Matrix3, Mesh, NoBlending, OneFactor, OrthographicCamera, PlaneGeometry, RGBAFormat, RepeatWrapping, Scene, ShaderMaterial, UnsignedByteType, Vector3, WebGLRenderTarget, ZeroFactor, type WebGLRenderer } from 'three'
import { BRIDGE_SPREAD, PART, STUFFS, TINE_SPREAD } from './model'
import { TINES } from './notes'

const SKY_W = 384, SKY_H = 384
/** How blurred each row of the sky's picture is. */
const SKY_ROWS = [0.03, 0.12, 0.24, 0.36, 1]
/** The brightest the picture holds: kept as a square root, so the darks have their steps. */
const SKY_MAX = 4

/** How much of its square the unfolded sky fills: the rest is a margin of about a texel. */
const INSIDE = `const float INSIDE = ${(1 - 3 / SKY_W).toFixed(6)};`
const FULL = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }'
const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n))

const SKY_FRAGMENT = /* glsl */ `
precision highp float;
${INSIDE}
varying vec2 vUv;
float sq(float x) { return x * x; }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 3.0) * 0.3 + vnoise(p * 4.3 + 7.0) * 0.15; }
float lobe(vec3 d, vec3 at, float k) { return pow(max(dot(d, normalize(at)) * 0.5 + 0.5, 0.0), k); }
// What is seen in direction d; r is how blurred (0 a mirror, 1 a soft glow).
vec3 sky(vec3 d, float r) {
  vec3 c = mix(vec3(0.003, 0.004, 0.009), vec3(0.008, 0.013, 0.028), d.y * 0.5 + 0.5);
  float n = mix(smoothstep(0.3, 0.78, fbm(d * 2.6)), 0.4, r), n2 = mix(smoothstep(0.25, 0.8, fbm(d * 5.0 + 11.0)), 0.5, min(1.0, r * 2.0));
  float k = mix(1.0, 0.36, r);
  c += 0.5 * vec3(0.5, 0.13, 0.78) * lobe(d, vec3(-0.62, 0.3, -0.72), 22.0 * k) * (0.08 + 1.5 * n * n2);
  c += 0.5 * vec3(0.05, 0.42, 0.5) * lobe(d, vec3(0.82, 0.12, -0.4), 30.0 * k) * (0.08 + 1.3 * n);
  c += 0.5 * vec3(0.75, 0.22, 0.3) * lobe(d, vec3(0.15, 0.55, 0.82), 30.0 * k) * (0.08 + 1.3 * n * n2);
  c += 0.5 * vec3(0.12, 0.2, 0.7) * lobe(d, vec3(-0.5, -0.1, 0.86), 24.0 * k) * (0.06 + 1.0 * n);
  // The black sun: a dark disc in a bright ring.
  float a = acos(clamp(dot(d, normalize(vec3(0.22, 0.26, -0.94))), -1.0, 1.0)), w = mix(0.006, 0.1, r);
  c *= mix(smoothstep(0.075, 0.1, a), 1.0, min(1.0, r * 3.0));
  c += vec3(0.78, 0.5, 1.0) * (exp(-sq((a - 0.112) / w)) * mix(2.2, 0.5, r) + 0.04 * exp(-a * a / 0.03));
  // Bars of lattice light, one high and cool, one low and far, and a broad soft glow high on the near side.
  float bw = mix(0.03, 0.22, r);
  c += 1.3 * vec3(0.5, 0.72, 1.0) * exp(-sq((d.y - 0.5 - 0.3 * d.x) / bw)) * (1.0 - smoothstep(-0.2, 0.75, d.z)) * mix(1.3, 0.4, r);
  c += 1.3 * vec3(0.55, 0.6, 0.9) * exp(-sq((d.y - 0.1 + 0.35 * d.z) / bw)) * smoothstep(-0.2, 0.7, d.x) * mix(0.6, 0.2, r);
  c += 1.3 * vec3(0.42, 0.5, 0.62) * lobe(d, vec3(-0.5, 0.75, -0.45), mix(10.0, 3.0, r)) * mix(0.55, 0.4, r);
  // Soft patches of colour below, from the glowing blocks.
  if (d.y < -0.02) {
    vec2 p = d.xz / max(-d.y, 0.02) * 1.1;
    float fade = exp(-length(p) * 0.16) * (1.0 - smoothstep(-0.2, -0.02, d.y)), which = vnoise(vec3(p * 0.45, 3.0));
    vec3 pal = which > 0.62 ? vec3(1.0, 0.2, 0.9) : which > 0.42 ? vec3(0.1, 0.85, 1.0) : vec3(1.0, 0.58, 0.12);
    float lit = smoothstep(mix(0.58, 0.3, r), mix(0.8, 0.9, r), vnoise(vec3(p * 1.1 + 9.0, 1.0)));
    c += (pal * lit * mix(0.9, 0.3, r) + vec3(0.01, 0.014, 0.02)) * fade;
  }
  return c;
}
void main() {
  float rows = ${f(SKY_ROWS.length)}, row = floor(min(vUv.y * rows, rows - 0.5)), v = fract(min(vUv.y * rows, rows - 0.0001));
  float r = ${SKY_ROWS.slice(0, -1).map((r, i) => `row < ${f(i + 0.5)} ? ${f(r)} : `).join('')}${f(SKY_ROWS[SKY_ROWS.length - 1])};
  // The sphere unfolded to a square, up in its middle and down at its corners; a texel of it folded over each edge, so
  // a read there never runs into the next row.
  vec2 p = (vec2(vUv.x, v) - 0.5) * 2.0 / INSIDE;
  vec3 d = vec3(p.x, 1.0 - abs(p.x) - abs(p.y), p.y);
  if (d.y < 0.0) d.xz = (1.0 - abs(d.zx)) * vec2(d.x < 0.0 ? -1.0 : 1.0, d.z < 0.0 ? -1.0 : 1.0);
  d = normalize(d);
  gl_FragColor = vec4(sqrt(clamp(sky(d, r), 0.0, ${f(SKY_MAX)}) / ${f(SKY_MAX)}), 1.0);
}`

/** The sky drawn once into its picture, with the renderer as it was afterwards. */
export function bakeSky(gl: WebGLRenderer): WebGLRenderTarget {
  const rt = new WebGLRenderTarget(SKY_W, SKY_H * SKY_ROWS.length, { type: UnsignedByteType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, depthBuffer: false, generateMipmaps: false })
  const mat = new ShaderMaterial({ vertexShader: FULL, fragmentShader: SKY_FRAGMENT, depthTest: false, depthWrite: false, blending: NoBlending })
  const quad = new Mesh(new PlaneGeometry(2, 2), mat), scene = new Scene()
  quad.frustumCulled = false
  scene.add(quad)
  const was = gl.getRenderTarget(), clear = gl.autoClear
  gl.autoClear = true
  gl.setRenderTarget(rt)
  gl.render(scene, new OrthographicCamera())
  gl.setRenderTarget(was)
  gl.autoClear = clear
  quad.geometry.dispose()
  mat.dispose()
  return rt
}

/** Even noise, one slice of it beside the next (the green is the red moved by one slice), so one read gives a point between two slices. */
export function noiseTexture(): DataTexture {
  const n = 256, base = new Uint8Array(n * n), data = new Uint8Array(n * n * 4)
  let s = 20261222
  for (let i = 0; i < base.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; base[i] = s >>> 24 }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4
    data[i] = base[y * n + x]; data[i + 1] = base[((y + 17) & 255) * n + ((x + 37) & 255)]; data[i + 3] = 255
  }
  const t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType)
  t.wrapS = t.wrapT = RepeatWrapping
  t.minFilter = t.magFilter = LinearFilter
  t.needsUpdate = true
  return t
}

/** What moves: shared by the instrument and its glows. */
export interface Moving {
  /** The world's turn as seen from the hand: what faces your eye, turned into the world. */
  uTurn: { value: Matrix3 }
  /** 0 in the hand, 1 played: the tines stand further apart. */
  uUp: { value: number }
  /** Each tine's light, 0 to 1, how far it is off its line, and how far along it was touched. */
  uGlow: { value: number[] }
  uShake: { value: number[] }
  uTouch: { value: number[] }
  /** Each pearl's light: low notes, middle, high. */
  uPearl: { value: Vector3 }
}
export const newMoving = (): Moving => ({
  uTurn: { value: new Matrix3() }, uUp: { value: 0 }, uPearl: { value: new Vector3() },
  uGlow: { value: new Array<number>(TINES).fill(0) }, uShake: { value: new Array<number>(TINES).fill(0) }, uTouch: { value: new Array<number>(TINES).fill(0.8) },
})

/** Where a corner of a tine is: drawn in when only held, off its line while it rings, its root still. */
const PLACE = /* glsl */ `
uniform float uUp; uniform float uShake[${TINES}];
float drawIn() { return mix(${f(1 / TINE_SPREAD)}, 1.0, uUp); }
`

const VERTEX = /* glsl */ `
attribute vec3 aCol; attribute vec4 aFx; attribute vec2 aId; attribute vec4 aB;
uniform mat3 uTurn; uniform float uGlow[${TINES}]; uniform vec3 uPearl;
varying vec3 vN; varying vec3 vE; varying vec3 vO; varying vec3 vC; varying vec4 vF; varying vec3 vI; varying vec3 vV; varying vec3 vNo; varying vec4 vB;
${PLACE}
void main() {
  vec3 p = position;
  vF = aFx; vI = vec3(aId, 0.0);
  if (aId.x >= 0.0 && aId.x < ${f(TINES)}) {
    int i = int(aId.x + 0.5);
    p.x *= drawIn(); vF.w *= drawIn();
    p.x += uShake[i] * aId.y;
    vI.z = uGlow[i];
  } else if (aId.x < ${f(PART.bridge + 0.5)}) {
    p.x -= aId.y * ${f(0.455 * (BRIDGE_SPREAD - 1))} * (1.0 - uUp);
  } else if (aId.x > ${f(PART.pearl - 0.5)}) {
    vF.x += 0.4 * (aId.x < ${f(PART.pearl + 0.5)} ? uPearl.x : aId.x < ${f(PART.pearl + 1.5)} ? uPearl.y : uPearl.z);
  }
  vec4 w = modelMatrix * vec4(p, 1.0);
  vO = p; vNo = normal; vC = aCol; vB = aB;
  vN = uTurn * (mat3(modelMatrix) * normal);
  vec3 eye = cameraPosition - w.xyz;
  vE = uTurn * eye;
  vV = transpose(mat3(modelMatrix)) * eye;
  gl_Position = projectionMatrix * viewMatrix * w;
}`

const FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uSky; uniform sampler2D uNoise; uniform float uUp; uniform float uPicture; uniform float uTouch[${TINES}];
varying vec3 vN; varying vec3 vE; varying vec3 vO; varying vec3 vC; varying vec4 vF; varying vec3 vI; varying vec3 vV; varying vec3 vNo; varying vec4 vB;
const vec3 L = vec3(-0.4057, 0.8621, 0.3550);
float sq(float x) { return x * x; }
// A direction, whatever came in: never the length of nothing.
vec3 dir(vec3 v) { return v / max(length(v), 1e-5); }
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 g = texture2D(uNoise, (i.xy + vec2(37.0, 17.0) * i.z + f.xy + 0.5) / 256.0).rg;
  return mix(g.x, g.y, f.z);
}
float fbm(vec3 p) { return vnoise(p) * 0.55 + vnoise(p * 2.1 + 3.0) * 0.3 + vnoise(p * 4.3 + 7.0) * 0.15; }
${INSIDE}
const float ROWS = ${f(SKY_ROWS.length)};
vec3 skyRow(vec2 uv, float row) { vec3 c = texture2D(uSky, vec2(uv.x, (uv.y + row) / ROWS)).rgb; return c * c * ${f(SKY_MAX)}; }
vec2 skyAt(vec3 d) {
  vec3 u = d / max(abs(d.x) + abs(d.y) + abs(d.z), 1e-5);
  if (u.y < 0.0) u.xz = (1.0 - abs(u.zx)) * vec2(u.x < 0.0 ? -1.0 : 1.0, u.z < 0.0 ? -1.0 : 1.0);
  return u.xz * INSIDE * 0.5 + 0.5;
}
vec3 skyRough(vec3 d, float r) {
  float at = r < 0.12 ? (r - 0.03) / 0.09 : r < 0.24 ? 1.0 + (r - 0.12) / 0.12 : r < 0.36 ? 2.0 + (r - 0.24) / 0.12 : 3.0 + (r - 0.36) / 0.64;
  at = clamp(at, 0.0, ROWS - 1.0);
  float low = min(floor(at), ROWS - 2.0); vec2 uv = skyAt(d);
  return mix(skyRow(uv, low), skyRow(uv, low + 1.0), at - low);
}
vec3 skySharp(vec3 d) { return skyRow(skyAt(d), 0.0); }
vec3 skySoft(vec3 d) { return skyRow(skyAt(d), 3.0); }
vec3 skyAll(vec3 d) { return skyRow(skyAt(d), 4.0); }
const vec3 GREY = vec3(0.3, 0.5, 0.2);
vec3 metal(vec3 c, float rough, vec3 n, vec3 v, vec3 amb) {
  float ndv = clamp(dot(n, v), 0.0, 1.0); vec3 h = dir(L + v), mir = skyRough(reflect(-v, n), rough);
  vec3 f0 = c * 0.75, fres = f0 + (vec3(1.0) - f0) * pow(1.0 - ndv, 5.0) * (1.0 - rough * 0.7);
  return mix(vec3(dot(mir, GREY)), mir, 0.5) * fres + amb * c * 0.2 + vec3(1.0) * pow(max(dot(n, h), 0.0), mix(160.0, 12.0, rough)) * 0.5 * (1.0 - rough) * length(c);
}
// Pearl: a cream body with slow cloud in it that shifts against the surface as the eye moves; a film whose colour runs
// with the angle and that cloud; a clear wet coat over both.
vec3 nacre(vec3 base, vec3 n, vec3 v, vec3 vv, float phase, float emit) {
  vec3 p = vO * vec3(2.6, 2.6, 0.9);
  float f1 = fbm(p + phase * 9.0), f2 = fbm(p * 1.7 - vv * 0.45 + 5.0);
  vec3 np = dir(n + 0.05 * (vec3(f1, vnoise(p + 17.0), f2) - 0.5));
  float ndv = clamp(dot(np, v), 0.0, 1.0), ndv0 = clamp(dot(n, v), 0.0, 1.0);
  vec3 h = dir(L + v);
  vec3 film = 0.5 + 0.5 * cos(6.2832 * (vec3(0.0, 0.33, 0.67) + 0.8 * ndv + 0.75 * f2 + 0.35 * f1 + phase + 0.25 * dot(vv, vec3(0.5, 0.2, 0.8))));
  film = mix(vec3(dot(film, vec3(0.333))), film, 0.7);
  vec3 amb = skyAll(np); amb = mix(vec3(dot(amb, GREY)), amb, 0.25);
  vec3 body = base * (vec3(0.115, 0.11, 0.105) + amb * 1.5 + vec3(1.0, 0.96, 0.9) * clamp((dot(np, L) + 0.45) / 1.45, 0.0, 1.0) * 0.52);
  body *= mix(0.66, 1.0, smoothstep(0.2, 0.8, f2));
  vec3 col = body * mix(vec3(1.0), film * 1.2 + 0.35, 0.12);
  col += (0.55 + 0.45 * film) * pow(max(dot(np, h), 0.0), 9.0) * 0.16;
  col += film * (pow(1.0 - ndv, 2.2) * 0.13 + smoothstep(0.5, 0.9, f1) * 0.08);
  vec3 coat = skySharp(reflect(-v, n)) + skySoft(reflect(-v, np)) * 0.6;
  col += mix(vec3(dot(coat, GREY)) * vec3(1.0, 0.97, 0.92), coat, 0.4) * (0.15 + 0.85 * sq(sq(1.0 - ndv0))) * 1.7;
  col += vec3(1.0) * pow(max(dot(n, h), 0.0), 260.0);
  vec3 g = vO * 30.0;
  col += vec3(0.1, 0.85, 1.0) * step(0.99, hash3(floor(g))) * (1.0 - smoothstep(0.04, 0.3, length(fract(g) - 0.5))) * 1.2;
  return col + base * emit;
}
void main() {
  // Held in range again here: past a face's edge a corner's numbers can come in a little out of theirs.
  vec3 v = dir(vE), n = dir(vN), vv = dir(vV), no = dir(vNo);
  if (dot(n, v) < 0.0) n = -n;
#ifdef STUFF
  const float kind = float(STUFF);
#else
  float kind = floor(vF.z + 0.5);
#endif
  float rough = clamp(vF.y, 0.0, 1.0), emit = clamp(vF.x, 0.0, 4.0), ndv = clamp(dot(n, v), 0.0, 1.0);
  vec3 col;
  if (kind == 1.0) col = nacre(vC, n, v, vv, vF.w, emit);
  else if (kind == 2.0) {
    // A cut crystal: a bright spine down the ridge, darker flanks, a gleam near the point. Where a tine is only a pixel
    // or two wide all of that comes to one even light, so nothing shimmers.
    vec3 h = dir(L + v);
    float t = clamp(vI.y, 0.0, 1.0), isTine = step(0.0, vI.x), away = pow(1.0 - ndv, 2.0);
    float far = smoothstep(0.004, 0.016, fwidth(vO.x) + fwidth(vO.z) * 0.2);
    float dx = abs(vO.x - vF.w), spine = exp(-sq(dx / 0.0045)), flank = smoothstep(0.003, 0.016, dx);
    float gleam = exp(-sq((t - 0.93) / 0.02)) * (1.0 - flank * 0.6);
    float cut = mix(1.0, (0.62 - (0.2 - 0.09 * uUp) * flank) + 1.1 * spine + 0.39 * gleam + 0.25 * away + uUp * 0.26 * (dot(no, normalize(vec3(-0.55, 0.75, 0.3))) - 0.6), isTine);
    float glow = emit * mix(isTine > 0.5 ? cut : 0.95 + 1.3 * away, isTine > 0.5 ? 0.95 : 1.35, far);
    col = vC * glow * 1.25 + vec3(1.0) * (spine * 0.35 + gleam * 0.24) * isTine * (1.0 - far)
      + skyRough(reflect(-v, n), rough) * (0.02 + 0.3 * pow(1.0 - ndv, 5.0)) + vec3(1.0) * pow(max(dot(n, h), 0.0), 150.0) * 0.6 * (1.0 - far);
    // Ringing: lit along its whole length, brightest where the finger was.
    if (vI.z > 0.0) {
      float at = uTouch[int(clamp(vI.x, 0.0, ${f(TINES - 1)}) + 0.5)];
      col += (vec3(0.62, 0.9, 1.0) * 0.85 + vC * 0.5) * min(1.0, vI.z * 1.25) * (0.55 + 0.6 * exp(-sq((t - at) / 0.2)));
    }
  } else if (kind == 3.0) {
    // The void: stars at three depths that move against each other, a faint cloud, far down a small black sun, glass over it.
    vec2 slope = vv.xz / max(vv.y, 0.22);
    col = vec3(0.002, 0.002, 0.007);
    for (int i = 0; i < 3; i++) {
      float fi = float(i); vec2 g = (vO.xz - slope * (0.05 + 0.13 * fi * fi)) * (95.0 - 22.0 * fi) + fi * 13.7, cell = floor(g);
      col += mix(vec3(0.1, 0.85, 1.0), vec3(0.85, 0.7, 1.0), hash2(cell + 5.0)) * step(0.93, hash2(cell)) * (1.0 - smoothstep(0.0, 0.42, length(fract(g) - 0.5))) * (1.3 - 0.3 * fi);
    }
    vec2 ps = vO.xz - slope * 0.13; float a = length(ps - vC.xy);
    col += vec3(0.32, 0.08, 0.5) * smoothstep(0.45, 0.85, fbm(vec3(ps * 7.0, 2.0))) * 0.16;
    col *= smoothstep(0.04, 0.056, a) * 0.999 + 0.001;
    col += vec3(0.78, 0.5, 1.0) * (exp(-sq((a - 0.062) / 0.007)) * 1.5 + 0.12 * exp(-a * a / 0.012));
    col += skySharp(reflect(-v, n)) * (0.03 + 0.97 * pow(1.0 - ndv, 5.0)) * 0.9;
  } else {
    // Old dark stone and metal, satin. Each part says how rubbed it is: there its upward edges turn to old silver, broken up.
    vec3 amb = skyAll(n);
    float wear = clamp(vF.w, 0.0, 1.0), mb = max(min(min(vB.x, vB.y), min(vB.z, vB.w)), 0.0), px = mb / max(fwidth(mb), 1e-5);
    float edge = pow(1.0 - smoothstep(0.0, 1.0, min(px / (1.0 + 1.6 * wear), mb / (0.003 + 0.034 * wear * wear))), 1.5) * step(mb, 8.0);
    float low = mix(0.3, 1.0, smoothstep(-0.05, 0.22, vO.y)) * mix(0.55, 1.0, smoothstep(-0.2, 0.5, n.y));
    col = (metal(vC, rough, n, v, amb) + vC * (0.22 * max(dot(n, L), 0.0) + amb * 0.35)) * low;
    if (wear > 0.0 && edge > 0.0) {
      vec3 silver = vec3(0.56, 0.58, 0.63), nb = dir(n + vec3(0.0, 0.5, 0.0) * edge), ab = skyAll(nb);
      float rub = clamp(min(1.0, wear * 1.6) * (0.35 + 1.1 * fbm(vO * 5.0)) * edge * smoothstep(-0.1, 0.5, no.y), 0.0, 1.0);
      col = mix(col, silver * (0.1 + 0.62 * max(dot(nb, L), 0.0) + ab * 1.4) + metal(silver, 0.26, nb, v, ab) * 0.7, rub * 0.9);
    }
    // Played, a thin cool light from behind on the dark frame parts it from the dark behind; its foot, square to you now, keeps to the shade.
    float ft = mix(1.0, 0.16, smoothstep(-1.5, -0.6, vO.z));
    // Its upper faces are seen almost along themselves here: they keep their dark.
    col += uUp * vec3(0.3, 0.55, 0.78) * ft * (0.3 * pow(1.0 - ndv, 3.0) * (1.0 - smoothstep(0.2, 0.7, no.y)) + 0.36 * edge);
  }
  col = clamp(col, 0.0, 64.0);
  if (uPicture > 0.5) { gl_FragColor = vec4(pow(min(col * 1.15, vec3(1.0)), vec3(1.0 / 2.2)), 1.0); return; }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`

/**
 * The instrument's material. `picture` is for its hotbar picture (scripts/voidsiren-icon.mjs). With `stuff` it draws only
 * faces of that one (model.ts STUFFS) and carries only that one's sums.
 */
export function voidsirenMaterial(moving: Moving, sky: WebGLRenderTarget, noise: DataTexture, picture = false, stuff?: number): ShaderMaterial {
  return new ShaderMaterial({
    defines: stuff === undefined ? {} : { STUFF: stuff },
    vertexShader: VERTEX, fragmentShader: FRAGMENT, side: DoubleSide, toneMapped: false, blending: NoBlending,
    uniforms: { ...moving, uSky: { value: sky.texture }, uNoise: { value: noise }, uPicture: { value: picture ? 1 : 0 } },
  })
}

/** One for each stuff, for the groups of model.ts voidsirenGeometry: a pixel of pearl never carries the metal's sums. */
export const voidsirenMaterials = (moving: Moving, sky: WebGLRenderTarget, noise: DataTexture): ShaderMaterial[] => STUFFS.map((stuff) => voidsirenMaterial(moving, sky, noise, false, stuff))

/**
 * The glows: a flat quad round each ringing tine and one round each small light in the frame, light added over the
 * scene (no cover of their own). `aAt` is a quad's middle, `aSpan` its corner from it, `aGlow` its tine or -1 and what
 * share of the way along it the corner is.
 */
export function glowMaterial(moving: Moving): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: /* glsl */ `
attribute vec3 aAt; attribute vec2 aSpan; attribute vec2 aGlow;
uniform float uGlow[${TINES}]; uniform float uTouch[${TINES}];
varying vec2 vAt; varying float vLit; varying float vTine; varying float vT; varying float vTouch;
${PLACE}
void main() {
  vAt = aSpan; vT = aGlow.y; vTine = step(0.0, aGlow.x); vLit = 0.5; vTouch = 0.8;
  if (aGlow.x >= 0.0) {
    int i = int(aGlow.x + 0.5);
    vLit = uGlow[i]; vTouch = uTouch[i];
    if (vLit <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    vec3 p = position; p.x = aAt.x * drawIn() + (p.x - aAt.x) + uShake[i] * aGlow.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  } else {
    // Turned to the eye, and a little toward it, so the frame it sits in does not cut it.
    vec4 c = modelViewMatrix * vec4(aAt, 1.0);
    c.xy += (position.xy - aAt.xy) * length(modelMatrix[0].xyz); c.z += 0.06;
    gl_Position = projectionMatrix * c;
  }
}`,
    fragmentShader: /* glsl */ `
precision highp float;
varying vec2 vAt; varying float vLit; varying float vTine; varying float vT; varying float vTouch;
void main() {
  float ends = smoothstep(-0.03, 0.04, vT) * (1.0 - smoothstep(0.98, 1.04, vT)), off = (vT - vTouch) / 0.22;
  float near = mix(max(0.0, 1.0 - dot(vAt, vAt)), max(0.0, 1.0 - vAt.x * vAt.x) * ends * (0.45 + 0.7 * exp(-off * off)), vTine);
  gl_FragColor = vec4(clamp(vec3(0.16, 0.78, 1.0) * near * near * near * clamp(vLit, 0.0, 1.0) * mix(1.0, 1.3, vTine), 0.0, 1.0), 0.0);
}`,
    uniforms: { ...moving }, side: DoubleSide, toneMapped: false, transparent: true, depthWrite: false,
    blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor,
  })
}
