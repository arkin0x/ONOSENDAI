/**
 * Sprites (DECK-0011, draft): the wildlife of cyberspace, phase 1, the engine
 * only. Nothing here draws.
 *
 * For the look layer, one call a frame:
 *
 *   spritesNear({ at, plane, width }) -> SpriteFrame
 *
 * `at` is the gibson at the view's centre, `width` the view's width in
 * gibsons (viewWidth(e) for ONOSENDAI's zoom 2^e). The frame lists the
 * residents of the classes §10 draws at that width and the travellers passing,
 * each with its exact centre (sprite units from its home's base), its centre in gibsons from `at`,
 * body radius, lights, class, family, side, hue, size and the Sprite itself
 * (id and genome). The arrays are reused: read them in the frame.
 */

import type { Position } from '../space'
import { worldNow } from '../worldClock'
import { seedBlocks } from './blocks'
import { SpriteEngine, type SpriteBlocks, type SpriteFrame, type SpriteView } from './engine'
import { gibsonOf, spriteDetail, type SpriteDetail, type SpriteFrom } from './detail'
import { spriteOfId } from './id'
import { MtpBook, positionAt, type Units } from './motion'
import type { Sprite } from './resident'

export * from './constants'
export { fdiv, fineSin, ease } from './fixed'
export { residentOf, residentDigest, rollOf, thresholdOf, rhoOf, sideOf, familyOf, type Resident, type Sprite, type KReader } from './resident'
export { travellerOf, travellerThreshold, type Traveller } from './traveller'
export { visitorOf, visitorId, seasonAt, seasonBlocks, seasonPick, hereAt, isVisitor, type Visitor } from './visitor'
export { KINDS, kindOf, kindById, kindsOf, kindsThere, type SpriteKind, type KindHabitat } from './kinds'
export { parseSpriteId, spriteOfId, knownSprite, spriteBookmarkUrl, type SpriteRef } from './id'
export { homeAt, stepDigest, targetAt, targetWork, findGlide, positionAt, spriteTimeMs, MtpBook, type Units, type Glide, type Position as SpritePosition } from './motion'
export { classesForWidth, classReach, REACH_RANGES, REACH_MIN_CELLS, viewWidth, viewBoxes, sightBoxes, regionBox, residentsIn, travellerReach, travellersNear, homeCells, type RegionBox } from './near'
export { sightCheck, sightRange, withinSight, spritesInSight, offsetsAt, type SightedSprite } from './sight'
export { SpriteEngine, type SpriteBlocks, type SpriteFrame, type SpriteView } from './engine'
export { spriteDetail, spriteFamilyName, spriteKindName, spriteClassName, spriteRangeWords, spriteGroundName, type SpriteDetail, type SpriteDetailCtx, type SpriteFrom, type SpriteNow, type SpriteHome, type SpriteAway, type SpriteStep } from './detail'

/** The page's own block data (blocks.ts), one for the engine and for a sprite's card. */
let blocks: SpriteBlocks | null = null
export const pageBlocks = (): SpriteBlocks => (blocks ??= seedBlocks())
/** Another page's block data in place of the seeds' (a test's, a picture's stand-in clock); null goes back to the seeds'. */
export function setPageBlocks(b: SpriteBlocks | null): void { blocks = b }

let engine: SpriteEngine | null = null

/** The sprites near a view now (or at wall time `wallMs`), from the page's own block data. Allocates nothing per frame. */
export function spritesNear(view: SpriteView, wallMs?: number): SpriteFrame {
  engine ??= new SpriteEngine(pageBlocks())
  engine.setView(view)
  return engine.frame(wallMs ?? worldNow() * 1000)
}

/**
 * Everything about the sprite `id` names now (or at wall time `wallMs`), for a reader standing at `at`, from the
 * page's own block data (detail.ts spriteDetail): a tapped sprite's card, a bookmark's row. Null for an id that names
 * no sprite.
 */
export function spriteDetailNow(id: string, at: SpriteFrom | null, wallMs?: number): SpriteDetail | null {
  const b = pageBlocks()
  return spriteDetail(id, at, { wallMs: wallMs ?? Math.floor(worldNow() * 1000), clock: b.clock(), time: b.time, hash: b.hash, landfall: b.landfall })
}

/** The page's median times, kept between calls of spritePlaceNow and read again when the header book changes. */
let placeMtp: { book: MtpBook; version: number } | null = null
/** The last sprite asked for: a followed sprite is asked for many times a second. */
let placeSprite: Sprite | null = null

/**
 * Where the sprite `id` names is at wall time `wallMs` (now when left out), from the page's own block data: its centre
 * (sprite units from its home's base) and the gibson that is in. Only that, so a view that follows a sprite can ask
 * many times a second (store/spriteFollow.ts). Null for an id that names no sprite, or while the headers are not here.
 */
export function spritePlaceNow(id: string, wallMs?: number): { sprite: Sprite; P: Units; at: Position } | null {
  const b = pageBlocks()
  const clock = b.clock()
  if (clock === null) return null
  if (placeSprite?.id !== id) placeSprite = spriteOfId(id)
  const s = placeSprite
  if (!s) return null
  const v = b.version()
  if (!placeMtp || placeMtp.version !== v) placeMtp = { book: new MtpBook(b.time), version: v }
  const p = positionAt(s, wallMs ?? Math.floor(worldNow() * 1000), clock, b.time, b.hash, undefined, placeMtp.book)
  return p ? { sprite: s, P: p.P, at: gibsonOf(s, p.P) } : null
}
