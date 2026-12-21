/**
 * shipItem.ts - the first ship as an object: its prize toy and its cards' pictures, made in code from its own blocks
 * as the missile's dart is (lib/swarm/missileModel.ts), and its hotbar picture (firstShip.png beside this file,
 * drawn from the same blocks with the terrain's tiles, as the Swarm Pod's picture is drawn from its model).
 *
 *   import shipIcon from './firstShip.png'           the hotbar slot's picture, 192 by 192 as the Swarm Pod's is, clear behind
 *   firstShipGeometry()                               a ToyGeometry (lib/blueprint/toyModel.ts) for PrizeToys and geometryImages
 *
 * The picture is drawn four times over and brought down, from in front, to one side and above, so the twin rails, the
 * wings and the canopy read at a hotbar slot's size. It is made by the ship lab outside the repository
 * (ships/lab/tools.mjs icon, in the owner's notes), from firstShip.ts and the terrain's tiles; draw it again there if
 * the ship's blocks change.
 */

import { FIRST_SHIP_BLOCKS } from './firstShip'
import { shipGeometry } from './shipMesh'

let made: { positions: Float32Array; colors: Float32Array; index: number[] } | null = null

/** The first ship as a geometry in render axes, the nose toward -Z, a cell one unit, centred on its blocks. Made once. */
export function firstShipGeometry(): { positions: Float32Array; colors: Float32Array; index: number[] } {
  made ??= shipGeometry(FIRST_SHIP_BLOCKS)
  return made
}
