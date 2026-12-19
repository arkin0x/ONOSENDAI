/**
 * sprites.worker.ts - DECK-0011 sprites off the main thread: the rolls of a
 * region set and every resident's targets, once per block and per region set
 * (lib/sprites/job.ts). The page keeps only the glide, per frame.
 */

import { handleSprites, SpritesCache, type SpritesRequest } from '../lib/sprites/job'

const cache = new SpritesCache()

self.onmessage = (event: MessageEvent<SpritesRequest>): void => {
  const { answer, transfer } = handleSprites(event.data, cache)
  self.postMessage(answer, { transfer })
}
