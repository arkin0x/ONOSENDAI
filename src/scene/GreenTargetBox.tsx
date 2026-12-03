/**
 * GreenTargetBox.tsx: the tour's "go here" mark, one component for both places
 * the tour sends a newcomer (owner, 2026-11-23: "make the acceptable movement
 * target a small region denoted by a green box similar to the first green box
 * ... and don't obscure it with a white sphere. However, I like the green ring
 * and green beam above it ... make the original green box outlines from step 1
 * be the same green as the ring/beam. Put the ring and beam around the first
 * green box from step 1, and around this target's green box").
 *
 *   - a green outline cube: the region that counts, always;
 *   - while the step that sends the player there waits ('guiding'): a level
 *     green ring round it at half its height, clear of its corners, a beam
 *     of the same green from the cube's top straight up, and a ring that
 *     pings outward. Once the step is done only the outline stays, so a ring
 *     never sweeps across the camera on the later steps.
 * Nothing solid: the outline is lines, and nothing here writes depth, so the
 * cursor and the avatar inside the cube always show through (the white
 * diamond that used to stand on the course target hid the cursor). The beam
 * starts at the cube's top, so it never crosses the cube's inside. Nothing
 * can be tapped (every raycast is off).
 *
 * Every part draws after the world's shard faces (TARGET_BOX_ORDER), so the
 * course under the cube never paints over it (owner's iPad, 2026-12-02: the
 * start square hid the box). A shard's opaque face writes its colour over
 * whatever was drawn before it wherever it is behind that thing on screen,
 * because what was drawn first wrote no depth to stop it. The outline used
 * to draw first of all (order -1), so it lost wherever the start square was
 * behind it on screen, which is any view from above the square; and the ring,
 * beam and ping drew at the faces' own order, where three sorts by each
 * object's middle, so which drew first hung on where the camera stood. Drawn after,
 * the depth the faces wrote decides, so the box hides only behind what is
 * really in front of it. The beam and the ping need it too: their stencil
 * split reads the faces' mark, which is there only once the faces are drawn.
 *
 * Drawn in gibsons: the parent places it at the cube's middle, scaled so one
 * unit is a gibson, and turned so its up is cyberspace +Y.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BoxGeometry, EdgesGeometry, type Group, type Mesh, type MeshBasicMaterial, type Quaternion } from 'three'
import { OFF_FACES, OVER_FACES } from './ClipWalls'
import { ADDITIVE_OFF_FACES, ADDITIVE_OVER_FACES } from './shardFaces'

/**
 * Where every part of the box draws: after every shard face, opaque (0) or
 * see-through (shardFaces.ts TRANSLUCENT_ORDER), their dots (DOTS_ORDER) and
 * the overlays over them (OVERLAY_ORDER), with the world's other outlines
 * (RoomOutline, the region boxes), and before the cursor (10), so it never
 * hides the cursor either.
 */
export const TARGET_BOX_ORDER = 9

/**
 * Each part's depth settings: tested against the depth the faces wrote (so a
 * thing really in front still hides it), writing none (so nothing inside the
 * cube is hidden by it). Spread onto every material below.
 */
export const TARGET_BOX_DEPTH = { depthTest: true, depthWrite: false } as const

/** The ring, the beam and the cube's outline: spring green, apart from every colour already on the course. */
export const TARGET_GREEN = '#2bff88'
/** How far above the cube's top the beam reaches, in gibsons, at least. */
const BEAM_MIN = 16
/** One ping outward, in seconds. */
const PING_S = 1.6
/** Off the raycaster: nothing here is a thing to tap. */
const noRaycast = (): void => {}

/** The ring's radius for a cube of `side` gibsons: past its corners (half the diagonal of its face is 0.71 of a side). */
export function ringRadius(side: number): number {
  return side * 0.8
}

/** The beam's thickness for a cube of `side` gibsons, and how far it reaches past the cube's top. */
export function beamOf(side: number): { radius: number; length: number } {
  return { radius: Math.max(0.12, side * 0.05), length: Math.max(BEAM_MIN, side * 2) }
}

export interface GreenTargetBoxProps {
  /** The cube's middle, in render cells. */
  centre: [number, number, number]
  /** Render cells to a gibson. */
  scale: number
  /** Stands its up on cyberspace +Y. */
  turn: Quaternion
  /** The cube's side, in gibsons. */
  side: number
  /** The step that sends the player here is waiting: the beam and the ping too. */
  guiding: boolean
  /** A name for the group, for tests and the scene's inspector. */
  name: string
}

export function GreenTargetBox({ centre, scale, turn, side, guiding, name }: GreenTargetBoxProps): JSX.Element {
  const edges = useMemo(() => {
    const box = new BoxGeometry(side, side, side)
    const e = new EdgesGeometry(box)
    box.dispose()
    return e
  }, [side])
  useEffect(() => () => edges.dispose(), [edges])
  const ring = ringRadius(side)
  const beam = beamOf(side)
  const tube = Math.max(0.05, side * 0.008)
  const pings = useRef<Array<Mesh | null>>([])
  const group = useRef<Group>(null)
  useFrame(({ clock }) => {
    // Still while hidden, here or by the parent that stands it down inside the cube.
    const g = group.current
    if (!guiding || !g || !g.visible || g.parent?.visible === false) return
    const k = (clock.getElapsedTime() % PING_S) / PING_S
    for (const m of pings.current) {
      if (!m) continue
      m.scale.setScalar(1 + 0.8 * k)
      ;(m.material as MeshBasicMaterial).opacity = 0.85 * (1 - k)
    }
  })
  return (
    <group ref={group} name={name} position={centre} scale={scale} quaternion={turn}>
      {/* The region that counts: lines only, depth never written, drawn after the course's faces and before the cursor. */}
      <lineSegments geometry={edges} raycast={noRaycast} renderOrder={TARGET_BOX_ORDER}>
        <lineBasicMaterial color={TARGET_GREEN} toneMapped={false} transparent opacity={0.95} {...TARGET_BOX_DEPTH} />
      </lineSegments>
      {guiding && (
        <>
          <mesh rotation={[Math.PI / 2, 0, 0]} raycast={noRaycast} renderOrder={TARGET_BOX_ORDER}>
            <torusGeometry args={[ring, tube * 1.5, 8, 64]} />
            <meshBasicMaterial color={TARGET_GREEN} toneMapped={false} transparent opacity={0.9} {...TARGET_BOX_DEPTH} />
          </mesh>
          {/* The beam and the ping, translucent, each twice split by the stencil (ClipWalls OFF_FACES / OVER_FACES):
              over a shard face or rock the face keeps its alpha tag, so the bloom never blows the course's slabs out behind them.
              The beam is light: added off the faces and over them alike (shardFaces.ts ADDITIVE_OFF_FACES / ADDITIVE_OVER_FACES). */}
          {[ADDITIVE_OFF_FACES, ADDITIVE_OVER_FACES].map((split, i) => (
            <mesh key={`beam-${i}`} position={[0, side / 2 + beam.length / 2, 0]} raycast={noRaycast} renderOrder={TARGET_BOX_ORDER}>
              <cylinderGeometry args={[beam.radius, beam.radius, beam.length, 12, 1, true]} />
              <meshBasicMaterial color={TARGET_GREEN} toneMapped={false} transparent opacity={0.6} {...TARGET_BOX_DEPTH} {...split} />
            </mesh>
          ))}
          {[OFF_FACES, OVER_FACES].map((split, i) => (
            <mesh key={`ping-${i}`} raycast={noRaycast} renderOrder={TARGET_BOX_ORDER} rotation={[Math.PI / 2, 0, 0]} ref={(m) => { pings.current[i] = m }}>
              <torusGeometry args={[ring, tube, 6, 64]} />
              <meshBasicMaterial color={TARGET_GREEN} toneMapped={false} transparent opacity={0.85} {...TARGET_BOX_DEPTH} {...split} />
            </mesh>
          ))}
        </>
      )}
    </group>
  )
}
