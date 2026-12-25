/**
 * headWorker.test.ts - the head check's worker (workers/head.worker.ts) answers each claim by its id, through the
 * structured clone as postMessage carries it (BigInts and all): a real hop passes, one signed for another move does
 * not. And the page's runner (lib/headCheck.ts) posts to one worker kept for the page and takes its answers in order.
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
import { headCheck, headClaimOf, resetHeadChecks, type HeadClaim } from '../../lib/headCheck'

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

afterEach(() => { delete (globalThis as { Worker?: unknown }).Worker; resetHeadChecks() })

describe('the head check worker', () => {
  it('answers each claim by its id: a real hop passes, one signed for another move is broken', async () => {
    await import('../head.worker')
    const onmessage = (globalThis as unknown as { onmessage: (e: { data: unknown }) => Promise<void> }).onmessage
    await onmessage({ data: structuredClone({ id: 7, claim: claimOf(hop) }) })
    await onmessage({ data: structuredClone({ id: 8, claim: claimOf(forged) }) })
    expect(posts).toEqual([{ id: 7, verdict: 'pass' }, { id: 8, verdict: 'broken' }])
  })

  it('the page posts to one worker kept for the page and takes its answers', async () => {
    const made: Array<{ sent: Array<{ id: number; claim: HeadClaim }>; onmessage: ((e: { data: unknown }) => void) | null }> = []
    class FakeWorker {
      sent: Array<{ id: number; claim: HeadClaim }> = []
      onmessage: ((e: { data: unknown }) => void) | null = null
      onerror: (() => void) | null = null
      constructor() { made.push(this) }
      postMessage(m: { id: number; claim: HeadClaim }): void { this.sent.push(structuredClone(m)) }
      terminate(): void {}
    }
    ;(globalThis as { Worker?: unknown }).Worker = FakeWorker
    const a = headCheck(hop)
    const b = headCheck(forged)
    await new Promise((r) => setTimeout(r, 0))
    expect(made).toHaveLength(1)
    const [first, second] = made[0].sent
    made[0].onmessage!({ data: { id: second.id, verdict: 'broken' } })
    made[0].onmessage!({ data: { id: first.id, verdict: 'pass' } })
    expect(await a).toBe('pass')
    expect(await b).toBe('broken')
  })
})
