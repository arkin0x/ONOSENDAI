/**
 * prizePictures.ts - the pictures of its prize on a material's blueprint: the real piece in its own metal and glass
 * (scripts/material-pictures.mjs), not flat coloured facets. Facing the sun, from above and from +X are made by that
 * script (piecePrize.gen.ts, fetched only when a card is drawn); the isometric one is the piece the blueprint's drawing
 * stands in a cell (pieceIso.gen.ts), cut to the piece. Ships' and tools' pictures are drawn as they were (lib/blueprint/prizeViews.ts).
 */

import type { PrizeView } from '../blueprint/format'
import { PIECE_ISO } from './pieceIso.gen'

/** The square the cut picture is drawn on, and the clear margin round the piece, as prizeViews.ts leaves. */
const SIDE = 192, PAD = 0.08

/** Where a picture is not clear: [left, top, width, height], or null when all of it is. */
export function inkBox(data: ArrayLike<number>, w: number, h: number): [number, number, number, number] | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (data[4 * (x + w * y) + 3] < 8) continue
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1]
}

/** A picture cut to what is drawn in it and fitted to a square; '' where it cannot be made. */
async function cut(url: string): Promise<string> {
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const w = image.naturalWidth, h = image.naturalHeight
    const read = document.createElement('canvas')
    read.width = w
    read.height = h
    const rc = read.getContext('2d', { willReadFrequently: true })
    if (!rc) return ''
    rc.drawImage(image, 0, 0)
    const box = inkBox(rc.getImageData(0, 0, w, h).data, w, h)
    if (!box) return ''
    const out = document.createElement('canvas')
    out.width = out.height = SIDE
    const c = out.getContext('2d')
    if (!c) return ''
    const k = (SIDE * (1 - 2 * PAD)) / Math.max(box[2], box[3])
    c.imageSmoothingQuality = 'high'
    c.drawImage(image, box[0], box[1], box[2], box[3], (SIDE - box[2] * k) / 2, (SIDE - box[3] * k) / 2, box[2] * k, box[3] * k)
    const webp = out.toDataURL('image/webp', 0.9)
    return webp.startsWith('data:image/webp') ? webp : out.toDataURL('image/png')
  } catch { return '' }
}

/** A material's prize pictures; empty for any other block, and where there is no page to draw on (a test, a worker). */
export async function materialPrizeViews(id: number): Promise<Partial<Record<PrizeView, string>>> {
  if (typeof document === 'undefined') return {}
  const views = (await import('./piecePrize.gen')).PIECE_PRIZE[id]
  if (!views) return {}
  // A piece too thin to read alone has an isometric picture of its own, of the crossing it makes.
  const iso = views.iso ?? (PIECE_ISO[id] ? await cut(PIECE_ISO[id]) : '')
  return { ...views, ...(iso ? { iso } : {}) }
}
