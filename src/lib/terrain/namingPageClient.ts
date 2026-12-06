/**
 * namingPageClient.ts - the asker the in-game viewer hands builder key checks
 * (builderStatus.ts AskRelay, store/terrainShareLive.ts): an author's
 * movement actions read from the relay's frames in a worker
 * (workers/namingPage.worker.ts), so only the few that name or retire a key
 * come back whole, and of the rest only their id and created_at
 * (namingPage.ts). Each page of the owner's chain was 500 actions of about
 * 8 KB parsed on the main thread, 2 to 4 ms apiece on his phone, and most of
 * the garbage behind its long collection pauses (perf findings of
 * 2026-12-06, #1B). Nothing comes back checked: the walk checks the
 * signature of every action it decides on, as before (AskRelay).
 *
 * Where there is no worker, or it fails or does not answer in time, the
 * frames are read the same way on the main thread.
 */

import { queryAnyFrames, queryAnyUnverified, type FramedAnswer } from '../relay'
import type { Filter } from 'nostr-tools/filter'
import type { NostrEvent } from '../events'
import type { AskRelay } from './builderStatus'
import { isActionRead, thinAction, thinFrames } from './namingPage'
import type { NamingPageRequest, NamingPageResponse } from '../../workers/namingPage.worker'

/** How long the worker stays after its last answer: a walk reads its pages one after another. */
export const NAMING_WORKER_IDLE_MS = 10_000

/** How long the worker has to answer before the main thread reads the frames instead: far past what a phone takes. */
export function namingWorkerDeadlineMs(frames: number): number {
  return 10_000 + 2 * frames
}

interface Kept { worker: Worker; waiting: Map<number, (events: NostrEvent[][] | null) => void>; idle?: ReturnType<typeof setTimeout> }
let kept: Kept | null = null
let lastSeq = 0

/** Ends a kept worker; whatever it still owes is read on the main thread instead. */
function dropKept(k: Kept): void {
  if (kept === k) kept = null
  clearTimeout(k.idle)
  k.worker.terminate()
  const owed = [...k.waiting.values()]
  k.waiting.clear()
  for (const answer of owed) answer(null)
}

/** Ends the kept worker now, if there is one: for tests. */
export function endNamingWorker(): void {
  if (kept) dropKept(kept)
}

function keptWorker(): Kept {
  if (kept) {
    clearTimeout(kept.idle)
    return kept
  }
  const k: Kept = { worker: new Worker(new URL('../../workers/namingPage.worker.ts', import.meta.url), { type: 'module' }), waiting: new Map() }
  k.worker.onmessage = (message: MessageEvent<NamingPageResponse>) => {
    const answer = k.waiting.get(message.data.seq)
    if (!answer) return
    k.waiting.delete(message.data.seq)
    answer(message.data.events)
    if (k.waiting.size === 0 && kept === k) k.idle = setTimeout(() => dropKept(k), NAMING_WORKER_IDLE_MS)
  }
  // A worker that fails, or an answer that cannot be read back: everything it owes is read on the main thread at once.
  k.worker.onerror = () => dropKept(k)
  k.worker.onmessageerror = () => dropKept(k)
  kept = k
  return k
}

/** Each relay's frames thinned (namingPage.ts thinFrames): in the kept worker, or here when it cannot. Never rejects. */
export function thinOffThread(frames: string[][], filter: Filter, author: string): Promise<NostrEvent[][]> {
  const here = (): NostrEvent[][] => frames.map((f) => thinFrames(f, [filter], author))
  const count = frames.reduce((n, f) => n + f.length, 0)
  if (count === 0) return Promise.resolve(frames.map(() => []))
  if (typeof Worker === 'undefined') return Promise.resolve(here())
  let k: Kept
  try { k = keptWorker() } catch { return Promise.resolve(here()) }
  const seq = ++lastSeq
  return new Promise<NostrEvent[][] | null>((resolve) => {
    // Past its deadline the worker is ended, and everything it owes is read here, not this request alone: it answers in
    // the order asked, so whatever was asked after this one is stuck behind it too.
    const timer = setTimeout(() => dropKept(k), namingWorkerDeadlineMs(count))
    k.waiting.set(seq, (events) => { clearTimeout(timer); resolve(events) })
    const request: NamingPageRequest = { seq, frames, filter, author }
    try { k.worker.postMessage(request) } catch { dropKept(k) }
  }).then((events) => events ?? here())
}

/**
 * What the relays' answers come to, as queryAnyUnverified merges them
 * (relayOutcome.ts mergeAnswers: the first copy of each id, in the order
 * asked), each thinned: an event parsed already (a frame that could not be
 * kept), and the frames read in the worker.
 */
async function thinnedEvents(answers: FramedAnswer[], filter: Filter, author: string): Promise<NostrEvent[]> {
  const read = await thinOffThread(answers.map((a) => a.frames), filter, author)
  const byId = new Map<string, NostrEvent>()
  answers.forEach((a, i) => {
    for (const e of a.events) if (!byId.has(e.id)) byId.set(e.id, thinAction(e, author))
    for (const e of read[i]) if (!byId.has(e.id)) byId.set(e.id, e)
  })
  return [...byId.values()]
}

/**
 * The AskRelay for checking `author`'s builder keys at `relays`: their
 * movement actions read thinned, off the main thread; any other question (a
 * key's own layers) asked as queryAnyUnverified asks it.
 */
export function askThinned(relays: string[], author: string): AskRelay {
  return async (filter) => {
    if (!isActionRead(filter, author)) return queryAnyUnverified(relays, filter)
    const { answers, trouble } = await queryAnyFrames(relays, filter)
    return { events: await thinnedEvents(answers, filter, author), trouble }
  }
}
