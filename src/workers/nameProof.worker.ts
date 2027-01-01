/**
 * nameProof.worker.ts - makes and checks name proofs (DECK-0010 §8.19.12.5) off the main thread.
 *
 * Making a Lattice proof builds three 89 Mbit Cantor roots and a residue tree over 365,288 primes: tens of seconds
 * of one core, far too long for the page's thread. Checking one at Level 1 is milliseconds, but a reader may check
 * many records as it crosses regions, so those come here too. The main thread cancels a proof by terminating this
 * worker (lib/marker/nameProofOffThread.ts), which is the only way to stop a root build mid-way.
 *
 * The word kernel is the WASM one whenever it loads (instantiated asynchronously here, which every runtime allows),
 * and the JavaScript one otherwise: both give identical values, so the choice changes only the speed.
 */

import { JS_WORD_KERNEL, loadWasmWordKernel, type WordKernel } from 'cyberspace-core'
import { proveName, verifyNameLevel1, classifyNameFailures, type NameClaim, type NameProofClaim, type NameProofTags, type NameVerdict } from '../lib/marker/nameProof'

export type NameProofRequest =
  | { id: number; op: 'prove'; claim: NameClaim }
  | { id: number; op: 'verify'; claim: NameClaim & NameProofClaim }

export type NameProofResponse =
  | { type: 'progress'; id: number; fraction: number }
  | { type: 'proved'; id: number; tags: NameProofTags; elapsedMs: number }
  | { type: 'verified'; id: number; verdict: NameVerdict; failures: string[]; elapsedMs: number }
  | { type: 'error'; id: number; message: string }

/** Throttle progress posts: the prover reports far more often than a bar can paint. */
const PROGRESS_INTERVAL_MS = 100

let kernel: Promise<WordKernel> | null = null
const kernelOnce = (): Promise<WordKernel> => (kernel ??= loadWasmWordKernel().catch(() => JS_WORD_KERNEL))

const post = (msg: NameProofResponse): void => { (self as unknown as Worker).postMessage(msg) }

self.onmessage = async (event: MessageEvent<NameProofRequest>) => {
  const req = event.data
  const started = performance.now()
  try {
    const k = await kernelOnce()
    if (req.op === 'prove') {
      let last = 0
      const tags = proveName(req.claim, {
        kernel: k,
        onProgress: (fraction) => {
          const t = performance.now()
          if (t - last < PROGRESS_INTERVAL_MS && fraction < 1) return
          last = t
          post({ type: 'progress', id: req.id, fraction })
        },
      })
      post({ type: 'proved', id: req.id, tags, elapsedMs: performance.now() - started })
      return
    }
    const failures = verifyNameLevel1(req.claim, k)
    post({ type: 'verified', id: req.id, verdict: classifyNameFailures(failures), failures, elapsedMs: performance.now() - started })
  } catch (err) {
    post({ type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) })
  }
}
