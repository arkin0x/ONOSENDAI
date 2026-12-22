/**
 * skiffItem.ts - the Skiff as an object: its prize toy and its cards' pictures, from the light build of its own model
 * (skiff/model.ts), and its hotbar picture (skiff.png beside this file).
 *
 *   import skiffIcon from './skiff.png'      the hotbar slot's picture, 192 by 192, clear behind
 *   skiffToyGeometry()                       a ToyGeometry (lib/blueprint/toyModel.ts) for PrizeToys and geometryImages
 *
 * The picture is the ship itself in its own metal, drawn four times over and brought down, from in front, to one side
 * and above, and lifted so the black hull reads on the dark slot. It is made by the ship lab outside the repository
 * (ships/lab, game.html?view=icon, in the owner's notes) from these same modules; draw it again there if the ship changes.
 */

import { skiffParts } from './model'

let made: { positions: Float32Array; colors: Float32Array; index: number[] } | null = null

/**
 * The Skiff as a geometry in render axes, the nose toward -Z. Made once. The toy and the cards light it plainly, with
 * no mirror, so its black is lifted to dark grays there and its lights keep their colours.
 */
export function skiffToyGeometry(): { positions: Float32Array; colors: Float32Array; index: number[] } {
  if (made) return made
  const k = skiffParts('lite').solid
  const colors = new Float32Array(k.col.length)
  for (let v = 0; v < k.col.length / 3; v++) {
    const glows = k.fx[v * 4] > 0
    for (let a = 0; a < 3; a++) colors[v * 3 + a] = glows ? k.col[v * 3 + a] : 0.07 + 0.5 * k.col[v * 3 + a]
  }
  made = { positions: new Float32Array(k.pos), colors, index: Array.from({ length: k.pos.length / 3 }, (_, i) => i) }
  return made
}
