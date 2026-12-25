/**
 * ladder.test.ts - the milestone ladder on the device (store/useLadder.ts): read from what the client already holds
 * (MINING's totals, the inventory record, BLUEPRINTS, your gravity wells), kept per identity in the kv store with when
 * each rung was earned, counted retroactively and quietly on an identity's first check, decoding the NEXT chip only
 * for a rung earned while open, and granting a rung's reward blueprint once, the game's own way. Nothing is published.
 */

import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) }, clear: () => { mem.clear() }, key: () => null, get length() { return mem.size },
  }
}

import { useCyberspace } from '../useCyberspace'
import { useBlueprints } from '../useBlueprints'
import { noteMining, resetMiningStats, setMiningDeps } from '../miningStats'
import { collectedFor, inventoryRecordFor, noteInventory, resetInventorySync, setInventoryDeps } from '../inventorySync'
import { setOwnWells } from '../wellOwn'
import { useFlares } from '../useFlares'
import { MISSILE_BATTERY_MARK, craftMarks, noteCraft } from '../craftMarks'
import { LADDER_PREFIX, checkLadder, gatherFacts, ladderFor, markBadgesSeen, resetLadderForTest, useLadder } from '../useLadder'
import { kvGet } from '../../lib/kvStore'
import { hasUnseen, readProgress } from '../../lib/ladder/ladder'
import { carriedInto, emptyInventory, type Inventory } from '../../lib/terrain/terrainDb'
import { GLOWCORE, GRIDSTONE, UMBERSLATE } from '../../lib/blueprint/recipes'
import { QUARRY_CARD_ID, grantQuarryIfDue } from '../../lib/blueprint/gameBlueprint'
import { MISSILE_CARD_ID } from '../../lib/blueprint/gameCard'
import { WELL_KIND } from '../../lib/gravityWell/wellRules'
import type { NostrEvent } from '../../lib/events'
import { useShards, type MyDeployment } from '../useShards'
import { useInventory } from '../useInventory'
import { freshShard, useWorkshop } from '../useWorkshop'
import { watchShardMaking } from '../shardMark'
import { withImportMark } from '../../lib/importKeep'
import { SHARD_MARK } from '../../lib/ladder/worldFacts'
import { PIC } from '../../test/pictures'

const pic = PIC
const draw = async () => ({ iso: pic, z: pic })
let n = 0
const fresh = (): string => (++n).toString(16).padStart(64, 'c')
const mining = new Map<string, string>()
const inventory = new Map<string, string>()

const as = (pk: string): void => { useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: pk } }) }
const collect = async (pk: string, id: number): Promise<void> => {
  noteInventory(pk, emptyInventory(), carriedInto(emptyInventory(), id))
  await vi.waitFor(() => expect(collectedFor(pk)[id]).toBeGreaterThan(0))
}
const earned = (pk: string): Record<string, number> => ladderFor(pk).earned
const hasCard = (pk: string, card: string): boolean => useBlueprints.getState().cards.some((c) => c.rowKey === `${pk}/${card}`)

beforeAll(() => {
  setMiningDeps({
    self: () => useCyberspace.getState().identity.pubkey, live: () => false, tutorial: () => false, prefs: null,
    storage: { getItem: (k) => mining.get(k) ?? null, setItem: (k, v) => { mining.set(k, v) }, removeItem: (k) => { mining.delete(k) } },
  })
  setInventoryDeps({
    self: () => useCyberspace.getState().identity.pubkey, live: () => false,
    storage: { getItem: (k) => inventory.get(k) ?? null, setItem: (k, v) => { inventory.set(k, v) }, removeItem: (k) => { inventory.delete(k) } },
  })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB quirks under fake-indexeddb */ })
})
afterAll(() => { setMiningDeps(null); setInventoryDeps(null); resetInventorySync() })
beforeEach(() => { resetMiningStats(); resetLadderForTest(undefined, draw) })

describe('the ladder reads what the client already holds', () => {
  it('MINING\'s totals, every block collected, items crafted and wells placed', async () => {
    const pk = fresh()
    as(pk)
    noteMining({ type: 'survey', chunk: 'c1' })
    noteMining({ type: 'charge' })
    await collect(pk, GLOWCORE)
    const made: Inventory = { ...emptyInventory(), compiler: 'made' }
    noteInventory(pk, emptyInventory(), made)
    await vi.waitFor(() => expect(inventoryRecordFor(pk).tools.compiler).toBeGreaterThan(0))
    setOwnWells(pk, 'ab'.repeat(32), { entries: [{ id: 'e1', kind: WELL_KIND, pubkey: pk, tags: [], content: '', created_at: 1, sig: '' } as NostrEvent], keyHex: 'cd'.repeat(32), published: false, writtenAt: 0, gone: [], pending: [] })
    const f = gatherFacts(pk)
    expect(f.stats.surveys).toBe(1)
    expect(f.stats.charges).toBe(1)
    expect(f.stats.collected).toBeGreaterThan(0)
    expect(f.held[GLOWCORE]).toBe(1)
    expect(f.crafted.has('compiler')).toBe(true)
    expect(f.placed.has('well')).toBe(true)
    expect(f.placed.has('aurora')).toBe(false)
  })

  it('the flare questline: a Beacon Flare of any colour made, then one gone off (burning now, or last lit here)', async () => {
    const pk = fresh()
    as(pk)
    expect(gatherFacts(pk).crafted.has('flare')).toBe(false)
    noteInventory(pk, emptyInventory(), { ...emptyInventory(), flares: { 197: 1 } })
    await vi.waitFor(() => expect(gatherFacts(pk).crafted.has('flare')).toBe(true))
    expect(gatherFacts(pk).placed.has('flare')).toBe(false)
    // Still mining (its fuse): not yet lit.
    const base = { owner: pk, block: 197, at: { x: 0n, y: 0n, z: 0n }, plane: 0 as never, createdAt: 1_797_000_000 }
    useFlares.setState({ own: { ...base, phase: 'mining' } as never })
    expect(gatherFacts(pk).placed.has('flare')).toBe(false)
    useFlares.setState({ own: { ...base, phase: 'lit' } as never })
    expect(gatherFacts(pk).placed.has('flare')).toBe(true)
    // Someone else's identity on the same device does not have it.
    expect(gatherFacts(fresh()).placed.has('flare')).toBe(false)
    useFlares.setState({ own: null })
    // Gone out, but lit and published here before: kept per npub.
    localStorage.setItem(`onosendai:flare-last:${pk}`, '1797000000')
    expect(gatherFacts(pk).placed.has('flare')).toBe(true)
  })

  it('the Missile Battery: crafted once its own mark is kept, per npub, never from missiles alone', () => {
    const pk = fresh()
    as(pk)
    noteInventory(pk, emptyInventory(), { ...emptyInventory(), missiles: 400 })
    expect(gatherFacts(pk).crafted.has('missile_battery')).toBe(false)
    noteCraft(pk, MISSILE_BATTERY_MARK, 1_797_000_000)
    noteCraft(pk, MISSILE_BATTERY_MARK, 1_797_000_999)
    expect(craftMarks(pk)).toEqual({ [MISSILE_BATTERY_MARK]: 1_797_000_000 })
    expect(gatherFacts(pk).crafted.has('missile_battery')).toBe(true)
    expect(gatherFacts(fresh()).crafted.has('missile_battery')).toBe(false)
  })

  it('the builder\'s five: your deployments and held items, per identity (lib/ladder/worldFacts.ts)', () => {
    const pk = fresh()
    as(pk)
    const pts = (k: number) => Array.from({ length: k }, (_, i) => ({ p: [i, 0, 0] as [number, number, number], c: [1, 1, 1] as [number, number, number] }))
    const item = 'e'.repeat(64)
    const row = (o: Partial<MyDeployment>): MyDeployment => ({ eventId: Math.random().toString(16).slice(2), type: 'shard', inner: { pubkey: pk }, ...o } as unknown as MyDeployment)
    const was = useShards.getState().mine
    try {
      useShards.setState({ mine: [] })
      expect([...gatherFacts(pk).placed].filter((p) => ['shard', 'item', 'room', 'in-room'].includes(p))).toEqual([])
      useShards.setState({ mine: [
        row({ shard: { vertices: pts(9) } as never }),
        row({ type: 'key', key: { itemPubkey: item } as never }),
        row({ eventId: 'door1', type: 'chest', chest: { lockPubkey: item, door: 4 } as never }),
        row({ room: { doorId: 'door1' }, shard: { vertices: pts(2) } as never }),
      ] })
      const f = gatherFacts(pk)
      expect(['shard', 'item', 'room', 'in-room'].every((p) => f.placed.has(p as never))).toBe(true)
      // A real shape placed: CREATE A SHARD, retroactively.
      expect(f.crafted.has(SHARD_MARK)).toBe(true)
      // Another identity's view of the same list: none of it signed by them.
      expect(gatherFacts(fresh()).placed.has('shard')).toBe(false)
      // A held forged item on its own unlocks nothing: the door is what seals.
      useShards.setState({ mine: [] })
      useInventory.setState({ items: { x: { owner: pk, author: pk, verified: true, source: 'forged', key: { itemPubkey: item } } as never } })
      expect(gatherFacts(pk).placed.has('room')).toBe(false)
    } finally {
      useShards.setState({ mine: was })
      useInventory.setState({ items: {} })
    }
  })

  it('CREATE A SHARD: a workshop shard grown into a real shape marks the identity on screen, once; an import marks nothing', () => {
    const pk = fresh()
    as(pk)
    const stop = watchShardMaking()
    const before = useWorkshop.getState().shards
    const pts = (k: number) => Array.from({ length: k }, (_, i) => ({ p: [i, 1, 0] as [number, number, number], c: [1, 1, 1] as [number, number, number] }))
    try {
      const blank = { ...freshShard('ladder test'), id: 'ladder-test' }
      useWorkshop.setState({ shards: [...before, blank] })
      // Imported whole: new to the list, nothing marked.
      useWorkshop.setState({ shards: [...before, blank, { ...blank, id: 'ladder-import', vertices: pts(30) }] })
      expect(craftMarks(pk)[SHARD_MARK]).toBeUndefined()
      useWorkshop.setState({ shards: [...before, { ...blank, vertices: pts(5) }] })
      expect(craftMarks(pk)[SHARD_MARK]).toBeUndefined()
      // A kit import's UPDATE (or OVERWRITE) of it, the same id with a new import mark: not making one.
      useWorkshop.setState({ shards: [...before, withImportMark({ ...blank, vertices: pts(30) }, 'kit')] })
      expect(craftMarks(pk)[SHARD_MARK]).toBeUndefined()
      useWorkshop.setState({ shards: [...before, { ...blank, vertices: pts(5) }] })
      useWorkshop.setState({ shards: [...before, { ...blank, vertices: pts(8) }] })
      expect(craftMarks(pk)[SHARD_MARK]).toBeGreaterThan(0)
      expect(gatherFacts(pk).crafted.has(SHARD_MARK)).toBe(true)
      expect(gatherFacts(fresh()).crafted.has(SHARD_MARK)).toBe(false)
    } finally {
      stop()
      useWorkshop.setState({ shards: before })
    }
  })

  it('a preview\'s granted Compiler is not crafted', async () => {
    const pk = fresh()
    as(pk)
    noteInventory(pk, emptyInventory(), { ...emptyInventory(), compiler: 'granted' })
    await new Promise((r) => setTimeout(r, 20))
    expect(gatherFacts(pk).crafted.has('compiler')).toBe(false)
  })
})

describe('kept per identity, counted once, retroactive', () => {
  it('an identity\'s first check counts every rung it already meets, quietly, with times, in the kv store', async () => {
    const pk = fresh()
    as(pk)
    noteMining({ type: 'survey', chunk: 'c1' })
    await collect(pk, GLOWCORE)
    checkLadder()
    expect(Object.keys(earned(pk)).sort()).toEqual(['first-dig', 'first-survey', 'glowcore'])
    expect(useLadder.getState().decode).toBeNull()
    expect(useLadder.getState().owner).toBe(pk)
    const stored = readProgress(kvGet(LADDER_PREFIX + pk))
    expect(stored.earned).toEqual(earned(pk))
    for (const at of Object.values(stored.earned)) expect(at).toBeGreaterThan(1_700_000_000)
  })

  it('idempotent: checking again keeps every time as it was', async () => {
    const pk = fresh()
    as(pk)
    noteMining({ type: 'survey', chunk: 'c1' })
    checkLadder()
    const first = { ...earned(pk) }
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(Date.now() + 3_600_000)
      checkLadder()
      checkLadder()
    } finally { vi.useRealTimers() }
    expect(earned(pk)).toEqual(first)
  })

  it('a rung earned while open decodes the NEXT chip from its name into the next rung\'s', () => {
    const pk = fresh()
    as(pk)
    checkLadder()
    expect(useLadder.getState().decode).toBeNull()
    noteMining({ type: 'survey', chunk: 'c1' })
    checkLadder()
    expect(useLadder.getState().decode).toMatchObject({ from: 'first-survey', to: 'first-dig' })
  })

  it('per npub: another identity has none of it, and the first keeps all of it after switching back', () => {
    const a = fresh(), b = fresh()
    as(a)
    noteMining({ type: 'survey', chunk: 'c1' })
    checkLadder()
    as(b)
    checkLadder()
    expect(earned(b)).toEqual({})
    expect(useLadder.getState().owner).toBe(b)
    as(a)
    checkLadder()
    expect(earned(a)['first-survey']).toBeGreaterThan(0)
    // Switching back is an identity's first view again for the chip, never a moment.
    expect(useLadder.getState().decode).toBeNull()
  })

  it('a record from before this page (another session) is kept, never written over', () => {
    const pk = fresh()
    resetLadderForTest(undefined, draw)
    localStorage.setItem(LADDER_PREFIX + pk, JSON.stringify({ v: 1, earned: { 'gravity-well': 1_790_000_000 }, rewarded: {}, seen: 0 }))
    as(pk)
    noteMining({ type: 'survey', chunk: 'c1' })
    checkLadder()
    expect(earned(pk)['gravity-well']).toBe(1_790_000_000)
    expect(earned(pk)['first-survey']).toBeGreaterThan(0)
  })

  it('the BADGES dot: new until the panel is seen', () => {
    const pk = fresh()
    as(pk)
    noteMining({ type: 'survey', chunk: 'c1' })
    checkLadder()
    expect(hasUnseen(useLadder.getState().progress)).toBe(true)
    markBadgesSeen()
    expect(hasUnseen(useLadder.getState().progress)).toBe(false)
    expect(hasUnseen(ladderFor(pk))).toBe(false)
  })
})

describe('rewards: a rung\'s blueprint into BLUEPRINTS > HELD, the game\'s way', () => {
  it('FIRST DIG on Gridstone alone grants the Quarry Charge blueprint, once', async () => {
    const pk = fresh()
    as(pk)
    await useBlueprints.getState().load(pk)
    await collect(pk, GRIDSTONE)
    checkLadder()
    expect(earned(pk)['first-dig']).toBeGreaterThan(0)
    await vi.waitFor(() => expect(hasCard(pk, QUARRY_CARD_ID)).toBe(true), { timeout: 4000 })
    await vi.waitFor(() => expect(ladderFor(pk).rewarded['first-dig']).toBeGreaterThan(0))
    checkLadder()
    await new Promise((r) => setTimeout(r, 30))
    expect(useBlueprints.getState().cards.filter((c) => c.rowKey === `${pk}/${QUARRY_CARD_ID}`)).toHaveLength(1)
    // The ladder never grants what its trigger did not ask for: no Missile blueprint without the Swarm Pod rung.
    expect(hasCard(pk, MISSILE_CARD_ID)).toBe(false)
  })

  it('a reward already held by its own rule counts as given, and no second card is made', async () => {
    const pk = fresh()
    as(pk)
    await useBlueprints.getState().load(pk)
    await collect(pk, UMBERSLATE)
    expect(await grantQuarryIfDue(pk, { [UMBERSLATE]: 1 }, draw)).toBe(true)
    checkLadder()
    await vi.waitFor(() => expect(ladderFor(pk).rewarded['first-dig']).toBeGreaterThan(0))
    expect(useBlueprints.getState().cards.filter((c) => c.rowKey === `${pk}/${QUARRY_CARD_ID}`)).toHaveLength(1)
  })

  it('owed until BLUEPRINTS is loaded for the identity, then granted', async () => {
    const pk = fresh()
    as(pk)
    useBlueprints.setState({ owner: '', loadedFor: '' } as never)
    await collect(pk, GRIDSTONE)
    checkLadder()
    await new Promise((r) => setTimeout(r, 20))
    expect(ladderFor(pk).rewarded['first-dig']).toBeUndefined()
    await useBlueprints.getState().load(pk)
    checkLadder()
    await vi.waitFor(() => expect(hasCard(pk, QUARRY_CARD_ID)).toBe(true), { timeout: 4000 })
  })
})
