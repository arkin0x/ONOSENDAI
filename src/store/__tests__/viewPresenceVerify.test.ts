/**
 * viewPresenceVerify.test.ts - the people where VIEW rests get the same chain check as the people round you (owner's D8
 * of 12-25; ideation/TRUST-THEN-VERIFY.md: "People seen in VIEW get the full check too"). store/viewPresence.ts with
 * store/usePresence.ts's reader.
 *
 * - Drawn at once at their newest action there; their chain is then read by presence's one-at-a-time reader, after
 *   the people round you.
 * - A proven break (a step that does not follow, a proof that fails in the background check) sends them to their own
 *   key's spawn, fading out where they were, as near you; later actions under that spawn stay there without a new read.
 * - A gap the relays do not fill moves no one. A good chain leaves them where they are.
 * - Someone presence already holds is read by presence only; a closed feed's reads are dropped.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Filter } from 'nostr-tools/filter'

const onRelays = new Map<string, NostrEvent[]>()
/** Whose chain was fetched, in order. */
const fetched: string[] = []
/** A fetch held until its promise settles, by pubkey. */
const held = new Map<string, Promise<void>>()
vi.mock('../../lib/chains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/chains')>()),
  fetchChainEvents: async (pubkey: string) => { fetched.push(pubkey); await held.get(pubkey); return [...(onRelays.get(pubkey) ?? [])] },
}))
const subs: Array<{ filter: Filter; onEvent: (ev: NostrEvent) => void; onEose?: () => void; open: boolean }> = []
vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  subscribe: (filter: Filter, onEvent: (ev: NostrEvent) => void, onEose?: () => void) => {
    const s = { filter, onEvent, onEose, open: true }
    subs.push(s)
    return () => { s.open = false }
  },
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

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { coordToXyz, hexToCoord } from 'cyberspace-core'
import { positionHex, spawnTemplate, type NostrEvent } from '../../lib/events'
import { forgetNeighborChains } from '../../lib/neighborChains'
import { headCheckDeps, resetHeadChecks } from '../../lib/headCheck'
import { chainProofDeps } from '../../lib/chainProofs'
import type { HeadVerdict } from '../../lib/headCheck'
import { useCyberspace } from '../useCyberspace'
import { pendingLaterChecks, queueLaterCheck, startPresence, stopPresence, usePresence } from '../usePresence'
import { VIEW_PRESENCE_LIMIT, useViewPresence } from '../viewPresence'
import { useTv } from '../useTv'
import { hopEvent } from '../../lib/__tests__/chainFixtures'
import type { Position } from '../../lib/space'

const SECTOR = 1n << 30n

/** Someone seen in VIEW: spawn, a valid hop, a hop that starts elsewhere (a proven break), one after it, and a hop after a hole. */
function someone() {
  const sk = generateSecretKey()
  const pk = getPublicKey(sk)
  const home = coordToXyz(hexToCoord(pk))
  const at = (dy: bigint): Position => ({ x: home.x, y: home.y + dy, z: home.z })
  const hex = (p: Position): string => positionHex(p, home.plane)
  const sign = (e: NostrEvent): NostrEvent => finalizeEvent({ kind: e.kind, created_at: e.created_at, content: '', tags: e.tags }, sk) as NostrEvent
  const spawn = finalizeEvent(spawnTemplate(pk, 1_000), sk) as NostrEvent
  const hop1 = sign(hopEvent({ pubkey: pk, createdAt: 1_010, genesisId: spawn.id, previousId: spawn.id, c: pk, to: at(1n), plane: home.plane }))
  const hop2 = sign(hopEvent({ pubkey: pk, createdAt: 1_015, genesisId: spawn.id, previousId: hop1.id, c: hex(at(1n)), to: at(2n), plane: home.plane }))
  const stray = sign(hopEvent({ pubkey: pk, createdAt: 1_020, genesisId: spawn.id, previousId: hop1.id, c: hex(at(7n)), to: at(8n), plane: home.plane }))
  const later = sign(hopEvent({ pubkey: pk, createdAt: 1_030, genesisId: spawn.id, previousId: stray.id, c: hex(at(8n)), to: at(9n), plane: home.plane }))
  const afterHole = sign(hopEvent({ pubkey: pk, createdAt: 1_040, genesisId: spawn.id, previousId: 'ee'.repeat(32), c: hex(at(4n)), to: at(5n), plane: home.plane }))
  return { sk, pk, home: { x: home.x, y: home.y, z: home.z }, plane: home.plane as 0 | 1, at, spawn, hop1, hop2, stray, later, afterHole }
}

const viewFeed = () => subs.find((s) => s.open && !s.filter.authors && s.filter.limit === VIEW_PRESENCE_LIMIT)
const shown = (pk: string) => useViewPresence.getState().people[pk]

/** You stand far away; VIEW rests on `at` until its feed opens. */
async function viewAt(at: Position, plane: 0 | 1): Promise<NonNullable<ReturnType<typeof viewFeed>>> {
  startPresence()
  useCyberspace.setState({ focus: { position: at, plane, label: 'VIEW', drive: true, view: true }, cursor: at, anchor: at, anchorPlane: plane, walking: false })
  await vi.waitFor(() => expect(viewFeed()).toBeDefined(), { timeout: 3000 })
  return viewFeed()!
}

const proofs = new Map<string, HeadVerdict>()
const realProofRun = chainProofDeps.run
const realHeadRun = headCheckDeps.run

beforeEach(() => {
  stopPresence()
  forgetNeighborChains()
  resetHeadChecks()
  useTv.setState({ on: false })
  localStorage.clear()
  subs.length = 0
  fetched.length = 0
  held.clear()
  onRelays.clear()
  proofs.clear()
  headCheckDeps.run = async () => 'pass'
  chainProofDeps.run = async (items) => {
    const out: HeadVerdict[] = []
    for (const i of items) { const v = proofs.get(i.id) ?? 'pass'; out.push(v); if (v !== 'pass') break }
    return out
  }
  // You stand far from anyone here: VIEW is the only way they are seen.
  const away: Position = { x: 3n * SECTOR + 5n, y: 2n * SECTOR + 5n, z: 4n * SECTOR + 5n }
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: getPublicKey(generateSecretKey()) }, position: away, cursor: away, anchor: away, anchorPlane: 0, plane: 0, focus: null, spectate: null, targets: {}, scaleExp: 0 })
  usePresence.setState({ people: {}, sector: null, loading: false, arrivals: 0, lastArrivalAt: null, fading: {} })
})
afterEach(() => {
  stopPresence()
  chainProofDeps.run = realProofRun
  headCheckDeps.run = realHeadRun
})

describe('people seen in VIEW are checked as everyone is', () => {
  it('drawn at once at their newest action, then a step that does not follow sends them to their spawn, fading out where they were', async () => {
    const n = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.stray)
    expect(shown(n.pk)).toMatchObject({ position: n.at(8n) })
    await vi.waitFor(() => expect(shown(n.pk)).toMatchObject({ position: n.home, plane: n.plane, frozen: true }))
    expect(fetched).toContain(n.pk)
    expect(shown(n.pk).verdictAt).toBeTypeOf('number')
    expect(usePresence.getState().fading[n.pk]).toMatchObject({ position: n.at(8n), plane: n.plane })
    // Never counted: VIEW's people stay out of presence.
    expect(usePresence.getState().people[n.pk]).toBeUndefined()
  })

  it('a later action under that spawn stays at the spawn, with no new read', async () => {
    const n = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.stray)
    await vi.waitFor(() => expect(shown(n.pk)?.frozen).toBe(true))
    const reads = fetched.length
    f.onEvent(n.later)
    expect(shown(n.pk)).toMatchObject({ position: n.home, frozen: true })
    await new Promise((r) => setTimeout(r, 20))
    expect(fetched.length).toBe(reads)
  })

  it('a proof that fails in the background check sends them home too', async () => {
    const n = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.hop2])
    proofs.set(n.hop1.id, 'broken')
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop2)
    await vi.waitFor(() => expect(shown(n.pk)).toMatchObject({ position: n.home, frozen: true }))
  })

  it('a good chain leaves them where they stand', async () => {
    const n = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.hop2])
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop2)
    await vi.waitFor(() => expect(fetched).toContain(n.pk))
    await new Promise((r) => setTimeout(r, 20))
    expect(shown(n.pk)).toMatchObject({ position: n.at(2n) })
    expect(shown(n.pk).frozen).toBeFalsy()
  })

  it('missing is not invalid: a hole the relays do not fill moves no one', async () => {
    const n = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.afterHole])
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.afterHole)
    await vi.waitFor(() => expect(fetched).toContain(n.pk))
    await new Promise((r) => setTimeout(r, 20))
    expect(shown(n.pk)).toMatchObject({ position: n.at(5n) })
    expect(shown(n.pk).frozen).toBeFalsy()
  })
})

describe('the same reader, after the people round you', () => {
  it('a VIEW read waits for presence\'s own and goes after them, even one queued after it', async () => {
    const n = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    const first = someone(), second = someone()
    onRelays.set(first.pk, [first.spawn, first.hop1])
    onRelays.set(second.pk, [second.spawn, second.hop1])
    const f = await viewAt(n.home, n.plane)
    // The reader busy on someone near you: the VIEW read queues, then another near read queues after it.
    let release = (): void => {}
    held.set(first.pk, new Promise<void>((r) => { release = r }))
    useCyberspace.setState({ position: first.home })
    usePresence.getState().ingest(first.hop1)
    await vi.waitFor(() => expect(fetched).toContain(first.pk))
    f.onEvent(n.stray)
    // Someone else near you too, after the VIEW person.
    const nearYou = { ...first.home, x: first.home.x + 3n }
    const secondHop = finalizeEvent(hopEvent({ pubkey: second.pk, createdAt: 1_012, genesisId: second.spawn.id, previousId: second.spawn.id, c: second.pk, to: nearYou, plane: first.plane }), second.sk) as NostrEvent
    usePresence.getState().ingest(secondHop)
    expect(usePresence.getState().people[second.pk]).toBeDefined()
    release()
    await vi.waitFor(() => expect(fetched).toEqual(expect.arrayContaining([first.pk, second.pk, n.pk])))
    expect(fetched.indexOf(second.pk)).toBeLessThan(fetched.indexOf(n.pk))
  })

  it('someone presence holds is read by presence only', async () => {
    const n = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.hop2])
    const f = await viewAt(n.home, n.plane)
    usePresence.setState({ people: { [n.pk]: { pubkey: n.pk, position: n.at(1n), plane: n.plane, lastActive: 1_010, type: 'hop', checkedAt: 0, actionId: n.hop1.id } } })
    f.onEvent(n.hop2)
    await new Promise((r) => setTimeout(r, 30))
    expect(fetched).not.toContain(n.pk)
    expect(pendingLaterChecks().map(([pk]) => pk)).not.toContain(n.pk)
  })

  it('a feed that closes drops its reads still waiting', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    // Hold the reader on someone near you so the VIEW read is still waiting.
    let release = (): void => {}
    const near = someone()
    onRelays.set(n.pk, [n.spawn, n.hop1, n.stray])
    const gate = new Promise<void>((r) => { release = r })
    chainProofDeps.run = async (items) => { await gate; return items.map(() => 'pass' as HeadVerdict) }
    onRelays.set(near.pk, [near.spawn, near.hop1])
    useCyberspace.setState({ position: near.home })
    usePresence.getState().ingest(near.hop1)
    f.onEvent(n.stray)
    expect(pendingLaterChecks().map(([pk]) => pk)).toContain(n.pk)
    useCyberspace.setState({ focus: null })
    await vi.waitFor(() => expect(viewFeed()).toBeUndefined())
    expect(pendingLaterChecks()).toEqual([])
    release()
  })

  it('presence stopping forgets the reads still waiting', () => {
    const n = someone()
    queueLaterCheck(n.pk, n.hop2.id, () => {}, () => {})
    expect(pendingLaterChecks()).toEqual([[n.pk, n.hop2.id]])
    stopPresence()
    expect(pendingLaterChecks()).toEqual([])
  })
})
