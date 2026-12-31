/**
 * ShipCockpit.tsx: the cockpit of the ship you are flying, drawn over the world in first person (owner,
 * 2026-12-21). The app's thin wrapper round lib/ships/look/cockpit.ts, which has the design, the cost and why it
 * can be mounted anywhere in the scene.
 *
 * Mount it inside the main view's Canvas while the pilot is seated, and hand it the flight state the flight side
 * writes every frame (lib/ships/look/shipFlightState.ts); it only reads it. It follows the screen's shape (upright
 * and wide are two layouts) and the system's ask for less motion, under which the frame holds still and only its
 * lights and numbers change.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type { Material, Mesh, Object3D, PerspectiveCamera } from 'three'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { buildCockpit, type Cockpit } from '../../lib/ships/look/cockpit'
import { FIRST_SHIP_LOOK, type ShipLook } from '../../lib/ships/look/firstShip'
import type { ShipFlightState } from '../../lib/ships/look/shipFlightState'
import { makeSenses } from '../../lib/ships/look/senses'
import { keepOutOfViews } from '../portalRegistry'
import { followCam } from '../followCam'

interface Props {
  /** The flight, written by the flight side every frame; read here, never written. */
  state: ShipFlightState
  /** Which ship's cockpit: the first ship's when left out. */
  look?: ShipLook
  /** A cockpit with a builder of its own (the Skiff's, lib/ships/skiff/skiffCockpit.ts), in place of the block one. */
  build?: () => Cockpit
  /** Kept but not drawn (from behind you in VIEW): nothing is built again on the way back into the seat. */
  hidden?: boolean
  /**
   * How far from your eye the camera leaves the canopy, cells, for a vehicle that glides between the seat and behind
   * (lib/ships/ground/ride.ts chase.glide cross): the cockpit fades out as the camera rises to there, and in as it comes
   * down from there into the seat. Left out, it is there or not at once.
   */
  fadeTo?: number
}

/**
 * A material's own opacity and transparency, kept while the cockpit is faded. A shader of the cockpit's own fades by a
 * `fade` uniform, 0 to 1, if it has one (lib/ships/hornet/visor.ts glass); `.opacity` is nothing to it.
 */
interface Kept { m: Material; opacity: number; transparent: boolean; depthWrite: boolean }

/** Every material of the cockpit's meshes, once. */
function materialsOf(root: Object3D): Kept[] {
  const seen = new Set<Material>(), out: Kept[] = []
  root.traverse((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh) return
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!m || seen.has(m) || !m.colorWrite) continue
      seen.add(m)
      out.push({ m, opacity: m.opacity, transparent: m.transparent, depthWrite: m.depthWrite })
    }
  })
  return out
}

/** The cockpit at `a` (0 to 1) of its own opacity; at 1 as it was made. A change of transparency is a shader of its own, compiled as it is built. */
function fadeCockpit(kept: Kept[], a: number): void {
  for (const k of kept) {
    const fade = (k.m as { uniforms?: Record<string, { value: unknown }> }).uniforms?.fade
    if (fade) { fade.value = a; continue }
    const t = a < 1 ? true : k.transparent
    if (k.m.transparent !== t) { k.m.transparent = t; k.m.needsUpdate = true }
    k.m.opacity = k.opacity * a
    k.m.depthWrite = a < 1 ? k.depthWrite && a > 0.5 : k.depthWrite
  }
}

/**
 * How much of the screen's height the controls along its bottom take: from the hotbar's top edge down (the bottom row
 * is under it). The speed plate is kept above that line at every size (owner's review, 2026-12-21: on a desktop the
 * hotbar covered the plate's burn bar and sat on its number).
 */
function bottomControlsShare(): number {
  if (typeof document === 'undefined' || typeof window === 'undefined') return 0
  const bar = document.querySelector('.terrain-hotbar')
  const h = window.innerHeight
  if (!bar || !(h > 0)) return 0
  const top = bar.getBoundingClientRect().top
  return top > 0 && top < h ? (h - top) / h : 0
}

export function ShipCockpit({ state, look = FIRST_SHIP_LOOK, build, hidden = false, fadeTo }: Props): JSX.Element {
  const cockpit = useMemo(() => (build ? build() : buildCockpit(look)), [build, look])
  useEffect(() => () => cockpit.dispose(), [cockpit])
  // Its shaders compiled as it is built, not on the first frame it is seen: built from behind you, the way into the seat
  // would otherwise stall on them.
  const gl = useThree((t) => t.gl)
  const scene = useThree((t) => t.scene)
  const camera = useThree((t) => t.camera)
  // A cockpit that fades (fadeTo) has its materials kept, and their faded shaders compiled here too.
  const kept = useMemo(() => (fadeTo !== undefined ? materialsOf(cockpit.group) : []), [cockpit, fadeTo])
  const faded = useRef(1)
  useEffect(() => {
    const was = cockpit.group.visible
    cockpit.group.visible = true
    try {
      gl.compile(scene, camera)
      if (kept.length) { fadeCockpit(kept, 0.5); gl.compile(scene, camera) }
    } catch { /* a compile that fails is done on the first frame instead */ }
    if (kept.length) { fadeCockpit(kept, 1); faded.current = 1 }
    cockpit.group.visible = was
  }, [cockpit, gl, scene, camera, kept])
  useEffect(() => { cockpit.group.visible = !hidden }, [cockpit, hidden])
  // It is drawn where the camera is, whichever camera that is: a portal's view and a gravity well's reflection have none of it.
  useEffect(() => keepOutOfViews(cockpit.group), [cockpit])
  const still = useReducedMotion()
  const senses = useMemo(() => makeSenses(), [])
  // Asked every frame, since the camera's angle and the controls along the bottom can change with no resize; it costs
  // nothing when nothing changed. The controls' top edge is read from the page twice a second.
  const clear = useRef({ at: -1, share: 0 })
  useFrame((three, dt) => {
    if (hidden) return
    if (kept.length && fadeTo) {
      // Faded by how far up toward the canopy the camera is on its way (scene/followCam.ts offset), eased.
      const u = followCam.applied ? Math.min(1, followCam.offset / fadeTo) : 0
      const a = 1 - u * u * (3 - 2 * u)
      if (Math.abs(a - faded.current) > 1e-3 || (a === 1 && faded.current !== 1)) { fadeCockpit(kept, a); faded.current = a }
      // Gone in the frame it has faded to nothing, not a frame later when the view says so (`hidden`).
      cockpit.group.visible = a > 0
    }
    const { width, height } = three.size
    const now = three.clock.elapsedTime
    if (now - clear.current.at > 0.5 || clear.current.at < 0) clear.current = { at: now, share: bottomControlsShare() }
    const cam = three.camera as PerspectiveCamera
    const tan = cam.isPerspectiveCamera ? Math.tan((cam.fov * Math.PI) / 360) : 0
    if (height > 0) cockpit.layout(width / height, { tanHalfFov: tan, clearBottom: clear.current.share, width })
    // The senses every ship shares (lib/ships/look/senses.ts): the look side's own fields of the state, written here.
    senses(state, cam)
    cockpit.update(state, dt, still)
  })
  return <primitive object={cockpit.group} />
}
