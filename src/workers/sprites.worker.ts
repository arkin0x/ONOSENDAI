/**
 * sprites.worker.ts - DECK-0011 sprites off the main thread: the rolls of a
 * region set and every resident's targets, once per block and per region set,
 * and the travellers whose homes the currents bring near (lib/sprites/job.ts).
 * The page keeps only the glides, per frame.
 */

import { handleSprites, handleTravellers, SpritesCache, type SpritesRequest, type TravellersRequest } from '../lib/sprites/job'

const cache = new SpritesCache()

self.onmessage = (event: MessageEvent<SpritesRequest | TravellersRequest>): void => {
  if (event.data.type === 'travellers') { self.postMessage(handleTravellers(event.data, cache).answer); return }
  const { answer, transfer } = handleSprites(event.data, cache)
  self.postMessage(answer, { transfer })
}
