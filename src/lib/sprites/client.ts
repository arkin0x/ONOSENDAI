/**
 * client.ts - the page's side of the sprites worker.
 *
 * One worker, started on first use; a request goes out with an id and its
 * answer comes back by it. Where there is no Worker (tests, under node) the
 * same job runs inline, so a test computes exactly what the worker does. A
 * worker that fails is dropped and its requests answered with nothing. The
 * next one starts only after a wait that doubles with each failure (2 s up to
 * 5 min), so a worker that can never load is not restarted every frame.
 */

import { handleSprites, handleTravellers, SpritesCache, type SpritesRequest, type SpritesResponse, type TravellersRequest, type TravellersResponse } from './job'

let worker: Worker | null = null
let nextId = 1
type Answer = SpritesResponse | TravellersResponse
const pending = new Map<number, (answer: Answer | null) => void>()
let inline: SpritesCache | null = null
let failures = 0
let retryAt = 0
const NOTHING: Promise<null> = Promise.resolve(null)

function nowMs(): number { return typeof performance !== 'undefined' ? performance.now() : Date.now() }

function getWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  if (worker) return worker
  try {
    worker = new Worker(new URL('../../workers/sprites.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return null
  }
  worker.onmessage = (event: MessageEvent<Answer>) => {
    failures = 0
    const done = pending.get(event.data.id)
    if (!done) return
    pending.delete(event.data.id)
    done(event.data)
  }
  worker.onerror = (e) => {
    e.preventDefault()
    worker?.terminate()
    worker = null
    failures++
    retryAt = nowMs() + Math.min(300_000, 2000 * 2 ** (failures - 1))
    for (const done of pending.values()) done(null)
    pending.clear()
  }
  return worker
}

/** Hand a job to the worker, or do it inline (`here`) without one. Null if the worker failed, or is being held back after it did. */
function ask<A extends Answer>(req: SpritesRequest | TravellersRequest, here: (cache: SpritesCache) => A): Promise<A | null> {
  if (!worker && failures > 0 && nowMs() < retryAt) return NOTHING
  const w = getWorker()
  if (!w) return Promise.resolve(here((inline ??= new SpritesCache())))
  return new Promise((resolve) => {
    // Answers come back by id, so each is its own request's kind.
    pending.set(req.id, resolve as (answer: Answer | null) => void)
    w.postMessage(req)
  })
}

/** Residents and targets for a region set and a run of heights. */
export function computeSprites(req: Omit<SpritesRequest, 'id' | 'type'>): Promise<SpritesResponse | null> {
  const full: SpritesRequest = { ...req, type: 'sprites', id: nextId++ }
  return ask(full, (cache) => handleSprites(full, cache).answer)
}

/** The travellers whose homes the currents' ways cross, round a place. */
export function computeTravellers(req: Omit<TravellersRequest, 'id' | 'type'>): Promise<TravellersResponse | null> {
  const full: TravellersRequest = { ...req, type: 'travellers', id: nextId++ }
  return ask(full, (cache) => handleTravellers(full, cache).answer)
}
