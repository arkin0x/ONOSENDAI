/**
 * viewPresenceVerdicts.test.ts - what a chain read does to someone seen in VIEW (store/viewPresence.ts), each verdict
 * handed in by hand as presence's reader reads their chain (lib/neighborChains.ts readChain), so every case is exact:
 *
 * - A good chain stands them where it puts their action; off VIEW's neighborhood when that is elsewhere.
 * - A proven break stands them at their spawn, fading out where they were; dropped when the spawn is not in VIEW.
 * - A verdict about an action they have since moved past changes nothing; a proof failure on one re-reads the newer.
 * - A verdict asked for by a feed since moved to another neighborhood changes nothing there.
 * - Under a broken spawn, a newer action keeps the time the verdict came, so the fade does not start again.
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
/** The chain reads presence's reader starts, in order, each answered by hand. */
const reads: Array<{ pubkey: string; actionId: string; onBreak?: (v: ChainVerdict) => void; answer: (v: ChainVerdict | null) => void }> = []
vi.mock('../../lib/neighborChains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/neighborChains')>()),
  readChain: (pubkey: string, actionId: string, onBreak?: (v: ChainVerdict) => void) => new Promise<ChainVerdict | null>((answer) => { reads.push({ pubkey, actionId, onBreak, answer }) }),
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
import { startPresence, stopPresence, usePresence } from '../usePresence'
import type { ChainVerdict } from '../../lib/neighborChains'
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
  reads.length = 0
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
afterEach(async () => {
  stopPresence()
  // Every read still running ends, so the one-at-a-time reader is free for the next test.
  for (const r of reads) r.answer(null)
  await new Promise((r) => setTimeout(r, 0))
  chainProofDeps.run = realProofRun
  headCheckDeps.run = realHeadRun
})

const id = (n: ReturnType<typeof someone>) => n.spawn.id
/** The read now running, once it has started: for `actionId`. */
async function reading(actionId: string): Promise<(typeof reads)[number]> {
  await vi.waitFor(() => expect(reads.at(-1)?.actionId).toBe(actionId))
  return reads.at(-1)!
}
/** Answer the read running for `actionId` and let its verdict land. */
async function answer(actionId: string, v: ChainVerdict | null): Promise<void> {
  ;(await reading(actionId)).answer(v)
  await new Promise((r) => setTimeout(r, 0))
}
/** A place as a verdict names it (its sector tag is not read here). */
const placed = (position: Position, plane: 0 | 1): ChainVerdict['stand'] => ({ position, plane, coordHex: positionHex(position, plane), sector: '' })
const good = (n: ReturnType<typeof someone>, actionId: string, position: Position): ChainVerdict => ({ actionId, spawnId: id(n), stand: placed(position, n.plane), frozen: false })
const broke = (n: ReturnType<typeof someone>, actionId: string): ChainVerdict => ({ actionId, spawnId: id(n), stand: placed(n.at(1n), n.plane), frozen: true, why: 'step' })

describe('a good chain', () => {
  it('stands them where it puts their action', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop2)
    await answer(n.hop2.id, good(n, n.hop2.id, n.at(1n)))
    expect(shown(n.pk)).toMatchObject({ position: n.at(1n), plane: n.plane })
    expect(shown(n.pk).frozen).toBeFalsy()
  })

  it('off VIEW when it puts them outside its neighborhood', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop2)
    await answer(n.hop2.id, good(n, n.hop2.id, { ...n.home, x: n.home.x + 5n * SECTOR }))
    expect(shown(n.pk)).toBeUndefined()
  })
})

describe('a proven break', () => {
  it('stands them at their spawn, fading out where they were', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop2)
    await answer(n.hop2.id, broke(n, n.hop2.id))
    expect(shown(n.pk)).toMatchObject({ position: n.home, plane: n.plane, frozen: true })
    expect(shown(n.pk).verdictAt).toBeTypeOf('number')
    expect(usePresence.getState().fading[n.pk]).toMatchObject({ position: n.at(2n) })
  })

  it('drops them when their spawn is not in VIEW, after fading out where they were', async () => {
    const n = someone()
    const there: Position = { x: n.home.x + 6n * SECTOR, y: n.home.y, z: n.home.z }
    const hop = finalizeEvent(hopEvent({ pubkey: n.pk, createdAt: 1_050, genesisId: n.spawn.id, previousId: n.hop2.id, c: n.pk, to: there, plane: n.plane }), n.sk) as NostrEvent
    const f = await viewAt(there, n.plane)
    f.onEvent(hop)
    expect(shown(n.pk)).toMatchObject({ position: there })
    await answer(hop.id, broke(n, hop.id))
    expect(shown(n.pk)).toBeUndefined()
    expect(usePresence.getState().fading[n.pk]).toMatchObject({ position: there })
  })

  it('a newer action under that spawn keeps the time the verdict came: the fade does not start again', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop2)
    await answer(n.hop2.id, broke(n, n.hop2.id))
    const when = shown(n.pk).verdictAt
    expect(when).toBeTypeOf('number')
    await new Promise((r) => setTimeout(r, 5))
    f.onEvent(n.later)
    expect(shown(n.pk)).toMatchObject({ position: n.home, frozen: true, actionId: n.later.id, verdictAt: when })
  })

  it('found by the background proof check: at their spawn when it is still their action', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop2)
    ;(await reading(n.hop2.id)).onBreak!(broke(n, n.hop2.id))
    expect(shown(n.pk)).toMatchObject({ position: n.home, frozen: true })
  })
})

describe('a verdict that no longer fits', () => {
  it('about an action they have since moved past changes nothing', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop1)
    await reading(n.hop1.id)
    f.onEvent(n.hop2)
    await answer(n.hop1.id, broke(n, n.hop1.id))
    expect(shown(n.pk)).toMatchObject({ position: n.at(2n), actionId: n.hop2.id })
    expect(shown(n.pk).frozen).toBeFalsy()
  })

  it('a good verdict about an action they have since moved past does not move them back', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop1)
    await reading(n.hop1.id)
    f.onEvent(n.hop2)
    await answer(n.hop1.id, good(n, n.hop1.id, n.at(1n)))
    expect(shown(n.pk)).toMatchObject({ position: n.at(2n), actionId: n.hop2.id })
  })

  it('a proof failure on an action they have moved past reads their newer one', async () => {
    const n = someone()
    const f = await viewAt(n.home, n.plane)
    f.onEvent(n.hop1)
    const first = await reading(n.hop1.id)
    f.onEvent(n.hop2)
    await answer(n.hop1.id, good(n, n.hop1.id, n.at(1n)))
    await answer(n.hop2.id, good(n, n.hop2.id, n.at(2n)))
    const before = reads.length
    first.onBreak!(broke(n, n.hop1.id))
    await vi.waitFor(() => expect(reads.length).toBe(before + 1))
    expect(reads.at(-1)).toMatchObject({ pubkey: n.pk, actionId: n.hop2.id })
  })

  it('asked for by a feed since moved to another neighborhood: nothing changes in the new one', async () => {
    const n = someone()
    await viewAt(n.home, n.plane)
    viewFeed()!.onEvent(n.hop2)
    const asked = await reading(n.hop2.id)
    const first = viewFeed()
    // VIEW moves one sector over: a new feed, whose neighborhood still holds them at the same action.
    const next: Position = { ...n.home, x: n.home.x + SECTOR }
    useCyberspace.setState({ focus: { position: next, plane: n.plane, label: 'VIEW', drive: true, view: true }, cursor: next, anchor: next, anchorPlane: n.plane })
    await vi.waitFor(() => expect(viewFeed() && viewFeed() !== first).toBe(true), { timeout: 3000 })
    viewFeed()!.onEvent(n.hop2)
    expect(shown(n.pk)).toMatchObject({ position: n.at(2n), actionId: n.hop2.id })
    const count = reads.length
    asked.answer(broke(n, n.hop2.id))
    await new Promise((r) => setTimeout(r, 0))
    expect(shown(n.pk)).toMatchObject({ position: n.at(2n) })
    expect(shown(n.pk).frozen).toBeFalsy()
    // The new feed's own read, then a background proof failure from the old one's.
    await vi.waitFor(() => expect(reads.length).toBe(count + 1))
    asked.onBreak!(broke(n, n.hop2.id))
    expect(shown(n.pk)).toMatchObject({ position: n.at(2n) })
    expect(shown(n.pk).frozen).toBeFalsy()
  })

  it('a good verdict asked for by a feed since moved does not move them in the new one', async () => {
    const n = someone()
    await viewAt(n.home, n.plane)
    viewFeed()!.onEvent(n.hop2)
    const asked = await reading(n.hop2.id)
    const first = viewFeed()
    const next: Position = { ...n.home, x: n.home.x + SECTOR }
    useCyberspace.setState({ focus: { position: next, plane: n.plane, label: 'VIEW', drive: true, view: true }, cursor: next, anchor: next, anchorPlane: n.plane })
    await vi.waitFor(() => expect(viewFeed() && viewFeed() !== first).toBe(true), { timeout: 3000 })
    viewFeed()!.onEvent(n.hop2)
    asked.answer(good(n, n.hop2.id, n.at(1n)))
    await new Promise((r) => setTimeout(r, 0))
    expect(shown(n.pk)).toMatchObject({ position: n.at(2n) })
  })
})
