/**
 * rings.ts - the Salvage rings round the Brawler's launchers (owner, 2026-12-28: "with Salvage, the launchers' rings
 * turn"). A swarm pod's Salvage of tier 1, 2 or 3 is that many rings round each launcher, the same rings the pod and the
 * Compiler wear (lib/salvage/salvageModel.ts), each a little behind the one before, leaning its own way, turning about
 * the launcher's line of fire: the first and third one way, the second the other. A launch spins them up for a moment.
 *
 * Where they sit is the model's own (brawler-final-pivots.json: the rings' middles 0.18 apart down the launcher's line,
 * 0.68 round, leaning 0/0, 5/3 and -4/5 degrees), given here in the launcher's own frame, so the same rings ride the
 * launcher wherever the seat places it. One small mesh a ring; their colours are the rings' own, never bloomed.
 */

import { BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, NoBlending, ShaderMaterial, type IUniform } from 'three'
import { salvageRing } from '../../salvage/salvageModel'
import { SOUND } from '../skiff/sound'
import { SHARD_FACE_GLSL } from '../../../scene/shardLight'

/**
 * Each ring's place down the launcher's line (its own +Z; the mouth is at -0.55), and its lean (degrees about X and Y),
 * and which way it turns. Round the mouth (owner, 2026-12-28: "they seem too large"), each a little behind the one before.
 */
const RINGS: ReadonlyArray<{ back: number; lean: readonly [number, number]; turn: 1 | -1 }> = [
  { back: -0.46, lean: [0, 0], turn: 1 },
  { back: -0.36, lean: [5, 3], turn: -1 },
  { back: -0.26, lean: [-4, 5], turn: 1 },
]
/** How far round each ring is, in the model's units: snug round the launcher's mouth (it was 0.68). */
export const RING_RADIUS = 0.46
/** How fast the rings turn, radians a second, at rest and just after a launch: calm at the edge of sight (owner, 2026-12-28: "spin slower"). */
export const RING_TURN = 0.4, RING_TURN_LAUNCH = 3

const VERT = /* glsl */ `
attribute vec3 color;
uniform mat4 uPlace;
#ifdef RIG
uniform mat4 uRig;
#endif
varying vec3 vC; varying vec3 vV;
void main() {
  vC = color;
#ifdef RIG
  vec4 v = uRig * (uPlace * vec4(position, 1.0));
#else
  vec4 v = modelViewMatrix * (uPlace * vec4(position, 1.0));
#endif
  vV = v.xyz;
  gl_Position = projectionMatrix * v;
}`
const FRAG = /* glsl */ `
uniform float uGain;
varying vec3 vC; varying vec3 vV;
${SOUND}${SHARD_FACE_GLSL}
void main() {
  // Lit as the Compiler's rings are (terrain/HeldCompiler.tsx: flat faces under ShardLights, scene/shardLight.tsx):
  // each facet its own shade, so the ring glints as it turns. The face's normal from the surface itself, toward the eye.
  vec3 n = cross(dFdx(vV), dFdy(vV));
  float l2 = dot(n, n);
  n = l2 > 1e-20 ? n * inversesqrt(l2) : vec3(0.0, 0.0, 1.0);
  if (dot(n, vV) > 0.0) n = -n;
  // The rings' colours are written as the blocks' (sRGB); the scene's last pass encodes linear light.
  vec3 c = clamp(vC, vec3(0.0), vec3(1.0));
  gl_FragColor = vec4(sound(clamp(c * c * shardFace(n) * uGain, vec3(0.0), vec3(8.0))), 0.0);
}`

const deg = (d: number): number => (d * Math.PI) / 180

export interface BrawlerRings {
  /** One mesh a ring a side, at most six; only the tier's own are shown. */
  meshes: Mesh[]
  /** Where each launcher stands (its frame into the ship's), right then left: given again when the seat places them anew. */
  place(right: Matrix4, left: Matrix4): void
  /** A frame: the Salvage's tier (0 shows none), the launches so far (a new one spins them up), the seconds since the last, less motion, and how lit. */
  update(tier: number, launches: number, dt: number, still: boolean, gain?: number): void
  dispose(): void
}

/** The rings for both launchers. `rig`: drawn in the eye's space through this matrix (the seat). */
export function buildBrawlerRings(opts: { rig?: Matrix4 } = {}): BrawlerRings {
  const geos: BufferGeometry[] = ([1, 2, 3] as const).map((t) => {
    const r = salvageRing(t)
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(r.positions, 3))
    g.setAttribute('color', new Float32BufferAttribute(r.colors, 3))
    return g
  })
  const meshes: Mesh[] = []
  const frames = [new Matrix4(), new Matrix4()]
  const uniformsOf: Array<Record<string, IUniform>> = []
  for (let side = 0; side < 2; side++) for (let t = 0; t < 3; t++) {
    const uniforms: Record<string, IUniform> = { uPlace: { value: new Matrix4() }, uGain: { value: 1 } }
    const defines: Record<string, string> = {}
    if (opts.rig) { defines.RIG = ''; uniforms.uRig = { value: opts.rig } }
    const m = new Mesh(geos[t], new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, defines, extensions: { derivatives: true } as never, side: DoubleSide, forceSinglePass: true, blending: NoBlending, transparent: !!opts.rig }))
    m.frustumCulled = false
    m.visible = false
    m.name = `brawler-ring-${side ? 'left' : 'right'}-${t + 1}`
    meshes.push(m); uniformsOf.push(uniforms)
  }
  let angle = 0, spin = 0, seen = -1
  const local = new Matrix4(), a = new Matrix4(), b = new Matrix4()
  const put = (): void => {
    for (let side = 0; side < 2; side++) for (let t = 0; t < 3; t++) {
      const r = RINGS[t]
      // In the launcher's frame: back down its line, leant, turned about the line, stood square to it (the ring lies in XZ), sized.
      local.makeTranslation(0, 0, r.back)
        .multiply(a.makeRotationX(deg(r.lean[0]))).multiply(b.makeRotationY(deg(r.lean[1])))
        .multiply(a.makeRotationZ(angle * r.turn + t * 0.7))
        .multiply(b.makeRotationX(Math.PI / 2))
        .multiply(a.makeScale(RING_RADIUS, RING_RADIUS, RING_RADIUS))
      ;(uniformsOf[side * 3 + t].uPlace.value as Matrix4).copy(frames[side]).multiply(local)
    }
  }
  return {
    meshes,
    place(right, left) { frames[0].copy(right); frames[1].copy(left); put() },
    update(tier, launches, dt, still, gain = 1) {
      const step = Math.min(0.1, Math.max(0, dt))
      const n = Math.max(0, Math.min(3, Math.floor(Number.isFinite(tier) ? tier : 0)))
      for (let side = 0; side < 2; side++) for (let t = 0; t < 3; t++) meshes[side * 3 + t].visible = t < n
      if (seen >= 0 && launches !== seen) spin = 1
      seen = launches
      spin = Math.max(0, spin - step * 1.2)
      if (!still && n > 0) angle = (angle + step * (RING_TURN + (RING_TURN_LAUNCH - RING_TURN) * spin * spin)) % (Math.PI * 2000)
      for (const u of uniformsOf) u.uGain.value = gain
      put()
    },
    dispose() { for (const g of geos) g.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose() },
  }
}
