/**
 * ships.worker.ts - a ship's hulls and the sky its metal mirrors, worked out off the main thread (lib/ships/cutJob.ts):
 * on a phone they are most of a second, and sitting down stood still for them.
 */

import { doShipWant, type ShipWant } from '../lib/ships/cutJob'

self.onmessage = (event: MessageEvent<ShipWant>): void => {
  const done = doShipWant(event.data)
  self.postMessage(done?.part ?? null, { transfer: done?.transfer ?? [] })
}
