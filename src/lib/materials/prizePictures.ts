/**
 * prizePictures.ts - the pictures of its prize on a material's blueprint: the real piece in its own metal and glass,
 * not flat coloured facets. All four views are made ahead by scripts/material-pictures.mjs (piecePrize.gen.ts, fetched
 * only when a card is drawn), each small enough for a blueprint's record, so no browser has to make or shrink one.
 * Ships' and tools' pictures are drawn as they were (lib/blueprint/prizeViews.ts).
 */

import { PRIZE_VIEWS, VIEW_MAX_CHARS, type PrizeView } from '../blueprint/format'

type Pictures = Partial<Record<PrizeView, string>>

/**
 * The pictures, if a record will keep every one: all four views, each within the record's limit (a longer one is left
 * out when the record is read, format.ts readRecord, and the card would never be drawn again). Otherwise none, so the
 * card is drawn the old way, which shrinks until it fits.
 */
export function wholeViews(views: Pictures | undefined): Pictures {
  return views && PRIZE_VIEWS.every((v) => { const u = views[v]; return typeof u === 'string' && u.length > 0 && u.length <= VIEW_MAX_CHARS }) ? views : {}
}

/** A material's prize pictures; none for any other block. */
export async function materialPrizeViews(id: number): Promise<Pictures> {
  return wholeViews((await import('./piecePrize.gen')).PIECE_PRIZE[id])
}
