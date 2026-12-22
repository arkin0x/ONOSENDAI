/**
 * spriteTap.ts - the one tap target of every sprite light, for a finger or a
 * pen (scene/Sprites.tsx mounts it; owner, 2026-12-19: "i want to be able to
 * tap on sprites to see something. probably a chip like shards"). A mouse's
 * click is decided at its press, in sprites/spritePress.ts: this target
 * answers no ray of a mouse's press or click.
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
 *   cannot become a sprite's by the click.
 *   Only R3F's own ray is a press or a click: TERRAIN's rays (the outline's,
 *   a few times a second while a finger is still down) leave that memory be;
 * - in MAIN a tap is mining. The sprite counts only for a tap on the light
 *   itself (a tighter reach), and then TERRAIN mines nothing behind it
 *   (`spriteTakesPress`, asked by TerrainLayer for that press alone, and
 *   answering as the click will: where the click leaves the tap to something
 *   else, the press mines as if no sprite were there).
 *
 * With no light drawn it returns before reading anything. A hit allocates
 * its one intersection, as every target's does; a miss allocates nothing.
 */

import { Vector3, type Camera, type Intersection, type Object3D, type Ray, type Raycaster } from 'three'
import type { FieldSprite } from './spriteField'
import { newLightPick, pickLight, PICK_HALO_MAX, PICK_HALO_MAX_MAIN, PICK_PAD_MAIN_TOUCH, PICK_PAD_TOUCH } from './spritePick'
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
  /** Each light's brightness in its fourth float (FieldOut tail): one all but out takes no tap. */
  tail?: ArrayLike<number>
  /** The matrix that takes the field's cells to the world, or null before the lights are mounted. */
  matrix: () => ArrayLike<number> | null
  /** Whose light an instance is (SpriteField.spriteOf). */
  spriteOf: (instance: number) => FieldSprite | null
  /** The view: R3F's store, as `get()` hands it over. */
  view: () => { camera: Camera; size: { height: number }; raycaster?: unknown; internal?: { lastEvent: { current: Event | null } } }
  /** Whether a point `distance` along a ray is behind the planet or under its ground (StopField behindEarth): a light there is not seen. */
  hidden?: (ray: Ray, distance: number) => boolean
  /** Whether a tap is mining now (MAIN). */
  main?: () => boolean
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
   * (hooks/useCanvasTap.ts markSceneTapHandled) that this one meant something.
   */
  click: (taken: (s: FieldSprite) => void, claimed: () => void) => (e: SpriteTapEvent) => void
}

/** How far along a ray the sprites' target has a light a tap would take, or null: `userData.spriteTapAt`. */
type SpriteTapAt = (raycaster: Raycaster) => number | null

export function spriteTapTarget(src: SpriteTapSource): SpriteTapTarget {
  const pick = newLightPick()
  // Whether the last press was a finger's or a pen's: as the press said, since a click does not always say.
  let finger = true
  let met: FieldSprite | null = null
  // The sprite the press was on: null for a press on none, undefined before any press was seen.
  let pressed: string | null | undefined

  /** The light under the ray, into `pick`; null for none, and for a mouse's. */
  const under = (raycaster: Raycaster): FieldSprite | null => {
    if (!finger) return null
    const n = src.count()
    if (!(n > 0)) return null
    const m = src.matrix()
    if (!m) return null
    const main = src.main?.() === true
    const v = src.view()
    const o = raycaster.ray.origin, d = raycaster.ray.direction
    // CSS pixels a world unit covers at a depth of one: half the view's height over the tangent of half its angle.
    const pxPerUnit = v.size.height * 0.5 * v.camera.projectionMatrix.elements[5]
    const pad = main ? PICK_PAD_MAIN_TOUCH : PICK_PAD_TOUCH
    if (!pickLight(src.head, src.look, n, m, o.x, o.y, o.z, d.x, d.y, d.z, pxPerUnit, pad, pick, main ? PICK_HALO_MAX_MAIN : PICK_HALO_MAX, src.tail)) return null
    if (!(pick.distance >= raycaster.near && pick.distance <= raycaster.far)) return null
    // Behind the planet, or under its ground: not seen, so not there.
    if (src.hidden?.(raycaster.ray, pick.distance) === true) return null
    return src.spriteOf(pick.instance)
  }

  function raycast(this: Object3D, raycaster: Raycaster, intersects: Intersection[]): void {
    if (!(src.count() > 0)) { met = null; pressed = null; return }
    const v = src.view()
    // R3F's own ray is the pointer's: a press, a release, a click. Any other caller's (TERRAIN asks every target with
    // the cross's ray for its outline, also between a finger's press and its click) is a question, and what the press
    // was on and what the click's ray met are not its to change.
    const own = raycaster === v.raycaster
    if (own) met = null
    const ev = v.internal?.lastEvent.current as PointerEvent | null | undefined
    const type = ev?.type
    // A wheel turn is a zoom, never a tap (as every target refuses it).
    if (type === 'wheel') return
    if (own && type === 'pointerdown') finger = ev!.pointerType !== 'mouse'
    const s = under(raycaster)
    if (own && type === 'pointerdown') pressed = s ? s.id : null
    if (!s) return
    if (own) met = s
    intersects.push({ distance: pick.distance, point: raycaster.ray.at(pick.distance, new Vector3()), object: this })
  }

  const at: SpriteTapAt = (raycaster) => (under(raycaster) ? pick.distance : null)

  const click: SpriteTapTarget['click'] = (taken, claimed) => (e) => {
    const s = met
    if (!s || e.delta > TAP_SLOP_PX) return
    // The press was on something else, or on nothing: this click is not a tap on the sprite.
    if (pressed !== undefined && pressed !== s.id) return
    // Blocks in front of it hide it, and the tap is theirs (TapOccluder.tsx).
    if (blockedNearer(e.intersections, e.distance)) return
    for (const i of e.intersections) {
      const o = i.object
      if (o === e.object || o === e.eventObject || o.userData?.tapPriority === SPRITE_TAP) continue
      // Blocks behind it are ground: in MAIN the tap it takes mines nothing (spriteTakesPress), elsewhere they mean nothing.
      if (o.userData?.[BLOCKS_TAPS] === true) continue
      // So is the planet's body: a light behind or under it was never met (`hidden`).
      if (o.userData?.tapPriority === GROUND_TAP) continue
      const judge = o.userData?.tapJudge as TapJudge | undefined
      // Anything else with a click of its own and no judge (a hyperjump block, a port or landfall dot, a pin): theirs, at any depth.
      if (!judge) return
      // A shard, an avatar, a chest, a coin, a star, a message: theirs where it would take the tap, at any depth, unless blocks hide it.
      if (!e.ray) return
      const claim = judge(e.ray, i.distance)
      if (claim && !blockedNearer(e.intersections, claim.distance)) return
    }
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

const pressHits: Intersection[] = []

/**
 * Whether anything under `raycaster`'s ray but a sprite, the blocks and the planet's body would take the tap, asked as
 * R3F asks it: each thing's own raycast, and its judge. Something with a click and no judge (a hyperjump block, a dot)
 * at any depth; a shard, a person or a chest where it claims the tap nearer than `hidden`, how far off the blocks hide
 * what is behind them (render units; Infinity for none). With `front` (a mouse's press, how far off its sprite is),
 * only what is nearer than that takes it, whatever it is. `objects` are R3F's (`internal.interaction`).
 */
export function othersTake(raycaster: Raycaster, objects: ReadonlyArray<Object3D>, hidden: number, front = Infinity): boolean {
  for (const o of objects) {
    const data = o.userData
    if (data?.spriteTapAt || data?.[BLOCKS_TAPS] === true || data?.tapPriority === GROUND_TAP) continue
    pressHits.length = 0
    o.raycast(raycaster, pressHits)
    if (pressHits.length === 0) continue
    const judge = data?.tapJudge as TapJudge | undefined
    let theirs = !judge && pressHits.some((h) => h.distance < front)
    if (judge) for (const h of pressHits) {
      const claim = judge(raycaster.ray, h.distance)
      // In front of the block; behind it the block hides what it draws, to the click as well.
      if (claim && claim.distance < hidden && claim.distance < front) { theirs = true; break }
    }
    pressHits.length = 0
    if (theirs) return true
  }
  return false
}

/**
 * Whether a press in MAIN is a sprite's, so that it mines nothing (scene/TerrainLayer.tsx): only a real tap, one made
 * at a place on the screen (`at`: a finger, an uncaptured click), with a light on it nearer than the block `distance`
 * along `raycaster`'s ray (render units), and only where the click that follows will take the sprite (the target's
 * `click`, the same rules): with anything else under the tap that the click leaves it to (othersTake), the press is
 * not the sprite's, and it mines as it did before sprites could be tapped. Q, E and the captured mouse's press have no
 * place of their own (`at` null) and mine as if no sprite were there; the block outline never asks. A mouse's click is
 * never a sprite's here: it was decided as it landed (sprites/spritePress.ts). `objects` are R3F's (`internal.interaction`).
 */
export function spriteTakesPress(at: unknown, raycaster: Raycaster, objects: ReadonlyArray<Object3D>, distance: number): boolean {
  if (at === null || at === undefined) return false
  let light = false
  for (const o of objects) {
    const ask = o.userData?.spriteTapAt as SpriteTapAt | undefined
    if (!ask) continue
    const d = ask(raycaster)
    if (d !== null && d < distance) { light = true; break }
  }
  return light && !othersTake(raycaster, objects, distance)
}
