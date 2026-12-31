/**
 * pieceIso.ts - a crafted material's piece as it stands in one cell of the blueprint's isometric drawing
 * (lib/blueprint/draw.ts drawIso): a small picture of the real piece alone (craft/one.ts onePiece), drawn by
 * scripts/material-pictures.mjs from the piece itself and kept in pieceIso.gen.ts. The drawing lays it over the
 * material's tinted cell (materialTints.ts), so the cell shows the thing the player holds.
 *
 * The sheet: the picture covers the cell's own outline in that drawing, a hexagon 2 cos 30 wide and 2 tall in blocks,
 * and ISO_PAD more on every side, since a piece's points reach a little past its cell. `isoSheetPoint` is where a
 * point of the cell (0 to 1 on each axis) lies on it, in blocks from the sheet's top left: the drawing's own
 * projection (draw.ts isoRaw), so a picture laid at `isoSheetPlace` sits exactly in its cell.
 */

import { materialPicture } from './materialPictures'
import { materialTint } from './materialTints'
import { PIECE_ISO } from './pieceIso.gen'

const C = Math.cos(Math.PI / 6)
/** How far the sheet reaches past the cell's outline, in blocks. */
export const ISO_PAD = 0.3
/** The sheet's size, in blocks. */
export const ISO_SHEET = { w: 2 * C + 2 * ISO_PAD, h: 2 + 2 * ISO_PAD } as const

/** Where a point of the cell lies on the sheet, in blocks from its top left (y down). */
export function isoSheetPoint(x: number, y: number, z: number): [number, number] {
  // draw.ts isoRaw: [(X + Z) cos 30, (X - Z) / 2 - Y]; the cell's outline spans y from -1.5 to 0.5 there.
  return [(x + z) * C + ISO_PAD, (x - z) / 2 - y + 1.5 + ISO_PAD]
}

/** Where the sheet goes for a cell whose low corner (0, 0, 0) is drawn at `o`, `u` pixels to a block: its top left and size. */
export function isoSheetPlace(o: readonly [number, number], u: number): [number, number, number, number] {
  const p = isoSheetPoint(0, 0, 0)
  return [o[0] - p[0] * u, o[1] - p[1] * u, ISO_SHEET.w * u, ISO_SHEET.h * u]
}

const images = new Map<number, HTMLImageElement>()
const listeners = new Set<() => void>()

/**
 * A material's piece for the isometric drawing, or null: for a block that has none, and until its picture has loaded
 * (the drawing shows the tinted cell alone meanwhile, and `onPieceIso` hears when to draw again). Each is made once.
 * A material whose tint asks for its icon (materialTints.ts `icon`) gets its flat picture instead, the bag's, which the
 * drawing stands upright in the cell.
 */
export function pieceIso(id: number): CanvasImageSource | null {
  const url = materialTint(id)?.icon ? materialPicture(id) : PIECE_ISO[id]
  if (!url || typeof Image === 'undefined') return null
  let img = images.get(id)
  if (!img) {
    img = new Image()
    img.onload = () => { for (const fn of [...listeners]) fn() }
    img.src = url
    images.set(id, img)
  }
  return img.complete && img.naturalWidth > 0 ? img : null
}
/** Hears when a piece's picture has loaded; returns how to stop hearing. */
export function onPieceIso(fn: () => void): () => void { listeners.add(fn); return () => { listeners.delete(fn) } }
