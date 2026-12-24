/**
 * WellCurrent.tsx - draws the current that carries you into a gravity well (lib/gravityWell/wellCurrent.ts): a few thin
 * pale streaks from behind you, faster and faster into the core. One instanced draw, made while a well stands in the room
 * and drawn only while one pulls you and you move; nothing at rest, on a core, or under reduced motion.
 *
 * Faint and thin, soft at the edges and the tail, never bloomed, behind whatever stands in front of it, and never within
 * an arm's length of the eye. For you alone: left out of the wells' and the windows' live views (portalRegistry ownOnly).
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { DoubleSide, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, ShaderMaterial, Vector3, type Mesh, type PerspectiveCamera } from 'three'
import { CRISP_LINE_BLEND } from './shardFaces'
import { drawnAnchor, drawnScale, originMatrix } from './TerrainLayer'
import { keepOutOfViews } from './portalRegistry'
import { MOVING, WellCurrent as Current } from '../lib/gravityWell/wellCurrent'
import { vec3 } from '../lib/gravityWell/wellField'
import { shipFlight } from '../lib/ships/flight'
import { reducedMotionNow } from '../lib/reducedMotion'
import type { Position, ViewAxes } from '../lib/space'
import { useCyberspace } from '../store/useCyberspace'
import { wellField, wellHold, wellWalker } from '../store/wellHold'

/** How many streaks, and on a touch screen. */
export const STREAKS = 180
export const STREAKS_TOUCH = 120
/** How strong the streaks are: the one number to turn them up or down by, all of them alike. */
const ALPHA = 0.8

const VERTEX = `
attribute vec3 aHead;
attribute vec3 aTail;
attribute float aAlpha;
uniform float uPx;
uniform float uWide;
varying vec2 vP;
varying float vA;
void main() {
  vec3 h = (modelViewMatrix * vec4(aHead, 1.0)).xyz;
  vec3 t = (modelViewMatrix * vec4(aTail, 1.0)).xyz;
  vec3 c = mix(t, h, position.y);
  vec3 side = cross(h - t, c);
  float l = length(side);
  side = l > 1e-9 ? side / l : vec3(1.0, 0.0, 0.0);
  float away = length(c);
  // As wide as it is, but on screen never under a pixel and a half (a hair far off would crawl) nor over three (near,
  // it would be a beam, not a shimmer).
  // And never over three anywhere on the screen, its edges and right beside the eye too: a streak and the eye lie in one
  // plane, side stands square to it, and across the streak w spans w / (-c.z * length(side.xy)) of the screen. Linear in
  // c.z, so it holds between the two ends as well, one of them behind the eye or not.
  c += side * position.x * min(clamp(uWide, uPx * away * 0.75, uPx * away * 1.5), uPx * 1.5 * -c.z * length(side.xy));
  vP = position.xy;
  vA = aAlpha * smoothstep(uWide * 80.0, uWide * 200.0, away);
  gl_Position = projectionMatrix * vec4(c, 1.0);
}`
const FRAGMENT = `
varying vec2 vP;
varying float vA;
void main() {
  float across = 1.0 - vP.x * vP.x;
  float a = vA * across * vP.y * vP.y * (1.0 - smoothstep(0.93, 1.0, vP.y));
  if (a < 0.003) discard;
  gl_FragColor = vec4(mix(vec3(0.55, 0.68, 0.95), vec3(0.94, 0.97, 1.0), vP.y), a);
  #include <colorspace_fragment>
}`

/** Half a streak's width, gibsons. */
const HALF_WIDTH = 0.014

function touch(): boolean {
  try { return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches } catch { return false }
}

/** Frames drawn and the milliseconds spent on them, for a probe. */
export const wellCurrentStats = { frames: 0, ms: 0 }

export function WellCurrent({ axes }: { axes: ViewAxes }): JSX.Element {
  const mesh = useRef<Mesh>(null)
  const kit = useMemo(() => {
    const current = new Current(touch() ? STREAKS_TOUCH : STREAKS)
    const geometry = new InstancedBufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3))
    geometry.setIndex([0, 1, 2, 0, 2, 3])
    const attr = (name: string, a: Float32Array, size: number): InstancedBufferAttribute => {
      const b = new InstancedBufferAttribute(a, size)
      b.setUsage(DynamicDrawUsage)
      geometry.setAttribute(name, b)
      return b
    }
    const head = attr('aHead', current.head, 3)
    const tail = attr('aTail', current.tail, 3)
    const alpha = attr('aAlpha', current.alpha, 1)
    geometry.instanceCount = 0
    const material = new ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT,
      uniforms: { uPx: { value: 0 }, uWide: { value: HALF_WIDTH } },
      transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, toneMapped: false, fog: false, ...CRISP_LINE_BLEND,
    })
    return { current, geometry, material, head, tail, alpha, back: new Matrix4(), eye: new Vector3(), look: new Vector3(), at: vec3(), was: { base: null as Position | null, anchor: null as Position | null, zoom: NaN, axes: null as ViewAxes | null } }
  }, [])
  useEffect(() => () => { kit.geometry.dispose(); kit.material.dispose() }, [kit])
  useEffect(() => (mesh.current ? keepOutOfViews(mesh.current) : undefined), [])
  useFrame((state, delta) => {
    const m = mesh.current
    if (!m) return
    const { current, was } = kit
    // The walker's own step said how hard each well pulled it (wellField.ts pulls), or the ship's (store/shipWells.ts);
    // standing on a core it has arrived.
    let pull = 0
    if ((wellHold.active || wellHold.ship) && !wellWalker.onCore && !reducedMotionNow()) for (let i = 0; i < wellField.n; i++) pull += wellField.pulls[i]
    const v = wellWalker.v
    const speed = wellHold.ship ? shipFlight.speed : Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    // Nothing shows and nothing is to come (not pulled, or standing still): not a sum is done.
    if (current.show === 0 && (pull === 0 || speed <= MOVING)) { if (m.visible) m.visible = false; return }
    const t0 = performance.now()
    const cs = useCyberspace.getState()
    // Everything from the gibson you are in, as the walk and the compass measure it.
    wellField.setAnchor(cs.cursor)
    current.rebase(cs.cursor)
    const base = current.base as Position
    const zoom = drawnScale()
    const anchor = drawnAnchor()
    if (was.base !== base || was.anchor !== anchor || was.zoom !== zoom || was.axes !== axes) {
      // From the gibson's middle, gibsons, to the scene (TerrainLayer originMatrix: from its low corner).
      originMatrix(base, axes, zoom, m.matrix, [0, 0, 0])
      m.matrix.multiply(HALF)
      m.matrixWorldNeedsUpdate = true
      kit.back.copy(m.matrix).invert()
      was.base = base; was.anchor = anchor; was.zoom = zoom; was.axes = axes
    }
    const eye = kit.eye.copy(state.camera.position).applyMatrix4(kit.back)
    kit.at[0] = eye.x; kit.at[1] = eye.y; kit.at[2] = eye.z
    const look = state.camera.getWorldDirection(kit.look).transformDirection(kit.back)
    current.look[0] = look.x; current.look[1] = look.y; current.look[2] = look.z
    const cam = state.camera as PerspectiveCamera
    const tall = Math.tan(((cam.fov ?? 60) * Math.PI) / 360)
    current.half = Math.atan((tall * state.size.width) / state.size.height)
    const on = current.step(wellField, cs.plane, kit.at, pull, speed, Math.min(0.05, delta))
    kit.geometry.instanceCount = current.live
    if (m.visible !== on) m.visible = on
    if (on) {
      kit.head.needsUpdate = true; kit.tail.needsUpdate = true; kit.alpha.needsUpdate = true
      const k = 1 / 2 ** zoom
      kit.material.uniforms.uWide.value = HALF_WIDTH * k
      kit.material.uniforms.uPx.value = (2 * tall) / state.size.height
      for (let i = 0; i < current.live; i++) current.alpha[i] *= ALPHA
    }
    wellCurrentStats.frames++
    wellCurrentStats.ms += performance.now() - t0
  })
  return <mesh ref={mesh} name="well-current" geometry={kit.geometry} material={kit.material} visible={false} matrixAutoUpdate={false} frustumCulled={false} raycast={() => {}} renderOrder={3} />
}

/** A gibson's middle from its low corner. */
const HALF = new Matrix4().makeTranslation(0.5, 0.5, 0.5)
