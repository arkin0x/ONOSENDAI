/**
 * muzzleFlash.ts - a small flash at the mouth of the tube a missile leaves from (owner, 2026-12-28: "the missiles don't
 * look like they are coming from the actual swarm pod launchers"): one quad a launcher, facing the eye, at the tube the
 * last launch took (seatWeapon.ts seatShot), white-violet at its heart, the pod's gold round it, gone in a tenth of a
 * second. Drawn with the launchers, from the seat (through the seat's matrix) and from outside, so it is where the tube
 * is drawn. It adds its light; its colour leaves through sound() (skiff/sound.ts), held well under the bloom's limit.
 */

import { AdditiveBlending, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, type IUniform } from 'three'
import { SOUND } from '../skiff/sound'
import { TUBES_LOCAL } from './launch'
import { muzzleFlash, seatShot } from '../seatWeapon'

/** The flash's half width at its brightest, in the model's units (a tube's mouth is about 0.18 across its middle). */
export const FLASH_SIZE = 0.24

const VERT = /* glsl */ `
uniform mat4 uPlace;
uniform float uSize;
#ifdef RIG
uniform mat4 uRig;
#endif
varying vec2 vUv;
void main() {
  vUv = position.xy;
#ifdef RIG
  vec4 v = uRig * (uPlace * vec4(0.0, 0.0, 0.0, 1.0));
#else
  vec4 v = modelViewMatrix * (uPlace * vec4(0.0, 0.0, 0.0, 1.0));
#endif
  // Facing the eye, at the mouth, sized in the model's units (the place matrix's own scale).
  float k = length(uPlace[0].xyz);
#ifdef RIG
  k *= length(uRig[0].xyz);
#else
  k *= length(modelViewMatrix[0].xyz);
#endif
  v.xy += position.xy * uSize * k;
  gl_Position = projectionMatrix * v;
}`
const FRAG = /* glsl */ `
uniform float uLevel;
varying vec2 vUv;
${SOUND}
void main() {
  float r2 = dot(vUv, vUv);
  if (r2 > 1.0 || uLevel <= 0.0) discard;
  float core = exp(-r2 * 18.0), halo = exp(-r2 * 4.0);
  float l = clamp(uLevel, 0.0, 1.0);
  vec3 c = (vec3(1.0, 0.93, 0.85) * core * 1.5 + vec3(1.0, 0.72, 0.25) * halo * 0.45) * l;
  c = sound(clamp(c, vec3(0.0), vec3(4.0)));
  gl_FragColor = vec4(c, clamp(max(c.r, max(c.g, c.b)) * 0.3, 0.0, 0.3));
}`

export interface BrawlerMuzzleFlash {
  /** The right launcher's flash, then the left's. */
  meshes: Mesh[]
  /** Where each launcher stands (its frame into the ship's), right then left. */
  place(right: Matrix4, left: Matrix4): void
  /** A frame at `now` (ms): each flash at its tube, as bright as the launch is new. */
  update(now: number): void
  dispose(): void
}

/** The two flashes. `rig`: drawn in the eye's space through this matrix (the seat). */
export function buildMuzzleFlash(opts: { rig?: Matrix4 } = {}): BrawlerMuzzleFlash {
  const geo = new PlaneGeometry(2, 2)
  const frames = [new Matrix4(), new Matrix4()]
  const uniformsOf: Array<Record<string, IUniform>> = []
  const meshes = [0, 1].map((side) => {
    const uniforms: Record<string, IUniform> = { uPlace: { value: new Matrix4() }, uSize: { value: FLASH_SIZE }, uLevel: { value: 0 } }
    const defines: Record<string, string> = {}
    if (opts.rig) { defines.RIG = ''; uniforms.uRig = { value: opts.rig } }
    const m = new Mesh(geo, new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, defines, transparent: true, depthWrite: false, blending: AdditiveBlending }))
    m.frustumCulled = false
    m.visible = false
    m.name = `brawler-muzzle-${side ? 'left' : 'right'}`
    uniformsOf.push(uniforms)
    return m
  })
  const t = new Matrix4()
  return {
    meshes,
    place(right, left) { frames[0].copy(right); frames[1].copy(left) },
    update(now) {
      for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1
        const level = muzzleFlash(side, now)
        meshes[i].visible = level > 0
        uniformsOf[i].uLevel.value = level
        if (level <= 0) continue
        const p = TUBES_LOCAL[(side > 0 ? seatShot.right : seatShot.left).tube] ?? TUBES_LOCAL[0]
        ;(uniformsOf[i].uPlace.value as Matrix4).copy(frames[i]).multiply(t.makeTranslation(p[0], p[1], p[2]))
      }
    },
    dispose() { geo.dispose(); for (const m of meshes) (m.material as ShaderMaterial).dispose() },
  }
}
