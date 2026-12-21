/**
 * onSite.test.tsx: TAKE, and OPEN on a chest or a door, answer only in the h12 you stand in (owner, 2026-12-21: "To
 * take or open a chest or door you must be inside the same h12"; store/onSite.ts).
 *
 * What would fail silently without these: a chest opened from VIEW; a door's secret kept from afar; a key taken off a
 * list; the camera, a WALK's cursor or a spectated avatar standing in for you; the other plane counting; and, the
 * other way, a chest you opened or carry shutting, your own things out of your hands, or play stopped while the chain
 * loads. Each way is driven through the store call it ends in, then through the buttons. No network.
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
import { mount, settled } from '../../test/elementRoot'
import { closeDoor, doorSecret, fillRoom, openDoorNow, reopenClosedDoor, resetDoorSecrets, resetReopens } from '../../store/rooms'
import { chainStand, useCyberspace } from '../../store/useCyberspace'
import { useBlueprints } from '../../store/useBlueprints'
import { useInventory } from '../../store/useInventory'
import { onSite, sameH12, whereabouts } from '../../store/onSite'
import { takeAndVanish } from '../../store/useOpenCeremony'
import { openedByHand, resetOpenedChests } from '../../store/useOpenedChests'
import { closedByMe, resetClosedDoors } from '../../store/closedDoors'
import { ownWorldItem, useShards, type MyDeployment } from '../../store/useShards'
import { ChestBlock, ChestContents, KeyLine, TOO_FAR, TakeCopy, openChestHere, takeContents } from '../ItemRows'
import { SecretModal } from '../SecretModal'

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

/** Your chain's head stands here: known, as a chain in hand or none on the relays has it. */
function stand(at: Position, plane: Plane = PLANE): void {
  useCyberspace.setState({ position: at, headPlane: plane, plane, selfCheck: { pubkey: me(), status: 'none' } })
}

/** Three places that are not where the thing is, each a gibson or a plane away from counting. */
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

  it('and until that is known nothing is refused', async () => {
    stand(NEXT)
    for (const status of ['checking', 'found'] as const) {
      useCyberspace.setState({ events: [], selfCheck: { pubkey: me(), status } as never })
      expect(chainStand()).toBeNull()
      expect(onSite('x', { at: AT, plane: PLANE })).toBe(true)
    }
    const lock = forgeKey('Key')
    const c = chestOf(lock, [note('in')])
    S().addDiscovered([c])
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
  it('of your own is picked up the same way: here, not from afar', () => {
    const e = keyEvent(key)
    useShards.setState({ mine: [{ eventId: e.id, type: 'key', key, inner: e, lookupId: 'l', bagId: 'b', at: { x: `${AT.x}`, y: `${AT.y}`, z: `${AT.z}` }, plane: PLANE, height: 3, createdAt: T } as never] })
    stand(NEXT)
    expect(S().takeFound([e.id])).toEqual([])
    stand(HERE)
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
      expect(whereabouts(deep.eventId, place)).toBe('with you')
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

  it('of yours opens for what you just placed in its room, wherever you placed it from', async () => {
    const { door, secret } = await doorOf(lock)
    stand(NEXT)
    expect(openDoorNow(door, secret, { placing: true })).toBe(true)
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

describe('your own things behind a door of yours that is shut', () => {
  it('open their card, to move or delete, without the door; the world still leaves them out', async () => {
    const { door } = await doorOf(forgeKey('Mine'))
    const at = { x: `${AT.x}`, y: `${AT.y}`, z: `${AT.z}` }
    const row = (e: NostrEvent, more: object): MyDeployment => ({ eventId: e.id, inner: { ...e, pubkey: me() }, lookupId: 'l', bagId: 'b', at, plane: PLANE, height: 3, createdAt: T, relays: [], published: true, keyHex: 'aa'.repeat(32), ...more } as never)
    const letter = note('mine')
    useShards.setState({ mine: [row(door.inner as NostrEvent, { type: 'chest', chest: door.chest }), row(letter, { type: 'message', text: 'mine', room: { doorId: door.eventId } })] })
    stand(NEXT)
    expect(S().secretByEvent(letter.id)).toBeNull()
    expect(ownWorldItem(letter.id)).toMatchObject({ key: letter.id, mine: true, text: 'mine' })
    expect(ownWorldItem(letter.id)).toBe(ownWorldItem(letter.id))
    // Only those: the door itself is in the world, and nothing else is yours.
    expect(ownWorldItem(door.eventId)).toBeNull()
    expect(ownWorldItem('0'.repeat(64))).toBeNull()
    useShards.setState({ selectedSecret: letter.id })
    const card = await mount(<SecretModal />)
    expect(card.buttons(/^DELETE$/)).toHaveLength(1)
    await card.unmount()
  })
})
