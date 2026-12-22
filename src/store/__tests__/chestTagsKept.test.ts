/**
 * chestTagsKept.test.ts: a chest or door signed again keeps every tag this
 * client does not write itself. A tag a newer client wrote (a melody lock's
 * salt first of all, without which nobody can open that lock again) must
 * survive an EDIT, a MOVE, a REMOVE FROM CHEST, a SEAL into a room, a room's
 * rotation, a CONVERT TO DOOR and a HIDE AGAIN made by this one.
 *
 * A melody tag belongs to its lock: it stays under the same lock and goes with
 * an old one. Its lock is made with its region's key, so a move out of its
 * region or height is refused. Relays are mocked; no network.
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
  queryEach: vi.fn(async () => [{ url: 'wss://relay.test', outcome: 'answered', events: [] }]),
  relaySet: () => ['wss://relay.test'],
}))

import { newShard, type ShardModel } from 'sno-core/shards'
import { forgeKey, openWithSecret, readContents } from '../../lib/chests'
import { CHEST_KIND, TWO_LOCKS, bagEntries, chestInnerTemplate, chestItemOf, type ChestItem, type KeyItem } from '../../lib/hidden'
import { doorSecretWithKey } from '../../lib/doors'
import { isUnreadLook } from '../../lib/looks'
import { hexToBytes, positionHex, type NostrEvent } from '../../lib/events'
import { publishMany } from '../../lib/relay'
import type { Position } from '../../lib/space'
import { doorSecret, keepDoorSecret, resetDoorSecrets } from '../doorSecrets'
import { useBuilder } from '../useBuilder'
import { useCyberspace } from '../useCyberspace'
import { useInventory } from '../useInventory'
import { useWorkshop } from '../useWorkshop'
import { resetOpenedChests } from '../useOpenedChests'
import { useStash } from '../../hud/stash'
import { forceMelodyRelay } from '../melodySeal'
import { MELODY_STAYS, melodyStaysNamed, storedMine, useShards, type LookChoice, type MyDeployment } from '../useShards'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
const CURSOR: Position = { x: (1n << 70n) + 0x1d3c5a7f0n, y: (1n << 60n) + 0x2b0n, z: (1n << 72n) + 0x7e0n }
const HEIGHT = 4

const MELODY = ['melody', '1', '4', '5a'.repeat(16)]
const LATER = ['x-later', 'one', 'two']
const LATER_AGAIN = ['x-later', 'three']

let lock: KeyItem
const row = (id: string): MyDeployment => S().mine.find((d) => d.eventId === id)!
const chests = (): MyDeployment[] => S().mine.filter((d) => d.type === 'chest')
const named = (name: string): MyDeployment => chests().find((d) => d.chest?.name === name)!
const goTo = (p: Position): void => { useCyberspace.setState({ cursor: p, position: p, anchor: p }) }
const extras = (d: MyDeployment): string[][] => d.inner.tags.filter((t) => t[0] === 'melody' || t[0] === 'x-later')

/** The row as a newer client would have signed it: the same chest, with tags this one does not write. */
async function withTags(d: MyDeployment, tags: string[][]): Promise<MyDeployment> {
  const inner = await C().signEvent({ kind: CHEST_KIND, created_at: d.inner.created_at, content: d.inner.content, tags: [...d.inner.tags.filter((t) => t[0] !== '-'), ...tags, ['-']] })
  const secret = doorSecret(me(), d.eventId)
  if (secret) keepDoorSecret(me(), inner.id, secret)
  // The chest as this client reads it back, which knows nothing of the new tags.
  const next: MyDeployment = { ...d, eventId: inner.id, inner, chest: chestItemOf(inner)! }
  useShards.setState({ mine: S().mine.map((m) => (m.eventId === d.eventId ? next : m.room?.doorId === d.eventId ? { ...m, room: { doorId: inner.id } } : m)) })
  return next
}

async function seal(name: string, door: boolean, key = lock, height = HEIGHT, look?: LookChoice): Promise<MyDeployment> {
  if (door) S().startPlaceDoor()
  else S().startPlaceChest()
  S().setDeployHeight(height)
  if (look) S().setDeployLook(look)
  S().placeChest()
  await S().sealPlacedChest({ name, lock: { pubkey: key.itemPubkey, label: key.name }, requires: 'a tune', contents: door ? [] : [{ kind: 'message', text: 'inside' }, { kind: 'message', text: 'beside' }] })
  expect(S().deployError).toBeNull()
  S().cancelDeploy()
  return named(name)
}
const chest = async (tags = [LATER, MELODY, LATER_AGAIN], height = HEIGHT, look?: LookChoice): Promise<MyDeployment> => withTags(await seal('Chest', false, lock, height, look), tags)
const door = async (name: string, key = lock, tags = [LATER, MELODY]): Promise<MyDeployment> => withTags(await seal(name, true, key), tags)
const move = async (d: MyDeployment, to: Position, height = HEIGHT): Promise<void> => {
  goTo(to)
  S().startMoveChest(d.eventId)
  S().setDeployHeight(height)
  await S().deploy()
}
const lockTo = (k: KeyItem) => ({ pubkey: k.itemPubkey, label: k.name })
const sealedContents = async (id: string) => ((await S().chestEntries(id)) as never[]).map((entry) => ({ kind: 'sealed' as const, entry, label: 'x', type: 'message' as const }))

beforeEach(() => {
  // What is kept once melody locks may go out; until then such a chest stays here (melodyLocks.test.ts).
  forceMelodyRelay(true)
  lock = forgeKey('Silver Key')
  localStorage.clear()
  resetDoorSecrets()
  resetOpenedChests()
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null, chestBack: null, deployHeight: 0, deployUnit: 0, deployTurn: [0, 0, 0], deployStatus: 'idle', deployError: null, selectedSecret: null, deployLeaveOut: [], deployRoomSnap: null, deployInto: null, placedLast: null })
  useBuilder.getState().exit()
  useStash.getState().close()
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useCyberspace.setState({ live: false, position: CURSOR, anchor: CURSOR, cursor: CURSOR, spectate: null, exploreIndex: null, transit: null })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
})

describe('what a chest signed again keeps', () => {
  const item: ChestItem = { name: 'New', lockPubkey: 'a'.repeat(64), senderPubkey: 'b'.repeat(64), requires: 'r', payload: 'p' }
  const before = { tags: [['C', 'old'], ['title', 'Old'], ['name', 'Old'], ['lock', 'a'.repeat(64), 'c'.repeat(64)], ['requires', 'old'], ['look', 'old'], ['door', '4'], LATER, MELODY, LATER_AGAIN, ['-']] }

  it('every tag it does not write itself, in order, and none of its own twice', () => {
    const tags = chestInnerTemplate(item, CURSOR, 0, 1, before).tags
    expect(tags.map((t) => t[0])).toEqual(['C', 'title', 'lock', 'requires', 'x-later', 'melody', 'x-later', '-'])
    expect(tags.slice(4, -1)).toEqual([LATER, MELODY, LATER_AGAIN])
    expect(tags.find((t) => t[0] === 'title')).toEqual(['title', 'New'])
  })

  it('a melody only under the lock it was made for', () => {
    expect(chestInnerTemplate({ ...item, lockPubkey: 'd'.repeat(64) }, CURSOR, 0, 1, before).tags.slice(4, -1)).toEqual([LATER, LATER_AGAIN])
  })

  it('text cut at a space is still the same text: a title and a label whose character 64 is one go out whole', () => {
    const cut = `${'a'.repeat(63)} and the rest of it`
    const long = { tags: [['C', 'old'], ['title', cut, 'en'], ['lock', item.lockPubkey, 'c'.repeat(64)], ['requires', cut, 'en'], ['-']] }
    const read = chestItemOf({ kind: CHEST_KIND, content: 'p', tags: long.tags })!
    expect(read.name).toHaveLength(64)
    // As a form gives it back: trimmed.
    const again = (lockPubkey: string) => chestInnerTemplate({ ...item, name: read.name.trim(), requires: read.requires.trim(), lockPubkey }, CURSOR, 0, 1, long).tags
    expect(again(item.lockPubkey).slice(1, 4)).toEqual([['title', cut, 'en'], ['lock', item.lockPubkey, item.senderPubkey], ['requires', cut, 'en']])
    // Another lock: the label goes out as it was seen, and no further.
    expect(again('d'.repeat(64))[3]).toEqual(['requires', 'a'.repeat(63)])
  })

  it('what is said beside a place goes with it, and beside a title with the title', () => {
    const at = positionHex(CURSOR, 0)
    const said = { tags: [['C', at, 'place later'], ['name', 'New', 'name later'], ['lock', item.lockPubkey, item.senderPubkey], ['requires', 'r'], ['C', at, 'again'], ['-']] }
    expect(chestInnerTemplate(item, CURSOR, 0, 1, said).tags).toEqual(said.tags)
    expect(chestInnerTemplate(item, { ...CURSOR, x: CURSOR.x + 1n }, 0, 1, said).tags).toEqual([['C', positionHex({ ...CURSOR, x: CURSOR.x + 1n }, 0)], ...said.tags.slice(1, 4), ['-']])
    expect(chestInnerTemplate({ ...item, name: 'Newer' }, CURSOR, 0, 1, said).tags).toEqual([said.tags[0], ['title', 'Newer'], ...said.tags.slice(2)])
  })

  it('a chest that is new writes only its own', () => {
    expect(chestInnerTemplate(item, CURSOR, 0, 1).tags.map((t) => t[0])).toEqual(['C', 'title', 'lock', 'requires', '-'])
  })
})

describe('a chest', () => {
  it('EDIT and ADD under the same lock keep them all, and the lock opens it', async () => {
    const d = await chest()
    expect(await S().resealChest(d.eventId, { name: 'Renamed', requires: 'a riddle', lock: lockTo(lock), contents: [...(await sealedContents(d.eventId)), { kind: 'message', text: 'more' }] })).toBeNull()
    const now = named('Renamed')
    expect(now.eventId).not.toBe(d.eventId)
    expect(extras(now)).toEqual([LATER, MELODY, LATER_AGAIN])
    expect(readContents(openWithSecret(chestItemOf(now.inner)!, lock.secretHex)).map((e) => e.body.text)).toEqual(['inside', 'beside', 'more'])
  })

  it('EDIT to another lock lets the melody go and keeps the rest', async () => {
    const d = await chest()
    expect(await S().resealChest(d.eventId, { name: 'Chest', requires: '', lock: lockTo(forgeKey('Gold Key')), contents: await sealedContents(d.eventId) })).toBeNull()
    expect(extras(named('Chest'))).toEqual([LATER, LATER_AGAIN])
  })

  it('REMOVE FROM CHEST keeps them', async () => {
    const d = await chest()
    const key = { id: lock.itemPubkey, itemPubkey: lock.itemPubkey, secretHex: lock.secretHex }
    // Its lock's key is on this device, as a key you placed and never picked up.
    S().startDeployKey(lock)
    S().setDeployHeight(5)
    await S().deploy()
    S().cancelDeploy()
    const inside = readContents(openWithSecret(d.chest!, key.secretHex), me())
    useShards.setState({ discovered: { [inside[0].id]: { eventId: inside[0].id, author: me(), chestId: d.eventId, type: 'message', text: 'inside', lookupId: d.lookupId, bagId: d.bagId, keyHex: d.keyHex, at: CURSOR, plane: 0, height: HEIGHT, createdAt: 1, inner: inside[0].event } as never } })
    expect(await S().removeFromChest(inside[0].id)).toBeNull()
    const now = named('Chest')
    expect(now.eventId).not.toBe(d.eventId)
    expect(extras(now)).toEqual([LATER, MELODY, LATER_AGAIN])
    expect(readContents(openWithSecret(chestItemOf(now.inner)!, lock.secretHex)).map((e) => e.body.text)).toEqual(['beside'])
  })

  it('MOVE inside its region keeps them', async () => {
    const d = await chest()
    await move(d, { ...CURSOR, x: CURSOR.x + 3n })
    expect(S().deployError).toBeNull()
    const now = named('Chest')
    expect(now.at).not.toEqual(d.at)
    expect(extras(now)).toEqual([LATER, MELODY, LATER_AGAIN])
  })

  it('MOVE to another region or height is refused with a melody, and nothing changes', async () => {
    const d = await chest()
    await move(d, { ...CURSOR, x: CURSOR.x + (1n << 20n) })
    expect(S().deployError).toBe(MELODY_STAYS)
    S().cancelDeploy()
    await move(d, CURSOR, HEIGHT + 2)
    expect(S().deployError).toBe(MELODY_STAYS)
    expect(chests()).toEqual([d])
  })

  it('MOVE anywhere keeps the rest of a chest that has no melody', async () => {
    const d = await chest([LATER, LATER_AGAIN])
    await move(d, { ...CURSOR, x: CURSOR.x + (1n << 20n) }, HEIGHT + 2)
    expect(S().deployError).toBeNull()
    expect(named('Chest').lookupId).not.toBe(d.lookupId)
    expect(extras(named('Chest'))).toEqual([LATER, LATER_AGAIN])
  })

  it('SEAL into a room of its own height keeps them, its model sealed again under the room key', async () => {
    const vertices = Array.from({ length: 1400 }, (_, i) => ({ p: [i % 8, (i >> 3) % 8, (i >> 6) % 8] as [number, number, number], c: [1, 0.5, 0] as [number, number, number] }))
    const big: ShardModel = { ...newShard('Monument'), unit: 4, vertices, faces: [[0, 1, 2]] }
    useWorkshop.setState({ shards: [big] })
    const c = await chest(undefined, HEIGHT, { from: 'mine', shardId: big.id })
    const d = await seal('Door', true, forgeKey('Gold Key'))
    expect(await S().sealIntoRoom(d.eventId, [c.eventId])).toBeNull()
    const now = named('Chest')
    expect(now.room).toEqual({ doorId: d.eventId })
    // Signed again, for its model: the case that rebuilds its tags.
    expect(now.eventId).not.toBe(c.eventId)
    expect(extras(now)).toEqual([LATER, MELODY, LATER_AGAIN])
  })

  it('SEAL into a room of another height is refused with a melody, and nothing beside it moves', async () => {
    const c = await chest(undefined, HEIGHT + 1)
    const plain = await seal('Plain', false)
    const d = await seal('Door', true, forgeKey('Gold Key'))
    const why = await S().sealIntoRoom(d.eventId, [plain.eventId, c.eventId])
    // Which one it is, by name, and only that one.
    expect(why).toBe(melodyStaysNamed([c]))
    expect(why).toMatch(/^"Chest" opens to a melody/)
    expect(row(c.eventId).room).toBeUndefined()
    expect(row(plain.eventId).room).toBeUndefined()
  })

  it('CONVERT TO DOOR keeps them: the same lock, the same place', async () => {
    const d = await chest()
    expect(await S().convertToDoor(d.eventId)).toBeNull()
    const now = named('Chest')
    expect(now.chest?.door).toBe(HEIGHT)
    expect(extras(now)).toEqual([LATER, MELODY, LATER_AGAIN])
    expect(doorSecretWithKey(chestItemOf(now.inner)!, lock.secretHex)).toBe(doorSecret(me(), now.eventId))
  })

  it('HIDE AGAIN keeps them', async () => {
    const d = await chest()
    useShards.setState({ mine: S().mine.map((m) => ({ ...m, goneFrom: 1 })) })
    expect(await S().hideAgain(d.eventId)).toBeNull()
    const now = named('Chest')
    expect(now.eventId).not.toBe(d.eventId)
    expect(extras(now)).toEqual([LATER, MELODY, LATER_AGAIN])
  })

  it('something else placed in its bag, or a BROADCAST, leaves it as it was, on the relays too', async () => {
    const d = await chest()
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    S().startDeployMessage('neighbour')
    S().setDeployHeight(HEIGHT)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const bag = vi.mocked(publishMany).mock.calls.map((c) => c[1] as unknown as NostrEvent).filter((e) => e.tags.some((t) => t[0] === 'd' && t[1] === d.lookupId)).at(-1)!
    const held = await bagEntries(bag, hexToBytes(d.keyHex))
    expect(held.some((e) => !Array.isArray(e) && e.id === d.eventId && JSON.stringify(e.tags) === JSON.stringify(d.inner.tags))).toBe(true)
  })

  it('a reload has them still, so the next EDIT does too', async () => {
    const d = await chest()
    useShards.setState({ mine: JSON.parse(storedMine(S().mine)) as MyDeployment[] })
    expect(await S().resealChest(d.eventId, { name: 'After', requires: '', lock: lockTo(lock), contents: await sealedContents(d.eventId) })).toBeNull()
    expect(extras(named('After'))).toEqual([LATER, MELODY, LATER_AGAIN])
  })
})

describe('a door', () => {
  it('a new name under the same lock keeps them', async () => {
    const d = await door('North')
    expect(await S().resealDoor(d.eventId, { name: 'Renamed', requires: 'a riddle', lock: lockTo(lock) })).toBeNull()
    expect(extras(named('Renamed'))).toEqual([LATER, MELODY])
  })

  it('MOVE inside its room keeps them', async () => {
    const d = await door('North')
    await move(d, { ...CURSOR, x: CURSOR.x + 3n })
    expect(S().deployError).toBeNull()
    expect(named('North').eventId).not.toBe(d.eventId)
    expect(extras(named('North'))).toEqual([LATER, MELODY])
  })

  it('a new lock on one door turns the room, and every other door keeps its own melody', async () => {
    const gold = forgeKey('Gold Key')
    const other = ['melody', '1', '7', 'c3'.repeat(16)]
    const a = await door('North')
    goTo({ ...CURSOR, x: CURSOR.x + 3n })
    await door('East', gold, [other, LATER])
    expect(await S().resealDoor(a.eventId, { name: 'North', requires: '', lock: lockTo(forgeKey('New Key')) })).toBeNull()
    expect(extras(named('North'))).toEqual([LATER])
    expect(extras(named('East'))).toEqual([other, LATER])
    expect(doorSecretWithKey(chestItemOf(named('East').inner)!, gold.secretHex)).toBe(doorSecret(me(), named('East').eventId))
  })

  it('a melody chest behind it stays as it was when the room turns', async () => {
    const c = await chest()
    const d = await seal('Door', true)
    expect(await S().sealIntoRoom(d.eventId, [c.eventId])).toBeNull()
    expect(await S().resealDoor(d.eventId, { name: 'Door', requires: '', lock: lockTo(forgeKey('New Key')) })).toBeNull()
    expect(named('Chest').room).toEqual({ doorId: named('Door').eventId })
    expect(extras(named('Chest'))).toEqual([LATER, MELODY, LATER_AGAIN])
  })
})

describe('a chest a newer app wrote, moved by this one', () => {
  const LONG = `${'whistle by the old well, '.repeat(4)}twice`
  /** What a newer app may do with the tags this one writes itself: values after the known ones, text longer than is read here, and looks of its own. */
  const newer = async (made: MyDeployment, locks = 1): Promise<MyDeployment> => {
    const [closed] = made.inner.tags.filter((t) => t[0] === 'look')
    const later = JSON.stringify({ ...(JSON.parse(closed[1]) as object), 'x-later': { hinge: 3 } })
    const tags = made.inner.tags.flatMap((t): string[][] => {
      if (t[0] === 'title' || t[0] === 'door') return [[...t, `${t[0]} later`]]
      if (t[0] === 'lock') return [[...t, 'salt', 'ff'.repeat(16)]]
      if (t[0] === 'requires') return [['requires', LONG, 'en']]
      if (t[0] === 'look') return t === closed ? [['look', later]] : [t]
      return [t]
    })
    // One that is no model at all, longer than a tag carries here, and an open look with a value after it.
    // And a second lock, a second label, title and closed look, between tags never heard of.
    tags.splice(-1, 0, ['look', 'not a model '.repeat(3000), 'ajar'], ['look', later, 'open', 'slow'], LATER, MELODY)
    if (locks > 1) tags.splice(tags.findIndex((t) => t[0] === 'lock') + 1, 0, LATER_AGAIN, ['lock', '1'.repeat(64), '2'.repeat(64), 'sealed for the second'], ['requires', 'or a gold key'], ['title', 'Truhe', 'de'])
    const inner = await C().signEvent({ kind: CHEST_KIND, created_at: made.inner.created_at, content: made.inner.content, tags })
    const secret = doorSecret(me(), made.eventId)
    if (secret) keepDoorSecret(me(), inner.id, secret)
    const next: MyDeployment = { ...made, eventId: inner.id, inner, chest: chestItemOf(inner)! }
    useShards.setState({ mine: S().mine.map((m) => (m.eventId === made.eventId ? next : m.room?.doorId === made.eventId ? { ...m, room: { doorId: inner.id } } : m)) })
    return next
  }
  /** Every tag but its place, in the order they stand. */
  const rest = (tags: string[][]): string[][] => tags.filter((t) => t[0] !== 'C')
  const near = { ...CURSOR, x: CURSOR.x + 1n }

  it('MOVE changes its place and nothing else: every tag, its seal and what is inside', async () => {
    const d = await newer(await seal('Chest', false))
    expect(d.inner.tags.length).toBeGreaterThanOrEqual(11)
    await move(d, near)
    expect(S().deployError).toBeNull()
    const now = named('Chest')
    expect(now.eventId).not.toBe(d.eventId)
    expect(rest(now.inner.tags)).toEqual(rest(d.inner.tags))
    expect(now.inner.tags[0]).not.toEqual(d.inner.tags[0])
    expect(now.inner.content).toBe(d.inner.content)
    expect(readContents(openWithSecret(chestItemOf(now.inner)!, lock.secretHex), me())).toHaveLength(2)
  })

  it('MOVE of a LIVE one: the bag that goes out carries it so', async () => {
    const d = await newer(await seal('Chest', false))
    useCyberspace.setState({ live: true })
    vi.mocked(publishMany).mockClear()
    await move(d, near)
    expect(S().deployError).toBeNull()
    const bag = vi.mocked(publishMany).mock.calls.map((c) => c[1] as unknown as NostrEvent).filter((e) => e.tags.some((t) => t[0] === 'd' && t[1] === d.lookupId)).at(-1)!
    const out = (await bagEntries(bag, hexToBytes(d.keyHex))).find((e) => !Array.isArray(e) && e.kind === CHEST_KIND) as NostrEvent
    expect(rest(out.tags)).toEqual(rest(d.inner.tags))
    expect(out.content).toBe(d.inner.content)
  })

  it('MOVE to another region keeps all but what only works in the old one', async () => {
    const made = await newer(await seal('Chest', false))
    const inner = await C().signEvent({ kind: CHEST_KIND, created_at: made.inner.created_at, content: made.inner.content, tags: made.inner.tags.filter((t) => t[0] !== 'melody') })
    const d: MyDeployment = { ...made, eventId: inner.id, inner, chest: chestItemOf(inner)! }
    useShards.setState({ mine: [d] })
    await move(d, { ...CURSOR, x: CURSOR.x + (1n << 30n) })
    expect(S().deployError).toBeNull()
    expect(rest(named('Chest').inner.tags)).toEqual(rest(d.inner.tags))
  })

  it('MOVE of a door keeps its values too, and its room opens', async () => {
    const d = await newer(await seal('North', true))
    await move(d, near)
    expect(S().deployError).toBeNull()
    const now = named('North')
    expect(rest(now.inner.tags)).toEqual(rest(d.inner.tags))
    expect(doorSecretWithKey(chestItemOf(now.inner)!, lock.secretHex)).toBe(doorSecret(me(), now.eventId))
  })

  it('MOVE with a TURN turns what is read here, and passes on the looks that are not', async () => {
    const d = await newer(await seal('Chest', false))
    goTo(near)
    S().startMoveChest(d.eventId)
    S().turnDeploy(1)
    await S().deploy()
    expect(S().deployError).toBeNull()
    const looks = (x: MyDeployment) => x.inner.tags.filter((t) => t[0] === 'look')
    const now = named('Chest')
    expect(looks(now)).toHaveLength(looks(d).length)
    expect(looks(now).filter(isUnreadLook)).toEqual(looks(d).filter(isUnreadLook))
    expect(looks(now).find((t) => t.length === 2)).not.toEqual(looks(d).find((t) => t.length === 2))
  })

  it('EDIT keeps a lock’s own values under the same lock, and lets them go with it', async () => {
    const d = await newer(await seal('Chest', false))
    const tag = (x: MyDeployment, name: string) => x.inner.tags.find((t) => t[0] === name)!
    expect(await S().resealChest(d.eventId, { name: 'After', requires: d.chest!.requires, lock: lockTo(lock), contents: await sealedContents(d.eventId) })).toBeNull()
    const same = named('After')
    expect(tag(same, 'title')).toEqual(['title', 'After'])
    expect(tag(same, 'lock').slice(3)).toEqual(['salt', 'ff'.repeat(16)])
    expect(tag(same, 'requires')).toEqual(['requires', LONG, 'en'])
    const other = forgeKey('Gold Key')
    expect(await S().resealChest(same.eventId, { name: 'After', requires: 'gold', lock: lockTo(other), contents: await sealedContents(same.eventId) })).toBeNull()
    const now = named('After')
    expect(tag(now, 'lock')).toHaveLength(3)
    expect(tag(now, 'lock')[1]).toBe(other.itemPubkey)
    expect(tag(now, 'requires')).toEqual(['requires', 'gold'])
  })

  it('another lock under the same label puts out only the label that was read', async () => {
    const d = await newer(await seal('Chest', false))
    const other = forgeKey('Gold Key')
    expect(await S().resealChest(d.eventId, { name: d.chest!.name, requires: d.chest!.requires, lock: lockTo(other), contents: await sealedContents(d.eventId) })).toBeNull()
    const now = named('Chest')
    expect(now.chest!.lockPubkey).toBe(other.itemPubkey)
    expect(now.inner.tags.filter((t) => t[0] === 'requires')).toEqual([['requires', d.chest!.requires.trim()]])
    // The title was not touched, so what is said beside it stays.
    expect(now.inner.tags.find((t) => t[0] === 'title')).toEqual(['title', 'Chest', 'title later'])
  })

  it('MOVE of one with two locks keeps both, and every other second tag, where they stood', async () => {
    const d = await newer(await seal('Chest', false), 2)
    expect(d.inner.tags.filter((t) => t[0] === 'lock')).toHaveLength(2)
    await move(d, near)
    expect(S().deployError).toBeNull()
    const now = named('Chest')
    expect(now.eventId).not.toBe(d.eventId)
    expect(rest(now.inner.tags)).toEqual(rest(d.inner.tags))
    expect(now.inner.tags.map((t) => t[0])).toEqual(d.inner.tags.map((t) => t[0]))
    expect(now.inner.content).toBe(d.inner.content)
  })

  it('SEAL into a room keeps both locks too, its model sealed again for the room', async () => {
    const vertices = Array.from({ length: 1400 }, (_, i) => ({ p: [i % 8, (i >> 3) % 8, (i >> 6) % 8] as [number, number, number], c: [1, 0.5, 0] as [number, number, number] }))
    const big: ShardModel = { ...newShard('Monument'), unit: 4, vertices, faces: [[0, 1, 2]] }
    useWorkshop.setState({ shards: [big] })
    const made = await seal('Chest', false, lock, HEIGHT, { from: 'mine', shardId: big.id })
    const d = await withTags(made, [LATER, ['lock', '1'.repeat(64), '2'.repeat(64)], ['requires', 'or a gold key']])
    const door = await seal('Door', true, forgeKey('Gold Key'))
    expect(await S().sealIntoRoom(door.eventId, [d.eventId])).toBeNull()
    const now = named('Chest')
    expect(now.room).toEqual({ doorId: door.eventId })
    expect(now.eventId).not.toBe(d.eventId)
    const but = (tags: string[][]) => tags.filter((t) => t[0] !== 'look')
    expect(but(now.inner.tags)).toEqual(but(d.inner.tags))
    expect(now.inner.tags.map((t) => t[0])).toEqual(d.inner.tags.map((t) => t[0]))
  })

  it('a new lock on one door is refused while another door of the room has two', async () => {
    const north = await seal('North', true)
    goTo(near)
    const east = await withTags(await seal('East', true), [['lock', '1'.repeat(64), '2'.repeat(64)]])
    const ids = S().mine.map((m) => m.eventId)
    expect(await S().resealDoor(north.eventId, { name: 'North', requires: '', lock: lockTo(forgeKey('New Key')) })).toBe('A door of this room has more than one lock, and this app can only seal it to one. Nothing was changed.')
    expect(S().mine.map((m) => m.eventId)).toEqual(ids)
    expect(row(east.eventId).inner).toEqual(east.inner)
  })

  it('EDIT, a new name, REMOVE and CONVERT refuse one with two locks in words, and change nothing', async () => {
    const d = await newer(await seal('Chest', false), 2)
    const door = await newer(await seal('North', true), 2)
    const before = JSON.stringify(S().mine.map((m) => [m.eventId, m.bagId, m.inner]))
    const signed = vi.spyOn(C(), 'signEvent')
    vi.mocked(publishMany).mockClear()
    const contents = await sealedContents(d.eventId)
    expect(await S().resealChest(d.eventId, { name: 'After', requires: 'x', lock: lockTo(lock), contents })).toBe(TWO_LOCKS)
    expect(await S().convertToDoor(d.eventId)).toBe(TWO_LOCKS)
    expect(await S().resealDoor(door.eventId, { name: 'After', requires: 'x', lock: lockTo(lock) })).toBe(TWO_LOCKS)
    expect(await S().resealDoor(door.eventId, { name: 'North', requires: 'x', lock: lockTo(forgeKey('Gold Key')) })).toBe(TWO_LOCKS)
    const [inside] = readContents(openWithSecret(d.chest!, lock.secretHex), me())
    useShards.setState({ discovered: { [inside.event.id]: { eventId: inside.event.id, chestId: d.eventId } as never } })
    expect(await S().removeFromChest(inside.event.id)).toBe(TWO_LOCKS)
    expect(signed).not.toHaveBeenCalled()
    expect(vi.mocked(publishMany)).not.toHaveBeenCalled()
    expect(JSON.stringify(S().mine.map((m) => [m.eventId, m.bagId, m.inner]))).toBe(before)
    // The words are the last guard too: nothing that would seal it again can be made.
    expect(() => chestInnerTemplate({ ...d.chest!, senderPubkey: '3'.repeat(64) }, near, 0, 1, d.inner)).toThrow(TWO_LOCKS)
  })
})
