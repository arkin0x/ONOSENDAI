/**
 * ships.worker.ts - a ship's hulls and the sky its metal mirrors, worked out off the main thread (lib/ships/cutJob.ts):
 * on a phone they are most of a second, and sitting down stood still for them.
 */

import { doShipJob, type ShipJob } from '../lib/ships/cutJob'

self.onmessage = (event: MessageEvent<ShipJob>): void => {
  doShipJob(event.data, (part, transfer) => self.postMessage(part, { transfer }))
  self.postMessage(null)
}
