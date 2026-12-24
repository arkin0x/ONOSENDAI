/**
 * rideRetry.test.ts - a ride refused at its last step keeps its proof, and a
 * ride is refused before its work when the head cannot be confirmed (review
 * of #236, item 5).
 *
 * What would go wrong silently: a relay blip at the moment of signing
 * throwing away a finished ride proof, so RIDE again computes minutes of
 * work on a phone from scratch; and a ride computed from a head nobody can
 * confirm, only to be refused when it is done.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() },
  }
})
const calls = vi.hoisted(() => ({ fails: false, proving: null as (() => void) | null, proofs: 0, confirms: 0, answers: [] as Array<unknown[] | null>, clock: Date.now() }))
vi.mock('../../lib/hyperspace/station', async (o) => ({ ...(await o() as object), findStation: () => ({ stop: { height: 4 } }) }))
vi.mock('../../lib/hyperspace/ridePool', async (o) => ({
  ...(await o() as object),
  // A ride proof takes long: long enough that the head is asked about again at signing.
  computeRideProof: async () => { calls.proving?.(); if (calls.fails) throw new Error('a worker stopped'); calls.proofs++; calls.clock += 60_000; vi.setSystemTime(calls.clock); return { rootHex: '0'.repeat(64), mp: 'ab', mnHex: '0'.repeat(16) } },
}))
vi.mock('../../store/useHyperspace', async (o) => ({
  ...(await o() as object),
  getStopByHeight: (height: number) => ({ height, kind: 'port', merkleRoot: 'ab'.repeat(32), blockHash: 'cd'.repeat(32), coordExact: (5n << 200n) + 1n, coordApprox: (5n << 200n) + 1n }),
  getBlockHash: () => 'cd'.repeat(32),
  firstUnhashedHeight: () => null,
}))
vi.mock('../../lib/chains', async (o) => ({
  ...(await o() as object),
  fetchChainEvents: vi.fn(async () => []),
  confirmChainEvents: vi.fn(async () => { calls.confirms++; return calls.answers.length ? calls.answers.shift() : [] }),
}))

import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { enterHyperspaceTemplate, type NostrEvent } from '../../lib/events'
import { HEAD_UNCONFIRMED_MESSAGE, useCyberspace } from '../../store/useCyberspace'
import { useHyperspace } from '../../store/useHyperspace'
import '../../store/saidFailure'
import { useToast } from '../../store/useToast'
import { abortRide, useRideRun, startRide } from '../HyperspacePanel'
import { placeSpawn } from '../../store/fixtures/placeSpawn'

/** A fresh chain boarded at its spawn, with a destination chosen. */
async function boarded(): Promise<void> {
  useCyberspace.setState({ events: [] })
  await placeSpawn()
  const s = useCyberspace.getState()
  const pk = s.identity.pubkey
  const enter = await s.signEvent(enterHyperspaceTemplate({ createdAt: s.events[0].created_at + 1, genesisId: s.genesisId, previousId: s.prevEventId, coordHex: pk, proofHash: 'a'.repeat(64) })) as NostrEvent
  const { x, y, z, plane } = coordToXyz(hexToCoord(pk))
  useCyberspace.setState({ events: [...s.events, enter], prevEventId: enter.id, position: { x, y, z }, headPlane: plane, plane, transit: { stage: 'boarded', enterEventId: enter.id, enterCoordHex: pk }, chainConflict: null })
  useHyperspace.setState({ destination: 5, tipHeight: 10 })
  useRideRun.setState({ error: null, stopped: null, progress: null, path: null })
}

describe('a ride and the head check', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    calls.clock += 60_000
    vi.setSystemTime(calls.clock)
    calls.fails = false
    calls.proving = null
    calls.proofs = 0
    calls.confirms = 0
    calls.answers = []
  })

  it('a ride refused at signing keeps its proof: RIDE again signs it without computing it again', async () => {
    await boarded()
    const events = useCyberspace.getState().events.length
    // Confirmed before the work; at signing the relay does not answer, twice.
    calls.answers = [[], null, null]
    await startRide()
    expect(useRideRun.getState().error).toBe(HEAD_UNCONFIRMED_MESSAGE)
    expect(calls.proofs).toBe(1)
    expect(useCyberspace.getState().events).toHaveLength(events)
    await startRide()
    expect(calls.proofs).toBe(1)
    expect(useCyberspace.getState().events).toHaveLength(events + 1)
    expect(useRideRun.getState().error).toBeNull()
  })

  it('a ride whose head cannot be confirmed is refused before any work', async () => {
    await boarded()
    calls.answers = [null, null]
    await startRide()
    expect(calls.proofs).toBe(0)
    expect(useRideRun.getState().error).toBe(HEAD_UNCONFIRMED_MESSAGE)
  })

  const said = (): unknown => { const f = useToast.getState().failure; return f && { label: f.label, meta: f.meta } }

  it('every end of a ride proved here is said, and what is kept is signed by RIDE', async () => {
    await boarded()
    useToast.setState({ failure: null })
    const real = useCyberspace.getState().signEvent
    // You decline.
    useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } })
    await startRide()
    expect(said()).toEqual({ label: 'NOT SIGNED', meta: 'Your ride is kept.' })
    // The relays cannot say where your chain stands.
    calls.answers = [[], null, null]
    await startRide()
    expect(said()).toEqual({ label: 'YOUR RIDE DID NOT HAPPEN', meta: 'It could not be signed yet. Your ride is kept.' })
    expect(calls.proofs).toBe(1)
    // Your chain moves while your signer is asked.
    useCyberspace.setState({ signEvent: async (t) => { const ev = await real(t); useCyberspace.setState({ prevEventId: 'e'.repeat(64) }); return ev } })
    await startRide()
    expect(said()).toEqual({ label: 'YOUR RIDE DID NOT HAPPEN', meta: 'Your chain moved first. Nothing was charged.' })
    expect(useHyperspace.getState().destination).toBe(5)
    useCyberspace.setState({ signEvent: real })
  })

  it('a ride kept to one block is not said to be kept when a ride to another fails', async () => {
    await boarded()
    const real = useCyberspace.getState().signEvent
    useCyberspace.setState({ signEvent: async () => { throw new Error('user rejected') } })
    await startRide()
    expect(said()).toEqual({ label: 'NOT SIGNED', meta: 'Your ride is kept.' })
    useCyberspace.setState({ signEvent: real })
    calls.fails = true
    useHyperspace.setState({ destination: 6 })
    await startRide()
    expect(said()).toEqual({ label: 'YOUR RIDE DID NOT HAPPEN', meta: 'This device did not finish it. Nothing was charged.' })
    // The first one is still kept: back to its block, and it is signed as it is. The card goes as RIDE is pressed, and stays gone.
    useHyperspace.setState({ destination: 5 })
    let asked: unknown = 'not asked'
    useCyberspace.setState({ signEvent: async (t) => { asked = said(); return real(t) } })
    await startRide()
    useCyberspace.setState({ signEvent: real })
    expect([asked, said()]).toEqual([null, null])
    expect({ proofs: calls.proofs, landed: useCyberspace.getState().events.at(-1)!.tags.some((t) => t[0] === 'A' && t[1] === 'hyperjump') }).toEqual({ proofs: 1, landed: true })
  })

  it('RIDE again from the boarding, proved here: the old card goes as it begins, and stays gone once you have landed', async () => {
    await boarded()
    useToast.setState({ failure: null })
    calls.fails = true
    await startRide()
    expect(said()).toEqual({ label: 'YOUR RIDE DID NOT HAPPEN', meta: 'This device did not finish it. Nothing was charged.' })
    calls.fails = false
    const seen: unknown[] = []
    calls.proving = () => { seen.push(said()) }
    await startRide()
    expect([seen, said(), useCyberspace.getState().transit]).toEqual([[null], null, null])
  })

  it('CANCEL while your signer is asked is not a failure', async () => {
    await boarded()
    useToast.setState({ failure: null })
    const real = useCyberspace.getState().signEvent
    useCyberspace.setState({ signEvent: async (t) => { abortRide(); return real(t) } })
    await startRide()
    useCyberspace.setState({ signEvent: real })
    expect({ card: said(), why: useRideRun.getState().error }).toEqual({ card: null, why: null })
  })
})
