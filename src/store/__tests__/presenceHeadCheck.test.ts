/**
 * presenceHeadCheck.test.ts - drawing never waits, counting does (trust then verify, design step 2, ruled 12-25;
 * store/usePresence.ts, lib/headCheck.ts). Someone new is drawn at once; the sector chip counts them and the chime
 * sounds only once their newest action holds up on its own. A forged head is drawn and never counted or chimed for.
 * Someone counted stays counted while a new action is checked, and drops out if it does not hold. Someone kept on the
 * device from before is checked when the relay brings the same action again.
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

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { hopTemplate, positionHex, type NostrEvent } from '../../lib/events'
import { headCheckDeps, resetHeadChecks, type HeadVerdict } from '../../lib/headCheck'
import { HEAD_FALLBACK_MS, HEAD_RETRY_MS, countedPeople, usePresence } from '../usePresence'
import { useCyberspace } from '../useCyberspace'
import { useChat } from '../useChat'

const SECTOR = 1n << 30n
const here = { x: 5n * SECTOR + 7n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }

function hopAt(at: { x: bigint; y: bigint; z: bigint }, createdAt: number, sk: Uint8Array): NostrEvent {
  return finalizeEvent(hopTemplate({ createdAt, genesisId: 'a'.repeat(64), previousId: 'b'.repeat(64), prevCoordHex: positionHex(at, 0), to: at, plane: 0, proofHash: 'c'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk) as NostrEvent
}

/** The verdict each event's head check gives, by id, held until `answer` lets it out. */
const verdicts = new Map<string, HeadVerdict>()
const held = new Map<string, () => void>()
function answer(ev: NostrEvent): Promise<void> {
  held.get(ev.id)?.()
  held.delete(ev.id)
  return new Promise((r) => setTimeout(r, 0))
}
const realRun = headCheckDeps.run
const counted = (): string[] => countedPeople(usePresence.getState().people, useCyberspace.getState().identity.pubkey, new Set()).map((p) => p.pubkey)

beforeEach(() => {
  chimes.n = 0
  verdicts.clear()
  held.clear()
  resetHeadChecks()
  // The hops here carry made-up proofs: what their check says is set per test, and held until answered.
  headCheckDeps.run = (c) => new Promise<HeadVerdict>((resolve) => {
    const id = c.claim.eventId ?? ''
    held.set(id, () => resolve(verdicts.get(id) ?? 'pass'))
  })
  usePresence.setState({ people: {}, sector: null, loading: false, arrivals: 0, lastArrivalAt: null })
  useCyberspace.setState({ position: here, targets: {} })
  useChat.setState({ muted: false })
})
afterEach(() => { headCheckDeps.run = realRun })

describe('drawing never waits, counting does', () => {
  it('someone new is drawn at once, and counted with the chime only when their newest action holds up', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    usePresence.getState().ingest(ev)
    expect(usePresence.getState().people[getPublicKey(sk)]).toBeDefined()
    expect(counted()).toEqual([])
    expect(usePresence.getState().arrivals).toBe(0)
    expect(chimes.n).toBe(0)
    await answer(ev)
    expect(counted()).toEqual([getPublicKey(sk)])
    expect(usePresence.getState().arrivals).toBe(1)
    expect(usePresence.getState().lastArrivalAt).not.toBeNull()
    expect(chimes.n).toBe(1)
  })

  it('a forged head is drawn and never counted or chimed for, and goes back to its spawn', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    verdicts.set(ev.id, 'broken')
    usePresence.getState().ingest(ev)
    expect(usePresence.getState().people[getPublicKey(sk)]).toBeDefined()
    await answer(ev)
    // A proven break (ruling 1 of 12-25): back to their spawn, which is not near here, fading out where they were.
    expect(usePresence.getState().people[getPublicKey(sk)]).toBeUndefined()
    expect(usePresence.getState().fading[getPublicKey(sk)]).toMatchObject({ position: here })
    expect(counted()).toEqual([])
    expect(usePresence.getState().arrivals).toBe(0)
    expect(chimes.n).toBe(0)
  })

  it('a real check, not a stand-in: a hop with a made-up proof from a fresh key is never counted', async () => {
    headCheckDeps.run = realRun
    const sk = generateSecretKey()
    usePresence.getState().ingest(hopAt(here, 100, sk))
    await vi.waitFor(() => expect(usePresence.getState().fading[getPublicKey(sk)]).toBeDefined())
    expect(usePresence.getState().people[getPublicKey(sk)]).toBeUndefined()
    expect(counted()).toEqual([])
    expect(chimes.n).toBe(0)
  })

  it('someone counted stays counted while a new action is checked, and drops out if it does not hold', async () => {
    const sk = generateSecretKey()
    const first = hopAt(here, 100, sk)
    usePresence.getState().ingest(first)
    await answer(first)
    const next = hopAt({ ...here, x: here.x + 1n }, 200, sk)
    verdicts.set(next.id, 'broken')
    usePresence.getState().ingest(next)
    expect(counted()).toEqual([getPublicKey(sk)])
    await answer(next)
    expect(counted()).toEqual([])
    // A later move is never an arrival, held up or not.
    expect(usePresence.getState().arrivals).toBe(1)
  })

  it("a check that answers after a newer action is not applied: the newer action's own check decides", async () => {
    const sk = generateSecretKey()
    const first = hopAt(here, 100, sk)
    verdicts.set(first.id, 'broken')
    usePresence.getState().ingest(first)
    const next = hopAt({ ...here, x: here.x + 1n }, 200, sk)
    usePresence.getState().ingest(next)
    await answer(first)
    expect(usePresence.getState().people[getPublicKey(sk)]?.head).toBeUndefined()
    expect(chimes.n).toBe(0)
    await answer(next)
    expect(counted()).toEqual([getPublicKey(sk)])
    expect(usePresence.getState().arrivals).toBe(1)
    expect(chimes.n).toBe(1)
  })

  it('someone seen during the backfill is counted once checked, with no chime', async () => {
    usePresence.setState({ loading: true })
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    usePresence.getState().ingest(ev)
    await answer(ev)
    expect(counted()).toEqual([getPublicKey(sk)])
    expect(usePresence.getState().arrivals).toBe(0)
    expect(chimes.n).toBe(0)
  })

  it('someone kept on the device from before, not yet checked, is checked when the relay brings the same action', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    const pk = getPublicKey(sk)
    usePresence.setState({ people: { [pk]: { pubkey: pk, position: here, plane: 0, lastActive: 100, type: 'hop', checkedAt: 100, actionId: ev.id } } })
    usePresence.getState().ingest(ev)
    await answer(ev)
    expect(counted()).toEqual([pk])
    expect(chimes.n).toBe(0)
  })

  it('someone who arrives and leaves before the check answers is not announced', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    usePresence.getState().ingest(ev)
    usePresence.getState().forget(getPublicKey(sk))
    await answer(ev)
    expect(usePresence.getState().arrivals).toBe(0)
    expect(chimes.n).toBe(0)
  })
})

describe('a check that cannot answer never leaves a real player uncounted', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })

  it('"not known yet" is asked again after a short wait, and a pass then counts them with the chime', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    verdicts.set(ev.id, 'unknown')
    usePresence.getState().ingest(ev)
    held.get(ev.id)!()
    held.delete(ev.id)
    await vi.advanceTimersByTimeAsync(0)
    expect(counted()).toEqual([])
    expect(chimes.n).toBe(0)
    verdicts.set(ev.id, 'pass')
    await vi.advanceTimersByTimeAsync(HEAD_RETRY_MS[0])
    expect(held.has(ev.id)).toBe(true)
    held.get(ev.id)!()
    await vi.advanceTimersByTimeAsync(0)
    expect(counted()).toEqual([getPublicKey(sk)])
    expect(chimes.n).toBe(1)
    // Settled: nothing more is asked, and the fallback does not announce them again.
    held.clear()
    await vi.advanceTimersByTimeAsync(HEAD_FALLBACK_MS + HEAD_RETRY_MS.reduce((a, b) => a + b, 0))
    expect(held.size).toBe(0)
    expect(chimes.n).toBe(1)
    expect(usePresence.getState().arrivals).toBe(1)
  })

  it('a check still waiting its turn behind a stuck one is not counted by the fallback: its own verdict decides', async () => {
    const skA = generateSecretKey()
    const skB = generateSecretKey()
    const b = hopAt(here, 100, skB)
    usePresence.getState().ingest(hopAt(here, 100, skA))
    usePresence.getState().ingest(b)
    await vi.advanceTimersByTimeAsync(0)
    expect(held.has(b.id)).toBe(false)
    await vi.advanceTimersByTimeAsync(HEAD_FALLBACK_MS)
    // The stuck one is let go and counted as before; the one behind it now runs, and is not counted for waiting.
    expect(counted()).toEqual([getPublicKey(skA)])
    expect(held.has(b.id)).toBe(true)
    verdicts.set(b.id, 'broken')
    held.get(b.id)!()
    await vi.advanceTimersByTimeAsync(0)
    expect(counted()).toEqual([getPublicKey(skA)])
    expect(usePresence.getState().arrivals).toBe(1)
    expect(chimes.n).toBe(1)
  })

  it('a check that hangs counts them as before after HEAD_FALLBACK_MS, with the chime', async () => {
    const sk = generateSecretKey()
    usePresence.getState().ingest(hopAt(here, 100, sk))
    await vi.advanceTimersByTimeAsync(HEAD_FALLBACK_MS - 1)
    expect(counted()).toEqual([])
    expect(chimes.n).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    expect(usePresence.getState().people[getPublicKey(sk)]?.head).toBe('unknown')
    expect(counted()).toEqual([getPublicKey(sk)])
    expect(usePresence.getState().arrivals).toBe(1)
    expect(chimes.n).toBe(1)
  })

  it('"not known yet" past the fallback counts them as before; a later answer that fails still takes them out of the count', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    verdicts.set(ev.id, 'unknown')
    usePresence.getState().ingest(ev)
    for (let t = 0; t < HEAD_FALLBACK_MS; t += 1000) {
      held.get(ev.id)?.()
      held.delete(ev.id)
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(counted()).toEqual([getPublicKey(sk)])
    expect(chimes.n).toBe(1)
    verdicts.set(ev.id, 'broken')
    await vi.advanceTimersByTimeAsync(HEAD_RETRY_MS[1])
    held.get(ev.id)?.()
    await vi.advanceTimersByTimeAsync(0)
    // Back to their spawn, elsewhere: gone from here.
    expect(usePresence.getState().people[getPublicKey(sk)]).toBeUndefined()
    expect(counted()).toEqual([])
    // An arrival announced is not announced twice.
    expect(chimes.n).toBe(1)
  })

  it('the waits end when the person shows a newer action: only its own check and fallback stand', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    verdicts.set(ev.id, 'unknown')
    usePresence.getState().ingest(ev)
    held.get(ev.id)!()
    held.delete(ev.id)
    await vi.advanceTimersByTimeAsync(0)
    const next = hopAt({ ...here, x: here.x + 1n }, 200, sk)
    usePresence.getState().ingest(next)
    held.get(next.id)!()
    await vi.advanceTimersByTimeAsync(0)
    expect(counted()).toEqual([getPublicKey(sk)])
    held.clear()
    await vi.advanceTimersByTimeAsync(HEAD_FALLBACK_MS + HEAD_RETRY_MS.reduce((a, b) => a + b, 0))
    expect(held.size).toBe(0)
    expect(chimes.n).toBe(1)
  })
})
