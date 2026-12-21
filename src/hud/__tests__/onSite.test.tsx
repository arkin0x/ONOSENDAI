/**
 * onSite.test.tsx: TAKE, and OPEN on a chest or a door, answer only in the h12 you stand in (owner, 2026-12-21: "To
 * take or open a chest or door you must be inside the same h12"; store/onSite.ts).
 *
 * What would fail silently without these: a chest opened from VIEW; a door's secret kept from afar; a key taken off a
 * list; the camera, a WALK's cursor or a spectated avatar standing in for you; the other plane counting; everything
 * answering while the chain loads; and, the other way, a chest you opened or carry shutting, or your own work asking
 * for a trip. Each way is driven through the store call it ends in, then through the buttons. No network.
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
;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }

const relay = vi.hoisted(() => ({ events: [] as Array<{ pubkey: string; tags: string[][] }> }))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../blueprint/BlueprintModel', () => ({ BlueprintModel: () => null }))
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publish: vi.fn(async () => ({ ok: true })),
  publishMany: vi.fn(async () => ({ ok: true })),
  publishLight: vi.fn(async () => true),
  query: vi.fn(async (f: { authors?: string[]; '#d'?: string[] }) => relay.events.filter((e) => (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))),
  queryAny: vi.fn(async () => []),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import type { Plane } from 'cyberspace-core'
import { bytesToHex, hexToBytes, type NostrEvent } from '../../lib/events'
import { forgeKey, sealEntries, type ChestEntry } from '../../lib/chests'
import { HIDDEN_KIND, bagTemplate, chestInnerTemplate, chestItemOf, keyInnerTemplate, messageInnerTemplate, rumorOf, type BagEntry, type Hidden, type KeyItem } from '../../lib/hidden'
import { heldFromEntry, placeOf } from '../../lib/inventory'
import { ROOM_BAG_SETTINGS, newDoorSecret, roomEntries, roomKey, roomLookupId } from '../../lib/doors'
import { recordTemplate, sheetShape } from '../../lib/blueprint/format'
import { regionKeyOffThread } from '../../lib/regionKeyOffThread'
import type { Position } from '../../lib/space'
import { mount, settled, textOf } from '../../test/elementRoot'
import { closeDoor, doorSecret, fillRoom, openDoorNow, reopenClosedDoor, resetDoorSecrets, resetReopens } from '../../store/rooms'
import { useCyberspace } from '../../store/useCyberspace'
import { useBlueprints } from '../../store/useBlueprints'
import { useInventory } from '../../store/useInventory'
import { useLootView } from '../../store/useLootView'
import { onSite, reach, sameH12 } from '../../store/onSite'
import { takeAndVanish } from '../../store/useOpenCeremony'
import { openedByHand, resetOpenedChests } from '../../store/useOpenedChests'
import { closedByMe, resetClosedDoors } from '../../store/closedDoors'
import { useShards, type MyDeployment } from '../../store/useShards'
import { BlueprintLine, ChestBlock, ChestContents, KeyLine, TakeCopy, openChestHere, takeContents } from '../ItemRows'
import { EventData } from '../EventData'
import { LootDetail } from '../LootDetail'
import { SecretModal } from '../SecretModal'
import { FINDING_YOU, TOO_FAR } from '../ui/TooFar'

const hider = generateSecretKey()
const T = 1_800_000_000
const SIDE = 1n << 12n
/** An h12's corner, and a thing a little way inside it. */
const BOX: Position = { x: 5n << 40n, y: 3n << 39n, z: 7n << 38n }
const AT: Position = { x: BOX.x + 0x35n, y: BOX.y + 0x12n, z: BOX.z + 0x2an }
const HERE: Position = { x: BOX.x + 4000n, y: BOX.y + 4000n, z: BOX.z + 4000n }
const NEXT: Position = { ...AT, x: BOX.x - 1n }
const PLANE = 1 as const

const S = () => useShards.getState()
const I = () => useInventory.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey

/** Your chain's head stands here. */
function stand(at: Position, plane: Plane = PLANE): void {
  useCyberspace.setState({ position: at, headPlane: plane, plane })
}

/** A device that keeps a chain, not read yet: an IndexedDB that has not answered (chainRowsStore.test.ts has the read, landed and failed). */
function reading(on: boolean): void {
  if (on) (globalThis as { indexedDB?: unknown }).indexedDB = {}
  else delete (globalThis as { indexedDB?: unknown }).indexedDB
}

/** Two places that are not where the thing is, each a gibson or a plane away from counting. */
const AWAY: Array<[string, () => void]> = [
  ['in the next h12', () => stand(NEXT)],
  ['in the other plane', () => stand(AT, 0)],
]

const find = (event: NostrEvent, body: Partial<Hidden>, at = AT): Hidden => ({ eventId: event.id, inner: event, keyHex: 'aa'.repeat(32), bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: event.pubkey, at, plane: PLANE, height: 3, createdAt: T, ...body } as Hidden)
const keyEvent = (key: KeyItem, at = AT): NostrEvent => finalizeEvent(keyInnerTemplate(key, at, PLANE, T), hider) as NostrEvent
const note = (text: string): NostrEvent => finalizeEvent(messageInnerTemplate(text, AT, PLANE, T), hider) as NostrEvent

function chestOf(lock: KeyItem, inside: BagEntry[], at = AT): Hidden {
  const sealed = sealEntries(inside, lock.itemPubkey)
  const event = finalizeEvent(chestInnerTemplate({ name: 'Strongbox', lockPubkey: lock.itemPubkey, senderPubkey: sealed.senderPubkey, requires: '', payload: sealed.payload }, at, PLANE, T), hider) as NostrEvent
  return find(event, { type: 'chest', chest: chestItemOf(event)! }, at)
}

/** A door of height 3 whose room holds a note; its bag is on the relay. */
async function doorOf(lock: KeyItem): Promise<{ door: Hidden; secret: string }> {
  const secret = newDoorSecret()
  const sealed = sealEntries(roomEntries(secret) as BagEntry[], lock.itemPubkey)
  const t = chestInnerTemplate({ name: 'Door', lockPubkey: lock.itemPubkey, senderPubkey: sealed.senderPubkey, requires: '', payload: sealed.payload }, AT, PLANE, T)
  t.tags.splice(t.tags.length - 1, 0, ['door', '3'])
  const event = finalizeEvent(t, hider) as NostrEvent
  const bagKey = (await regionKeyOffThread(AT, 3, 20)).key
  const key = roomKey(bagKey, hexToBytes(secret))
  relay.events = [finalizeEvent(await bagTemplate([rumorOf(messageInnerTemplate('behind it', AT, PLANE, T), event.pubkey)], key, roomLookupId(key), 3, T, HIDDEN_KIND, ROOM_BAG_SETTINGS), hider) as NostrEvent]
  return { door: find(event, { type: 'chest', chest: chestItemOf(event)!, keyHex: bytesToHex(bagKey) }), secret }
}

const byKey = (key: KeyItem) => ({ by: 'key' as const, key: { id: 'k', itemPubkey: key.itemPubkey, secretHex: key.secretHex } })
const open = (h: Hidden, key: KeyItem): Promise<ChestEntry[] | null> => openChestHere({ id: h.eventId, chest: h.chest!, author: h.author, place: placeOf(h), sealer: h.author }, byKey(key))
const hold = (key: KeyItem): void => { I().holdForged(keyEvent(key), key, { lookupId: 'l', bagId: 'b', at: { x: '0', y: '0', z: '0' }, plane: PLANE, height: 3 }) }
const isOpen = (h: Hidden): boolean => openedByHand(me(), h.eventId, h.chest!.lockPubkey)
const roomTexts = (): Array<string | undefined> => Object.values(S().discovered).filter((h) => h.room).map((h) => h.text)

function hat(): NostrEvent {
  const shape = sheetShape({ size: [3, 1, 3], cells: Uint16Array.from([0, 1, 0, 1, 40, 1, 0, 1, 0]) }, (i) => i !== 4)
  return finalizeEvent(recordTemplate({ lookup: 'ab'.repeat(32), sheet: { ...shape, lock: 'standard', prize: { reveal: 'description', text: 'A hat.' } }, sealed: 'A'.repeat(40), title: 'Hat', createdAt: T }), hider) as unknown as NostrEvent
}

const start = useCyberspace.getState()
beforeEach(() => {
  relay.events = []
  reading(false)
  for (const k of ['onosendai:door-secrets', 'onosendai:door-secrets-only-said', 'onosendai:chests-opened', 'onosendai:doors-closed']) localStorage.removeItem(k)
  resetDoorSecrets()
  resetOpenedChests()
  resetClosedDoors()
  resetReopens()
  useCyberspace.setState({ ...start })
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useBlueprints.setState({ owner: me(), cards: [] })
  useShards.setState({ mine: [], discovered: {}, deleted: {}, selectedSecret: null, curated: null })
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  stand(HERE)
})

describe('the same h12', () => {
  const you = (at: Position, plane: Plane = PLANE) => ({ at, plane })
  it('is the aligned box, to its last gibson on every axis, and not one past it', () => {
    const thing = { at: BOX, plane: PLANE }
    for (const k of ['x', 'y', 'z'] as const) {
      expect(sameH12(you({ ...BOX, [k]: BOX[k] + SIDE - 1n }), thing)).toBe(true)
      expect(sameH12(you({ ...BOX, [k]: BOX[k] + SIDE }), thing)).toBe(false)
      expect(sameH12(you({ ...BOX, [k]: BOX[k] - 1n }), thing)).toBe(false)
    }
    expect(sameH12(you(BOX), { at: { x: BOX.x.toString(), y: BOX.y.toString(), z: BOX.z.toString() }, plane: PLANE })).toBe(true)
  })
  it('is never the other plane', () => { expect(sameH12(you(BOX, 0), { at: BOX, plane: 1 })).toBe(false) })
})

describe('you are where your chain stands', () => {
  it('not where VIEW, WALK\'s cursor, history or someone you spectate is', () => {
    stand(NEXT)
    useCyberspace.setState({ cursor: AT, anchor: AT, anchorPlane: PLANE, placeAim: AT, walking: true, exploreIndex: 0, focus: { position: AT, plane: PLANE, label: 'VIEW', drive: true, view: true }, spectate: { pubkey: 'ab'.repeat(32), npub: '', events: [], actions: [], lastActive: null, status: 'live', returnView: C().view, known: { position: AT, plane: PLANE, lastActive: null } } })
    expect(onSite('x', { at: AT, plane: PLANE })).toBe(false)
    stand(HERE)
    useCyberspace.setState({ cursor: NEXT, anchor: NEXT, placeAim: NEXT })
    expect(onSite('x', { at: AT, plane: PLANE })).toBe(true)
  })

  it('LOCAL is no different', () => {
    useCyberspace.setState({ live: false })
    expect(onSite('x', { at: AT, plane: PLANE })).toBe(true)
    stand(NEXT)
    expect(onSite('x', { at: AT, plane: PLANE })).toBe(false)
  })

  it('a recheck of the relays changes nothing (lib/selfSync.ts), with no chain too', () => {
    for (const status of ['checking', 'found', 'none'] as const) {
      useCyberspace.setState({ events: [], selfCheck: { pubkey: me(), status } })
      stand(NEXT)
      expect(reach('x', { at: AT, plane: PLANE })).toBe('away')
      stand(HERE)
      expect(reach('x', { at: AT, plane: PLANE })).toBe('here')
    }
  })

  it('while the saved chain is read nothing of anyone else\'s answers, standing beside it or not', async () => {
    const lock = forgeKey('Key')
    const c = chestOf(lock, [note('in')])
    S().addDiscovered([c])
    stand(NEXT)
    reading(true)
    expect(reach(c.eventId, null)).toBe('reading')
    expect(await open(c, lock)).toBeNull()
    stand(HERE)
    expect(await open(c, lock)).toBeNull()
    reading(false)
    expect(await open(c, lock)).toHaveLength(1)
  })
})

describe('a key, in the world or on any list', () => {
  const key = forgeKey('Wind Key')
  it('is taken here', () => {
    const e = keyEvent(key)
    S().addDiscovered([find(e, { type: 'key', key })])
    takeAndVanish(e.id, true)
    expect(I().has(e.id)).toBe(true)
  })
  it.each(AWAY)('is not taken %s', (_, go) => {
    const e = keyEvent(key)
    S().addDiscovered([find(e, { type: 'key', key })])
    go()
    takeAndVanish(e.id, true)
    expect(S().takeFound([e.id])).toEqual([])
    expect(I().items).toEqual({})
    expect(S().discovered[e.id]).toBeDefined()
  })
  it('loose beside you is taken, though a chest opened far away holds the same one; and out of that chest, only there', async () => {
    const e = keyEvent(key)
    const lock = forgeKey('Far Lock')
    const far = { ...chestOf(lock, [e], NEXT), lookupId: 'd'.repeat(64) }
    S().addDiscovered([find(e, { type: 'key', key }), far])
    stand(NEXT)
    const inside = (await open(far, lock))!
    expect(S().discovered[e.id].chestId).toBeUndefined()
    stand(HERE)
    takeContents(inside, { chestId: far.eventId, chestName: '' }, placeOf(far))
    expect(I().items).toEqual({})
    expect(S().takeFound([e.id])).toHaveLength(1)
  })
})

describe('a chest', () => {
  const lock = forgeKey('Boss Key')
  const prize = forgeKey('Prize')

  it.each(AWAY)('does not open %s, and opens here', async (_, go) => {
    const c = chestOf(lock, [note('in')])
    S().addDiscovered([c])
    go()
    expect(await open(c, lock)).toBeNull()
    expect(isOpen(c)).toBe(false)
    expect(Object.keys(S().discovered)).toEqual([c.eventId])
    stand(HERE)
    expect(await open(c, lock)).toHaveLength(1)
    expect(isOpen(c)).toBe(true)
  })

  it('sealed to you does not ask your signer from afar', async () => {
    const c = chestOf(lock, [note('in')])
    const decryptSealed = vi.fn(async () => '[]')
    useCyberspace.setState({ decryptSealed })
    stand(NEXT)
    expect(await openChestHere({ id: c.eventId, chest: c.chest!, author: c.author, place: placeOf(c), sealer: c.author }, { by: 'self' })).toBeNull()
    expect(decryptSealed).not.toHaveBeenCalled()
  })

  it('opened here stays open and readable from afar, after a reload too, and gives nothing up until you are back', async () => {
    const k = keyEvent(prize)
    const c = chestOf(lock, [k, note('in')])
    S().addDiscovered([c])
    const inside = (await open(c, lock))!
    stand(NEXT)
    resetOpenedChests()
    useShards.setState({ discovered: {} })
    S().addDiscovered([c])
    expect(isOpen(c)).toBe(true)
    expect(await open(c, lock)).toHaveLength(2)
    // TAKE on a row, TAKE ALL, and the key's own row on another list.
    takeContents([inside[0]], { chestId: c.eventId, chestName: '' }, placeOf(c))
    takeContents(inside, { chestId: c.eventId, chestName: '' }, placeOf(c))
    S().takeFound([k.id])
    expect(I().items).toEqual({})
    stand(HERE)
    takeContents(inside, { chestId: c.eventId, chestName: '' }, placeOf(c))
    expect(Object.keys(I().items)).toHaveLength(2)
  })

  it('holds what is inside where it stands, whatever place that names', async () => {
    const k = keyEvent(prize, NEXT)
    const c = { ...chestOf(lock, [k]), height: 45 }
    S().addDiscovered([c])
    await open(c, lock)
    expect(S().discovered[k.id].at).toEqual(NEXT)
    stand(NEXT)
    expect(S().takeFound([k.id])).toEqual([])
    stand(HERE)
    expect(S().takeFound([k.id])).toHaveLength(1)
  })

  it('in your ITEMS is with you: it opens and gives up what it holds anywhere, a chest inside it too', async () => {
    const deep = chestOf(lock, [note('deep')])
    const middle = chestOf(lock, [deep.inner as BagEntry])
    for (const place of [placeOf(middle), null]) {
      resetOpenedChests()
      useShards.setState({ discovered: {} })
      const row = heldFromEntry(me(), { id: middle.eventId, event: middle.inner as NostrEvent, verified: true, body: { type: 'chest', chest: middle.chest } }, { chestId: 'a'.repeat(64), chestName: '' }, place, 1)
      useInventory.setState({ items: { [row.id]: row } })
      stand(NEXT)
      expect(await openChestHere({ id: middle.eventId, chest: middle.chest!, author: middle.author, place, sealer: middle.author }, byKey(lock))).toHaveLength(1)
      expect(onSite(deep.eventId, place)).toBe(true)
      const inside = (await openChestHere({ id: deep.eventId, chest: deep.chest!, author: deep.author, place, sealer: deep.author }, byKey(lock)))!
      takeContents(inside, { chestId: deep.eventId, chestName: '' }, place)
      expect(I().has(inside[0].id)).toBe(true)
      // Cleared off TAKEN, it is no longer with you.
      useInventory.setState({ items: { [row.id]: { ...row, cleared: 2 } } })
      expect(onSite(middle.eventId, place)).toBe(false)
    }
  })
})

describe('a door', () => {
  const lock = forgeKey('Silver Key')

  it.each(AWAY)('does not open %s: no secret kept, no room; here it opens', async (_, go) => {
    const { door, secret } = await doorOf(lock)
    useShards.setState({ discovered: { [door.eventId]: door } })
    go()
    expect(openDoorNow(door, secret)).toBe(false)
    expect(isOpen(door)).toBe(false)
    expect(doorSecret(me(), door.eventId)).toBeFalsy()
    stand(HERE)
    expect(openDoorNow(door, secret)).toBe(true)
    await fillRoom(door, secret)
    expect(roomTexts()).toEqual(['behind it'])
  })

  it('open stays open from afar; closed with CLOSE, it opens again only here', async () => {
    const { door, secret } = await doorOf(lock)
    useShards.setState({ discovered: { [door.eventId]: door } })
    openDoorNow(door, secret)
    await fillRoom(door, secret)
    stand(NEXT)
    expect(isOpen(door)).toBe(true)
    expect(openDoorNow(door, secret)).toBe(true)
    await closeDoor(door)
    expect(reopenClosedDoor(door)).toBeNull()
    expect(closedByMe(me(), door.eventId, door.chest!.lockPubkey)).toBe(true)
    stand(HERE)
    expect(reopenClosedDoor(door)).toBe(secret)
    expect(isOpen(door)).toBe(true)
  })
})

describe('a blueprint card', () => {
  it.each(AWAY)('is not copied %s, by its own button or with a list, and is here', (_, go) => {
    const record = hat()
    const card = find(note('card'), { type: 'blueprint', blueprint: { record, title: 'Hat' } })
    S().addDiscovered([card])
    go()
    S().takeFound([card.eventId])
    expect(useBlueprints.getState().addFound(record, undefined, { id: card.eventId, place: card })).toBeNull()
    expect(useBlueprints.getState().cards).toEqual([])
    stand(HERE)
    expect(useBlueprints.getState().addFound(record, undefined, { id: card.eventId, place: card })).not.toBeNull()
  })
})

describe('the buttons', () => {
  const lock = forgeKey('Brass Key')
  /** Each button's words with whether it answers, drawn once; `cross` moves you while it is on screen. */
  async function drawn(el: JSX.Element, words: RegExp, cross?: () => void): Promise<Array<{ off: boolean; title: unknown }>> {
    const m = await mount(el)
    if (cross) { cross(); await settled() }
    const out = m.buttons(words).map((b) => ({ off: !!b.props.disabled, title: b.props.title }))
    await m.unmount()
    return out
  }

  it('stay where they are and stop answering as you leave the h12: TAKE, OPEN, TAKE ALL, TAKE A COPY', async () => {
    hold(lock)
    const k = forgeKey('Wind Key')
    const e = keyEvent(k)
    const c = chestOf(lock, [note('in')])
    const shut = chestOf(lock, [note('other')])
    S().addDiscovered([find(e, { type: 'key', key: k }), c, shut])
    const inside = (await open(c, lock))!
    const record = hat()
    const rows: Array<[JSX.Element, RegExp, number]> = [
      [<KeyLine id={e.id} name="Wind Key" author={e.pubkey} />, /^TAKE$/, 1],
      [<ChestBlock id={shut.eventId} chest={shut.chest!} author={shut.author} verified place={placeOf(shut)} />, /^OPEN$/, 1],
      [<ChestContents entries={inside} from={{ chestId: c.eventId, chestName: '' }} place={placeOf(c)} />, /^TAKE( ALL)?$/, 2],
      [<TakeCopy record={record} from={{ id: 'x', place: { at: AT, plane: PLANE } }} />, /^TAKE A COPY$/, 1],
    ]
    for (const [el, words, n] of rows) {
      stand(HERE)
      const here = await drawn(el, words)
      expect(here.map((b) => b.off)).toEqual(Array(n).fill(false))
      const away = await drawn(el, words, () => stand(NEXT))
      expect(away).toEqual(Array(n).fill({ off: true, title: TOO_FAR }))
      const back = await drawn(el, words, () => stand(HERE))
      expect(back).toEqual(here)
    }
  })

  it('on a door\'s card: OPEN off from afar, CLOSE never', async () => {
    hold(lock)
    const { door } = await doorOf(lock)
    useShards.setState({ discovered: { [door.eventId]: door }, selectedSecret: door.eventId })
    stand(NEXT)
    expect(await drawn(<SecretModal />, /^OPEN$/)).toEqual([{ off: true, title: TOO_FAR }])
    stand(HERE)
    const card = await mount(<SecretModal />)
    await card.press(/^OPEN$/)
    await settled()
    await card.unmount()
    await vi.waitFor(() => expect(roomTexts()).toEqual(['behind it']))
    useShards.setState({ selectedSecret: door.eventId })
    stand(NEXT)
    expect((await drawn(<SecretModal />, /^CLOSE$/)).map((b) => b.off)).toEqual([false])
  })
})

describe('your own work answers from anywhere, before your chain is read too', () => {
  const lock = forgeKey('Mine')
  /** The same thing, signed by you, in a bag of yours. */
  const yours = (h: Hidden): Hidden => ({ ...h, author: me(), inner: { ...h.inner!, pubkey: me() } })
  const row = (h: Hidden): MyDeployment => ({ ...h, at: { x: `${h.at.x}`, y: `${h.at.y}`, z: `${h.at.z}` }, relays: [], published: true } as never)

  it.each([['this device placed', true], ['this device only found, as another device of yours placed it', false]])('a chest, a door and a key %s', async (_, placed) => {
    const c = yours(chestOf(lock, [note('in')]))
    const { door: d, secret } = await doorOf(lock)
    const door = yours(d)
    const k = forgeKey('Loose')
    const e = keyEvent(k)
    const key = yours(find(e, { type: 'key', key: k }))
    if (placed) useShards.setState({ mine: [c, door, key].map(row) })
    else useShards.setState({ discovered: { [c.eventId]: c, [door.eventId]: door, [e.id]: key } })
    stand(NEXT)
    reading(true)
    const inside = (await open(c, lock))!
    expect(inside).toHaveLength(1)
    takeContents(inside, { chestId: c.eventId, chestName: '' }, placeOf(c))
    expect(I().has(inside[0].id)).toBe(true)
    expect(S().takeFound([e.id])).toHaveLength(1)
    expect(openDoorNow(door, secret)).toBe(true)
    await closeDoor(door)
    expect(reopenClosedDoor(door)).toBe(secret)
  })

  it('a chest by its row alone, under the new id an edit gave it', () => {
    stand(NEXT)
    expect(onSite('0'.repeat(64), { at: AT, plane: PLANE, author: me() })).toBe(true)
    expect(onSite('0'.repeat(64), { at: AT, plane: PLANE, author: 'ab'.repeat(32) })).toBe(false)
  })

  it('but not what is in someone else\'s chest, a thing you signed among it, nor an unsigned claim to be yours', async () => {
    const e = keyEvent(forgeKey('Lent'))
    const c = chestOf(lock, [e])
    S().addDiscovered([c])
    await open(c, lock)
    const { discovered } = S()
    useShards.setState({ discovered: { ...discovered, [e.id]: { ...discovered[e.id], inner: { ...e, pubkey: me() } } } })
    stand(NEXT)
    expect(onSite(e.id, null)).toBe(false)
    const posing = { ...chestOf(lock, []), chestId: c.eventId, claim: true as const }
    useShards.setState({ discovered: { ...discovered, [posing.eventId]: { ...posing, inner: { ...posing.inner!, pubkey: me() } } } })
    expect(onSite(posing.eventId, null)).toBe(false)
  })
})

describe('the line of a chest you could open', () => {
  const lock = forgeKey('Brass Key')
  /** The words shown on the row's line, and all it lays out. */
  async function line(c: Hidden): Promise<{ shown: string; laid: string[] }> {
    const m = await mount(<ChestBlock id={c.eventId} chest={c.chest!} author={c.author} verified place={placeOf(c)} />)
    const parts = m.all().filter((h) => h.type === 'span' && 'data-off' in h.props)
    const whole = m.all().find((h) => h.type === 'span' && h.props.className === 'item__meta')!
    await m.unmount()
    return { shown: textOf(parts.find((h) => !h.props['data-off']) ?? whole), laid: parts.map(textOf) }
  }

  it('says it is too far instead of what it requires, all laid out so nothing moves; only when the key is held; and that it is finding you while your chain is read', async () => {
    const c = chestOf(lock, [note('in')])
    S().addDiscovered([c])
    stand(NEXT)
    // Not held: what it requires is what is in the way.
    expect((await line(c)).shown).toMatch(/^REQUIRES/)
    hold(lock)
    const away = await line(c)
    expect(away.shown).toMatch(/^Too far away · hidden by /)
    stand(HERE)
    const here = await line(c)
    expect(here.shown).toMatch(/^REQUIRES/)
    expect(here.laid).toEqual(away.laid)
    stand(NEXT)
    reading(true)
    const wait = await line(c)
    expect(wait.shown).toMatch(/^Finding you · hidden by /)
    expect(wait.laid).toEqual(away.laid)
  })
})

describe('the reason a TAKE does not answer, where a phone can read it', () => {
  const lock = forgeKey('Brass Key')
  /** What the row's line shows, in each state: here, away, and while your chain is read. */
  async function says(el: JSX.Element): Promise<string[]> {
    const out: string[] = []
    let laid: string[] | null = null
    for (const go of [() => stand(HERE), () => stand(NEXT), () => reading(true)]) {
      go()
      const m = await mount(el)
      const parts = m.all().filter((h) => h.type === 'span' && 'data-off' in h.props)
      out.push(...parts.filter((h) => !h.props['data-off']).map(textOf))
      laid ??= parts.map(textOf)
      expect(parts.map(textOf)).toEqual(laid)
      await m.unmount()
      reading(false)
    }
    return out
  }

  it('a key: in place of who forged it, and only while it is there to take', async () => {
    const k = forgeKey('Wind Key')
    const e = keyEvent(k)
    S().addDiscovered([find(e, { type: 'key', key: k })])
    const row = <KeyLine id={e.id} name="Wind Key" author={e.pubkey} />
    expect(await says(row)).toEqual([expect.stringMatching(/^forged by /), TOO_FAR, FINDING_YOU])
    stand(HERE)
    S().takeFound([e.id])
    expect(await says(row)).toEqual([])
  })

  it('a blueprint card: in place of who made it, until it is held', async () => {
    const record = hat()
    const from = { id: 'x', place: { at: AT, plane: PLANE }, record: record.id }
    const row = <BlueprintLine title="Hat" maker={record.pubkey} from={from} />
    expect(await says(row)).toEqual([expect.stringMatching(/^BLUEPRINT · by /), `BLUEPRINT · ${TOO_FAR}`, `BLUEPRINT · ${FINDING_YOU}`])
    stand(HERE)
    useBlueprints.getState().addFound(record, undefined, from)
    expect(await says(row)).toEqual([])
  })

  it('what is in an open chest: once, in the chest\'s line above the list, until nothing is left to take', async () => {
    const c = chestOf(lock, [note('one'), note('two')])
    S().addDiscovered([c])
    const inside = (await open(c, lock))!
    const row = <ChestBlock id={c.eventId} chest={c.chest!} author={c.author} verified place={placeOf(c)} />
    expect(await says(row)).toEqual([expect.stringMatching(/^OPEN · hidden by /), expect.stringMatching(/^Too far away · hidden by /), expect.stringMatching(/^Finding you · hidden by /)])
    stand(HERE)
    takeContents(inside, { chestId: c.eventId, chestName: '' }, placeOf(c))
    expect(await says(row)).toEqual([])
  })
})

describe('a device with no saved chain, its chain coming from the relays', () => {
  const at = { at: AT, plane: PLANE }
  it('is finding you through the first look and a long catch-up, not standing you at your spawn; then you are known, through every recheck', () => {
    stand(NEXT)
    const pubkey = me()
    const catching = { pubkey, got: 200, total: 9000, stuck: false, headId: null }
    useCyberspace.setState({ events: [], chainSync: { pubkey, status: 'checking' } })
    expect(reach('x', at)).toBe('reading')
    // The first look ran out of time; its pages go on coming.
    useCyberspace.setState({ chainSync: { pubkey, status: 'unreachable' }, chainCatchUp: catching })
    expect(reach('x', at)).toBe('reading')
    // Retries bring nothing: there is no telling, and nothing is refused.
    useCyberspace.setState({ chainCatchUp: { ...catching, stuck: true } })
    expect(reach('x', at)).toBe('here')
    // No chain on the relays either: your spawn, and a recheck (selfCheck alone) changes nothing.
    useCyberspace.setState({ chainCatchUp: null, chainSync: { pubkey, status: 'done' } })
    for (const status of ['none', 'checking'] as const) {
      useCyberspace.setState({ selfCheck: { pubkey, status } })
      expect(reach('x', at)).toBe('away')
    }
  })

  it('another identity\'s look says nothing of yours', () => {
    stand(NEXT)
    useCyberspace.setState({ events: [], chainSync: { pubkey: 'ab'.repeat(32), status: 'checking' } })
    expect(reach('x', at)).toBe('away')
  })
})

describe('a Cashu token in a loose letter (owner, 2026-12-21)', () => {
  const TOKEN = 'cashuA' + btoa(JSON.stringify({ token: [{ mint: 'https://mint.example', proofs: [{ id: '00ad', amount: 21, secret: 'a', C: '02aa' }] }], unit: 'sat' })).replace(/=+$/, '')
  const BODY = TOKEN.slice(6, 40)
  const copied: string[] = []
  beforeEach(() => {
    copied.length = 0
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => { copied.push(t) } } })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    return () => { vi.unstubAllGlobals(); useLootView.setState({ selected: null }) }
  })
  const letter = (yours = false): Hidden => {
    const text = `for the drinks cashu:${TOKEN}`
    const e = note(text)
    const h = find(e, { type: 'message', text })
    return yours ? { ...h, author: me(), inner: { ...e, pubkey: me() } } : h
  }
  /** Everything on the letter's card, METADATA open, a user could read or follow: its words and every attribute. */
  const allOf = (m: Awaited<ReturnType<typeof mount>>): string => JSON.stringify(m.all().map((h) => [textOf(h), Object.entries(h.props).filter(([, v]) => typeof v === 'string')]))
  async function card(h: Hidden): Promise<Awaited<ReturnType<typeof mount>>> {
    S().addDiscovered([h])
    useShards.setState({ selectedSecret: h.eventId })
    const m = await mount(<SecretModal />)
    // It stays as it was last left, from card to card.
    if (!m.says('created_at')) await m.press(/METADATA/)
    return m
  }

  it.each(AWAY)('%s: neither copied, opened, linked nor written anywhere; the words, the amount and why still are', async (_, go) => {
    go()
    const m = await card(letter())
    expect(allOf(m)).not.toContain(BODY)
    const [copy] = m.buttons(/^COPY TOKEN$/)
    const [wallet] = m.buttons(/^OPEN IN WALLET$/)
    for (const b of [copy, wallet]) expect(b.props).toMatchObject({ disabled: true, title: TOO_FAR })
    ;(copy.props.onClick as () => void)()
    await m.press(/^COPY TEXT$/)
    expect(copied).toEqual(['for the drinks'])
    expect(m.all().filter((h) => String(h.props.href ?? '').startsWith('cashu:'))).toEqual([])
    expect(m.says('for the drinks')).toBe(true)
    expect(m.says('21 sats')).toBe(true)
    expect(m.says('The token is hidden here')).toBe(true)
    await m.unmount()
  })

  it('here, or yours from anywhere: copied, opened, and in the event', async () => {
    for (const [h, go] of [[letter(), () => stand(HERE)], [letter(true), () => stand(NEXT)]] as const) {
      go()
      copied.length = 0
      const m = await card(h)
      await m.press(/^COPY TOKEN$/)
      expect(copied).toEqual([TOKEN])
      expect(m.all().filter((x) => x.props.href === `cashu:${TOKEN}`)).toHaveLength(1)
      expect(m.says(TOKEN)).toBe(true)
      expect(m.says('The token is hidden here')).toBe(false)
      await m.unmount()
      useShards.setState({ discovered: {}, selectedSecret: null })
    }
  })

  it('the bag\'s list copies a letter whole, so its COPY is off from afar; one with no token is copied from anywhere', async () => {
    const plain = note('no money here')
    S().addDiscovered([letter(), find(plain, { type: 'message', text: 'no money here' })])
    useLootView.setState({ selected: { bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: 'ab'.repeat(32), createdAt: T, height: 3, bytes: 1, riddle: null, sector: null, hint: null } as never })
    stand(NEXT)
    const m = await mount(<LootDetail />)
    const offs = (): boolean[] => m.buttons(/^COPY$/).map((b) => !!b.props.disabled).sort()
    expect(offs()).toEqual([false, true])
    expect(allOf(m)).not.toContain(BODY)
    const off = m.buttons(/^COPY$/).find((b) => b.props.disabled)!
    expect(off.props.title).toBe(TOO_FAR)
    ;(off.props.onClick as () => void)()
    expect(copied).toEqual([])
    stand(HERE)
    await settled()
    expect(offs()).toEqual([false, false])
    await m.unmount()
  })

  it('every token in the event is hidden, in a tag too, and an event with none is left as it is', async () => {
    const e = { ...note(`${TOKEN} and ${TOKEN}`), tags: [['title', TOKEN]] }
    const m = await mount(<EventData event={e} withholdToken />)
    expect(allOf(m)).not.toContain(BODY)
    await m.unmount()
    const none = await mount(<EventData event={note('words')} withholdToken />)
    expect(none.says('will not verify')).toBe(false)
    await none.unmount()
  })
})

describe('an NFT claim link in a loose letter, as a Cashu token', () => {
  const KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'
  const LINK = `https://nonfungible.cash/claim/6fa4292bb0367fd9330d289a9c002d99#${KEY}`
  const TEXT = `under the floor ${LINK} and see https://example.com/map`
  const WORDS = 'under the floor and see https://example.com/map'
  const copied: string[] = []
  beforeEach(() => {
    copied.length = 0
    vi.stubGlobal('navigator', { clipboard: { writeText: async (t: string) => { copied.push(t) } } })
    return () => { vi.unstubAllGlobals(); useLootView.setState({ selected: null }) }
  })
  const letter = (yours = false): Hidden => {
    const e = note(TEXT)
    const h = find(e, { type: 'message', text: TEXT })
    return yours ? { ...h, author: me(), inner: { ...e, pubkey: me() } } : h
  }
  /** Everything on screen a user could read or follow: words and every attribute. */
  const allOf = (m: Awaited<ReturnType<typeof mount>>): string => JSON.stringify(m.all().map((h) => [textOf(h), Object.entries(h.props).filter(([, v]) => typeof v === 'string')]))
  async function card(h: Hidden): Promise<Awaited<ReturnType<typeof mount>>> {
    S().addDiscovered([h])
    useShards.setState({ selectedSecret: h.eventId })
    const m = await mount(<SecretModal />)
    if (!m.says('created_at')) await m.press(/METADATA/)
    return m
  }

  it.each(AWAY)('%s: neither copied, opened nor written anywhere; the words, an ordinary link among them, still are', async (_, go) => {
    go()
    const m = await card(letter())
    expect(allOf(m)).not.toContain(KEY)
    const [claim] = m.buttons(/^CLAIM$/)
    const [copy] = m.buttons(/^COPY LINK$/)
    for (const b of [claim, copy]) expect(b.props).toMatchObject({ disabled: true, title: TOO_FAR })
    ;(copy.props.onClick as () => void)()
    await m.press(/^COPY TEXT$/)
    expect(copied).toEqual([WORDS])
    expect(m.says(WORDS)).toBe(true)
    // In the status's place, which says to look on the site.
    const says = m.all().filter((h) => h.type === 'span' && 'data-off' in h.props && !h.props['data-off']).map(textOf)
    expect(says).toEqual([TOO_FAR])
    await m.unmount()
  })

  it('here, or yours from anywhere: opened and copied', async () => {
    for (const [h, go] of [[letter(), () => stand(HERE)], [letter(true), () => stand(NEXT)]] as const) {
      go()
      copied.length = 0
      const m = await card(h)
      await m.press(/^COPY LINK$/)
      expect(copied).toEqual([LINK])
      expect(m.all().filter((x) => x.type === 'a' && x.props.href === LINK)).toHaveLength(1)
      await m.unmount()
      useShards.setState({ discovered: {}, selectedSecret: null })
    }
  })

  it('the bag\'s list copies a letter whole, so its COPY is off from afar; a letter with an ordinary link is copied from anywhere', async () => {
    const plain = note('see https://example.com/map')
    S().addDiscovered([letter(), find(plain, { type: 'message', text: 'see https://example.com/map' })])
    useLootView.setState({ selected: { bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: 'ab'.repeat(32), createdAt: T, height: 3, bytes: 1, riddle: null, sector: null, hint: null } as never })
    stand(NEXT)
    const m = await mount(<LootDetail />)
    expect(allOf(m)).not.toContain(KEY)
    const [off] = m.buttons(/^COPY$/).filter((b) => b.props.disabled)
    expect(m.buttons(/^COPY$/)).toHaveLength(2)
    expect(off.props.title).toBe(TOO_FAR)
    ;(off.props.onClick as () => void)()
    expect(copied).toEqual([])
    const on = m.buttons(/^COPY$/).find((b) => !b.props.disabled)!
    ;(on.props.onClick as () => void)()
    expect(copied).toEqual(['see https://example.com/map'])
    await m.unmount()
  })
})
