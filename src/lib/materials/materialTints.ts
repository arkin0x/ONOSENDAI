/**
 * materialTints.ts - each crafted material's tint in a blueprint's drawing (lib/blueprint/draw.ts): a filled cell is a
 * solid dark cell in this tint with its outline in the material's colour, so a build reads as a build and one cell
 * says one material. The parts list beside the drawing shows the same tint by the material's picture.
 *
 * The faces are dark and quiet, near the dark metal of the pieces themselves: the hue tells the seven apart and the
 * outline carries the colour. Hullplate and Thruster, the two nearest in grey, differ by their outlines (Hullplate's
 * the lighter).
 */

export interface MaterialTint {
  /** The cell's faces: the top as it is, the two sides darker. */
  face: string
  /** Its outline. */
  edge: string
  /**
   * Shown in its cell of the isometric drawing by its picture, the one the bag and the lists show
   * (materialPictures.ts), upright in the box, in place of its small piece: for a piece too thin to tell at a cell's
   * size (draw.ts drawIso, pieceIso.ts).
   */
  icon?: true
}

const TINTS: Readonly<Record<number, MaterialTint>> = {
  // Hullplate: steel grey.
  64: { face: '#2c333b', edge: '#b4bfcb' },
  // Chromeblade: pale steel, the lightest.
  65: { face: '#6f7b88', edge: '#ffffff' },
  // Darkglass: blue-black.
  66: { face: '#0a1a33', edge: '#6f9be0' },
  // Strut: green-grey, apart from the Hullplate it joins.
  // Its spar is too thin to tell in a cell, so the cell shows its picture (owner, 2026-12-29).
  67: { face: '#46544a', edge: '#c9e2cc', icon: true },
  // Coil: dark blue.
  68: { face: '#18244a', edge: '#4f80ff' },
  // Thruster: dark rust.
  69: { face: '#3d2118', edge: '#ff6a1f' },
  // Lens: dark amber.
  70: { face: '#4d3a14', edge: '#ffb52e' },
  // Mossweave: deep green.
  71: { face: '#0b3a26', edge: '#7dffcf' },
  // The Well Cores (lib/gravityWell/wellCore.ts): violet-black; a heart and points too fine for a cell, so its picture.
  ...Object.fromEntries([72, 73, 74, 75, 76, 77].map((id) => [id, { face: '#160b2a', edge: '#b48cff', icon: true as const }])),
  // The Wells (lib/gravityWell/wellItem.ts): steel, violet at the seams; blades and rings too fine for a cell, so its picture.
  ...Object.fromEntries([78, 79, 80, 81, 82, 83].map((id) => [id, { face: '#2a3140', edge: '#b48cff', icon: true as const }])),
}

/** A material's tint, or null for a block that has none (rock keeps its tile). */
export function materialTint(id: number): MaterialTint | null {
  return TINTS[id] ?? null
}

/** How light a colour is to an eye that sees no colour, 0 to 1. */
export function greyOf(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255
}

/** Whether a material's picture stands on its tint in the hotbar and the bag too, as it does in a blueprint's parts list; plain on the slot when not. */
export const SLOT_ON_TINT = false
