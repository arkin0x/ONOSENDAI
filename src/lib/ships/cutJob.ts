/**
 * cutJob.ts - everything about a ship that takes long to work out and needs no page: the sky its metal mirrors
 * (skiff/sky.ts) and its hulls (cut.ts). Done in a worker (workers/ships.worker.ts), a part at a time.
 */

import { cutShip, type CutShip, type ShipView } from './cut'
import { SAILFIN, SKIFF } from './shipDef'
import { sailfinParts } from './sailfin/model'
import { skiffParts } from './skiff/model'
import { bakeSkyLevels, type SkyFaces } from './skiff/sky'

const MODELS: Record<string, (view: ShipView) => object> = { [SKIFF.id]: skiffParts, [SAILFIN.id]: sailfinParts }

/** One thing to work out: the sky, or a view of a ship. */
export type ShipWant = { sky: true } | { id: string; view: ShipView }
export type ShipPart = { id: string; view: ShipView; ship: CutShip } | { sky: SkyFaces }

/** Work out `want`, and what of it can be handed over rather than copied. Null for a ship that has no model here. */
export function doShipWant(want: ShipWant): { part: ShipPart; transfer: ArrayBuffer[] } | null {
  if ('sky' in want) {
    const sky = bakeSkyLevels()
    return { part: { sky }, transfer: sky.flat().map((f) => f.buffer) }
  }
  const model = MODELS[want.id]
  if (!model) return null
  const ship = cutShip(model(want.view))
  return { part: { ...want, ship }, transfer: Object.values(ship).flatMap((mesh) => Object.values(mesh).map((a) => a.array.buffer)) }
}
