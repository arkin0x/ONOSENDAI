/**
 * spriteTap.ts - the one tap target of every sprite light (scene/Sprites.tsx
 * mounts it; owner, 2026-12-19: "i want to be able to tap on sprites to see
 * something. probably a chip like shards").
 *
 * It stands among the scene's tap targets as a shard's does (TapTarget.tsx),
 * so the rules already there decide whose tap it is:
 *
 * - R3F asks it with the tap's own ray, at a press, a release and a click,
 *   never on a plain pointer move and never per frame; its answer is the
 *   light nearest the tap on screen (spritePick.ts), as one hit where that
 *   light stands;
 * - the nearest thing under a tap wins: blocks in front of the light stop the
 *   tap before it (TapOccluder.tsx), and a shard or a chest met first takes it;
 * - it carries a `tapJudge`, so in MAIN a tap the sprite takes mines no block
 *   behind it (TerrainLayer's tapClaimNearer), a finger in VIEW on a sprite
 *   places no cursor (ViewTapLayer's opensUnder), and a fog gives way to it;
 * - a star, a coin or a message under the same tap keeps it, as it does
 *   from a shard.
 *
 * With no light drawn it returns before reading anything. A hit allocates
 * its one intersection, as every target's does; a miss allocates nothing.
 */

import { Vector3, type Camera, type Intersection, type Object3D, type Raycaster } from 'three'
import type { FieldSprite } from './spriteField'
import { newLightPick, pickLight, PICK_PAD_MOUSE, PICK_PAD_TOUCH } from './spritePick'
import { blockedNearer } from '../TapOccluder'
import { TAP_SLOP_PX, type TapClaim } from '../TapTarget'

/** A light is a thing in the place: its claim on a tap is where it stands, and solid (TapTarget.tsx TapJudge). */
export const spriteTapJudge = (_ray: unknown, distance: number): TapClaim => ({ distance, soft: false })

/** What the target reads at a tap: the lights the last frame drew, and the view they were drawn for. */
export interface SpriteTapSource {
  /** How many instances the last frame drew. */
  count: () => number
  /** Their places and looks (FieldOut head and look). */
  head: ArrayLike<number>
  look: ArrayLike<number>
  /** The matrix that takes the field's cells to the world, or null before the lights are mounted. */
  matrix: () => ArrayLike<number> | null
  /** Whose light an instance is (SpriteField.spriteOf). */
  spriteOf: (instance: number) => FieldSprite | null
  /** The view: R3F's store, as `get()` hands it over. */
  view: () => { camera: Camera; size: { height: number }; internal?: { lastEvent: { current: Event | null } } }
}

/** The sprite the last ray met, for the click that follows it. */
export interface SpritePicked { current: FieldSprite | null }

export function spriteTapRaycast(src: SpriteTapSource, picked: SpritePicked): (this: Object3D, raycaster: Raycaster, intersects: Intersection[]) => void {
  const pick = newLightPick()
  // A finger's allowance or a mouse's: as the press said, since a click does not always say.
  let coarse = false
  return function raycast(this: Object3D, raycaster: Raycaster, intersects: Intersection[]): void {
    picked.current = null
    const n = src.count()
    if (!(n > 0)) return
    const m = src.matrix()
    if (!m) return
    const v = src.view()
    const ev = v.internal?.lastEvent.current as PointerEvent | null | undefined
    // A wheel turn is a zoom, never a tap (as every target refuses it).
    if (ev?.type === 'wheel') return
    if (ev?.type === 'pointerdown') coarse = ev.pointerType === 'touch' || ev.pointerType === 'pen'
    const o = raycaster.ray.origin, d = raycaster.ray.direction
    // CSS pixels a world unit covers at a depth of one: half the view's height over the tangent of half its angle.
    const pxPerUnit = v.size.height * 0.5 * v.camera.projectionMatrix.elements[5]
    if (!pickLight(src.head, src.look, n, m, o.x, o.y, o.z, d.x, d.y, d.z, pxPerUnit, coarse ? PICK_PAD_TOUCH : PICK_PAD_MOUSE, pick)) return
    if (!(pick.distance >= raycaster.near && pick.distance <= raycaster.far)) return
    const s = src.spriteOf(pick.instance)
    if (!s) return
    picked.current = s
    intersects.push({ distance: pick.distance, point: raycaster.ray.at(pick.distance, new Vector3()), object: this })
  }
}

/** As much of R3F's click as the target reads. */
export interface SpriteTapEvent {
  delta: number
  distance: number
  intersections: ReadonlyArray<{ object: { userData?: Record<string, unknown> }; distance: number }>
  stopPropagation: () => void
}

/**
 * The target's click: the sprite the click's ray met is `taken`, unless the press was a drag, blocks in front of the
 * light hide it, or a mark under the same tap keeps it. Not stopping propagation is how R3F lets a tap travel on.
 * `claimed` tells the window's tap (hooks/useCanvasTap.ts markSceneTapHandled) that this one meant something.
 */
export function spriteTapClick(picked: SpritePicked, taken: (s: FieldSprite) => void, claimed: () => void): (e: SpriteTapEvent) => void {
  return (e) => {
    const s = picked.current
    if (!s || e.delta > TAP_SLOP_PX) return
    // Blocks in front of it hide it, and the tap is theirs (TapOccluder.tsx).
    if (blockedNearer(e.intersections, e.distance)) return
    // A star, a coin or a message under the same tap takes it: left to travel on to it, as a shard leaves it (TapTarget.tsx).
    if (e.intersections.some((i) => i.object.userData?.tapPriority === 'mark' && !blockedNearer(e.intersections, i.distance))) return
    e.stopPropagation()
    claimed()
    taken(s)
  }
}
