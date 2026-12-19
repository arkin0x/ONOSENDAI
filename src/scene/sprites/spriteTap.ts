/**
 * spriteTap.ts - the one tap target of every sprite light (scene/Sprites.tsx
 * mounts it; owner, 2026-12-19: "i want to be able to tap on sprites to see
 * something. probably a chip like shards").
 *
 * A sprite is the last thing a tap is for. Its reach is a fingertip round a
 * light of a few pixels, wider than a shard's box, so a light anywhere along
 * the ray would take taps meant for the thing behind or in front of it. It
 * takes a tap only when nothing else under that tap would: a shard, an
 * avatar, a chest, a coin, a star, a message, a hyperjump block, a port or
 * landfall dot, at any depth, has it first.
 *
 * - R3F asks it with the tap's own ray, at a press, a release and a click,
 *   never on a plain pointer move and never per frame; its answer is the
 *   light nearest the tap on screen (spritePick.ts), as one hit where that
 *   light stands;
 * - blocks in front of the light hide it (TapOccluder.tsx), and so does the
 *   planet (`hidden`);
 * - to the scene's other targets it claims nothing (`spriteTapJudge` answers
 *   null, and it is marked `yieldsToStops`): none of them gives way to it, a
 *   stop's dots are not ended by it (StopField nearestDot), a port dot is not
 *   kept from its tap by it (StopField opensUnderTap), and TERRAIN's question
 *   of every target (TapTarget tapClaimNearer: the block outline, Q, E, the
 *   captured mouse's press) never hears of it;
 * - the click takes the sprite the press was on: a press on anything else
 *   (a block the captured mouse mined) cannot become a sprite's by the click;
 * - in MAIN a tap is mining. The sprite counts only for a real tap (a finger,
 *   an uncaptured click), on the light itself (a tighter reach), and then
 *   TERRAIN mines nothing behind it (`spriteTakesPress`, asked by
 *   TerrainLayer for that press alone). With the mouse captured it takes
 *   nothing: that press mines at the cross.
 *
 * With no light drawn it returns before reading anything. A hit allocates
 * its one intersection, as every target's does; a miss allocates nothing.
 */

import { Vector3, type Camera, type Intersection, type Object3D, type Ray, type Raycaster } from 'three'
import type { FieldSprite } from './spriteField'
import { newLightPick, pickLight, PICK_HALO_MAX, PICK_HALO_MAX_MAIN, PICK_PAD_MAIN_MOUSE, PICK_PAD_MAIN_TOUCH, PICK_PAD_MOUSE, PICK_PAD_TOUCH } from './spritePick'
import { BLOCKS_TAPS, blockedNearer } from '../TapOccluder'
import { TAP_SLOP_PX, type TapClaim, type TapJudge } from '../TapTarget'

/** The userData `tapPriority` of the sprites' target: the last in line. */
export const SPRITE_TAP = 'sprite'
/** The userData `tapPriority` of the planet's body: ground, as blocks are. A sprite in front of it keeps its tap. */
export const GROUND_TAP = 'ground'

/** To every other target a sprite claims nothing: no shard, fog, avatar or block gives way to it (TapTarget.tsx TapJudge). */
export const spriteTapJudge = (_ray: unknown, _distance: number): TapClaim | null => null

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
  /** Whether a tap is mining now (MAIN). */
  main?: () => boolean
  /** Whether the mouse is captured (hooks/useMouseLock.ts). */
  locked?: () => boolean
}

/** As much of R3F's click as the target reads. */
export interface SpriteTapEvent {
  delta: number
  distance: number
  ray?: Ray
  object?: unknown
  eventObject?: unknown
  intersections: ReadonlyArray<{ object: { userData?: Record<string, unknown> }; distance: number }>
  stopPropagation: () => void
}

export interface SpriteTapTarget {
  /** The target's raycast (a mesh's `raycast`). */
  raycast: (this: Object3D, raycaster: Raycaster, intersects: Intersection[]) => void
  /** What the scene's other code reads of it (a mesh's `userData`). */
  userData: Record<string, unknown>
  /** The sprite the last ray met, or null. */
  picked: () => FieldSprite | null
  /**
   * The target's click: `taken` is handed the sprite, unless anything else under the tap would have it (see the head).
   * Not stopping propagation is how R3F lets a tap travel on. `claimed` tells the window's tap
   * (hooks/useCanvasTap.ts markSceneTapHandled) that this one meant something. `hidden` says whether a point
   * `distance` along the ray is behind the planet.
   */
  click: (taken: (s: FieldSprite) => void, claimed: () => void, hidden?: (ray: Ray, distance: number) => boolean) => (e: SpriteTapEvent) => void
}

/** How far along a ray the sprites' target has a light a tap would take, or null: `userData.spriteTapAt`. */
type SpriteTapAt = (raycaster: Raycaster) => number | null

export function spriteTapTarget(src: SpriteTapSource): SpriteTapTarget {
  const pick = newLightPick()
  // A finger's allowance or a mouse's: as the press said, since a click does not always say.
  let coarse = false
  let met: FieldSprite | null = null
  // The sprite the press was on: null for a press on none, undefined before any press was seen.
  let pressed: string | null | undefined

  /** The light under the ray, into `pick`; null for none, and in MAIN with the mouse captured. */
  const under = (raycaster: Raycaster): FieldSprite | null => {
    const n = src.count()
    if (!(n > 0)) return null
    const m = src.matrix()
    if (!m) return null
    const main = src.main?.() === true
    if (main && src.locked?.() === true) return null
    const v = src.view()
    const o = raycaster.ray.origin, d = raycaster.ray.direction
    // CSS pixels a world unit covers at a depth of one: half the view's height over the tangent of half its angle.
    const pxPerUnit = v.size.height * 0.5 * v.camera.projectionMatrix.elements[5]
    const pad = main ? (coarse ? PICK_PAD_MAIN_TOUCH : PICK_PAD_MAIN_MOUSE) : coarse ? PICK_PAD_TOUCH : PICK_PAD_MOUSE
    if (!pickLight(src.head, src.look, n, m, o.x, o.y, o.z, d.x, d.y, d.z, pxPerUnit, pad, pick, main ? PICK_HALO_MAX_MAIN : PICK_HALO_MAX)) return null
    if (!(pick.distance >= raycaster.near && pick.distance <= raycaster.far)) return null
    return src.spriteOf(pick.instance)
  }

  function raycast(this: Object3D, raycaster: Raycaster, intersects: Intersection[]): void {
    met = null
    if (!(src.count() > 0)) { pressed = null; return }
    const ev = src.view().internal?.lastEvent.current as PointerEvent | null | undefined
    const type = ev?.type
    // A wheel turn is a zoom, never a tap (as every target refuses it).
    if (type === 'wheel') return
    if (type === 'pointerdown') coarse = ev!.pointerType === 'touch' || ev!.pointerType === 'pen'
    const s = under(raycaster)
    if (type === 'pointerdown') pressed = s ? s.id : null
    if (!s) return
    met = s
    intersects.push({ distance: pick.distance, point: raycaster.ray.at(pick.distance, new Vector3()), object: this })
  }

  const at: SpriteTapAt = (raycaster) => (under(raycaster) ? pick.distance : null)

  const click: SpriteTapTarget['click'] = (taken, claimed, hidden) => (e) => {
    const s = met
    if (!s || e.delta > TAP_SLOP_PX) return
    // The press was on something else, or on nothing: this click is not a tap on the sprite.
    if (pressed !== undefined && pressed !== s.id) return
    // Blocks in front of it hide it, and the tap is theirs (TapOccluder.tsx).
    if (blockedNearer(e.intersections, e.distance)) return
    let ground = false
    for (const i of e.intersections) {
      const o = i.object
      if (o === e.object || o === e.eventObject || o.userData?.tapPriority === SPRITE_TAP) continue
      // Blocks behind it are ground: in MAIN the tap it takes mines nothing (spriteTakesPress), elsewhere they mean nothing.
      if (o.userData?.[BLOCKS_TAPS] === true) continue
      if (o.userData?.tapPriority === GROUND_TAP) { ground = true; continue }
      const judge = o.userData?.tapJudge as TapJudge | undefined
      // Anything else with a click of its own and no judge (a hyperjump block, a port or landfall dot, a pin): theirs, at any depth.
      if (!judge) return
      // A shard, an avatar, a chest, a coin, a star, a message: theirs where it would take the tap, at any depth, unless blocks hide it.
      if (!e.ray) return
      const claim = judge(e.ray, i.distance)
      if (claim && !blockedNearer(e.intersections, claim.distance)) return
    }
    // Over the planet: a light on its far side, or under the ground, is not seen.
    if (ground && e.ray && hidden?.(e.ray, e.distance)) return
    e.stopPropagation()
    claimed()
    taken(s)
  }

  return {
    raycast,
    click,
    picked: () => met,
    userData: { tapJudge: spriteTapJudge, tapPriority: SPRITE_TAP, yieldsToStops: true, spriteTapAt: at },
  }
}

/**
 * Whether a press in MAIN is a sprite's, so that it mines nothing (scene/TerrainLayer.tsx): only a real tap, one made
 * at a place on the screen (`at`: a finger, an uncaptured click), with a light on it nearer than the block `distance`
 * along `raycaster`'s ray (render units). Q, E and the captured mouse's press have no place of their own (`at` null)
 * and mine as if no sprite were there; the block outline never asks. `objects` are R3F's (`internal.interaction`).
 */
export function spriteTakesPress(at: unknown, raycaster: Raycaster, objects: ReadonlyArray<Object3D>, distance: number): boolean {
  if (at === null || at === undefined) return false
  for (const o of objects) {
    const ask = o.userData?.spriteTapAt as SpriteTapAt | undefined
    if (!ask) continue
    const d = ask(raycaster)
    if (d !== null && d < distance) return true
  }
  return false
}
