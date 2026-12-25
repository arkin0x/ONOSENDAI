/**
 * headWorker.test.ts - the head check's worker (workers/head.worker.ts) answers each claim by its id, through the
 * structured clone as postMessage carries it (BigInts and all): a real hop passes, one signed for another move does
 * not. And the page's runner (lib/headCheck.ts) posts to one worker kept for the page, one check at a time, and shuts a
 * worker stuck past the time limit for a new one.
 */
import { afterEach, describe, expect, it } from 'vitest'

const posts = vi.hoisted(() => {
  const posts: unknown[] = []
  const g = globalThis as unknown as { self?: unknown; postMessage?: (m: unknown) => void }
  g.self = globalThis
  g.postMessage = (m: unknown) => { posts.push(m) }
  return posts
})

import { vi } from 'vitest'
import { computeHopProofV2, coordToXyz, hexToCoord } from 'cyberspace-core'
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { hexToBytes } from '@noble/hashes/utils.js'
import { hopTemplate, parseAction, spawnTemplate, type NostrEvent } from '../../lib/events'
import { HEAD_CHECK_TIMEOUT_MS, headCheck, headClaimOf, headVerdictOf, resetHeadChecks, type HeadClaim } from '../../lib/headCheck'

// A fixed key: every run checks the same events.
const sk = hexToBytes('3c'.repeat(32))
const pk = getPublicKey(sk)
const at = coordToXyz(hexToCoord(pk))
const spawn = finalizeEvent(spawnTemplate(pk, 1_700_000_000), sk) as NostrEvent
const to = { x: at.x ^ (1n << 9n), y: at.y, z: at.z }
const proof = computeHopProofV2(at.x, at.y, at.z, to.x, to.y, to.z, at.plane, spawn.id)
const link = { createdAt: 1_700_000_010, genesisId: spawn.id, previousId: spawn.id, prevCoordHex: pk, to, plane: at.plane }
const clone = (e: unknown): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent
const hop = clone(finalizeEvent(hopTemplate({ ...link, proofHash: proof.tags.proof, mn: proof.tags.mn, mp: proof.tags.mp }), sk))
const forged = clone(finalizeEvent(hopTemplate({ ...link, to: { ...to, y: to.y ^ (1n << 9n) }, proofHash: proof.tags.proof, mn: proof.tags.mn, mp: proof.tags.mp }), sk))
const claimOf = (ev: NostrEvent): HeadClaim => headClaimOf(ev, parseAction(ev)!) as HeadClaim

afterEach(() => { vi.useRealTimers(); resetHeadChecks(); delete (globalThis as { Worker?: unknown }).Worker })

type Fake = { sent: Array<{ id: number; claim: HeadClaim }>; onmessage: ((e: { data: unknown }) => void) | null; terminated: boolean }
/** Stands in for the browser's Worker: keeps what it was sent, answers only when the test says. */
function fakeWorkers(): Fake[] {
  const made: Fake[] = []
  class FakeWorker implements Fake {
    sent: Array<{ id: number; claim: HeadClaim }> = []
    onmessage: ((e: { data: unknown }) => void) | null = null
    onerror: (() => void) | null = null
    terminated = false
    constructor() { made.push(this) }
    postMessage(m: { id: number; claim: HeadClaim }): void { this.sent.push(structuredClone(m)) }
    terminate(): void { this.terminated = true }
  }
  ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
  return made
}

describe('the head check worker', () => {
  it('answers each claim by its id: a real hop passes, one signed for another move is broken', async () => {
    await import('../head.worker')
    const onmessage = (globalThis as unknown as { onmessage: (e: { data: unknown }) => Promise<void> }).onmessage
    await onmessage({ data: structuredClone({ id: 7, claim: claimOf(hop) }) })
    await onmessage({ data: structuredClone({ id: 8, claim: claimOf(forged) }) })
    expect(posts).toEqual([{ id: 7, verdict: 'pass' }, { id: 8, verdict: 'broken' }])
  })

  it('the page posts to one worker kept for the page, one check at a time, and takes its answers', async () => {
    const made = fakeWorkers()
    const other = clone(finalizeEvent(hopTemplate({ ...link, proofHash: proof.tags.proof, mn: proof.tags.mn, mp: proof.tags.mp }), hexToBytes('4d'.repeat(32))))
    const a = headCheck(hop)
    const b = headCheck(other)
    await new Promise((r) => setTimeout(r, 0))
    expect(made).toHaveLength(1)
    expect(made[0].sent).toHaveLength(1)
    made[0].onmessage!({ data: { id: made[0].sent[0].id, verdict: 'pass' } })
    expect(await a).toBe('pass')
    await new Promise((r) => setTimeout(r, 0))
    expect(made[0].sent).toHaveLength(2)
    made[0].onmessage!({ data: { id: made[0].sent[1].id, verdict: 'broken' } })
    expect(await b).toBe('broken')
    expect(made).toHaveLength(1)
  })

  it('a worker stuck past the time limit is shut and a new one takes the next check', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const made = fakeWorkers()
    const stuck = headCheck(hop)
    await vi.advanceTimersByTimeAsync(0)
    expect(made).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(HEAD_CHECK_TIMEOUT_MS)
    expect(await stuck).toBe('unknown')
    expect(made[0].terminated).toBe(true)
    const next = headCheck(forged)
    await vi.advanceTimersByTimeAsync(0)
    expect(made).toHaveLength(2)
    made[1].onmessage!({ data: { id: made[1].sent[0].id, verdict: 'broken' } })
    expect(await next).toBe('broken')
    // A late answer from the shut worker changes nothing.
    made[0].onmessage?.({ data: { id: made[0].sent[0].id, verdict: 'pass' } })
    expect(headVerdictOf(hop.id)).toBeUndefined()
  })
})
