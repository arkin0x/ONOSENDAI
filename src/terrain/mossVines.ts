/**
 * mossVines.ts - Mossweave's vines (2026-12-25): little looping vines growing from Mossweave's faces that are open to
 * the air (the owner: "little loopy vines coming up from the mossweave", "all different heights and radii but roughly the
 * same thickness").
 *
 * Cheap by construction. A chunk's vines are ONE instanced draw: one thin ribbon of SEG segments, built once, and a few
 * numbers a vine. The curve, the ribbon's turn to the eye, the sway and the fade with distance are all the vertex
 * shader's; nothing is worked out on the CPU each frame but one clock and the screen's height, shared by every chunk.
 * A chunk past VINE_FAR from the eye draws no instance at all (its count is 0, set when the eye changes cell).
 *
 * Where a vine grows, how tall, how wide its loops and how many are worked out from where its block is in cyberspace
 * (lib/materials/craft/build.ts vineFace), so every device sees the same vines; and worked out with the chunk's build,
 * in the blocks worker (or on the page where there is no worker, as the build itself is), so a chunk landing costs the
 * page only its buffers. Heights and radii are spread by a
 * sequence that never lands two neighbours near each other; the thickness is one number for all.
 *
 * With reduced motion the sway is off and the vines hold their rest shape.
 */

import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, NormalBlending, ShaderMaterial, Sphere, Vector3, Vector4, type IUniform } from 'three'
import { reducedMotionNow } from '../lib/reducedMotion'
import { BRIGHT_MAX, LIGHT_SIDE } from '../lib/terrain/light'
import { VINE_FLOATS, VINE_PITCH, VINE_THICK } from '../lib/materials/craft/vines'
import { TV_CUT_DISCARD_GLSL, TV_CUT_UNIFORMS_GLSL, TV_VINE_LINE_GLSL, TV_VINE_NEAR_GLSL } from './tvCutGlsl'

/** Segments along a vine's ribbon: enough that its tightest loop is a curve, never corners. */
const SEG = 44
const THICK = VINE_THICK, PITCH = VINE_PITCH, FLOATS = VINE_FLOATS
/** Past the first a vine fades, at the second it is gone and its chunk draws none: in blocks from the eye. */
export const VINE_FADE: readonly [number, number] = [9, 13]
/** How many of a face's vines past its first three are still drawn far off, and the blocks from the eye between which they thin: all of them up close. */
const VINE_THIN: readonly [near: number, far: number, kept: number] = [3, 7, 0.08]
/** How bright a vine is: there are many to a face, each dim, so their glow does not pile up into a haze. */
const BRIGHT = 0.42

/** One clock, the screen's height in its own pixels, the sway (0 with reduced motion), and how bright (a thicket is dimmer a vine, so its glow does not pile up into a haze): shared by every chunk's vines. */
const uVine = { value: new Vector4(0, 900, 1, 1) }
/** Each frame, once for the whole field. */
export function vineFrame(screenPx: number): void {
  const still = reducedMotionNow()
  uVine.value.set(still ? 0 : (performance.now() / 1000) % 3600, screenPx, still ? 0 : 1, BRIGHT)
}

const VERT = /* glsl */ `
precision highp sampler3D;
uniform sampler3D light; uniform float shading; uniform float eyeLight; uniform float eyeReach;
varying vec3 vLight;
attribute vec2 aS;
attribute vec4 iBase; attribute vec3 iN; attribute vec3 iD; attribute vec4 iShape; attribute vec4 iRand;
uniform vec4 uVine; uniform vec2 uFade; uniform vec3 uThin;
varying float vS; varying float vAcross; varying float vAlpha; varying float vDist; varying float vTint;
#ifdef TV_CUTAWAY
varying vec3 vCutWorld;
#endif
vec3 curve(float s) {
  float Hs = iShape.x, R = iShape.y, L = iShape.z, s0 = iShape.w;
  float u = min(s / s0, 1.0), v = max((s - s0) / (1.0 - s0), 0.0);
  float t = uVine.x, ph = iRand.x * 6.2832;
  // The coil: loops that tighten to the tip, each a little over the last and a little to one side. It breathes, barely.
  float phi = 6.2832 * L * v * (1.0 + uVine.z * 0.035 * sin(t * 0.6 + ph));
  float A = R * (1.0 - 0.52 * v);
  float y = Hs * u + ${PITCH.toFixed(2)} * R * L * v + A * sin(phi);
  float x = R - A * cos(phi);
  float z = iRand.y * 0.5 * R * L * v * v;
  float Ht = Hs + R * (${PITCH.toFixed(2)} * L + 1.0);
  float q = clamp(y / Ht, 0.0, 1.2);
  // The whole vine leans and wanders a little as it goes up.
  x += iRand.z * Ht * q * q;
  // The stem winds as it climbs, a loose turn or two, and is straight again where the coil begins.
  float wind = 0.42 * R * min(1.0, Hs / (4.0 * R)) * sin(3.1416 * u) * sin(3.1416 * u), psi = 6.2832 * max(1.0, floor(Hs / (5.0 * R) + iRand.w)) * u + ph;
  x += wind * (cos(psi) - cos(ph)); z += iRand.y * wind * (sin(psi) - sin(ph));
  // The sway: slow, more the higher, each vine in its own time and neighbours nearly together.
  float w = t * 0.8 + ph * 0.6 + dot(iBase.xyz, vec3(0.31, 0.17, 0.23));
  float bend = uVine.z * Ht * q * q;
  x += bend * (0.075 * sin(w) + 0.03 * sin(w * 2.3 + 1.0));
  z += bend * (0.06 * cos(w * 0.8 + 0.6));
  return iBase.xyz + iN * y + iD * x + cross(iN, iD) * z;
}
void main() {
  float s = aS.x;
  // First, and cheaply: a vine too far, or one of the many let go at this distance, is no shape at all.
  vec4 foot = modelViewMatrix * vec4(iBase.xyz, 1.0);
  float scale = length(modelViewMatrix[0].xyz), away = length(foot.xyz) / scale;
  float fade = 1.0 - smoothstep(uFade.x, uFade.y, away);
  float kept = mix(1.0, uThin.z, smoothstep(uThin.x, uThin.y, away));
  // A vine about to be let go thins out first, so none pops.
  fade *= iBase.w <= 0.0 ? 1.0 : clamp((kept - iBase.w) * 12.0, 0.0, 1.0);
  if (fade <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // The block light where it grows (terrain/craftMaterial.ts lit), once a vine: in the dark it is dark.
  vLight = vec3(1.0);
  if (shading > 0.5) {
    vec3 lp = (iBase.xyz + iN * 0.45 + 1.0) / ${LIGHT_SIDE.toFixed(1)};
    vec4 l = texture(light, vec3(lp.x, lp.z, lp.y));
    vec3 lv = l.rgb / max(l.a, 1.0 / 255.0);
    float nearEye = clamp(1.0 - away / eyeReach, 0.0, 1.0);
    vLight = mix(vec3(0.22), vec3(1.0), min(max(lv * lv * ${BRIGHT_MAX.toFixed(2)}, vec3(eyeLight * nearEye * nearEye)), vec3(1.2)));
  }
  vec3 c0 = curve(s);
  vec4 p0 = modelViewMatrix * vec4(c0, 1.0);
#ifdef TV_CUTAWAY
  vCutWorld = (modelMatrix * vec4(c0, 1.0)).xyz;
#endif
  vec4 p1 = modelViewMatrix * vec4(curve(s + 0.012), 1.0);
  vec3 tn = p1.xyz - p0.xyz;
  vec3 side = cross(tn, p0.xyz);
  float sl = length(side);
  side = sl > 1e-9 ? side / sl : vec3(1.0, 0.0, 0.0);
  // The same thickness all the way, a slight taper over the last of it.
  float wide = ${THICK.toFixed(4)} * scale * (1.0 - 0.45 * smoothstep(0.8, 1.0, s));
  // Never thinner than a pixel and a bit: past that it fades instead, so a far vine is a soft line and not a crawl of dots.
  float px = 2.0 * max(-p0.z, 1e-6) / (projectionMatrix[1][1] * uVine.y);
  float drawn = max(wide, 1.6 * px);
  p0.xyz += side * aS.y * drawn * 0.5;
  vS = s; vAcross = aS.y; vAlpha = fade * (wide / drawn); vDist = length(p0.xyz); vTint = iRand.w;
#ifdef TV_CUTAWAY
  // Never over TV's camera (tvCutGlsl.ts VINE_NEAR).
${TV_VINE_NEAR_GLSL}
#endif
  gl_Position = projectionMatrix * p0;
}
`
const FRAG = /* glsl */ `
uniform vec3 bg; uniform float fogNear; uniform float fogFar; uniform float unit; uniform vec4 uVine;
varying float vS; varying float vAcross; varying float vAlpha; varying float vDist; varying float vTint; varying vec3 vLight;
#ifdef TV_CUTAWAY
// Cyberspace TV's ant-farm cutaway, as the blocks they grow on wear it: a vine on a block cut away is cut with it.
varying vec3 vCutWorld;
uniform float uCutLine;
${TV_CUT_UNIFORMS_GLSL}
#endif
void main() {
#ifdef TV_CUTAWAY
${TV_CUT_DISCARD_GLSL}
  // Never between TV's camera and the walker it follows (tvCutGlsl.ts).
${TV_VINE_LINE_GLSL}
#endif
  // A round stem from a flat ribbon: lit down its middle, dark and soft at its two edges.
  float a = abs(vAcross), round = sqrt(max(1.0 - a * a, 0.0));
  float edge = 1.0 - smoothstep(1.0 - max(fwidth(vAcross) * 1.5, 0.05), 1.0, a);
  // Emerald at the foot to pale green at the tip, each vine a shade its own.
  vec3 foot = mix(vec3(0.0, 0.2, 0.09), vec3(0.02, 0.28, 0.12), vTint);
  vec3 tip = mix(vec3(0.26, 0.62, 0.4), vec3(0.4, 0.7, 0.5), vTint);
  float up = smoothstep(0.0, 1.0, vS);
  vec3 col = mix(foot, tip, up * up) * (0.34 + 0.5 * round);
  // A faint light at the tip.
  col += vec3(0.25, 0.9, 0.5) * 0.3 * smoothstep(0.88, 1.0, vS);
  col *= uVine.w * vLight;
  float fog = smoothstep(fogNear, fogFar, vDist / unit);
  col = mix(col, bg, fog);
  float alpha = edge * vAlpha * (1.0 - fog) * smoothstep(0.0, 0.02, vS + 0.02);
  if (!(alpha > 0.003)) discard;
  gl_FragColor = vec4(clamp(col, 0.0, 4.0), clamp(alpha, 0.0, 1.0));
}
`

const made = new WeakMap<object, ShaderMaterial>()
/** The names of Cyberspace TV's cutaway uniforms (scene/tvTerrainCamera.ts tvCutaway), which its blocks' uniforms carry. */
const CUT = ['uCutEye', 'uCutTarget', 'uCutParams', 'uCutRadius', 'uCutSoft', 'uCutKeep', 'uCutLine'] as const

/**
 * The one material every chunk's vines wear, reading the field's own fog (terrainMaterial.ts uniforms). On Cyberspace
 * TV's blocks (scene/TvTerrain.tsx), whose uniforms carry its ant-farm cutaway, the vines wear the cutaway too, and
 * never stand in the way of TV's camera (tvCutGlsl.ts VINE_NEAR, TV_VINE_LINE_GLSL).
 */
function vineMaterial(shared: Record<string, IUniform>): ShaderMaterial {
  let m = made.get(shared.bg)
  if (!m) {
    const cut = CUT.every((k) => k in shared)
    m = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: NormalBlending,
      ...(cut ? { defines: { TV_CUTAWAY: '' } } : {}),
      uniforms: { light: { value: null }, shading: shared.shading, eyeLight: shared.eyeLight, eyeReach: shared.eyeReach, bg: shared.bg, fogNear: shared.fogNear, fogFar: shared.fogFar, unit: shared.unit, uVine, uFade: { value: VINE_FADE.slice() }, uThin: { value: VINE_THIN.slice() }, ...(cut ? Object.fromEntries(CUT.map((k) => [k, shared[k]])) : {}) },
    })
    made.set(shared.bg, m)
  }
  return m
}

/** The ribbon every vine is drawn from: SEG segments, two corners a ring. */
function ribbon(): { aS: Float32Array; index: Uint16Array } {
  const aS = new Float32Array((SEG + 1) * 4), index = new Uint16Array(SEG * 6)
  for (let i = 0; i <= SEG; i++) { const s = i / SEG; aS.set([s, -1, s, 1], i * 4) }
  for (let i = 0; i < SEG; i++) { const a = 2 * i; index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], i * 6) }
  return { aS, index }
}

export interface ChunkVines {
  mesh: Mesh
  /**
   * The eye moved to another cell (in the chunk's own blocks), or null where it is not known: only the vines that can
   * show from there are sent to the card at all. Out of reach, let go by the thinning at that distance, or (past a
   * face's first three) on a side face turned away: left out. Up close every one stays.
   */
  cut: (eye: readonly [number, number, number] | null) => void
  dispose: () => void
}
const FACE = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const
/** How far the eye may move before the next cut (TerrainLayer and TvTerrain cut when it changes a cell of two blocks), allowed for in every test. */
const SLACK = 3
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** A chunk's vines (vines.ts vinesOf, worked out with the chunk's build) as one instanced mesh, in the chunk's own frame. */
export function chunkVines(vines: Float32Array, shared: Record<string, IUniform>): ChunkVines {
  const g = new InstancedBufferGeometry(), r = ribbon()
  g.setAttribute('aS', new BufferAttribute(r.aS, 2))
  // Three wants a position; the ribbon's own numbers stand in for it.
  g.setAttribute('position', new BufferAttribute(new Float32Array((SEG + 1) * 6), 3))
  g.setIndex(new BufferAttribute(r.index, 1))
  // Whole vines only: a list cut short draws those it has.
  const count = Math.floor(vines.length / FLOATS), all = vines
  const PARTS = [['iBase', 4, 0], ['iN', 3, 4], ['iD', 3, 7], ['iShape', 4, 10], ['iRand', 4, 14]] as const
  const bufs = PARTS.map(([name, size]) => { const a = new Float32Array(Math.max(1, count) * size), at = new InstancedBufferAttribute(a, size); at.setUsage(DynamicDrawUsage); g.setAttribute(name, at); return a })
  const cut = (eye: readonly [number, number, number] | null): void => {
    let n = 0
    for (let i = 0; i < count; i++) {
      const o = i * FLOATS
      if (eye) {
        const dx = eye[0] - all[o], dy = eye[1] - all[o + 1], dz = eye[2] - all[o + 2], away = Math.hypot(dx, dy, dz)
        if (away > VINE_FADE[1] + SLACK) continue
        const rank = all[o + 3]
        if (rank > 0) {
          if (rank >= 1 + (VINE_THIN[2] - 1) * smooth(VINE_THIN[0], VINE_THIN[1], Math.max(0, away - SLACK))) continue
          const f = FACE[all[o + 18]]
          if (f[1] === 0 && dx * f[0] + dz * f[2] < -(1 + SLACK)) continue
        }
      }
      for (let p = 0; p < PARTS.length; p++) { const size = PARTS[p][1], from = PARTS[p][2], b = bufs[p]; for (let j = 0; j < size; j++) b[n * size + j] = all[o + from + j] }
      n++
    }
    for (const [name] of PARTS) { const at = g.getAttribute(name) as InstancedBufferAttribute; at.clearUpdateRanges(); at.addUpdateRange(0, n * at.itemSize); at.needsUpdate = true }
    g.instanceCount = n
  }
  cut(null)
  // Every vine's foot, and a vine's reach past it.
  const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity), p = new Vector3()
  for (let i = 0; i < count; i++) { p.set(all[i * FLOATS], all[i * FLOATS + 1], all[i * FLOATS + 2]); lo.min(p); hi.max(p) }
  if (!count) { lo.set(0, 0, 0); hi.set(0, 0, 0) }
  g.boundingSphere = new Sphere(lo.clone().add(hi).multiplyScalar(0.5), lo.distanceTo(hi) / 2 + 1.6)
  // The chunk's own light: a copy of the one material (the same program), its light taken each frame from the piece it rides on, whose material changes as the light comes.
  const base = vineMaterial(shared), own = base.clone()
  own.uniforms = { ...base.uniforms, light: { value: shared.light?.value ?? null } }
  const mesh = new Mesh(g, own)
  mesh.name = 'moss-vines'
  mesh.matrixAutoUpdate = false
  mesh.renderOrder = 2
  mesh.onBeforeRender = () => {
    const worn = (mesh.parent as Mesh | null)?.material as ShaderMaterial | undefined
    if (worn?.uniforms?.light) own.uniforms.light.value = worn.uniforms.light.value
  }
  return { mesh, cut, dispose: () => { g.dispose(); own.dispose() } }
}

/**
 * A chunk's vines (`vines`, its crafted pieces' `craft.vines`) riding on one of its crafted meshes `on`, shown, hidden
 * and let go with it: let go when its geometry is, `gone` told then. Cut for the eye `eye` (in the chunk's own blocks,
 * null when not known). Never at the cost of the chunk: null when there are none, or they cannot be made. The live
 * field's (scene/TerrainLayer.tsx) and Cyberspace TV's (scene/TvTerrain.tsx) alike.
 */
export function vinesOn(on: Mesh, vines: Float32Array | undefined, shared: Record<string, IUniform>, eye: readonly [number, number, number] | null, gone?: (v: ChunkVines) => void): ChunkVines | null {
  if (!vines) return null
  try {
    const v = chunkVines(vines, shared)
    v.cut(eye)
    on.add(v.mesh)
    on.geometry.addEventListener('dispose', () => { v.dispose(); gone?.(v) })
    return v
  } catch {
    return null
  }
}
