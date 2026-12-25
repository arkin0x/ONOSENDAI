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
import { countedPeople, usePresence } from '../usePresence'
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

  it('a forged head is drawn and never counted or chimed for', async () => {
    const sk = generateSecretKey()
    const ev = hopAt(here, 100, sk)
    verdicts.set(ev.id, 'broken')
    usePresence.getState().ingest(ev)
    await answer(ev)
    expect(usePresence.getState().people[getPublicKey(sk)]?.head).toBe('broken')
    expect(counted()).toEqual([])
    expect(usePresence.getState().arrivals).toBe(0)
    expect(chimes.n).toBe(0)
  })

  it('a real check, not a stand-in: a hop with a made-up proof from a fresh key is never counted', async () => {
    headCheckDeps.run = realRun
    const sk = generateSecretKey()
    usePresence.getState().ingest(hopAt(here, 100, sk))
    await vi.waitFor(() => expect(usePresence.getState().people[getPublicKey(sk)]?.head).toBe('broken'))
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

  it("not known yet is not counted, and keeps waiting: the next action's pass is the arrival", async () => {
    const sk = generateSecretKey()
    const first = hopAt(here, 100, sk)
    verdicts.set(first.id, 'unknown')
    usePresence.getState().ingest(first)
    await answer(first)
    expect(counted()).toEqual([])
    expect(chimes.n).toBe(0)
    const next = hopAt({ ...here, x: here.x + 1n }, 200, sk)
    usePresence.getState().ingest(next)
    await answer(next)
    expect(counted()).toEqual([getPublicKey(sk)])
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
    expect(counted()).toEqual([])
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
