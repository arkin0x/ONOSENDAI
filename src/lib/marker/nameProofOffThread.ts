/**
 * nameProofOffThread.ts - the name proof (lib/marker/nameProof.ts) made and checked off the main thread, in
 * workers/nameProof.worker.ts.
 *
 * Each proof gets a worker of its own, so cancelling one (its AbortSignal) terminates that worker and nothing else:
 * a root build cannot be interrupted any other way. Checks share one worker, one at a time, since each is
 * milliseconds; a worker that fails to load or crashes refuses what waits on it, and the next call makes a fresh
 * one. Where there is no Worker, as under the test runner, both run inline.
 */

import { proveName, verifyNameLevel1, classifyNameFailures, NameProofCancelled, type NameClaim, type NameProofClaim, type NameProofTags, type NameVerdict } from './nameProof'
import type { NameProofRequest, NameProofResponse } from '../../workers/nameProof.worker'

export { NameProofCancelled } from './nameProof'

const newWorker = (): Worker => new Worker(new URL('../../workers/nameProof.worker.ts', import.meta.url), { type: 'module' })

let nextId = 1

/**
 * Makes the name proof for a claim (a public tier only) and resolves to its three tags. Progress goes to
 * `onProgress` (0 to 1). Aborting terminates the worker and rejects with NameProofCancelled.
 */
export function proveNameOffThread(claim: NameClaim, o: { onProgress?: (f: number) => void; signal?: AbortSignal } = {}): Promise<NameProofTags> {
  if (o.signal?.aborted) return Promise.reject(new NameProofCancelled())
  if (typeof Worker === 'undefined') {
    try {
      return Promise.resolve(proveName(claim, { onProgress: o.onProgress, signal: o.signal }))
    } catch (err) {
      return Promise.reject(err)
    }
  }
  let w: Worker
  try { w = newWorker() } catch (err) { return Promise.reject(err instanceof Error ? err : new Error(String(err))) }
  const id = nextId++
  return new Promise<NameProofTags>((resolve, reject) => {
    const end = (): void => { w.terminate(); o.signal?.removeEventListener('abort', onAbort) }
    const onAbort = (): void => { end(); reject(new NameProofCancelled()) }
    o.signal?.addEventListener('abort', onAbort)
    w.addEventListener('error', () => { end(); reject(new Error('The name proof worker failed to start or crashed.')) })
    w.addEventListener('messageerror', () => { end(); reject(new Error('The name proof worker sent an answer that could not be read.')) })
    w.addEventListener('message', (e: MessageEvent<NameProofResponse>) => {
      const msg = e.data
      if (msg.id !== id) return
      if (msg.type === 'progress') o.onProgress?.(msg.fraction)
      else if (msg.type === 'proved') { end(); o.onProgress?.(1); resolve(msg.tags) }
      else if (msg.type === 'error') { end(); reject(new Error(msg.message)) }
    })
    const req: NameProofRequest = { id, op: 'prove', claim }
    w.postMessage(req)
  })
}

/** The shared checking worker, and the checks waiting on it by id. */
let checker: Worker | null = null
const waiting = new Map<number, { resolve: (v: NameVerdict) => void; reject: (e: Error) => void }>()

function endChecker(reason: string): void {
  checker?.terminate()
  checker = null
  const all = [...waiting.values()]
  waiting.clear()
  for (const w of all) w.reject(new Error(reason))
}

function sharedChecker(): Worker {
  if (checker) return checker
  const w = newWorker()
  w.addEventListener('error', () => { if (checker === w) endChecker('The name proof worker failed to start or crashed.') })
  w.addEventListener('messageerror', () => { if (checker === w) endChecker('The name proof worker sent an answer that could not be read.') })
  w.addEventListener('message', (e: MessageEvent<NameProofResponse>) => {
    const msg = e.data
    const p = waiting.get(msg.id)
    if (!p) return
    if (msg.type === 'verified') { waiting.delete(msg.id); p.resolve(msg.verdict) }
    else if (msg.type === 'error') { waiting.delete(msg.id); p.reject(new Error(msg.message)) }
  })
  checker = w
  return w
}

/**
 * Level 1 of a record's name proof, as the cap counts it: 'pass', 'free-fail' (form, price, tier or base) or
 * 'paid-fail' (a residue or a path after the price). A caller keeps verdicts by nameRecord.ts verdictKey and never
 * asks twice for one key.
 */
export function verifyNameOffThread(claim: NameClaim & NameProofClaim): Promise<NameVerdict> {
  if (typeof Worker === 'undefined') {
    try {
      return Promise.resolve(classifyNameFailures(verifyNameLevel1(claim)))
    } catch (err) {
      return Promise.reject(err)
    }
  }
  let w: Worker
  try { w = sharedChecker() } catch (err) { return Promise.reject(err instanceof Error ? err : new Error(String(err))) }
  const id = nextId++
  return new Promise<NameVerdict>((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    const req: NameProofRequest = { id, op: 'verify', claim }
    w.postMessage(req)
  })
}
