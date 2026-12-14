/**
 * StarredMarks.tsx - your Starred Places, standing in the scene.
 *
 * arkinox, 2026-10-07: "I want to see a star in the actual scene if a starred
 * place is in view ... the same technique as the bitcoin B for cashu messages,
 * but a starred place doesn't need the spinning cube, just a small glowing
 * star." So each place is drawn the way a coin is (WorldMessages.tsx): placed
 * with itemCentre against the anchor's aligned origin, culled past the same
 * reach, with a TapTarget over it that wins over a shard's box (TapTarget.tsx).
 *
 * It is a size in the world, not on screen (arkinox, 2026-12-10: "stars
 * should not be the same size regardless of distance ... this star is about
 * 25nm away and it shouldnt even be visible at this distance"): one gibson
 * across at every zoom, a coin's size, so it shrinks with distance as
 * everything round it does, and it fades out with the fog, gone half way
 * from the fog's start to its end counted in gibsons, its name with it, so
 * zoomed out it is gone (arkinox, 2026-12-11, of a star filling the cursor at
 * 2^84: "I thought we gave them a definite size and fade out"; lib/starMark.ts
 * has the rule). While it shows clearly its tap target is a fingertip at
 * least, the star itself once that is larger; faint in the fog, or a speck, it takes
 * no taps, and the Earth pin keeps its own name (useStarsShown, EarthPin
 * starNamesPin). Standing in the starred cell itself, the eye is inside the
 * tap box and its front faces miss: a known low, left so (review of #1215: a
 * box hit from inside would take every tap round you). What stands
 * there is a small filled star with a soft glow behind it, both facing you,
 * breathing slowly (a gentle pulse and a little twinkle of the glow, each star
 * at its own phase so a field of them does not throb in step). Under
 * prefers-reduced-motion the star holds still.
 *
 * Over it, its nickname or the name it was starred under, as a small label in
 * the star's yellow, a few pixels clear of the star at any distance as every
 * world label stands over what it names (WorldLabel `clear`); a place known only by its shortened axes stays a bare
 * star (lib/starred.ts sceneLabel). A tap opens the place's card
 * (StarredPlaceCard.tsx), as a tap on a coin opens the coin.
 *
 * Only the plane being looked at: a place in ideaspace is not drawn while you
 * look at dataspace, as with every hidden item.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'
import { useFrame } from '@react-three/fiber'
import { Billboard } from '@react-three/drei'
import { BufferGeometry, CanvasTexture, Float32BufferAttribute, Shape, ShapeGeometry, type Fog, type Group, type LineBasicMaterial, type Mesh, type MeshBasicMaterial } from 'three'
import { GRID_RADIUS, type ViewAxes } from '../lib/space'
import { placedStars, sceneLabel, type StarredPlace } from '../lib/starred'
import { alignedOrigin, useCyberspace } from '../store/useCyberspace'
import { useStarred } from '../store/useStarred'
import { WorldLabel } from './WorldLabel'
import { TapTarget } from './TapTarget'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { useDrawReach } from './buildZoom'
import { ADDITIVE_OFF_FACES, ADDITIVE_OVER_FACES } from './shardFaces'
import { TAP_PX, starShareAt, starShownNext, starSide } from '../lib/starMark'

/** The reach the hidden messages are drawn to, in cells. The pin reads it
 * to know whether a star stands under it (EarthPin.tsx starNamesPin). */
export const STAR_REACH = GRID_RADIUS * 8
/** How a place is told apart among the stars: its plane and its text. */
export function starKey(place: Pick<StarredPlace, 'plane' | 'input'>): string {
  return `${place.plane}:${place.input}`
}

/**
 * The stars that count as shown right now (lib/starMark.ts starShownNext), by
 * starKey: the Earth pin defers its name only to one of these (EarthPin
 * starNamesPin). Written only as a star comes into sight or leaves it.
 */
export const useStarsShown = create<{ shown: ReadonlySet<string> }>(() => ({ shown: new Set() }))

function markShown(key: string, on: boolean): void {
  const was = useStarsShown.getState().shown
  if (was.has(key) === on) return
  const next = new Set(was)
  if (on) next.add(key); else next.delete(key)
  useStarsShown.setState({ shown: next })
}

/** The star's yellow: the chip's, lit. */
export const STAR_YELLOW = '#ffd84d'
/** The glow behind it, as a multiple of the star. */
const GLOW = 2.6
/**
 * How opaque the glow is. It draws additively and outside tone mapping, so
 * the scene's bloom picks it up too, and at 0.55 still (0.4 to 0.65 breathing)
 * it swamped the star's points and the label under it: "Can you back it off
 * 50%?" (arkinox, 2026-10-08). Each is half of what it was. Still, under
 * prefers-reduced-motion, it holds at GLOW_REST; otherwise it breathes from
 * GLOW_BASE to GLOW_BASE + GLOW_SWING.
 */
export const GLOW_REST = 0.275
export const GLOW_BASE = 0.2
export const GLOW_SWING = 0.125
/** The star's fill and outline opacity, whole. */
const FILL_OPACITY = 0.95
const EDGE_OPACITY = 0.9
/** The shape its name stands clear of, for a star `side` across: its points at the top of its pulse. */
function starClear(side: number): { shape: { radius: number; height: number } } {
  return { shape: { radius: (side / 2) * 1.07, height: (side / 2) * 1.07 } }
}

/** A five-pointed star one unit across, point up. */
function starShape(): Shape {
  const s = new Shape()
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 0.5 : 0.21
    const a = Math.PI / 2 + (i * Math.PI) / 5
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    if (i === 0) s.moveTo(x, y)
    else s.lineTo(x, y)
  }
  s.closePath()
  return s
}

// Shared by every star: one fill, one outline, one glow texture.
let shared: { fill: ShapeGeometry; edge: BufferGeometry; glow: CanvasTexture | null } | null = null
function sharedGeometry(): NonNullable<typeof shared> {
  if (shared) return shared
  const shape = starShape()
  const pts = shape.getPoints()
  const edge = new BufferGeometry()
  edge.setAttribute('position', new Float32BufferAttribute(pts.flatMap((p) => [p.x, p.y, 0.001]), 3))
  let glow: CanvasTexture | null = null
  try {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')
    if (g) {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
      grad.addColorStop(0, 'rgba(255, 216, 77, 0.9)')
      grad.addColorStop(0.35, 'rgba(255, 216, 77, 0.35)')
      grad.addColorStop(1, 'rgba(255, 216, 77, 0)')
      g.fillStyle = grad
      g.fillRect(0, 0, 64, 64)
      glow = new CanvasTexture(c)
    }
  } catch { /* no canvas: the star goes without its glow */ }
  shared = { fill: new ShapeGeometry(shape), edge, glow }
  return shared
}

function phaseOf(key: string): number {
  let h = 0
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0
  return ((h >>> 0) % 628) / 100
}

/** One half of a star's glow: its opacity and its slow turn this frame. */
function setGlow(halo: Mesh | null, opacity: number, turn: number): void {
  if (!halo) return
  ;(halo.material as MeshBasicMaterial).opacity = opacity
  halo.rotation.z = turn
}

interface MarkProps {
  at: [number, number, number]
  /** The zoom, 2^scaleExp: the star is one gibson across (lib/starMark.ts starSide) and fades by its distance in gibsons. */
  scaleExp: number
  phase: number
  still: boolean
  /** How much of it shows this frame, written here for its name to read (WorldLabel `fade`). */
  share: { current: number }
  /** Called when it comes to count as shown or stops (lib/starMark.ts starShownNext): its tap target stands only while it does. */
  onShown: (shown: boolean) => void
}

function StarMark({ at, scaleExp, phase, still, share, onShown }: MarkProps): JSX.Element {
  const group = useRef<Group>(null)
  const fill = useRef<MeshBasicMaterial>(null)
  const edge = useRef<LineBasicMaterial>(null)
  const shown = useRef(false)
  // The glow, twice: over open space and over rock or a face, split by the stencil (shardFaces.ts ADDITIVE_OFF_FACES).
  const glow = useRef<Mesh>(null)
  const glowOver = useRef<Mesh>(null)
  const geo = sharedGeometry()

  useFrame((state) => {
    const g = group.current
    if (!g) return
    // Faded with the fog, by its distance from the eye in gibsons (lib/starMark.ts starShareAt); the scene's one Fog, moved every frame (Scene.tsx SceneFog).
    const fog = state.scene.fog as Fog | null
    const k = fog && 'far' in fog ? starShareAt(state.camera.position.distanceTo(g.position), scaleExp, fog.near, fog.far) : 1
    share.current = k
    g.userData.starShare = k
    g.visible = k > 0
    const now = starShownNext(shown.current, k)
    if (shown.current !== now) {
      shown.current = now
      onShown(now)
    }
    if (k <= 0) return
    const t = state.clock.elapsedTime
    const pulse = still ? 1 : 1 + 0.07 * Math.sin(t * 2.2 + phase)
    // A size in the world: one gibson at every zoom (starSide), a coin's size.
    g.scale.setScalar(starSide(scaleExp) * pulse)
    if (fill.current) fill.current.opacity = FILL_OPACITY * k
    if (edge.current) edge.current.opacity = EDGE_OPACITY * k
    const opacity = (still ? GLOW_REST : GLOW_BASE + GLOW_SWING * (0.5 + 0.5 * Math.sin(t * 1.6 + phase * 1.7))) * k
    const turn = still ? 0 : 0.12 * Math.sin(t * 0.9 + phase)
    setGlow(glow.current, opacity, turn)
    setGlow(glowOver.current, opacity, turn)
  })

  return (
    <group ref={group} position={at} userData-starMark>
      <Billboard>
        {geo.glow && (
          <>
            <mesh ref={glow} scale={GLOW} renderOrder={1}>
              <planeGeometry args={[1, 1]} />
              <meshBasicMaterial map={geo.glow} transparent opacity={GLOW_REST} depthWrite={false} toneMapped={false} {...ADDITIVE_OFF_FACES} />
            </mesh>
            <mesh ref={glowOver} scale={GLOW} renderOrder={1}>
              <planeGeometry args={[1, 1]} />
              <meshBasicMaterial map={geo.glow} transparent opacity={GLOW_REST} depthWrite={false} toneMapped={false} {...ADDITIVE_OVER_FACES} />
            </mesh>
          </>
        )}
        <mesh geometry={geo.fill} renderOrder={2}>
          <meshBasicMaterial ref={fill} color={STAR_YELLOW} transparent opacity={FILL_OPACITY} depthWrite={false} toneMapped={false} />
        </mesh>
        <lineLoop geometry={geo.edge} renderOrder={3}>
          <lineBasicMaterial ref={edge} color="#fff3c0" transparent opacity={EDGE_OPACITY} depthWrite={false} toneMapped={false} />
        </lineLoop>
      </Billboard>
    </group>
  )
}

/** One place: its star, its name over it, and its tap target while it shows. */
function StarPlace({ place, at, scaleExp, phase, still }: { place: StarredPlace; at: [number, number, number]; scaleExp: number; phase: number; still: boolean }): JSX.Element {
  const share = useRef(0)
  const [shown, setShown] = useState(false)
  const words = sceneLabel(place)
  const key = starKey(place)
  const side = starSide(scaleExp)
  const clear = useMemo(() => starClear(side), [side])
  useEffect(() => {
    markShown(key, shown)
    return () => markShown(key, false)
  }, [key, shown])
  return (
    <group>
      <StarMark at={at} scaleExp={scaleExp} phase={phase} still={still} share={share} onShown={setShown} />
      {words && <WorldLabel text={words} color={STAR_YELLOW} at={at} align="center" px={11} clear={clear} fade={share} />}
      {/* A speck under a few pixels takes no taps either (`minVisible`), asked at the tap itself, so nothing flickers. */}
      {shown && <TapTarget px={TAP_PX} side={side} minVisible at={at} onTap={() => useStarred.getState().select(place)} />}
    </group>
  )
}

export function StarredMarks({ axes }: { axes: ViewAxes }): JSX.Element | null {
  const places = useStarred((s) => s.places)
  const anchor = useCyberspace((s) => s.anchor)
  const anchorPlane = useCyberspace((s) => s.anchorPlane)
  const scaleExp = useCyberspace((s) => s.scaleExp)
  const still = useReducedMotion()

  // As far as the fog's end needs (buildZoom.ts).
  const reach = useDrawReach((s) => Math.max(STAR_REACH, s.reach))
  const placed = useMemo(
    () => placedStars(places, alignedOrigin(anchor, scaleExp), anchorPlane, scaleExp, axes, reach),
    [places, anchor, anchorPlane, scaleExp, axes, reach],
  )

  if (placed.length === 0) return null
  return (
    <>
      {placed.map(({ place, at }) => {
        const key = starKey(place)
        return <StarPlace key={key} place={place} at={at} scaleExp={scaleExp} phase={phaseOf(key)} still={still} />
      })}
    </>
  )
}
