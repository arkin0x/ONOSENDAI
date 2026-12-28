/**
 * tubeMissiles.ts - the pointy missiles in the Brawler's fourteen tubes, drawn apart from the launchers so each can
 * leave and come back (owner, 2026-12-28: "the pointy missiles in the tubes never change"): a missile leaves its tube
 * as it is launched, the empty tube stays empty, then the missile slides back in as the tube loads (tubeRack.ts). In
 * the Prismite of the darts' own noses, lit the same way (owner, 2026-12-28: "the same purple prismite color that the
 * tips of the actual missiles are"; lib/swarm/dartShape.ts PRISMITE_TIP_GLSL).
 *
 * The missiles are the model's own: what its launcher with a pod docked holds over the empty one (data.ts parts
 * `launcher` and `empty`), each tube's taken by the mouth it sits in (launch.ts TUBES_LOCAL). One mesh a launcher, in
 * its frame, from the seat (through the seat's matrix) and from outside. Its colour leaves through sound() (skiff/sound.ts).
 */

import { BufferGeometry, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, NoBlending, ShaderMaterial, Vector3, type IUniform } from 'three'
import { SOUND } from '../skiff/sound'
import { DART_TIP, PRISMITE_TIP_GLSL } from '../../swarm/dartShape'
import { linearRgb } from '../../blueprint/shatter'
import { brawlerPart } from './data'
import { tubeMissileTris } from './model'
import { TUBES_LOCAL } from './launch'
import { TUBES, tubeLoad } from './tubeRack'

/** How deep in its tube a missile starts its slide, in the model's units (the missile's point is about 0.32 long). */
export const SLIDE_DEPTH = 0.4

const VERT = /* glsl */ `
attribute float aTube;
uniform mat4 uPlace;
uniform float uLoad[${TUBES}];
uniform float uDepth;
#ifdef RIG
uniform mat4 uRig;
#endif
varying vec3 vN;
varying vec3 vView;
void main() {
  float load = uLoad[int(clamp(aTube + 0.5, 0.0, ${(TUBES - 1).toFixed(1)}))];
  if (!(load > 0.001)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // Into its tube along the way it fires (the launcher's -Z) by what is still to slide.
  vec3 p = position + vec3(0.0, 0.0, (1.0 - clamp(load, 0.0, 1.0)) * uDepth);
#ifdef RIG
  mat4 mv = uRig * uPlace;
#else
  mat4 mv = modelViewMatrix * uPlace;
#endif
  vec4 v = mv * vec4(p, 1.0);
  vN = mat3(mv) * normal;
  vView = -v.xyz;
  gl_Position = projectionMatrix * v;
}`

const FRAG = /* glsl */ `
uniform vec3 uTip;
varying vec3 vN;
varying vec3 vView;
${SOUND}
${PRISMITE_TIP_GLSL}
void main() {
  float ln = length(vN), lv = length(vView);
  vec3 n = ln > 1e-6 ? vN / ln : vec3(0.0, 0.0, 1.0);
  vec3 e = lv > 1e-6 ? vView / lv : vec3(0.0, 0.0, 1.0);
  float rim = pow(max(1.0 - abs(dot(n, e)), 0.0), 2.0);
  gl_FragColor = vec4(sound(prismiteTip(uTip, rim)), 1.0);
}`

/**
 * The missiles' triangles in the launcher's own frame, each with its tube; empty until the model has come. A missile is
 * six faces round its point; its tube is the mouth its point is nearest, across the tubes (they lie along the
 * launcher's Z, their mouths raked).
 */
export function tubeMissileGeometry(): { pos: number[]; nor: number[]; tube: number[] } {
  const full = brawlerPart('launcher')
  const pos: number[] = [], nor: number[] = [], tube: number[] = []
  if (!full) return { pos, nor, tube }
  const tris = [...tubeMissileTris()].sort((x, y) => x - y)
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3(), e = new Vector3()
  // Each missile's point: the corner its faces share.
  const pointOf = (group: number[]): [number, number, number] => {
    const seen = new Map<string, { n: number; at: [number, number, number] }>()
    for (const t of group) for (let j = 0; j < 3; j++) {
      const o = t * 9 + j * 3, at: [number, number, number] = [full.pos[o], full.pos[o + 1], full.pos[o + 2]]
      const k = at.map((x) => x.toFixed(4)).join(',')
      const was = seen.get(k)
      if (was) was.n++; else seen.set(k, { n: 1, at })
    }
    let best: { n: number; at: [number, number, number] } = { n: 0, at: [0, 0, 0] }
    for (const v of seen.values()) if (v.n > best.n) best = v
    return best.at
  }
  for (let g = 0; g < tris.length; g += 6) {
    const group = tris.slice(g, g + 6)
    const tip = pointOf(group)
    let best = 0, near = Infinity
    TUBES_LOCAL.forEach((m, i) => { const d = (m[0] - tip[0]) ** 2 + (m[1] - tip[1]) ** 2; if (d < near) { near = d; best = i } })
    for (const t of group) {
      const q = full.pos, o = t * 9
      a.set(q[o], q[o + 1], q[o + 2]); b.set(q[o + 3], q[o + 4], q[o + 5]); c.set(q[o + 6], q[o + 7], q[o + 8])
      n.subVectors(b, a).cross(e.subVectors(c, a))
      const l = n.length()
      if (!(l > 1e-12)) continue
      n.multiplyScalar(1 / l)
      for (const v of [a, b, c]) { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); tube.push(best) }
    }
  }
  return { pos, nor, tube }
}

export interface BrawlerTubeMissiles {
  /** The right launcher's missiles, then the left's. */
  meshes: Mesh[]
  triangles: number
  /** Where each launcher stands (its frame into the ship's), right then left. */
  place(right: Matrix4, left: Matrix4): void
  /** A frame at `now` (ms): `pod` a pod docked; `own` the rack's (your ship), else every tube full. */
  update(now: number, pod: boolean, own: boolean): void
  dispose(): void
}

/** The missiles in both launchers. `rig`: drawn in the eye's space through this matrix (the seat). */
export function buildTubeMissiles(opts: { rig?: Matrix4 } = {}): BrawlerTubeMissiles {
  const g = tubeMissileGeometry()
  const geo = new BufferGeometry()
  geo.setAttribute('position', new Float32BufferAttribute(g.pos, 3))
  geo.setAttribute('normal', new Float32BufferAttribute(g.nor, 3))
  geo.setAttribute('aTube', new Float32BufferAttribute(g.tube, 1))
  const tip = linearRgb(DART_TIP)
  const uniformsOf: Array<Record<string, IUniform>> = []
  const meshes = [0, 1].map((i) => {
    const uniforms: Record<string, IUniform> = { uPlace: { value: new Matrix4() }, uLoad: { value: new Array<number>(TUBES).fill(0) }, uDepth: { value: SLIDE_DEPTH }, uTip: { value: new Vector3(tip[0], tip[1], tip[2]) } }
    const defines: Record<string, string> = {}
    if (opts.rig) { defines.RIG = ''; uniforms.uRig = { value: opts.rig } }
    const m = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, defines, side: DoubleSide, blending: NoBlending, transparent: !!opts.rig }))
    m.frustumCulled = false
    m.visible = false
    m.name = `brawler-tube-missiles-${i ? 'left' : 'right'}`
    uniformsOf.push(uniforms)
    return m
  })
  return {
    meshes,
    triangles: 2 * (g.pos.length / 9),
    place(right, left) { (uniformsOf[0].uPlace.value as Matrix4).copy(right); (uniformsOf[1].uPlace.value as Matrix4).copy(left) },
    update(now, pod, own) {
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1
        const load = uniformsOf[i].uLoad.value as number[]
        let any = false
        for (let k = 0; k < TUBES; k++) { load[k] = !pod ? 0 : own ? tubeLoad(side, k, now) : 1; if (load[k] > 0) any = true }
        meshes[i].visible = any && g.pos.length > 0
      }
    },
    dispose() { geo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose() },
  }
}
