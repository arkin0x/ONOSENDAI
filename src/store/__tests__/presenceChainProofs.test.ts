/**
 * presenceChainProofs.test.ts - the proofs of work in someone's chain are checked after the chain read, and a step whose
 * work fails sends them back to their spawn (trust then verify, design step 5; lib/chainProofs.ts, lib/neighborChains.ts,
 * store/usePresence.ts). The relay's rules judge a proof's form, not its work, so before this a hop with well-formed tags
 * and wrong work read as valid.
 *
 * Real proofs throughout: a spawn, a real hop, a hop proved under another previous event (well formed, wrong work), and
 * a real hop after it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const onRelays = new Map<string, NostrEvent[]>()
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: async (pubkey: string) => [...(onRelays.get(pubkey) ?? [])],
}))
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  query: async () => [],
  queryEach: async () => [{ url: 'wss://relay.test/', outcome: 'answered' as const, events: [] }],
}))
vi.mock('../../lib/chime', () => ({ chime: () => {} }))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { computeHopProofV2, coordToXyz, findLcaHeight, hexToCoord } from 'cyberspace-core'
import { finalizeEvent, getPublicKey } from 'nostr-tools/pure'
import { hexToBytes } from '@noble/hashes/utils.js'
import { hopTemplate, positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'
import { forgetNeighborChains, readChain } from '../../lib/neighborChains'
import { headCheckDeps, resetHeadChecks } from '../../lib/headCheck'
import { chainProofDeps } from '../../lib/chainProofs'
import { useCyberspace } from '../useCyberspace'
import { drainChainChecks, stopPresence, usePresence } from '../usePresence'
import type { Position } from '../../lib/space'

const sk = hexToBytes('5e'.repeat(32))
const pk = getPublicKey(sk)
const c0 = coordToXyz(hexToCoord(pk))
const home = { x: c0.x, y: c0.y, z: c0.z }
const plane = c0.plane
const at = (dy: bigint): Position => ({ x: home.x, y: home.y + dy, z: home.z })
const clone = (e: unknown): NostrEvent => JSON.parse(JSON.stringify(e)) as NostrEvent

/** A hop from `from` to `to`, after `prev`, its proof made under `provedPrev` (its own previous event unless set). */
function hop(createdAt: number, prev: NostrEvent, genesis: NostrEvent, from: Position, to: Position, provedPrev = prev.id): NostrEvent {
  const p = computeHopProofV2(from.x, from.y, from.z, to.x, to.y, to.z, plane, provedPrev)
  return clone(finalizeEvent(hopTemplate({
    createdAt, genesisId: genesis.id, previousId: prev.id, prevCoordHex: positionHex(from, plane), to, plane,
    proofHash: p.tags.proof, mn: p.tags.mn, mp: p.tags.mp,
  }), sk))
}

const spawn = clone(finalizeEvent(spawnTemplate(pk, 1_000), sk))
const hop1 = hop(1_010, spawn, spawn, home, at(1n))
/** Well-formed tags for its own move, proved under another previous event: its work is wrong. */
const misproved = hop(1_020, hop1, spawn, at(1n), at(2n), '6b'.repeat(32))
const hop3 = hop(1_030, misproved, spawn, at(2n), at(3n))
const fine2 = hop(1_020, hop1, spawn, at(1n), at(2n))

const person = (k: string) => usePresence.getState().people[k]
const fading = (k: string) => usePresence.getState().fading[k]
const realRun = chainProofDeps.run
const realHeadRun = headCheckDeps.run

beforeEach(() => {
  stopPresence()
  forgetNeighborChains()
  resetHeadChecks()
  onRelays.clear()
  useCyberspace.setState({ position: home })
  usePresence.setState({ people: {}, sector: null, loading: false, arrivals: 0, lastArrivalAt: null })
})
afterEach(() => {
  chainProofDeps.run = realRun
  headCheckDeps.run = realHeadRun
  vi.useRealTimers()
})

/** Let every background check settle. */
const settle = async (): Promise<void> => { for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0)) }

describe('a step whose work fails', () => {
  it('deep in the chain, under a newest action that holds: back to their spawn after the read, fading out where they were', async () => {
    onRelays.set(pk, [spawn, hop1, misproved, hop3])
    usePresence.getState().ingest(hop3)
    await drainChainChecks()
    await vi.waitFor(() => expect(person(pk)).toMatchObject({ position: home, frozen: true }))
    expect(fading(pk)).toMatchObject({ position: at(3n) })
  })

  it('as their newest action: its own check alone moves no one, and once the chain read checks its work they go home', async () => {
    onRelays.set(pk, [spawn, hop1, misproved])
    usePresence.getState().ingest(misproved)
    await vi.waitFor(() => expect(person(pk)?.head).toBe('broken'))
    expect(person(pk)).toMatchObject({ position: at(2n) })
    expect(person(pk).frozen).toBeFalsy()
    await drainChainChecks()
    await vi.waitFor(() => expect(person(pk)).toMatchObject({ position: home, frozen: true }))
  })

  it('a later read under the same spawn is frozen at once, with no step checked again', async () => {
    onRelays.set(pk, [spawn, hop1, misproved])
    usePresence.getState().ingest(misproved)
    await drainChainChecks()
    await vi.waitFor(() => expect(person(pk)).toMatchObject({ frozen: true }))
    const run = vi.fn(realRun)
    chainProofDeps.run = run
    usePresence.setState({ people: {} })
    onRelays.set(pk, [spawn, hop1, misproved, hop3])
    usePresence.getState().ingest(hop3)
    await drainChainChecks()
    await settle()
    expect(person(pk)).toMatchObject({ position: home, frozen: true })
    expect(run).not.toHaveBeenCalled()
  })

  it('found after they moved on: their newest action under that spawn is read again and sends them home', async () => {
    let release: () => void = () => {}
    chainProofDeps.run = (items) => new Promise((done) => {
      release = () => { void realRun(items, 50).then(done) }
    })
    onRelays.set(pk, [spawn, hop1, misproved])
    usePresence.getState().ingest(misproved)
    await drainChainChecks()
    // They move on while the check runs.
    onRelays.set(pk, [spawn, hop1, misproved, hop3])
    usePresence.getState().ingest(hop3)
    await drainChainChecks()
    expect(person(pk)).toMatchObject({ position: at(3n) })
    chainProofDeps.run = realRun
    release()
    await vi.waitFor(() => expect(person(pk)).toMatchObject({ position: home, frozen: true }))
  })
})

describe('what a found break leaves behind', () => {
  it('a later read of their chain under that spawn says frozen itself, at the step before the one that failed', async () => {
    onRelays.set(pk, [spawn, hop1, misproved])
    usePresence.getState().ingest(misproved)
    await drainChainChecks()
    await vi.waitFor(() => expect(person(pk)).toMatchObject({ frozen: true }))
    onRelays.set(pk, [spawn, hop1, misproved, hop3])
    const v = await readChain(pk, hop3.id)
    expect(v).toMatchObject({ actionId: hop3.id, spawnId: spawn.id, frozen: true, stand: { position: at(1n) } })
    // And read at the step that failed itself.
    expect(await readChain(pk, misproved.id)).toMatchObject({ actionId: misproved.id, frozen: true, stand: { position: at(1n) } })
  })

  it('found after they moved on to an action no read could place yet: read again, and home once it can be', async () => {
    let release: () => void = () => {}
    chainProofDeps.run = (items) => new Promise((done) => {
      release = () => { void realRun(items, 50).then(done) }
    })
    onRelays.set(pk, [spawn, hop1, misproved])
    usePresence.getState().ingest(misproved)
    await drainChainChecks()
    // They move on; the relays do not have the new action yet, so its read places nothing.
    usePresence.getState().ingest(hop3)
    await drainChainChecks()
    expect(person(pk)).toMatchObject({ position: at(3n) })
    chainProofDeps.run = realRun
    release()
    await settle()
    onRelays.set(pk, [spawn, hop1, misproved, hop3])
    await drainChainChecks()
    await vi.waitFor(() => expect(person(pk)).toMatchObject({ position: home, frozen: true }))
  })
})

describe('no break', () => {
  it('a chain whose every proof holds moves no one', async () => {
    onRelays.set(pk, [spawn, hop1, fine2])
    usePresence.getState().ingest(fine2)
    await drainChainChecks()
    await settle()
    expect(person(pk)).toMatchObject({ position: at(2n), frozen: false })
    expect(fading(pk)).toBeUndefined()
  })

  it('a check that cannot answer is not known yet: they stay where they are', async () => {
    chainProofDeps.run = async () => ['unknown']
    onRelays.set(pk, [spawn, hop1, misproved, hop3])
    usePresence.getState().ingest(hop3)
    await drainChainChecks()
    await settle()
    expect(person(pk)).toMatchObject({ position: at(3n), frozen: false })
    expect(fading(pk)).toBeUndefined()
  })

  it('the biggest move is checked first', async () => {
    // The newest action's own check gives no answer here, so the chain read checks it too.
    headCheckDeps.run = async () => 'unknown'
    const seen: string[] = []
    chainProofDeps.run = async (items) => { seen.push(...items.map((i) => i.id)); return items.map(() => 'pass' as const) }
    const far = hop(1_020, hop1, spawn, at(1n), { ...at(1n), y: at(1n).y ^ (1n << 12n) })
    onRelays.set(pk, [spawn, hop1, far])
    usePresence.getState().ingest(far)
    await drainChainChecks()
    await settle()
    expect(findLcaHeight(home.y, at(1n).y)).toBeLessThan(13)
    expect(seen).toEqual([far.id, hop1.id])
  })
})
