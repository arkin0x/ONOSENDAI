/**
 * AudioSphereGhost.tsx: hidden audio's two spheres on the placement ghost
 * (arkinox, 2026-10-23, step 3; owner, 2026-11-29: two spheres). Full volume
 * inside the inner one, which for a one-shot is the trigger zone, fading to
 * silence at the outer one, drawn fainter. Three rings on the axes and one
 * facing the camera, the note's blue, following the ghost and resized every
 * frame from the stores: the FADE START and FADE END steppers, the height and
 * the zoom (one scene unit is 2^scaleExp gibsons, so the spheres stay the
 * same size in gibsons). The inner one never reaches past the region's
 * nearest wall from where it lands (lib/audioItem fadeRadius), which is where
 * the deploy clamps it too; the outer one may, up to half a region side past
 * the walls (fadeEndRadius, fadeEndCap). Explained in the legend.
 */

import { useEffect, useMemo, useRef, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferGeometry, Float32BufferAttribute, type Group } from 'three'
import { placingSpheres } from '../lib/audioItem'
import { deployPoint } from '../lib/space'
import { buildStepOf } from '../lib/buildCursor'
import { useCyberspace } from '../store/useCyberspace'
import { useShards } from '../store/useShards'

/** The rings' blue: the note's, lit, as the music note in the box. */
export const SPHERE_BLUE = '#9fd0ff'
const SEGMENTS = 96

/** A unit circle in the plane of two axes (0 x, 1 y, 2 z). */
function ring(a: 0 | 1 | 2, b: 0 | 1 | 2): BufferGeometry {
  const pts: number[] = []
  for (let i = 0; i < SEGMENTS; i++) {
    const t = (i / SEGMENTS) * Math.PI * 2
    const p = [0, 0, 0]
    p[a] = Math.cos(t)
    p[b] = Math.sin(t)
    pts.push(...p)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pts, 3))
  return g
}

/** Both spheres where the pending audio would land, kept while what they are read from stays the same object, so a frame costs nothing. */
let placing: { pending: unknown; cursor: unknown; step: number; height: number; radii: { inner: number; outer: number } } | null = null
const NONE = { inner: 0, outer: 0 }

/**
 * Both spheres' radii in gibsons where the pending audio would land (0 when
 * nothing is placed), as the deploy will write them and a reader will read
 * them (lib/audioItem placingSpheres): an explicit FADE START whole and
 * clamped to the room, AUTO as every reader reads an item without one; FADE
 * END at the STEP placed at, so at 2^0 it does not jump as the cursor moves.
 */
export function pendingRadii(): { inner: number; outer: number } {
  const { pending, deployHeight: height } = useShards.getState()
  if (pending?.type !== 'audio') return NONE
  const cs = useCyberspace.getState()
  const step = buildStepOf(cs)
  const c = placing
  if (c && c.pending === pending && c.cursor === cs.cursor && c.step === step && c.height === height) return c.radii
  const radii = placingSpheres(pending.audio, deployPoint(cs.cursor, step, height), height, step)
  placing = { pending, cursor: cs.cursor, step, height, radii }
  return radii
}

/** The full-volume sphere's radius in gibsons where the pending audio would land, or 0 when nothing is placed or there is no room. */
export function pendingSphereRadius(): number {
  return pendingRadii().inner
}

/** The silent sphere's radius in gibsons where the pending audio would land; 0 when nothing is placed. */
export function pendingFadeEndRadius(): number {
  return pendingRadii().outer
}

/** How much fainter the outer, silent sphere is drawn than the inner one. */
export const OUTER_OPACITY = 0.4

/**
 * A unit sphere drawn as rings, the note's blue: three on the axes and one
 * that turns to face the camera every frame, so it reads as a sphere at any
 * angle. The caller places and scales the group. Also the world's spheres
 * (AudioSpheres.tsx).
 */
export function FadeRings({ group, opacity = 1 }: { group?: Ref<Group>; opacity?: number }): JSX.Element {
  const facing = useRef<Group>(null)
  const rings = useMemo(() => ({ xy: ring(0, 1), xz: ring(0, 2), yz: ring(1, 2) }), [])
  useEffect(() => () => { rings.xy.dispose(); rings.xz.dispose(); rings.yz.dispose() }, [rings])
  // The silhouette ring turns to face the camera, so the sphere reads as a sphere at any angle.
  useFrame(({ camera }) => { facing.current?.quaternion.copy(camera.quaternion) })

  const material = <lineBasicMaterial color={SPHERE_BLUE} toneMapped={false} transparent opacity={0.45 * opacity} depthWrite={false} />
  return (
    <group ref={group}>
      <lineLoop geometry={rings.xy} frustumCulled={false}>{material}</lineLoop>
      <lineLoop geometry={rings.xz} frustumCulled={false}>{material}</lineLoop>
      <lineLoop geometry={rings.yz} frustumCulled={false}>{material}</lineLoop>
      <group ref={facing}>
        <lineLoop geometry={rings.xy} frustumCulled={false}>
          <lineBasicMaterial color={SPHERE_BLUE} toneMapped={false} transparent opacity={0.8 * opacity} depthWrite={false} />
        </lineLoop>
      </group>
    </group>
  )
}

/** Put one sphere's group at the landing point, `radius` scene units across, hidden at 0. */
function placeSphere(g: Group | null, at: readonly [number, number, number], radius: number): void {
  if (!g) return
  g.position.set(at[0], at[1], at[2])
  g.visible = radius > 0
  g.scale.setScalar(Math.max(1e-6, radius))
}

export function AudioSphereGhost({ landingAt }: { landingAt: () => [number, number, number] }): JSX.Element {
  const inner = useRef<Group>(null)
  const outer = useRef<Group>(null)
  useFrame(() => {
    const at = landingAt()
    const unit = 2 ** useCyberspace.getState().scaleExp
    const radii = pendingRadii()
    placeSphere(inner.current, at, radii.inner / unit)
    placeSphere(outer.current, at, radii.outer / unit)
  })
  return (
    <>
      <FadeRings group={inner} />
      <FadeRings group={outer} opacity={OUTER_OPACITY} />
    </>
  )
}
