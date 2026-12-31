/**
 * presenceChains.test.ts - where a neighbor with a broken chain stands, kept
 * right as they keep acting (review of #227, items 1 to 3, and the targets
 * and recent-avatars nit).
 *
 * What would go wrong silently: a neighbor who respawned staying frozen
 * forever because their new actions never get their chain read again; a
 * slow read of their old chain re-freezing them after they respawned; a
 * neighbor known to be broken shown unfrozen after you cross a sector; and
 * presence downloading a whole chain for every action an active neighbor
 * makes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Each pubkey's events on the relays. */
const onRelays = new Map<string, NostrEvent[]>()
/** Every chain fetch: its arguments. */
const fetches: Array<{ pubkey: string; knownSpawnId?: string; have: number; since?: number }> = []
/** Held back while set: a fetch waits for it. */
let gate: Promise<void> | null = null
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: async (pubkey: string, knownSpawnId?: string, have: NostrEvent[] = [], since?: number) => {
    fetches.push({ pubkey, knownSpawnId, have: have.length, since })
    const snapshot = [...(onRelays.get(pubkey) ?? [])]
    if (gate) await gate
    return snapshot
  },
}))
/** What the sweep's "newest action" question answers. */
let newestOnRelay: NostrEvent | null = null
/** Whether a relay answers the sweep at all (false: every relay unreachable, as right after a resume). */
let relayAnswers = true
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  query: async () => (newestOnRelay ? [newestOnRelay] : []),
  queryEach: async () => (relayAnswers
    ? [{ url: 'wss://relay.test/', outcome: 'answered' as const, events: newestOnRelay ? [newestOnRelay] : [] }]
    : [{ url: 'wss://relay.test/', outcome: 'unreachable' as const, reason: 'connection closed', events: [] }]),
}))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { parseAction, positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'
import { NEIGHBORS_KEPT, SINCE_MARGIN_S, forgetNeighborChains, heldChain, neighborCacheSizes, readChain, standingOf } from '../../lib/neighborChains'
import { useCyberspace } from '../useCyberspace'
import { checkChain, drainChainChecks, pendingChainChecks, stopPresence, sweep, usePresence } from '../usePresence'
import { hopEvent } from '../../lib/__tests__/chainFixtures'
import { chainProofDeps } from '../../lib/chainProofs'
import type { Position } from '../../lib/space'

/** A neighbor: spawn, a valid hop, then a hop that starts elsewhere (broken), and one more after it. */
function neighbor() {
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  const home = coordToXyz(hexToCoord(pk))
  const at = (dy: bigint): Position => ({ x: home.x, y: home.y + dy, z: home.z })
  const hex = (p: Position): string => positionHex(p, home.plane)
  const sign = (e: NostrEvent): NostrEvent => finalizeEvent({ kind: e.kind, created_at: e.created_at, content: '', tags: e.tags }, sk) as NostrEvent
  const spawn = finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent
  const hop1 = sign(hopEvent({ pubkey: pk, createdAt: 1_010, genesisId: spawn.id, previousId: spawn.id, c: pk, to: at(1n), plane: home.plane }))
  const stray = sign(hopEvent({ pubkey: pk, createdAt: 1_020, genesisId: spawn.id, previousId: hop1.id, c: hex(at(7n)), to: at(8n), plane: home.plane }))
  const later = sign(hopEvent({ pubkey: pk, createdAt: 1_030, genesisId: spawn.id, previousId: stray.id, c: hex(at(8n)), to: at(9n), plane: home.plane }))
  // A respawn, and a valid hop on the new chain.
  const spawn2 = finalizeEvent(spawnTemplate(pk, 2_000), sk) as NostrEvent
  const hopB = sign(hopEvent({ pubkey: pk, createdAt: 2_010, genesisId: spawn2.id, previousId: spawn2.id, c: pk, to: at(3n), plane: home.plane }))
  return { pk, home: { x: home.x, y: home.y, z: home.z }, at, hex, sign, plane: home.plane, spawn, hop1, stray, later, spawn2, hopB }
}

const person = (pk: string) => usePresence.getState().people[pk]

const realProofRun = chainProofDeps.run
beforeEach(() => {
  stopPresence()
  forgetNeighborChains()
  onRelays.clear()
  fetches.length = 0
  gate = null
  newestOnRelay = null
  // The fixture hops carry stand-in proofs; checking their work is presenceChainProofs.test.ts's.
  chainProofDeps.run = async (items) => items.map(() => 'pass' as const)
})
afterEach(() => { chainProofDeps.run = realProofRun })

/** A neighbor whose chain is proven broken, back at their spawn (ruling 1 of 12-25; before it, frozen at hop1), with "you" standing at their home. */
async function frozenNeighbor(): Promise<ReturnType<typeof neighbor>> {
  const n = neighbor()
  useCyberspace.setState({ position: n.home })
  onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
  usePresence.getState().ingest(n.stray)
  await drainChainChecks()
  expect(person(n.pk)).toMatchObject({ frozen: true, position: n.home })
  return n
}

describe('item 1: a broken neighbor stays at their spawn, and is read again when they respawn', () => {
  it('a new action under the broken spawn keeps them at their spawn with no new read (ruling 1 of 12-25: the break holds for the whole spawn)', async () => {
    const n = await frozenNeighbor()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray, n.later])
    usePresence.getState().ingest(n.later)
    expect(pendingChainChecks()).toEqual([])
    expect(person(n.pk)).toMatchObject({ frozen: true, position: n.home, actionId: n.later.id })
  })

  it("the sweep keeps them at their spawn as well, with no new read", async () => {
    const n = await frozenNeighbor()
    usePresence.setState((s) => ({ people: { ...s.people, [n.pk]: { ...s.people[n.pk], checkedAt: 0 } } }))
    newestOnRelay = n.later
    await sweep()
    expect(pendingChainChecks()).toEqual([])
    expect(person(n.pk)).toMatchObject({ frozen: true, position: n.home, actionId: n.later.id })
  })

  it('a sweep no relay answers keeps the person; one that answers with nothing drops them (arkinox, 2026-10-12)', async () => {
    const n = await frozenNeighbor()
    usePresence.setState((s) => ({ people: { ...s.people, [n.pk]: { ...s.people[n.pk], checkedAt: 0 } } }))
    newestOnRelay = null
    relayAnswers = false
    try {
      await sweep()
      expect(usePresence.getState().people[n.pk]).toBeDefined()
    } finally {
      relayAnswers = true
    }
    await sweep()
    expect(usePresence.getState().people[n.pk]).toBeUndefined()
  })

  it('a read that finds the chain valid clears frozen and places them at its head', async () => {
    const n = await frozenNeighbor()
    // They respawned and hopped; the spawn itself never reached this feed.
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray, n.spawn2, n.hopB])
    usePresence.getState().ingest(n.hopB)
    expect(person(n.pk).frozen).toBe(true)
    await drainChainChecks()
    expect(person(n.pk)).toMatchObject({ frozen: false, position: n.at(3n) })
  })

  it('a slow read of the old, broken chain does not re-freeze someone who respawned meanwhile', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    let open!: () => void
    gate = new Promise((r) => { open = r })
    const reading = checkChain(n.pk)
    usePresence.getState().ingest(n.spawn2)
    open()
    await reading
    expect(person(n.pk)).toMatchObject({ frozen: false, position: n.home, actionId: n.spawn2.id })
  })
})

describe('item 2: a neighbor known to be broken is frozen at once when met again', () => {
  it('after a sector change empties the people, re-ingesting them places them frozen without asking again', async () => {
    const n = await frozenNeighbor()
    const asked = fetches.length
    usePresence.setState({ people: {} })
    usePresence.getState().ingest(n.stray)
    expect(person(n.pk)).toMatchObject({ frozen: true, position: n.home })
    expect(pendingChainChecks()).toEqual([])
    expect(fetches.length).toBe(asked)
  })
})

describe("item 3: a neighbor's chain is kept and only what is newer is asked for", () => {
  it('the second read names the spawn, hands over what is held and asks from a margin before the newest second held', async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1])
    usePresence.getState().ingest(n.hop1)
    await drainChainChecks()
    expect(fetches[0]).toEqual({ pubkey: n.pk, knownSpawnId: undefined, have: 0, since: undefined })
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    usePresence.getState().ingest(n.stray)
    await drainChainChecks()
    expect(fetches[1]).toEqual({ pubkey: n.pk, knownSpawnId: n.spawn.id, have: 2, since: n.hop1.created_at - SINCE_MARGIN_S })
  })

  it('a new newest spawn reads the new chain and lets the old one go', async () => {
    const n = await frozenNeighbor()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray, n.spawn2, n.hopB])
    usePresence.getState().ingest(n.hopB)
    await drainChainChecks()
    const held = heldChain(n.pk).map((e) => e.id)
    expect(held).toContain(n.hopB.id)
    expect(held).not.toContain(n.hop1.id)
    expect(held).not.toContain(n.stray.id)
  })
})

describe('targets and recent avatars place a broken neighbor where the chain froze', () => {
  it('a target with a broken chain is at its last valid position', () => {
    const n = neighbor()
    useCyberspace.getState().addTarget(n.pk)
    useCyberspace.getState().setTargetChain(n.pk, [n.spawn, n.hop1, n.stray, n.later])
    expect(useCyberspace.getState().targets[n.pk].position).toEqual(n.at(1n))
    useCyberspace.getState().removeTarget(n.pk)
  })

  it("the recent avatars list uses presence's cached read: frozen when known, as the action says otherwise", async () => {
    const n = neighbor()
    expect(standingOf(parseAction(n.stray)!).position).toEqual(n.at(8n))
    await frozenNeighborFrom(n)
    expect(standingOf(parseAction(n.stray)!).position).toEqual(n.at(1n))
  })
})

/** frozenNeighbor, for a neighbor already made. */
async function frozenNeighborFrom(n: ReturnType<typeof neighbor>): Promise<void> {
  useCyberspace.setState({ position: n.home })
  onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
  usePresence.getState().ingest(n.stray)
  await drainChainChecks()
}

describe('final review: the caches shrink, and one placement rule', () => {
  it('keeps the most recently seen people only, and lets a forgotten person\'s chain go', async () => {
    const first = neighbor()
    onRelays.set(first.pk, [first.spawn, first.hop1])
    await readChain(first.pk, first.hop1.id)
    for (let i = 0; i < NEIGHBORS_KEPT; i++) {
      const pk = `${i.toString(16).padStart(8, '0')}`.padEnd(64, 'a')
      onRelays.set(pk, [])
      await readChain(pk, 'f'.repeat(64))
    }
    expect(neighborCacheSizes().held).toBeLessThanOrEqual(NEIGHBORS_KEPT)
    expect(heldChain(first.pk)).toEqual([])
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    onRelays.set(n.pk, [n.spawn, n.hop1])
    usePresence.getState().ingest(n.hop1)
    await checkChain(n.pk)
    expect(heldChain(n.pk).length).toBeGreaterThan(0)
    usePresence.getState().forget(n.pk)
    expect(heldChain(n.pk)).toEqual([])
  })

  it("a valid read places someone where their chain puts the action they show, not at a newer head, and off the neighborhood when that is elsewhere", async () => {
    const n = neighbor()
    useCyberspace.setState({ position: n.home })
    // Their newest action seen here is hop1; the relay already holds a valid hop after it, far away.
    const far = { x: n.home.x ^ (1n << 80n), y: n.home.y, z: n.home.z }
    const hopFar = n.sign(hopEvent({ pubkey: n.pk, createdAt: 1_015, genesisId: n.spawn.id, previousId: n.hop1.id, c: n.hex(n.at(1n)), to: far, plane: n.plane }))
    onRelays.set(n.pk, [n.spawn, n.hop1, hopFar])
    usePresence.getState().ingest(n.hop1)
    await checkChain(n.pk)
    expect(person(n.pk)).toMatchObject({ frozen: false, position: n.at(1n) })
    // Showing hopFar, the same read rule puts them far away: not here.
    usePresence.getState().ingest(hopFar)
    await checkChain(n.pk)
    expect(person(n.pk)).toBeUndefined()
  })
})
