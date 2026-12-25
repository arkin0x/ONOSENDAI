/**
 * presenceHeadRequeue.test.ts - a check let go from a full queue is asked again when the queue drains, even after its
 * retries ran out (store/usePresence.ts, lib/headCheck.ts onHeadQueueIdle). A crowd that outlasts the retries no longer
 * leaves a real player uncounted until they move again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const chimes = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/chime', () => ({ chime: () => { chimes.n++ } }))
/** The head check, stood in for: each ask takes the next answer set for its event, 'busy' once they run out. */
const fake = vi.hoisted(() => ({ answers: new Map<string, string[]>(), asks: new Map<string, number>(), idle: new Set<() => void>() }))
vi.mock('../../lib/headCheck', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/headCheck')>()),
  headCheck: async (ev: { id: string }) => {
    fake.asks.set(ev.id, (fake.asks.get(ev.id) ?? 0) + 1)
    return fake.answers.get(ev.id)?.shift() ?? 'busy'
  },
  headCheckState: () => undefined,
  onHeadQueueIdle: (fn: () => void) => { fake.idle.add(fn); return () => { fake.idle.delete(fn) } },
}))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { hopTemplate, positionHex, type NostrEvent } from '../../lib/events'
import { HEAD_FALLBACK_MS, HEAD_RETRY_MS, countedPeople, usePresence } from '../usePresence'
import { useCyberspace } from '../useCyberspace'
import { useChat } from '../useChat'

const SECTOR = 1n << 30n
const here = { x: 5n * SECTOR + 7n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
function hopAt(sk: Uint8Array): NostrEvent {
  return finalizeEvent(hopTemplate({ createdAt: 100, genesisId: 'a'.repeat(64), previousId: 'b'.repeat(64), prevCoordHex: positionHex(here, 0), to: here, plane: 0, proofHash: 'c'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk) as NostrEvent
}
const counted = (): string[] => countedPeople(usePresence.getState().people, useCyberspace.getState().identity.pubkey, new Set()).map((p) => p.pubkey)
const drained = async (): Promise<void> => { for (const fn of [...fake.idle]) fn(); await vi.advanceTimersByTimeAsync(0) }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  chimes.n = 0
  fake.answers.clear()
  fake.asks.clear()
  usePresence.setState({ people: {}, sector: null, loading: false, arrivals: 0, lastArrivalAt: null })
  useCyberspace.setState({ position: here, targets: {} })
  useChat.setState({ muted: false })
})
afterEach(() => { vi.useRealTimers() })

describe('a check let go from a full queue', () => {
  it('is asked again when the queue drains after its retries ran out, and a pass then counts them with the chime', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(sk)
    usePresence.getState().ingest(ev)
    await vi.advanceTimersByTimeAsync(HEAD_FALLBACK_MS + HEAD_RETRY_MS.reduce((a, b) => a + b, 0) + 60_000)
    // Asked once and on each retry, let go every time: never counted by waiting.
    expect(fake.asks.get(ev.id)).toBe(1 + HEAD_RETRY_MS.length)
    expect(counted()).toEqual([])
    fake.answers.set(ev.id, ['pass'])
    await drained()
    expect(fake.asks.get(ev.id)).toBe(2 + HEAD_RETRY_MS.length)
    expect(counted()).toEqual([getPublicKey(sk)])
    expect(chimes.n).toBe(1)
    // Settled: a later drain asks nothing more.
    await drained()
    expect(fake.asks.get(ev.id)).toBe(2 + HEAD_RETRY_MS.length)
  })

  it('a check waiting on a retry is left to it, and one that ran and could not answer is not asked on a drain', async () => {
    const a = hopAt(generateSecretKey())
    const b = hopAt(generateSecretKey())
    fake.answers.set(b.id, ['unknown'])
    usePresence.getState().ingest(a)
    usePresence.getState().ingest(b)
    await vi.advanceTimersByTimeAsync(0)
    await drained()
    expect(fake.asks.get(a.id)).toBe(1)
    expect(fake.asks.get(b.id)).toBe(1)
  })
})
