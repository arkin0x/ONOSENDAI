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
 * sprites of the classes §10 draws at that width, each with its exact centre
 * (sprite units from its region's base), its centre in gibsons from `at`,
 * body radius, lights, class, family, side, hue, size and the Sprite itself
 * (id and genome). The arrays are reused: read them in the frame.
 */

import { worldNow } from '../worldClock'
import { seedBlocks } from './blocks'
import { SpriteEngine, type SpriteBlocks, type SpriteFrame, type SpriteView } from './engine'
import { spriteDetail, type SpriteDetail, type SpriteFrom } from './detail'

export * from './constants'
export { fdiv, fineSin, ease } from './fixed'
export { residentOf, residentDigest, rollOf, thresholdOf, rhoOf, sideOf, familyOf, type Sprite, type KReader } from './resident'
export { parseSpriteId, spriteOfId, spriteBookmarkUrl, type SpriteRef } from './id'
export { homeAt, stepDigest, targetAt, targetWork, findGlide, positionAt, spriteTimeMs, MtpBook, type Units, type Glide, type Position as SpritePosition } from './motion'
export { classesForWidth, classReach, REACH_RANGES, REACH_MIN_CELLS, viewWidth, viewBoxes, sightBoxes, regionBox, residentsIn, type RegionBox } from './near'
export { sightCheck, withinSight, spritesInSight, type SightedSprite } from './sight'
export { SpriteEngine, type SpriteBlocks, type SpriteFrame, type SpriteView } from './engine'
export { spriteDetail, spriteFamilyName, spriteClassName, spriteRangeWords, spriteGroundName, type SpriteDetail, type SpriteDetailCtx, type SpriteFrom, type SpriteNow, type SpriteHome, type SpriteAway, type SpriteStep } from './detail'

/** The page's own block data (blocks.ts), one for the engine and for a sprite's card. */
let blocks: SpriteBlocks | null = null
const pageBlocks = (): SpriteBlocks => (blocks ??= seedBlocks())

let engine: SpriteEngine | null = null

/** The sprites near a view now (or at wall time `wallMs`), from the page's own block data. Allocates nothing per frame. */
export function spritesNear(view: SpriteView, wallMs?: number): SpriteFrame {
  engine ??= new SpriteEngine(pageBlocks())
  engine.setView(view)
  return engine.frame(wallMs ?? Math.floor(worldNow() * 1000))
}

/**
 * Everything about the sprite `id` names now (or at wall time `wallMs`), for a reader standing at `at`, from the
 * page's own block data (detail.ts spriteDetail): a tapped sprite's card, a bookmark's row. Null for an id that names
 * no sprite.
 */
export function spriteDetailNow(id: string, at: SpriteFrom | null, wallMs?: number): SpriteDetail | null {
  const b = pageBlocks()
  return spriteDetail(id, at, { wallMs: wallMs ?? Math.floor(worldNow() * 1000), clock: b.clock(), time: b.time, hash: b.hash })
}
