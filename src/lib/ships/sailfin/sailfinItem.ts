/**
 * sailfinItem.ts - the Sailfin as an object: its prize toy and its cards' pictures, from the light build of its own
 * model, and its hotbar and bag picture (sailfin.png beside this file, 192 by 192, clear behind), as skiff/skiffItem.ts.
 *
 * The picture is drawn by the starter ship's lab outside the repository (ships/lab-starter, ?view=icon) from these same
 * modules; draw it again there if the ship changes.
 */

import { sailfinParts } from './model'

let made: { positions: Float32Array; colors: Float32Array; index: number[] } | null = null

/** The Sailfin as a geometry in render axes, the nose toward -Z. Made once. Lit plainly, so its black is lifted to dark grays. */
export function sailfinToyGeometry(): { positions: Float32Array; colors: Float32Array; index: number[] } {
  if (made) return made
  const k = sailfinParts('lite').solid
  const colors = new Float32Array(k.col.length)
  for (let v = 0; v < k.col.length / 3; v++) {
    const glows = k.fx[v * 4] > 0
    for (let a = 0; a < 3; a++) colors[v * 3 + a] = glows ? k.col[v * 3 + a] : 0.07 + 0.5 * k.col[v * 3 + a]
  }
  made = { positions: new Float32Array(k.pos), colors, index: Array.from({ length: k.pos.length / 3 }, (_, i) => i) }
  return made
}
