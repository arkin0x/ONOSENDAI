/**
 * AudioSphereGhost.tsx: hidden audio's two spheres on the placement ghost
 * (arkinox, 2026-10-23, step 3; owner, 2026-11-29: two spheres). Full volume
 * inside the inner one, which for a one-shot is the trigger zone, fading to
 * silence at the outer one. Each is three rings on the axes, FADE START's
 * blue and FADE END's red (owner, 2026-12-10; lib/palette FADE_START,
 * FADE_END), following the ghost and resized every frame from the stores: the
 * FADE START and FADE END steppers, the height and the zoom (one scene unit
 * is 2^scaleExp gibsons, so a ring's radius in gibsons is the number on its
 * card). There is no ring turned to face the camera: it was never the
 * sphere's outline under perspective, so it read as a fourth ring of another
 * size (owner, 2026-12-10). Each is held at its cap wherever it lands (owner,
 * 2026-12-03: lib/audioItem fadeCap, about the distance from the region's
 * centre to a corner, and fadeEndCap, a tenth more), so either may reach past
 * the walls. Explained in the legend.
 */

import { useEffect, useMemo, useRef, type Ref } from 'react'
import { useFrame } from '@react-three/fiber'
import { Vector3, type Camera, type Group } from 'three'
import { placingSpheres } from '../lib/audioItem'
import { FADE_END, FADE_START } from '../lib/palette'
import { deployPoint } from '../lib/space'
import { buildAt, buildStepOf } from '../lib/buildCursor'
import { useCyberspace } from '../store/useCyberspace'
import { useShards } from '../store/useShards'
import { outlineLines, outlineMaterial, sizeOutline } from './hiddenParts'
import { NO_BLOOM_BLEND } from './shardFaces'

/** Segments round each ring. */
export const RING_SEGMENTS = 96

/** The three axis planes the rings lie in: xy, xz and yz (0 x, 1 y, 2 z). */
const PLANES: ReadonlyArray<readonly [0 | 1 | 2, 0 | 1 | 2]> = [[0, 1], [0, 2], [1, 2]]

/**
 * A unit sphere's three rings as line segments (six numbers each), ring by
 * ring in PLANES' order, RING_SEGMENTS to a ring. Every point is one unit from
 * the centre, so a group scaled by r draws rings of radius r.
 */
export function ringSegments(): Float32Array {
  const out = new Float32Array(PLANES.length * RING_SEGMENTS * 6)
  let k = 0
  for (const [a, b] of PLANES) {
    for (let i = 0; i < RING_SEGMENTS; i++) {
      for (const t of [i, i + 1]) {
        const angle = (t / RING_SEGMENTS) * Math.PI * 2
        const p = [0, 0, 0]
        p[a] = Math.cos(angle)
        p[b] = Math.sin(angle)
        out.set(p, k)
        k += 3
      }
    }
  }
  return out
}

const RINGS = ringSegments()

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
  if (c && c.pending === pending && c.cursor === buildAt(cs) && c.step === step && c.height === height) return c.radii
  const radii = placingSpheres(pending.audio, deployPoint(buildAt(cs), step, height), height, step)
  placing = { pending, cursor: buildAt(cs), step, height, radii }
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

/**
 * The rings' opacity on the sound being placed, FADE START's and FADE END's;
 * the world's are dimmer (AudioSpheres WORLD_OPACITY). The red a touch under
 * the blue, so over bright blocks it reads as a line and not a glow (review
 * of #1221).
 */
export const GHOST_OPACITY: Record<FadeSphere, number> = { start: 0.85, end: 0.65 }

/**
 * The rings' width on screen, CSS pixels at any distance: wide enough that
 * the blue and the red hold over white, orange and teal blocks, where a
 * one-pixel line went pale (owner, 2026-12-10). The world's are thinner
 * (AudioSpheres WORLD_RING_PX).
 */
export const RING_PX = 2

/** Which sphere a set of rings draws, by its colour: FADE START's blue or FADE END's red. */
export type FadeSphere = 'start' | 'end'

/** Each sphere's colour (lib/palette). */
export const SPHERE_COLOUR: Record<FadeSphere, string> = { start: FADE_START, end: FADE_END }

/**
 * A unit sphere drawn as three rings on the axes, in its sphere's colour
 * (`sphere`), `px` CSS pixels wide on screen (hiddenParts outlineLines, as
 * every outline), glowing unless `glow` is off. One object, one draw. The caller places and scales the
 * group, by the radius in scene units. Also the world's spheres
 * (AudioSpheres.tsx). Named for its sphere (`fade-start-rings`,
 * `fade-end-rings`), so a probe or a test can find it.
 */
export function FadeRings({ group, sphere, opacity = GHOST_OPACITY[sphere], px = RING_PX, glow = true }: { group?: Ref<Group>; sphere: FadeSphere; opacity?: number; px?: number; glow?: boolean }): JSX.Element {
  const lines = useMemo(() => {
    const material = outlineMaterial({ color: SPHERE_COLOUR[sphere], opacity, px })
    // `glow` off: blended so the bloom passes the line by (shardFaces NO_BLOOM_BLEND), a plain line in its colour.
    if (!glow) Object.assign(material, NO_BLOOM_BLEND)
    return outlineLines(RINGS, material)
  }, [sphere, opacity, px, glow])
  useEffect(() => () => { lines.geometry.dispose(); lines.material.dispose() }, [lines])
  // The width is in CSS pixels: the material is told the canvas's size (a no-op while it holds).
  useFrame((state) => sizeOutline(lines.material, state.size))
  return (
    <group ref={group} name={`fade-${sphere}-rings`}>
      <primitive object={lines} />
    </group>
  )
}

/** Put one sphere's group at the landing point, its radius `radius` scene units, hidden at 0. */
export function placeSphere(g: Group | null, at: readonly [number, number, number], radius: number): void {
  if (!g) return
  g.position.set(at[0], at[1], at[2])
  g.visible = radius > 0
  g.scale.setScalar(Math.max(1e-6, radius))
}

/** Rings under this many CSS pixels across are not drawn: zoomed far out they would be a speck on the landing point. */
export const MIN_RING_PX = 2

const centre = new Vector3()
const scale = new Vector3()

/**
 * How many CSS pixels across a sphere's rings are on screen: its group's
 * radius in the scene, seen from `camera` on a canvas `height` CSS pixels
 * tall (perspective by its distance and field of view; orthographic by its
 * zoom and frustum).
 */
export function ringsAcrossPx(g: Group, camera: Camera, height: number): number {
  g.getWorldPosition(centre)
  g.getWorldScale(scale)
  const r = scale.x
  const cam = camera as Camera & { isPerspectiveCamera?: boolean; isOrthographicCamera?: boolean; fov: number; zoom: number; top: number; bottom: number }
  if (cam.isOrthographicCamera) return (2 * r * cam.zoom * height) / Math.max(1e-9, cam.top - cam.bottom)
  const dist = Math.max(1e-9, camera.getWorldPosition(new Vector3()).distanceTo(centre))
  return (2 * r * height) / (2 * dist * Math.tan(((cam.fov ?? 50) * Math.PI) / 360))
}

export function AudioSphereGhost({ landingAt }: { landingAt: () => [number, number, number] }): JSX.Element {
  const inner = useRef<Group>(null)
  const outer = useRef<Group>(null)
  useFrame(({ camera, size }) => {
    const at = landingAt()
    const unit = 2 ** useCyberspace.getState().scaleExp
    const radii = pendingRadii()
    placeSphere(inner.current, at, radii.inner / unit)
    placeSphere(outer.current, at, radii.outer / unit)
    // Zoomed far out, a sphere under MIN_RING_PX across stands down, as the world's do past the zooms their notes show at.
    for (const g of [inner.current, outer.current]) if (g?.visible && ringsAcrossPx(g, camera, size.height) < MIN_RING_PX) g.visible = false
  })
  return (
    <>
      <FadeRings group={inner} sphere="start" />
      <FadeRings group={outer} sphere="end" />
    </>
  )
}
