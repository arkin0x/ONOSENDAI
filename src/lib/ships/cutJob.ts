/**
 * cutJob.ts - everything about a ship that takes long to work out and needs no page: the sky its metal mirrors
 * (skiff/sky.ts) and its hulls (cut.ts). Done in a worker (workers/ships.worker.ts), each part handed over as it is done.
 */

import { cutShip, type CutShip, type ShipView } from './cut'
import { SAILFIN, SKIFF } from './shipDef'
import { sailfinParts } from './sailfin/model'
import { skiffParts } from './skiff/model'
import { bakeSkyLevels, type SkyFaces } from './skiff/sky'

const MODELS: Record<string, (view: ShipView) => object> = { [SKIFF.id]: skiffParts, [SAILFIN.id]: sailfinParts }

export interface ShipJob { id: string; sky: boolean; views: ShipView[] }
export type ShipPart = { id: string; view: ShipView; ship: CutShip } | { sky: SkyFaces }

/** Do `job`, telling each part as it is ready, in the order they are wanted. */
export function doShipJob(job: ShipJob, tell: (part: ShipPart, transfer: ArrayBuffer[]) => void): void {
  if (job.sky) {
    const sky = bakeSkyLevels()
    tell({ sky }, sky.flat().map((f) => f.buffer))
  }
  const model = MODELS[job.id]
  if (model) for (const view of job.views) {
    const ship = cutShip(model(view))
    tell({ id: job.id, view, ship }, Object.values(ship).flatMap((mesh) => Object.values(mesh).map((a) => a.array.buffer)))
  }
}
