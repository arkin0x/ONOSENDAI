/**
 * keyClient.ts - a melody's lock, made in the melody worker
 * (workers/melody.worker.ts). Where no worker can start (tests, an old
 * browser) or it fails, the same WebCrypto call runs from the page: never
 * wrong. A worker of its own, not the blueprint's, so a smash and a melody
 * never wait on each other. Made on first use and kept.
 */

import { bytesToHex, hexToBytes } from '../events'
import { lockOfHex, type Lock } from '../locks'
import { deriveMelodyKey, melodyInputs, melodyLockOf, newMelodySalt } from './format'
import type { MelodyAnswer, MelodyRequest } from '../../workers/melody.worker'

/** A melody key and the lock it makes. */
export interface MelodyLock { keyHex: string; lock: Lock }

let worker: Worker | null = null
let broken = false
let nextId = 1
const waiting = new Map<number, { resolve: (key: Uint8Array) => void; reject: (e: Error) => void; req: MelodyRequest }>()

const inline = (req: MelodyRequest): Promise<Uint8Array> => deriveMelodyKey(req.password, req.salt, req.rounds)

function getWorker(): Worker | null {
  if (broken || typeof Worker === 'undefined') return null
  if (worker) return worker
  try {
    const w = new Worker(new URL('../../workers/melody.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (event: MessageEvent<MelodyAnswer>) => {
      const job = waiting.get(event.data.id)
      if (!job) return
      waiting.delete(event.data.id)
      if ('error' in event.data) void inline(job.req).then(job.resolve, job.reject)
      else job.resolve(event.data.key)
    }
    // A failed worker hands every job back to the page.
    w.onerror = () => {
      broken = true
      if (worker === w) worker = null
      w.terminate()
      const jobs = [...waiting.values()]
      waiting.clear()
      for (const job of jobs) void inline(job.req).then(job.resolve, job.reject)
    }
    worker = w
    return w
  } catch {
    broken = true
    return null
  }
}

/** Start the worker before the first note, so the first try does not wait for it. */
export function warmMelodyWorker(): void {
  getWorker()
}

function derive(password: Uint8Array, salt: Uint8Array): Promise<Uint8Array> {
  const req: MelodyRequest = { id: nextId++, password, salt }
  const w = getWorker()
  if (!w) return inline(req)
  return new Promise((resolve, reject) => {
    waiting.set(req.id, { resolve, reject, req })
    w.postMessage(req)
  })
}

/** The lock these notes make at a place with this salt, or null when that key has none. */
export async function melodyLock(notes: readonly number[], locationKey: Uint8Array, saltHex: string): Promise<MelodyLock | null> {
  const { password, salt } = melodyInputs(notes, locationKey, saltHex)
  const key = await derive(password, salt)
  const lock = melodyLockOf(key)
  return lock ? { keyHex: bytesToHex(key), lock } : null
}

/** A new lock for these notes: a fresh salt each time, another when a key has no lock. */
export async function newMelodyLock(notes: readonly number[], locationKey: Uint8Array): Promise<MelodyLock & { salt: string }> {
  for (;;) {
    const salt = newMelodySalt()
    const made = await melodyLock(notes, locationKey, salt)
    if (made) return { ...made, salt }
  }
}

/** A kept melody key as a lock. */
export const lockOfMelodyKey = (keyHex: string): Lock | null => (hexToBytes(keyHex).length === 32 ? lockOfHex(keyHex) : null)
