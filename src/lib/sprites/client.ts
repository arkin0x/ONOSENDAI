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

import { handleSprites, SpritesCache, type SpritesRequest, type SpritesResponse } from './job'

let worker: Worker | null = null
let nextId = 1
const pending = new Map<number, (answer: SpritesResponse | null) => void>()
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
  worker.onmessage = (event: MessageEvent<SpritesResponse>) => {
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

/** Residents and targets for a region set and a run of heights: in the worker, or inline without one. Null if the worker failed. */
export function computeSprites(req: Omit<SpritesRequest, 'id' | 'type'>): Promise<SpritesResponse | null> {
  if (!worker && failures > 0 && nowMs() < retryAt) return NOTHING
  const full: SpritesRequest = { ...req, type: 'sprites', id: nextId++ }
  const w = getWorker()
  if (!w) return Promise.resolve(handleSprites(full, (inline ??= new SpritesCache())).answer)
  return new Promise((resolve) => {
    pending.set(full.id, resolve)
    w.postMessage(full)
  })
}
