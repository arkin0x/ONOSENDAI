/**
 * wellCore.ts - a gravity well's solid core as it is drawn: its mesh and its shader (scene/GravityWells.tsx places it).
 * Pure: three and the silver only, no store and no React, so a probe page can draw the very same ball
 * (scripts/well-surface).
 *
 * | Part | What |
 * |---|---|
 * | the mesh | a cube pressed onto the unit sphere, its faces cut evenly by angle and each quad along its shorter diagonal, finer for a larger core, carrying the marks' lattice at every corner (coreGeometry, latticeAt): the drawn ball is never a hundredth of a gibson inside the one you stand on, and its outline is round, at a radius of 1 or of 128. Far off it is a coarser one, once nothing shows the difference (coreQuadsSeen) |
 * | the silver | the polished mirror (scene/silverEnv.ts) and the one live reflection (scene/wellMirror.ts), as before |
 * | the surface | marks that belong to the metal (WELL_SURFACE below), measured in gibsons on the ball itself, so they pass under a walker at exactly the walker's speed whatever the ball's size (owner, 2026-12-22: "the speckles move much slower than you do walking, so it makes you feel like youre not moving ... we need some texture when near the surface that shows how fast youre moving") |
 */
import { BufferAttribute, BufferGeometry } from 'three'
import { SILVER_FUNCTIONS } from './silverEnv'
import { ROSE_FADE } from './wellSurface'

/** The mesh's steps, largest core radius (gibsons) first come: quads along each of the cube's six faces. */
export const CORE_MESH_STEPS: readonly { upTo: number; quads: number }[] = [
  { upTo: 2, quads: 12 }, { upTo: 8, quads: 24 }, { upTo: 32, quads: 48 }, { upTo: Infinity, quads: 96 },
]

/** How many quads along a face a core of radius `rc` gibsons is drawn with. */
export function coreQuads(rc: number): number {
  for (const s of CORE_MESH_STEPS) if (rc <= s.upTo) return s.quads
  return CORE_MESH_STEPS[CORE_MESH_STEPS.length - 1].quads
}

/**
 * When a core far off is drawn with half its quads a side, and half again: once the last mark is gone (scene/wellSurface.ts
 * ROSE_FADE), so none is there to shift, and the coarser mesh's deepest facet is under `deepPx` of a drawn pixel inside
 * the ball, so neither the outline nor what the silver shows moves. It goes back to the finer one a little nearer in
 * than it left it (`keep`), never to and fro on the spot. Its corners are every other corner of the finer mesh.
 */
export const CORE_FAR = { off: ROSE_FADE[1], deepPx: 0.1, keep: 1.2, least: 12 } as const

const insets = new Map<number, number>()
function insetOf(quads: number): number {
  let v = insets.get(quads)
  if (v === undefined) insets.set(quads, v = coreMeshInset(quads))
  return v
}

/**
 * How many quads along a face a core of `rc` gibsons is drawn with from `off` gibsons over its surface, when its radius
 * is `px` drawn pixels on screen and it was drawn with `had`.
 */
export function coreQuadsSeen(rc: number, off: number, px: number, had: number): number {
  let n = coreQuads(rc)
  if (!(off >= CORE_FAR.off)) return n
  for (let half = n / 2; half >= CORE_FAR.least && insetOf(half) * px <= CORE_FAR.deepPx * (had <= half ? CORE_FAR.keep : 1); half /= 2) n = half
  return n
}

/** The way out of the ball at a face's corner `i`, `j` of `n` quads a side, in the face's own axes (out, across, up): even by angle, so a quad at a face's corner is nearly as large as one at its middle. */
function faceWay(n: number, i: number, j: number): [number, number, number] {
  const u = Math.tan(((i / n) * 2 - 1) * (Math.PI / 4))
  const v = Math.tan(((j / n) * 2 - 1) * (Math.PI / 4))
  const l = Math.hypot(1, u, v)
  return [1 / l, u / l, v / l]
}

/** Whether quad `i`, `j` is cut from its low corner to its high one: the shorter of its two diagonals (toward a face's corner a quad leans, and one diagonal is the longer). */
const cutLowHigh = (n: number, i: number, j: number): boolean => (i * 2 + 1 - n) * (j * 2 + 1 - n) >= 0

/**
 * How far inside the true sphere the mesh's deepest point is, as a share of the radius: the middle of the longest
 * diagonal any quad is cut along.
 */
export function coreMeshInset(quads: number): number {
  let deepest = 1
  for (let j = 0; j < quads; j++) {
    for (let i = 0; i < quads; i++) {
      const low = cutLowHigh(quads, i, j)
      const a = faceWay(quads, low ? i : i + 1, j)
      const b = faceWay(quads, low ? i + 1 : i, j + 1)
      deepest = Math.min(deepest, Math.hypot(a[0] + b[0], a[1] + b[1], a[2] + b[2]) / 2)
    }
  }
  return 1 - deepest
}

/**
 * What the marks' lattice is at a point of the unit ball on the cube face whose outward axis is `axis` (0, 1, 2) with
 * `sign`: its two coordinates on that face, -1 to 1, even by angle; a number of the face's own (`seed`); and the
 * measure there, what turns a step of the lattice into a length on the unit ball along two axes square to each other
 * (the first axis is (1 + u^2) sqrt(1 + v^2) m^2 long for a quarter turn's share of a step, the second leans on it).
 * The mesh carries these at every corner (coreGeometry), and the drawing spreads them over each small triangle, so no
 * pixel works them out: scene/wellSurface.ts reads them as vLattice and vMeasure.
 */
export function latticeAt(x: number, y: number, z: number, axis: number, sign: number): { s: number; t: number; seed: number; measure: [number, number, number] } {
  const p = [x, y, z]
  const out = Math.max(Math.abs(p[axis]), 1e-6)
  const u = p[(axis + 1) % 3] / out
  const v = p[(axis + 2) % 3] / out
  const m = 1 / Math.hypot(1, u, v)
  return {
    s: Math.atan(u) * (4 / Math.PI), t: Math.atan(v) * (4 / Math.PI), seed: sign * (axis + 1),
    measure: [m * (1 + u * u), -m * u * v, (Math.PI / 2) * m * Math.sqrt(1 + v * v)],
  }
}

const made = new Map<number, BufferGeometry>()

/**
 * The unit ball for a core of radius `rc` gibsons: positions (a sphere's normal is its position) and, at each corner,
 * the marks' lattice there (latticeAt: `lattice` its two coordinates and the face's number, `measure` its measure),
 * indexed, made once per step and shared by every well of that step.
 */
export function coreGeometry(rc: number): BufferGeometry {
  return coreMesh(coreQuads(rc))
}

/** The same with `n` quads along a face (coreQuadsSeen). */
export function coreMesh(n: number): BufferGeometry {
  const had = made.get(n)
  if (had) return had
  const side = n + 1
  const pos = new Float32Array(6 * side * side * 3)
  const lattice = new Float32Array(6 * side * side * 3)
  const measure = new Float32Array(6 * side * side * 3)
  const index = new Uint16Array(6 * n * n * 6)
  let p = 0
  let q = 0
  // Each face: its outward axis, then two more, right handed, so every triangle faces out.
  const faces: readonly [number, number, number][] = [[0, 1, 2], [1, 2, 0], [2, 0, 1]]
  for (let f = 0; f < 6; f++) {
    const [an, au, av] = faces[f % 3]
    const sign = f < 3 ? 1 : -1
    const base = f * side * side
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const w = faceWay(n, i, j)
        pos[p + an] = sign * w[0]
        pos[p + au] = w[1]
        pos[p + av] = sign * w[2]
        const l = latticeAt(pos[p], pos[p + 1], pos[p + 2], an, sign)
        lattice[p] = l.s; lattice[p + 1] = l.t; lattice[p + 2] = l.seed
        measure.set(l.measure, p)
        p += 3
      }
    }
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = base + j * side + i
        if (cutLowHigh(n, i, j)) {
          index[q++] = a; index[q++] = a + 1; index[q++] = a + side + 1
          index[q++] = a; index[q++] = a + side + 1; index[q++] = a + side
        } else {
          index[q++] = a; index[q++] = a + 1; index[q++] = a + side
          index[q++] = a + 1; index[q++] = a + side + 1; index[q++] = a + side
        }
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('lattice', new BufferAttribute(lattice, 3))
  g.setAttribute('measure', new BufferAttribute(measure, 3))
  g.setIndex(new BufferAttribute(index, 1))
  g.computeBoundingSphere()
  made.set(n, g)
  return g
}

export const CORE_VERTEX = `
attribute vec3 lattice;
attribute vec3 measure;
varying highp vec3 vWorld;
varying vec3 vN;
varying highp vec3 vLattice;
varying highp vec3 vMeasure;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vLattice = lattice;
  vMeasure = measure;
  vN = normalize(mat3(modelMatrix) * position);
  gl_Position = projectionMatrix * viewMatrix * w;
}`

/** A core smaller than SMALL_FROM gibsons shows no marks, one of SMALL_FULL or more shows them all: a ball of one or two gibsons is too small to carry them and stays plain silver. */
export const SURFACE_SMALL_FROM = 2
export const SURFACE_SMALL_FULL = 4

/** How much of the surface's marks a core of radius `rc` gibsons shows, 0 to 1. */
export function surfaceAmount(rc: number): number {
  const t = Math.min(1, Math.max(0, (rc - SURFACE_SMALL_FROM) / (SURFACE_SMALL_FULL - SURFACE_SMALL_FROM)))
  return t * t * (3 - 2 * t)
}

/**
 * The core's fragment shader round a surface: GLSL that defines
 *
 *   void wellSurface(vec3 p, vec3 n, float rc, float dist, float px, vec3 V, out float shade, out vec3 light)
 *
 * `p` the pixel's place on the ball in gibsons from its centre, `n` the way out there, `rc` the ball's radius in
 * gibsons, `dist` gibsons from the eye, `px` the pixel's footprint on the ball in gibsons (its longer side), `V` the
 * way to the eye. It may also read the lattice the mesh carries (vLattice, vMeasure: latticeAt) and `uLattice`, the
 * core's own numbers (scene/wellSurface.ts latticeOf). It answers how much darker the metal is there (0 to 1) and what light the mark adds. It is called
 * only for a core that shows marks (uDetail above 0), inside that branch: it takes no derivative of its own, `px` is
 * worked out before it.
 *
 * The silver (silverAt), and for the well the mirror picked (uReflOn above 0) its live view, all the way round
 * (scene/wellMirror.ts): the reflected ray, from the point of the ball it leaves, out to a sphere as far off as you are
 * (uReflD), and what stands that way from the well's centre, so you show at your true size and place and the ground
 * meets the ball where it does. A thin sheen of the silver stays over it: dark space in it is grey metal, never a hole.
 * The view is sampled on every pixel and weighed by uReflOn (no branch round a texture read). The marks lie over both.
 */
export function coreFragment(surface: string): string {
  return `
uniform float uFade;
uniform float uReflOn;
uniform samplerCube uRefl;
uniform float uReflD;
uniform vec3 uCentre;
uniform float uGib;
uniform float uDetail;
uniform vec4 uLattice;
varying highp vec3 vWorld;
varying vec3 vN;
varying highp vec3 vLattice;
varying highp vec3 vMeasure;
${SILVER_FUNCTIONS}
${surface}
void main() {
  highp vec3 P = vWorld - uCentre;
  highp float pl = max(length(P), 1e-6);
  vec3 out3 = P / pl;
  vec3 N = dot(vN, vN) > 1e-8 ? normalize(vN) : out3;
  highp vec3 toEye = cameraPosition - vWorld;
  highp float el = max(length(toEye), 1e-6);
  vec3 I = -toEye / el;
  vec3 R = reflect(I, N);
  float w = max(length(fwidth(normalize(goldSkyFrame * R))), 1e-5);
  vec3 c = silverAt(I, N, w);
  float along = dot(P, R);
  float out2 = max(uReflD * uReflD - dot(P, P), 0.0);
  vec3 way = P + R * (sqrt(along * along + out2) - along);
  vec3 view = textureLod(uRefl, way, 0.0).rgb;
  float lum = dot(view, vec3(0.299, 0.587, 0.114));
  vec3 mirror = mix(vec3(lum), view, 0.8) * vec3(0.93, 0.95, 0.99);
  c = mix(c, min(c * 0.3 + mirror, vec3(0.95)), uReflOn);
  // The marks, on the true sphere (the mesh's flat facets are a hair inside it), in gibsons.
  highp float rc = pl * uGib;
  highp vec3 p = out3 * rc;
  highp vec3 px1 = dFdx(p);
  highp vec3 px2 = dFdy(p);
  float px = clamp(sqrt(max(dot(px1, px1), dot(px2, px2))), 1e-5, 1e4);
  float shade = 0.0;
  vec3 light = vec3(0.0);
  float amount = clamp(uDetail, 0.0, 1.0);
  if (amount > 0.0) wellSurface(p, out3, rc, el * uGib, px, -I, shade, light);
  c = c * (1.0 - clamp(shade, 0.0, 1.0) * amount) + clamp(light, 0.0, 1.0) * amount;
  c = clamp(c, 0.0, 1.0);
  gl_FragColor = vec4(c, uFade);
  #include <colorspace_fragment>
}`
}
