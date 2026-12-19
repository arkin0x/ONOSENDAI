/**
 * keyLookDeploy.test.ts: hiding a key item that carries its own model
 * (DECK-0004 §2.5), through the store's real deploy.
 *
 * - A look a tag carries rides inline in the key, inside the sealed bag: no
 *   object of its own, nothing sent but the bag.
 * - A larger look goes as its own hidden object sealed with the bag's key and
 *   signed by the key's signer; the key names it. LIVE, every object sent is
 *   encrypted and the model's payload is in none of them in the clear.
 * - TAKE keeps the bag's key on the held row, so the hand and ITEMS draw the
 *   key as the world does.
 * - PLACE from ITEMS at another place, under another key, seals it again
 *   under the new key; MOVE does the same.
 * - A MOVE within the same bag of a key hidden while LOCAL seals nothing new:
 *   its sealed look, kept on the row, comes with it, and BROADCAST sends the
 *   object its key names (review of #1325: it was lost, and the key a cube).
 *   So does PLACE from ITEMS into the same bag, from whichever row holds it.
 * - A LIVE write of a bag that still holds a LOCAL row sends that row's sealed
 *   look before the bag that marks it published.
 *
 * Relays are mocked; no network. Synthetic models only.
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

vi.mock('../../lib/relay', () => ({
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { toPayload, type ShardModel } from 'sno-core/shards'
import type { NostrEvent } from '../../lib/events'
import { publishMany, queryAny } from '../../lib/relay'
import { forgeKey } from '../../lib/chests'
import { heldWear } from '../../lib/inventory'
import { keyItemOf } from '../../lib/hidden'
import { forgetSealedLooks, MAX_LOOK_BYTES } from '../../lib/looks'
import { KEY_LOOK_CHEST_SIZE, KEY_LOOK_NOT_FETCHED, sealedLookAddresses } from '../../lib/sealedLooks'
import type { ItemLookRef } from '../../lib/itemModel'
import { lookModel } from '../../hooks/useItemModel'
import type { Position } from '../../lib/space'
import { useBuilder } from '../useBuilder'
import { useCyberspace } from '../useCyberspace'
import { useInventory } from '../useInventory'
import { chestCopyOf, useShards } from '../useShards'

const S = () => useShards.getState()
const I = () => useInventory.getState()
const C = () => useCyberspace.getState()
const HERE: Position = { x: (1n << 70n) + 0x1d3c5a7f9n, y: (1n << 60n) + 0x2b4n, z: (1n << 72n) + 0x7e5n }
const THERE: Position = { ...HERE, x: HERE.x + (1n << 40n) }
const NEAR: Position = { ...HERE, x: HERE.x + 3n }

function standAt(p: Position): void {
  useCyberspace.setState({ position: p, anchor: p, cursor: p, spectate: null, exploreIndex: null, transit: null })
}

/** A model whose payload is about `kb` kilobytes. */
function sized(name: string, kb: number): ShardModel {
  const vertices: ShardModel['vertices'] = []
  const base = JSON.stringify(toPayload({ id: name, name, unit: 0, extent: 8, mode: 'solid', up: false, spin: 0, updatedAt: 0, vertices: [], faces: [] })).length
  let n = 0
  while (base + n * 14 < kb * 1024) n++
  for (let i = 0; i < n; i++) vertices.push({ p: [(i % 60) - 30, Math.floor(i / 60) % 60, Math.floor(i / 3600)], c: [1, 0.5, 0] })
  return { id: name, name, unit: 0, extent: 64, mode: 'solid', up: false, spin: 0, updatedAt: 0, vertices, faces: [[0, 1, 2]] }
}
const payloadOf = (m: ShardModel): string => JSON.stringify(toPayload(m))
const lookTag = (e: { tags: string[][] }): string[] | undefined => e.tags.find((t) => t[0] === 'look')

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise((r) => setTimeout(r, 0))
}

beforeEach(() => {
  useShards.setState({ mine: [], discovered: {}, deleted: {}, pending: null, placedLast: null, deployHeight: 0, deployStatus: 'idle', deployError: null })
  useBuilder.getState().exit()
  useBuilder.setState({ itemDraft: null, messageDraft: null })
  useInventory.setState({ owner: C().identity.pubkey, items: {}, storage: 'memory' })
  useCyberspace.setState({ live: false })
  standAt(HERE)
  forgetSealedLooks()
  vi.mocked(publishMany).mockClear()
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here; items stay in memory */ })
})

async function hide(look: string): Promise<ReturnType<typeof S>['mine'][number]> {
  S().startDeployKey({ ...forgeKey('Shard Key'), look, animation: ['spin-y'] })
  S().setDeployHeight(4)
  await S().deploy()
  expect(S().deployError).toBeNull()
  S().cancelDeploy()
  return S().mine.find((m) => m.type === 'key')!
}

describe('a key with a look of its own', () => {
  it('a small look rides inline in the key, and nothing else is signed for it', async () => {
    const look = payloadOf(sized('Plate', 4))
    const d = await hide(look)
    expect(lookTag(d.inner)).toEqual(['look', look])
    expect(d.inner.tags.some((t) => t[0] === 'model')).toBe(false)
    expect(d.lookObjects).toBeUndefined()
    expect(keyItemOf(d.inner)?.animation).toEqual(['spin-y'])
  })

  it('a large look is sealed with the bag key as its own object; held, it draws with that key', async () => {
    const model = sized('Datashard', 40)
    const look = payloadOf(model)
    expect(new TextEncoder().encode(look).length).toBeGreaterThan(MAX_LOOK_BYTES)
    const d = await hide(look)
    // LOCAL: the sealed object is kept on the row for BROADCAST, and the key names it.
    expect(d.lookObjects).toHaveLength(1)
    const object = d.lookObjects![0]
    expect(object.pubkey).toBe(C().identity.pubkey)
    expect(object.tags.find((t) => t[0] === 'encrypted')?.[3]).toBe('cyberspace:region')
    expect(JSON.stringify(object)).not.toContain('Datashard')
    const tag = lookTag(d.inner)!
    expect(sealedLookAddresses([tag], C().identity.pubkey)).toEqual([`33331:${object.pubkey}:${object.tags.find((t) => t[0] === 'd')![1]}`])
    // TAKE keeps the bag's key on the row: the hand and ITEMS open it as the world does.
    S().takeFound([d.eventId])
    const held = I().items[d.eventId]
    expect(held.place?.keyHex).toBe(d.keyHex)
    const wear = heldWear(held) as ItemLookRef
    expect(wear.keyHex).toBe(d.keyHex)
    lookModel(wear)
    await settle()
    expect(lookModel(wear)?.vertices.length).toBe(model.vertices.length)
  })

  it('LIVE, the sealed look goes out first and encrypted; the model is in nothing sent in the clear', async () => {
    useCyberspace.setState({ live: true })
    const d = await hide(payloadOf(sized('Datashard', 40)))
    const sent = vi.mocked(publishMany).mock.calls.flatMap((c) => [c[1]].flat() as NostrEvent[])
    const objects = sent.filter((e) => e.kind === 33331)
    expect(objects).toHaveLength(1)
    for (const e of sent) expect(JSON.stringify(e)).not.toContain('Datashard')
    expect(objects[0].tags.some((t) => t[0] === 'encrypted')).toBe(true)
    // LIVE, the relays hold it: nothing kept on the row.
    expect(d.lookObjects).toBeUndefined()
  })

  it('PLACE from ITEMS under another key seals it again under that key', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    S().takeFound([d.eventId])
    standAt(THERE)
    expect(S().placeFromItems(d.eventId)).toBeNull()
    await S().deploy()
    expect(S().deployError).toBeNull()
    const copy = S().mine.find((m) => m.type === 'key' && m.eventId !== d.eventId)!
    expect(copy.keyHex).not.toBe(d.keyHex)
    const [was] = sealedLookAddresses([lookTag(d.inner)!], C().identity.pubkey)
    const [now] = sealedLookAddresses([lookTag(copy.inner)!], C().identity.pubkey)
    expect(now).toBeDefined()
    expect(now).not.toBe(was)
    expect(copy.lookObjects).toHaveLength(1)
    const wear: ItemLookRef = { look: lookTag(copy.inner)![1], author: C().identity.pubkey, keyHex: copy.keyHex }
    lookModel(wear)
    await settle()
    expect(lookModel(wear)?.name).toBe('Datashard')
  })

  it('MOVE to a place under another key seals it again under that key', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    standAt(THERE)
    S().startMoveItem(d.eventId)
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const moved = S().mine.find((m) => m.type === 'key')!
    expect(moved.keyHex).not.toBe(d.keyHex)
    const [was] = sealedLookAddresses([lookTag(d.inner)!], C().identity.pubkey)
    const [now] = sealedLookAddresses([lookTag(moved.inner)!], C().identity.pubkey)
    expect(now).not.toBe(was)
    const wear: ItemLookRef = { look: lookTag(moved.inner)![1], author: C().identity.pubkey, keyHex: moved.keyHex }
    lookModel(wear)
    await settle()
    expect(lookModel(wear)?.name).toBe('Datashard')
  })

  it('MOVE within the same bag while LOCAL keeps the sealed look, and BROADCAST sends what the key names', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    const [address] = sealedLookAddresses([lookTag(d.inner)!], C().identity.pubkey)
    // A step along, at the same height: the same bag, the same key.
    standAt(NEAR)
    S().startMoveItem(d.eventId)
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    const moved = S().mine.find((m) => m.type === 'key')!
    expect(moved.eventId).not.toBe(d.eventId)
    expect(moved.keyHex).toBe(d.keyHex)
    // The same sealed look, named still, and its only copy kept on the new row.
    expect(sealedLookAddresses([lookTag(moved.inner)!], C().identity.pubkey)).toEqual([address])
    expect(moved.lookObjects?.map((o) => `${o.kind}:${o.pubkey}:${o.tags.find((t) => t[0] === 'd')![1]}`)).toEqual([address])
    // BROADCAST sends it, so a finder can fetch what the key names.
    vi.mocked(publishMany).mockClear()
    expect(await S().broadcast(moved.lookupId)).toBe(true)
    const sent = vi.mocked(publishMany).mock.calls.flatMap((c) => [c[1]].flat() as NostrEvent[])
    const objects = sent.filter((e) => e.kind === 33331).map((o) => `${o.kind}:${o.pubkey}:${o.tags.find((t) => t[0] === 'd')![1]}`)
    expect(objects).toContain(address)
    // And it still draws, under the bag's key.
    const wear: ItemLookRef = { look: lookTag(moved.inner)![1], author: C().identity.pubkey, keyHex: moved.keyHex }
    lookModel(wear)
    await settle()
    expect(lookModel(wear)?.name).toBe('Datashard')
  })

  it('MOVE within the same bag, LIVE now, of a key hidden while LOCAL sends its sealed look first', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    const [address] = sealedLookAddresses([lookTag(d.inner)!], C().identity.pubkey)
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    // A step along, at the same height: the same bag, the same key.
    standAt(NEAR)
    S().startMoveItem(d.eventId)
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const sent = vi.mocked(publishMany).mock.calls.flatMap((c) => [c[1]].flat() as NostrEvent[])
    const at = sent.findIndex((e) => e.kind === 33331 && `${e.kind}:${e.pubkey}:${e.tags.find((t) => t[0] === 'd')![1]}` === address)
    expect(at).toBeGreaterThanOrEqual(0)
    // Before the bag that names the key.
    const bag = sent.findIndex((e) => e.kind === 33330)
    if (bag >= 0) expect(at).toBeLessThan(bag)
    const moved = S().mine.find((m) => m.type === 'key')!
    expect(moved.lookObjects).toBeUndefined()
  })

  const addressOf = (o: NostrEvent): string => `${o.kind}:${o.pubkey}:${o.tags.find((t) => t[0] === 'd')![1]}`
  const sentNow = (): NostrEvent[] => vi.mocked(publishMany).mock.calls.flatMap((c) => [c[1]].flat() as NostrEvent[])

  it('PLACE from ITEMS into the same bag, LIVE now, sends the sealed look the LOCAL original kept, before the bag', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    const [address] = sealedLookAddresses([lookTag(d.inner)!], C().identity.pubkey)
    S().takeFound([d.eventId])
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    standAt(NEAR)
    expect(S().placeFromItems(d.eventId)).toBeNull()
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const copy = S().mine.find((m) => m.type === 'key' && m.eventId !== d.eventId)!
    expect(copy.keyHex).toBe(d.keyHex)
    expect(sealedLookAddresses([lookTag(copy.inner)!], C().identity.pubkey)).toEqual([address])
    const sent = sentNow()
    const at = sent.findIndex((e) => e.kind === 33331 && addressOf(e) === address)
    expect(at).toBeGreaterThanOrEqual(0)
    const bag = sent.findIndex((e) => e.kind === 33330)
    expect(bag).toBeGreaterThan(at)
  })

  it('PLACE from ITEMS into the same bag while LOCAL keeps the look on the copy: the original gone, BROADCAST still sends it', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    const [address] = sealedLookAddresses([lookTag(d.inner)!], C().identity.pubkey)
    S().takeFound([d.eventId])
    standAt(NEAR)
    expect(S().placeFromItems(d.eventId)).toBeNull()
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    const copy = S().mine.find((m) => m.type === 'key' && m.eventId !== d.eventId)!
    expect(copy.lookObjects?.map(addressOf)).toEqual([address])
    await S().deleteInstance(d.eventId)
    expect(S().mine.some((m) => m.eventId === d.eventId && m.lookObjects?.length)).toBe(false)
    vi.mocked(publishMany).mockClear()
    expect(await S().broadcast(copy.lookupId)).toBe(true)
    expect(sentNow().filter((e) => e.kind === 33331).map(addressOf)).toContain(address)
  })

  it('a LIVE hide into a bag that still holds a LOCAL key sends that key\'s sealed look before the bag', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    const [address] = sealedLookAddresses([lookTag(d.inner)!], C().identity.pubkey)
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    standAt(NEAR)
    S().startDeployKey({ ...forgeKey('Plain Key') })
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const plain = S().mine.find((m) => m.type === 'key' && m.eventId !== d.eventId)!
    expect(plain.lookupId).toBe(d.lookupId)
    const sent = sentNow()
    const at = sent.findIndex((e) => e.kind === 33331 && addressOf(e) === address)
    expect(at).toBeGreaterThanOrEqual(0)
    expect(sent.findIndex((e) => e.kind === 33330)).toBeGreaterThan(at)
    // The LOCAL key is published with the bag now, naming what the relays have.
    expect(S().mine.find((m) => m.eventId === d.eventId)?.published).toBe(true)
  })

  /** Every look the placed copy names was sent, each before the bag. */
  const namesOnlySent = (copy: { inner: { tags: string[][] } }): void => {
    const named = sealedLookAddresses([lookTag(copy.inner)!], C().identity.pubkey)
    expect(named.length).toBe(1)
    const sent = sentNow()
    const bag = sent.findIndex((e) => e.kind === 33330)
    expect(bag).toBeGreaterThanOrEqual(0)
    for (const a of named) {
      const at = sent.findIndex((e) => e.kind === 33331 && addressOf(e) === a)
      expect(at).toBeGreaterThanOrEqual(0)
      expect(at).toBeLessThan(bag)
    }
  }

  it('TAKEN while LOCAL, its row deleted, then PLACE from ITEMS into the same bag LIVE: the held copy\'s look goes first', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    S().takeFound([d.eventId])
    expect(I().items[d.eventId]?.place?.lookObjects?.length).toBe(1)
    await S().deleteInstance(d.eventId)
    expect(S().mine.some((m) => m.lookObjects?.length)).toBe(false)
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    standAt(NEAR)
    expect(S().placeFromItems(d.eventId)).toBeNull()
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    namesOnlySent(S().mine.find((m) => m.type === 'key')!)
  })

  it('TAKEN while LOCAL, its row deleted, PLACE from ITEMS while LOCAL: BROADCAST sends the look', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    S().takeFound([d.eventId])
    await S().deleteInstance(d.eventId)
    standAt(NEAR)
    expect(S().placeFromItems(d.eventId)).toBeNull()
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    const copy = S().mine.find((m) => m.type === 'key')!
    vi.mocked(publishMany).mockClear()
    expect(await S().broadcast(copy.lookupId)).toBe(true)
    namesOnlySent(copy)
  })

  it('TAKEN while LOCAL, MOVED to another bag, then the ITEMS copy PLACED back LIVE: what it names goes first', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    S().takeFound([d.eventId])
    standAt(THERE)
    S().startMoveItem(d.eventId)
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    const held = Object.values(I().items).find((it) => it.type === 'key')!
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    standAt(NEAR)
    expect(S().placeFromItems(held.id)).toBeNull()
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const back = S().mine.find((m) => m.type === 'key' && m.lookupId === d.lookupId)!
    namesOnlySent(back)
  })

  it('a look held nowhere here and on no relay is refused: no bag names what nobody has', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    S().takeFound([d.eventId])
    const it0 = I().items[d.eventId]!
    // A copy held before looks were kept with it.
    const { lookObjects: _gone, ...place } = it0.place!
    useInventory.setState({ items: { ...I().items, [d.eventId]: { ...it0, place } } })
    await S().deleteInstance(d.eventId)
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    standAt(NEAR)
    expect(S().placeFromItems(d.eventId)).toBeNull()
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBe(KEY_LOOK_NOT_FETCHED)
    expect(sentNow().some((e) => e.kind === 33330)).toBe(false)
    // Try again: the relays are asked afresh, not the miss read back for a minute.
    const asked = vi.mocked(queryAny).mock.calls.length
    await S().deploy()
    expect(S().deployError).toBe(KEY_LOOK_NOT_FETCHED)
    expect(vi.mocked(queryAny).mock.calls.length).toBeGreaterThan(asked)
  })

  it('TAKEN while LOCAL, its row deleted, then put in a chest: refused as too large for a chest, not as not fetched', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    S().takeFound([d.eventId])
    await S().deleteInstance(d.eventId)
    const copy = chestCopyOf(I().items[d.eventId]!, C().identity.pubkey)
    if (typeof copy === 'string') throw new Error(copy)
    const lock = forgeKey('Wind Key')
    standAt(NEAR)
    S().startDeployChest({ name: 'Wind Chest', lock: { pubkey: lock.itemPubkey, label: 'Wind Key' }, requires: 'the Wind Key', contents: [copy] })
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toBe(KEY_LOOK_CHEST_SIZE)
  })

  it('a MOVE whose sealed look no relay takes is not made: the key stays where it was, and says so', async () => {
    const d = await hide(payloadOf(sized('Datashard', 40)))
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockImplementation(async (_relays, e) => ([e].flat() as NostrEvent[]).some((x) => x.kind === 33331) ? { ok: false, reason: 'refused' } as never : { ok: true } as never)
    standAt(NEAR)
    S().startMoveItem(d.eventId)
    S().setDeployHeight(4)
    await S().deploy()
    expect(S().deployError).toContain('It stays where it was.')
    expect(S().mine.find((m) => m.type === 'key')?.eventId).toBe(d.eventId)
    vi.mocked(publishMany).mockImplementation(async () => ({ ok: true }) as never)
  })
})
