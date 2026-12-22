/**
 * auroraBagNeighbours.test.ts - an Aurora shares your ordinary h12 room bag with everything else you hid there
 * (DECK-0010 §8.8.4; store/useShards.ts writeAurora and gatherInners): placing it and picking it up leave every other
 * entry as it was (shards, a chest, an entry in the other plane, a sealed reference); a hide or a DELETE of a shard in
 * that bag carries the Aurora; DELETE of your last shard there rewrites the bag around the Aurora, never a NIP-09
 * retraction; and a newer copy of your entry from another device wins over this device's older one. The relay is a
 * mock that keeps what is published (one per address) and answers by kind, author and `d`. No network.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

type Ev = { id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string }
const relay = vi.hoisted(() => ({ events: [] as Ev[], sent: [] as Ev[] }))
vi.mock('../../lib/relay', async (orig) => {
  const real = await orig<typeof import('../../lib/relay')>()
  type F = { kinds?: number[]; authors?: string[]; ids?: string[]; '#d'?: string[] }
  const answer = (f: F): Ev[] => relay.events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f.ids || f.ids.includes(e.id)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))
  return {
    ...real,
    publishMany: vi.fn(async (_r: string[], ev: Ev) => {
      relay.sent.push(ev)
      const d = ev.tags.find((t) => t[0] === 'd')?.[1]
      if (ev.kind >= 30000 && ev.kind < 40000) relay.events = relay.events.filter((e) => !(e.kind === ev.kind && e.pubkey === ev.pubkey && e.tags.find((t) => t[0] === 'd')?.[1] === d))
      relay.events.push(ev)
      return { ok: true }
    }),
    publishRetried: vi.fn(async () => true),
    query: vi.fn(async (f: F) => answer(f)),
    queryAny: vi.fn(async (_r: string[], f: F) => answer(f)),
    queryEach: vi.fn(async (f: F) => [{ url: 'wss://relay.test', outcome: 'answered', events: answer(f) }]),
    queryChecked: vi.fn(async (f: F) => ({ events: answer(f), trouble: null })),
    relaySet: () => ['wss://relay.test'],
    readRelaySet: () => ['wss://relay.test'],
  }
})

import { HIDDEN_KIND, SHARD_KIND, CHEST_KIND, bagEntries, bagTemplate, isReference, type BagEntry } from '../../lib/hidden'
import { SEALED_KIND } from '../../lib/sealed'
import { bytesToHex, hexToBytes, positionHex, type NostrEvent } from '../../lib/events'
import { deployPoint, type Position } from '../../lib/space'
import { AURORA_HEIGHT, auroraTemplate, pickUpFields, placingFields, roomBaseOf } from '../../lib/aurora/auroraEntry'
import { resetOwnAurorasForTest, setOwnAurora } from '../auroraOwn'
import { useCyberspace } from '../useCyberspace'
import { ownBagIn, positionOf, regionOf, useShards } from '../useShards'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
const T = Math.floor(Date.now() / 1000) - 600

const bagAt = (lookupId: string): NostrEvent | undefined => relay.events.filter((e) => e.kind === HIDDEN_KIND && e.pubkey === me() && e.tags.some((t) => t[0] === 'd' && t[1] === lookupId)).sort((a, b) => b.created_at - a.created_at)[0] as NostrEvent | undefined
const auroras = (es: readonly BagEntry[]): NostrEvent[] => es.filter((e): e is NostrEvent => !isReference(e) && e.kind === 3344)
const others = (es: readonly BagEntry[]): BagEntry[] => es.filter((e) => isReference(e) || e.kind !== 3344)
const byKey = (es: readonly BagEntry[]): string[] => es.map((e) => JSON.stringify(e)).sort()
const kind5 = (): Ev[] => relay.sent.filter((e) => e.kind === 5)

/** Hide a message at height 12 where the cursor is, as DEPLOY does: its row then names the room's lookup id and key. */
async function hide(text: string): Promise<void> {
  const s = S()
  s.startDeployMessage(text)
  s.setDeployHeight(AURORA_HEIGHT)
  const cs = C()
  const region = regionOf(deployPoint(cs.cursor, cs.scaleExp, AURORA_HEIGHT), cs.plane, AURORA_HEIGHT)
  s.seedDeployBag(ownBagIn(S().mine, region))
  await s.deploy()
  expect(S().deployStatus).toBe('done')
}

/** Your Aurora placed in the room of `row` (the store's own write: this device's entry kept, the bag rewritten). */
async function placeIn(row: { lookupId: string; keyHex: string; at: { x: string; y: string; z: string }; plane: 0 | 1 }, color: string, createdAt: number, out = false): Promise<NostrEvent> {
  const at = positionOf(row)
  const placed = placingFields(at, row.plane, color, T)
  const fields = out ? pickUpFields(placed, createdAt) : { ...placed, createdAt }
  const entry = await C().signEvent(auroraTemplate(fields))
  setOwnAurora(me(), row.lookupId, { entry, keyHex: row.keyHex, published: true, changedAt: createdAt * 1000 })
  await S().writeAurora(entry, hexToBytes(row.keyHex), row.lookupId, { at, plane: row.plane })
  return entry
}

let identity: ReturnType<typeof C>['identity']
beforeEach(() => {
  relay.events = []
  relay.sent = []
  localStorage.clear()
  resetOwnAurorasForTest()
  if (!identity) identity = C().identity
  useCyberspace.setState({ live: true, identity, spectate: null, transit: null })
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null, deployHeight: 0, deployStatus: 'idle', deployError: null })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('a bag holding everything else, and your Aurora', () => {
  it('placing it and picking it up leave shards, a chest, an other-plane entry and a sealed reference untouched', async () => {
    const key = new Uint8Array(32).fill(9)
    const lookupId = 'd'.repeat(64)
    const base: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
    const at = (dx: bigint): Position => ({ x: base.x + dx, y: base.y + 2n, z: base.z + 3n })
    const sign = (kind: number, tags: string[][], content: string): Promise<NostrEvent> => C().signEvent({ kind, created_at: T, tags, content })
    const before: BagEntry[] = [
      await sign(SHARD_KIND, [['C', positionHex(at(1n), 0)]], 'shard one'),
      await sign(SHARD_KIND, [['C', positionHex(at(2n), 0)]], 'shard two'),
      await sign(CHEST_KIND, [['C', positionHex(at(3n), 0)], ['name', 'Strongbox']], '{}'),
      await sign(SHARD_KIND, [['C', positionHex(at(4n), 1)]], 'in ideaspace'),
      ['a', `${SEALED_KIND}:${me()}:${'5'.repeat(64)}`, 'wss://relay.test', positionHex(at(5n), 0)],
    ]
    const bag = await C().signEvent(await bagTemplate(before, key, lookupId, AURORA_HEIGHT, T))
    relay.events.push(bag as Ev)
    const row = { lookupId, keyHex: bytesToHex(key), at: { x: String(at(6n).x), y: String(at(6n).y), z: String(at(6n).z) }, plane: 0 as const }

    const placed = await placeIn(row, '#3a2fd0', T + 10)
    const afterPlace = await bagEntries(bagAt(lookupId)!, key)
    expect(byKey(others(afterPlace))).toEqual(byKey(before))
    expect(auroras(afterPlace).map((e) => e.id)).toEqual([placed.id])

    const picked = await placeIn(row, '#3a2fd0', T + 80, true)
    const afterPick = await bagEntries(bagAt(lookupId)!, key)
    expect(byKey(others(afterPick))).toEqual(byKey(before))
    expect(auroras(afterPick).map((e) => e.id)).toEqual([picked.id])
    expect(auroras(afterPick)[0].tags).toContainEqual(['status', 'out'])
    expect(kind5()).toEqual([])
  })

  it('a shard hidden in that bag, and one deleted from it, carry the Aurora', async () => {
    await hide('first')
    const row = S().mine[0]
    expect(row.height).toBe(AURORA_HEIGHT)
    const placed = await placeIn(row, '#3a2fd0', Math.floor(Date.now() / 1000))
    await hide('second')
    const key = hexToBytes(row.keyHex)
    let inside = await bagEntries(bagAt(row.lookupId)!, key)
    expect(auroras(inside).map((e) => e.id)).toEqual([placed.id])
    expect(others(inside)).toHaveLength(2)

    await S().deleteInstance(row.eventId)
    inside = await bagEntries(bagAt(row.lookupId)!, key)
    expect(auroras(inside).map((e) => e.id)).toEqual([placed.id])
    expect(others(inside)).toHaveLength(1)
  })

  it('deleting your last shard where your Aurora stands rewrites the bag around it, with no NIP-09', async () => {
    await hide('only')
    const row = S().mine[0]
    const placed = await placeIn(row, '#00c853', Math.floor(Date.now() / 1000))
    await S().deleteInstance(row.eventId)
    expect(kind5()).toEqual([])
    const inside = await bagEntries(bagAt(row.lookupId)!, hexToBytes(row.keyHex))
    expect(inside.map((e) => (isReference(e) ? e[0] : e.id))).toEqual([placed.id])
  })

  it('a newer copy of your entry from another device wins over this device\'s older one', async () => {
    await hide('here')
    const row = S().mine[0]
    const key = hexToBytes(row.keyHex)
    const now = Math.floor(Date.now() / 1000)
    const old = await placeIn(row, '#3a2fd0', now - 120)
    // Another device of yours changed its colour since: the relay's bag holds its newer entry, this device the old one.
    const newer = await C().signEvent(auroraTemplate({ ...placingFields(positionOf(row), row.plane, '#ffb020', T), createdAt: now - 30 }))
    const theirs = await C().signEvent(await bagTemplate([...others(await bagEntries(bagAt(row.lookupId)!, key)), newer], key, row.lookupId, AURORA_HEIGHT, now - 30))
    relay.events = relay.events.filter((e) => e.kind !== HIDDEN_KIND)
    relay.events.push(theirs as Ev)
    expect(old.id).not.toBe(newer.id)

    await hide('again')
    const inside = await bagEntries(bagAt(row.lookupId)!, key)
    expect(auroras(inside).map((e) => e.id)).toEqual([newer.id])
    expect(others(inside)).toHaveLength(2)
  })
})
