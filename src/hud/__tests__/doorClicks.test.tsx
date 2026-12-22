/**
 * doorClicks.test.tsx: a door by tapping its real buttons (elementRoot.ts).
 *
 * ADD on a door (chest and door design, 4.8): BUILD with the cursor in its red
 * cube; what is placed next starts at the door's height, the chip names the
 * door, and HIDE seals it behind the door. The chip's X leaves it out.
 *
 * A door found inside a chest (DECK-0004 §3.7.1): "a reader that finds a door
 * inside a chest MUST NOT open its room", whichever list or card it is opened
 * from. Its room bag stands on the mock relay, so a door that did open it
 * would find it. No network.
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
// Timers and listeners only: nothing here draws to a real window.
;(globalThis as { window?: unknown }).window ??= globalThis
;(globalThis as { document?: unknown }).document ??= { addEventListener: () => undefined, removeEventListener: () => undefined, body: { nodeType: 1 } }

const relay = vi.hoisted(() => ({ events: [] as Array<{ kind: number; pubkey: string; tags: string[][] }>, asked: [] as string[] }))
// The card's one shared canvas lives outside the card (scene/CardSpin): here, what it is asked to draw.
vi.mock('../../scene/CardSpin', () => ({ CardSpin: ({ shard, wide }: { shard: { name: string } | null; wide?: boolean }) => <div aria-label={`${shard?.name}, turning`} style={{ width: wide ? '100%' : 160 }} /> }))
vi.mock('../../lib/relay', () => {
  const answer = async (f: { kinds?: number[]; authors?: string[]; '#d'?: string[] }): Promise<unknown[]> => {
    relay.asked.push(...(f['#d'] ?? []))
    return relay.events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))
  }
  return {
    publishMany: vi.fn(async (_r: string[], ev: (typeof relay.events)[number]) => { relay.events.push(ev); return { ok: true } }),
    query: vi.fn(answer),
    queryAny: vi.fn((_r: string[], f: Parameters<typeof answer>[0]) => answer(f)),
    // The reads that tell a refusal from nothing: this relay always answers.
    queryChecked: vi.fn(async (f: Parameters<typeof answer>[0]) => ({ events: await answer(f), trouble: null })),
    queryAnyChecked: vi.fn(async (_r: string[], f: Parameters<typeof answer>[0]) => ({ events: await answer(f), trouble: null })),
    // A move's check that its item still stands in its bag: this relay answers.
    queryEach: vi.fn(async (f: Parameters<typeof answer>[0]) => [{ url: 'wss://relay.test', outcome: 'answered', events: await answer(f) }]),
    relaySet: () => ['wss://relay.test'],
    // The backup relay's sign-in line (RelayTrouble BackupTrouble): signed in.
    onAuthChange: () => () => {},
    signInFailed: () => false,
  }
})
// The turning model draws to a canvas; the bar's cover measures a real box.
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../hooks/useCover', () => ({ useCover: () => () => undefined }))
vi.mock('../ui/Switch', () => ({ Field: () => null, Switch: () => null }))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { bytesToHex, type NostrEvent } from '../../lib/events'
import { forgeKey, readContents, sealEntries } from '../../lib/chests'
import { HIDDEN_KIND, bagTemplate, chestInnerTemplate, chestItemOf, messageInnerTemplate, rumorOf, type BagEntry, type Hidden } from '../../lib/hidden'
import { ROOM_BAG_SETTINGS, inRoom, newDoorSecret, roomEntries, roomKey, roomLookupId } from '../../lib/doors'
import { regionKeyOffThread } from '../../lib/regionKeyOffThread'
import type { Position } from '../../lib/space'
import { mount, settled } from '../../test/elementRoot'
import { doorSecret, resetDoorSecrets } from '../../store/doorSecrets'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { standAt } from '../../test/standAt'
import { useInventory } from '../../store/useInventory'
import { resetOpenedChests } from '../../store/useOpenedChests'
import { positionOf, useShards, type MyDeployment } from '../../store/useShards'
import { closeDoor, enterRoom } from '../../store/rooms'
import { resetClosedDoors } from '../../store/closedDoors'
import { DeployBar, clearOf } from '../DeployBar'
import { ChestContents } from '../ItemRows'
import { SecretModal } from '../SecretModal'
import { useStash } from '../stash'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
const CURSOR: Position = { x: (1n << 70n) + 0x1d3c5a7f0n, y: (1n << 60n) + 0x2b0n, z: (1n << 72n) + 0x7e0n }
const HEIGHT = 4
const T = 1_800_000_000

beforeEach(() => {
  relay.events = []
  relay.asked = []
  localStorage.removeItem('onosendai:door-secrets')
  localStorage.removeItem('onosendai:chests-opened')
  resetDoorSecrets()
  resetOpenedChests()
  resetClosedDoors()
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null, deployHeight: 0, deployUnit: 0, deployTurn: [0, 0, 0], deployStatus: 'idle', deployError: null, selectedSecret: null, deployLeaveOut: [], deployRoomSnap: null, deployInto: null, placedLast: null, deploySealMove: false })
  useBuilder.getState().exit()
  useStash.getState().close()
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useCyberspace.setState({ live: true, position: CURSOR, anchor: CURSOR, cursor: CURSOR, spectate: null, exploreIndex: null, transit: null })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
})

/** A door of yours, sealed as SEAL A DOOR does, BUILD then left, so ADD is what brings it back. */
async function sealedDoor(height = HEIGHT, name = 'North Door'): Promise<MyDeployment> {
  const lock = forgeKey('Silver Key')
  S().startPlaceDoor()
  S().setDeployHeight(height)
  S().placeChest()
  await S().sealPlacedChest({ name, lock: { pubkey: lock.itemPubkey, label: 'Silver Key' }, requires: 'the Silver Key', contents: [] })
  expect(S().deployError).toBeNull()
  useBuilder.getState().exit()
  useShards.setState({ deployInto: null })
  return S().mine.find((d) => d.chest?.door !== undefined && d.chest.name === name)!
}

/** The ROOM card's switch, which reads its state: SEALED IN ROOM (lit) or NOT SEALED - OUTSIDE (owner's words, 2026-12-02). */
function choice(bar: Awaited<ReturnType<typeof mount>>, words: 'SEALED IN ROOM' | 'NOT SEALED - OUTSIDE') {
  const [b] = bar.buttons(words)
  if (!b) throw new Error(`no ${words}`)
  // The one switch reads these words, and no other room choice is on the card.
  if (roomSwitch(bar) !== b) throw new Error(`${words} is not the room switch`)
  return b
}

/** The ROOM card's one switch, whichever state it reads. */
function roomSwitch(bar: Awaited<ReturnType<typeof mount>>) {
  const all = [...bar.buttons('SEALED IN ROOM'), ...bar.buttons('NOT SEALED - OUTSIDE')]
  if (all.length !== 1) throw new Error(`${all.length} room switches`)
  return all[0]!
}

describe('ADD on a door, by its buttons (4.8)', () => {
  it('BUILD in its red cube; the next placement starts at its height, the ROOM card names it IN ROOM, HIDE seals it behind it', async () => {
    const door = await sealedDoor()
    expect(useBuilder.getState().active).toBe(false)
    // Away from it, so ADD is what brings the cursor back.
    const away: Position = { ...CURSOR, x: CURSOR.x + (1n << 20n) }
    useCyberspace.setState({ cursor: away, anchor: away })
    useShards.setState({ selectedSecret: door.eventId })
    const card = await mount(<SecretModal />)
    await card.press(/^ADD$/)
    expect(S().selectedSecret).toBeNull()
    expect(useBuilder.getState().active).toBe(true)
    expect(S().deployInto).toBe(HEIGHT)
    expect(inRoom(positionOf(door), HEIGHT, C().cursor)).toBe(true)
    await card.unmount()

    S().startDeployMessage('behind it')
    S().setDeployHeight(HEIGHT + 2)
    const bar = await mount(<DeployBar />)
    expect(S().deployHeight).toBe(HEIGHT)
    expect(bar.says('North Door')).toBe(true)
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    // E printed on it in VIEW's one placing layout, as from the hotbar (hud/DeployBar.tsx viewPlaceKey).
    await bar.press(/^HIDE(E)?$/)
    await vi.waitFor(() => expect(S().mine.some((d) => d.text === 'behind it')).toBe(true))
    expect(S().mine.find((d) => d.text === 'behind it')?.room).toEqual({ doorId: door.eventId })
    await bar.unmount()
  })

  it('OUTSIDE leaves one placement out, one height above the room, so never in the bag beside the door (owner ruling 2026-11-30, DECK-0004 §3.7.4)', async () => {
    const door = await sealedDoor()
    S().startDeployMessage('left out')
    S().setDeployHeight(HEIGHT)
    const bar = await mount(<DeployBar />)
    expect(bar.says('North Door')).toBe(true)
    // The status line, through the bar: who can find it.
    expect(bar.says('whoever opens North Door')).toBe(true)
    await bar.press('SEALED IN ROOM')
    // The card stays, now on OUTSIDE: nothing in the bar moved.
    expect(bar.says('North Door')).toBe(true)
    expect(bar.says('whoever opens North Door')).toBe(false)
    expect(bar.says('anyone viewing here')).toBe(true)
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT + 1)
    // − steps over the room's own height, and + brings it back over it (review of #1030).
    const lower = bar.all().find((h) => h.props['aria-label'] === 'Lower height')!
    ;(lower.props.onPointerDown as (e: unknown) => void)({ clientX: 0, clientY: 0, stopPropagation: () => undefined, preventDefault: () => undefined })
    ;(lower.props.onPointerUp as () => void)()
    expect(S().deployHeight).toBe(HEIGHT - 1)
    const higher = bar.all().find((h) => h.props['aria-label'] === 'Higher height')!
    ;(higher.props.onPointerDown as (e: unknown) => void)({ clientX: 0, clientY: 0, stopPropagation: () => undefined, preventDefault: () => undefined })
    ;(higher.props.onPointerUp as () => void)()
    expect(S().deployHeight).toBe(HEIGHT + 1)
    await bar.press(/^HIDE(E)?$/)
    await vi.waitFor(() => expect(S().mine.some((d) => d.text === 'left out')).toBe(true))
    expect(S().mine.find((d) => d.text === 'left out')?.room).toBeUndefined()
    expect(S().mine.find((d) => d.text === 'left out')?.lookupId).not.toBe(door.lookupId)
    expect(S().mine.find((d) => d.text === 'left out')?.height).toBe(HEIGHT + 1)
    await bar.unmount()
    S().cancelDeploy()
    // CANCEL ends it: the next placement asks again, IN ROOM.
    expect(S().deployLeaveOut).toEqual([])
  })

  it('OUTSIDE at the device\'s height limit goes one height down instead (review of #1030)', async () => {
    await sealedDoor()
    const ceiling = S().deployCeiling
    useShards.setState({ deployCeiling: () => HEIGHT })
    try {
      S().startDeployMessage('at the limit')
      S().setDeployHeight(HEIGHT)
      const bar = await mount(<DeployBar />)
      await bar.press('SEALED IN ROOM')
      expect(S().deployHeight).toBe(HEIGHT - 1)
      expect(bar.says('anyone viewing here')).toBe(true)
      await bar.unmount()
    } finally {
      useShards.setState({ deployCeiling: ceiling })
      S().cancelDeploy()
    }
  })

  it('IN ROOM takes it back into the room, at the room\'s height', async () => {
    await sealedDoor()
    S().startDeployMessage('back in')
    S().setDeployHeight(HEIGHT)
    const bar = await mount(<DeployBar />)
    await bar.press('SEALED IN ROOM')
    expect(S().deployHeight).toBe(HEIGHT + 1)
    await bar.press('NOT SEALED - OUTSIDE')
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT)
    await bar.unmount()
    S().cancelDeploy()
  })
})

describe('the chip while a door moves', () => {
  it('names the room it stays in, and offers no choice: a door moving stays in the bag that holds it (R7)', async () => {
    await sealedDoor()
    S().startPlaceDoor()
    S().setDeployHeight(HEIGHT)
    S().setDeployDoorHeight(HEIGHT - 2)
    S().placeChest()
    await S().sealPlacedChest({ name: 'Inner Door', lock: { pubkey: forgeKey('Brass Key').itemPubkey, label: 'Brass Key' }, requires: 'the Brass Key', contents: [] })
    expect(S().deployError).toBeNull()
    const inner = S().mine.find((d) => d.chest?.name === 'Inner Door')!
    useBuilder.getState().exit()
    S().startMoveChest(inner.eventId)
    const moving = await mount(<DeployBar />)
    expect(moving.says('North Door')).toBe(true)
    expect(roomSwitch(moving).props.disabled).toBe(true)
    // Its height is shown, with its key's cost, but not stepped: a door keeps its height (review of #1030).
    expect(moving.all().find((h) => h.props['aria-label'] === 'Lower height')?.props.disabled).toBe(true)
    expect(moving.all().find((h) => h.props['aria-label'] === 'Higher height')?.props.disabled).toBe(true)
    expect(moving.says('A DOOR KEEPS ITS HEIGHT') || moving.says('HOSAKA')).toBe(true)
    await moving.unmount()
    S().cancelDeploy()
    // The same card on anything else can be flipped. In both cubes, the innermost room takes it, whatever height.
    S().startDeployMessage('not a door')
    S().setDeployHeight(HEIGHT)
    const other = await mount(<DeployBar />)
    expect(other.says('Inner Door')).toBe(true)
    expect(roomSwitch(other).props.disabled).toBeFalsy()
    await other.unmount()
  })
})

describe('the ROOM card on a MOVE (review of #633)', () => {
  it('a MOVE in the room starts OUTSIDE, not taken; IN ROOM takes the room and its height; OUTSIDE keeps it out', async () => {
    const away: Position = { ...CURSOR, x: CURSOR.x + (1n << 20n) }
    useCyberspace.setState({ cursor: away, anchor: away })
    S().startDeployMessage('to move')
    S().setDeployHeight(2)
    await S().deploy()
    S().cancelDeploy()
    const row = S().mine.find((d) => d.text === 'to move')!
    useCyberspace.setState({ cursor: CURSOR, anchor: CURSOR })
    await sealedDoor()
    S().startMoveItem(row.eventId)
    const bar = await mount(<DeployBar />)
    expect(S().deployHeight).toBe(2)
    expect(bar.says('North Door')).toBe(true)
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    await bar.press('NOT SEALED - OUTSIDE')
    expect(S().deployHeight).toBe(HEIGHT)
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    expect(bar.says('North Door')).toBe(true)
    await bar.press('SEALED IN ROOM')
    expect(S().deploySealMove).toBe(false)
    expect(S().deployHeight).toBe(2)
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    await bar.unmount()
    S().cancelDeploy()
  })
})

describe('the ROOM card on a MOVE of something sealed in the room (owner, 2026-12-02: a move may leave its room)', () => {
  it('starts SEALED IN ROOM; a tap takes it out, one height up, and the move goes out there; a tap back puts it in again', async () => {
    const door = await sealedDoor()
    S().startDeployMessage('in the room')
    await settled()
    expect(S().deployHeight).toBe(HEIGHT)
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    const row = S().mine.find((d) => d.text === 'in the room')!
    expect(row.room?.doorId).toBe(door.eventId)
    expect(row.height).toBe(HEIGHT)

    S().startMoveItem(row.eventId)
    const bar = await mount(<DeployBar />)
    expect(S().deployHeight).toBe(HEIGHT)
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    // Before 2026-12-02 this tap did nothing: the switch stayed SEALED IN ROOM.
    await bar.press('SEALED IN ROOM')
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    expect(bar.says('North Door')).toBe(true)
    expect(S().deployHeight).toBe(HEIGHT + 1)
    // And back in: the room and its height again.
    await bar.press('NOT SEALED - OUTSIDE')
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT)
    // Out once more, and the move goes out there.
    await bar.press('SEALED IN ROOM')
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT + 1)
    await bar.unmount()
    await S().deploy()
    expect(S().deployError).toBeNull()
    const moved = S().mine.find((d) => d.text === 'in the room')!
    expect(moved.room).toBeUndefined()
    expect(moved.height).toBe(HEIGHT + 1)
    // Nothing of it is left behind the door.
    expect(S().mine.filter((d) => d.text === 'in the room')).toHaveLength(1)
    expect(S().mine.some((d) => d.room?.doorId === door.eventId && d.text === 'in the room')).toBe(false)
  })

  it('out, in, out again stays out: set back to the room height by hand, it is stepped over, not sealed in', async () => {
    await sealedDoor()
    S().startDeployMessage('sticks out')
    await settled()
    await S().deploy()
    S().cancelDeploy()
    const row = S().mine.find((d) => d.text === 'sticks out')!
    S().startMoveItem(row.eventId)
    const bar = await mount(<DeployBar />)
    await bar.press('SEALED IN ROOM')
    await bar.press('NOT SEALED - OUTSIDE')
    await bar.press('SEALED IN ROOM')
    expect(S().deployHeight).toBe(HEIGHT + 1)
    S().setDeployHeight(HEIGHT)
    await settled()
    expect(S().deployHeight).toBe(HEIGHT + 1)
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    await bar.unmount()
    S().cancelDeploy()
  })

  it('out of a room inside another: past the outer room height too, never beside the outer door', async () => {
    await sealedDoor(HEIGHT, 'North Door')
    const outer = await sealedDoor(HEIGHT + 1, 'Outer Door')
    expect(inRoom(positionOf(outer), HEIGHT + 1, CURSOR)).toBe(true)
    S().startDeployMessage('nested')
    await settled()
    expect(S().deployHeight).toBe(HEIGHT)
    await S().deploy()
    S().cancelDeploy()
    const row = S().mine.find((d) => d.text === 'nested')!
    expect(row.room?.doorId).not.toBe(outer.eventId)
    S().startMoveItem(row.eventId)
    const bar = await mount(<DeployBar />)
    await bar.press('SEALED IN ROOM')
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT + 2)
    await bar.unmount()
    await S().deploy()
    expect(S().deployError).toBeNull()
    const moved = S().mine.find((d) => d.text === 'nested')!
    expect(moved.room).toBeUndefined()
    expect(moved.height).toBe(HEIGHT + 2)
  })

  it('out of a room you have CLOSEd: the card stays, to put it back', async () => {
    const door = await sealedDoor()
    S().startDeployMessage('closed in')
    await settled()
    await S().deploy()
    S().cancelDeploy()
    await closeDoor({ eventId: door.eventId, inner: door.inner, keyHex: door.keyHex, bagId: door.bagId, lookupId: door.lookupId, author: me(), at: positionOf(door), plane: door.plane, height: door.height, createdAt: door.createdAt, type: 'chest', chest: door.chest })
    const row = S().mine.find((d) => d.text === 'closed in')!
    S().startMoveItem(row.eventId)
    const bar = await mount(<DeployBar />)
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    await bar.press('SEALED IN ROOM')
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT + 1)
    S().setDeployHeight(HEIGHT)
    await settled()
    expect(S().deployHeight).toBe(HEIGHT + 1)
    await bar.press('NOT SEALED - OUTSIDE')
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('a CLOSEd room inside an open one: out and back puts it in its own room, never the one around it', async () => {
    const door = await sealedDoor(HEIGHT, 'North Door')
    await sealedDoor(HEIGHT + 1, 'Outer Door')
    S().startDeployMessage('closed inner')
    await settled()
    await S().deploy()
    S().cancelDeploy()
    await closeDoor({ eventId: door.eventId, inner: door.inner, keyHex: door.keyHex, bagId: door.bagId, lookupId: door.lookupId, author: me(), at: positionOf(door), plane: door.plane, height: door.height, createdAt: door.createdAt, type: 'chest', chest: door.chest })
    const row = S().mine.find((d) => d.text === 'closed inner')!
    expect(row.room?.doorId).toBe(door.eventId)
    S().startMoveItem(row.eventId)
    const bar = await mount(<DeployBar />)
    await bar.press('SEALED IN ROOM')
    expect(choice(bar, 'NOT SEALED - OUTSIDE')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT + 2)
    expect(bar.says('North Door')).toBe(true)
    expect(bar.says('Outer Door')).toBe(false)
    await bar.press('NOT SEALED - OUTSIDE')
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    expect(S().deployHeight).toBe(HEIGHT)
    expect(S().deployRoomSnap).toBeNull()
    expect(bar.says('North Door')).toBe(true)
    await bar.unmount()
    S().cancelDeploy()
  })

  it('a MOVE left alone keeps its room, as before', async () => {
    const door = await sealedDoor()
    S().startDeployMessage('stays')
    await settled()
    await S().deploy()
    S().cancelDeploy()
    const row = S().mine.find((d) => d.text === 'stays')!
    S().startMoveItem(row.eventId)
    const bar = await mount(<DeployBar />)
    expect(choice(bar, 'SEALED IN ROOM')).toBeTruthy()
    await bar.unmount()
    await S().deploy()
    expect(S().deployError).toBeNull()
    expect(S().mine.find((d) => d.text === 'stays')?.room?.doorId).toBe(door.eventId)
  })
})

describe('CONVERT TO DOOR, by its button', () => {
  it('says what blocks it, on the card, and the chest stays', async () => {
    const lock = forgeKey('Silver Key')
    const far: Position = { ...CURSOR, x: CURSOR.x + (1n << 12n) }
    const outside = rumorOf(messageInnerTemplate('far away', far, C().anchorPlane as 0 | 1, T), me())
    S().startPlaceChest()
    S().setDeployHeight(HEIGHT)
    S().placeChest()
    await S().sealPlacedChest({ name: 'Old Room', lock: { pubkey: lock.itemPubkey, label: 'Silver Key' }, requires: '', contents: [{ kind: 'sealed', entry: outside, label: 'x', type: 'message' }] })
    expect(S().deployError).toBeNull()
    const chest = S().mine.find((d) => d.chest?.name === 'Old Room')!
    useShards.setState({ selectedSecret: chest.eventId })
    const card = await mount(<SecretModal />)
    await card.press('CONVERT TO DOOR')
    await vi.waitFor(() => expect(card.says("1 CAN'T MOVE")).toBe(true))
    expect(S().mine.find((d) => d.eventId === chest.eventId)).toBe(chest)
    expect(S().mine.some((d) => d.chest?.door !== undefined)).toBe(false)
    await card.unmount()
  })
})

describe('a door inside a chest never opens its room (§3.7.1)', () => {
  const hider = generateSecretKey()
  const HIDER = getPublicKey(hider)
  const at = CURSOR

  /** A door sealed in a chest, both to a key you hold, its room bag on the relay all the same. */
  async function doorInChest(): Promise<{ door: NostrEvent; chest: NostrEvent; lookupId: string; secret: string; entries: ReturnType<typeof readContents> }> {
    standAt(at, 1)
    const lock = forgeKey('Silver Key')
    const held = await C().signEvent({ kind: 3340, created_at: T, content: '', tags: [['C', '0'.repeat(64)]] })
    useInventory.getState().holdForged(held, lock, { lookupId: 'e'.repeat(64), bagId: 'f'.repeat(64), at: { x: String(at.x), y: String(at.y), z: String(at.z) }, plane: 1, height: HEIGHT })
    const secret = newDoorSecret()
    const sealed = sealEntries(roomEntries(secret) as BagEntry[], lock.itemPubkey)
    const door = finalizeEvent(chestInnerTemplate({ name: 'Boxed Door', lockPubkey: lock.itemPubkey, senderPubkey: sealed.senderPubkey, requires: '', payload: sealed.payload, door: HEIGHT }, at, 1, T), hider) as NostrEvent
    const outer = sealEntries([door], lock.itemPubkey)
    const chest = finalizeEvent(chestInnerTemplate({ name: 'Box', lockPubkey: lock.itemPubkey, senderPubkey: outer.senderPubkey, requires: '', payload: outer.payload }, at, 1, T), hider) as NostrEvent
    const location = (await regionKeyOffThread(at, HEIGHT, 20)).key
    const key = roomKey(location, Buffer.from(secret, 'hex'))
    const lookupId = roomLookupId(key)
    const room = finalizeEvent(await bagTemplate([rumorOf(messageInnerTemplate('must stay shut', at, 1, T), HIDER)], key, lookupId, HEIGHT, T, HIDDEN_KIND, ROOM_BAG_SETTINGS), hider) as NostrEvent
    relay.events.push(room as never)
    return { door, chest, lookupId, secret, entries: readContents([door], HIDER) }
  }

  const noRoom = (lookupId: string, secret: string, doorId: string): void => {
    expect(relay.asked).not.toContain(lookupId)
    expect(Object.values(S().discovered).some((h) => h.room)).toBe(false)
    expect(doorSecret(me(), doorId)).toBeNull()
    expect(secret).toBeTruthy()
  }

  it('from the list in an opened chest: OPEN reads it as a chest, and the room stays shut', async () => {
    const d = await doorInChest()
    const place = { lookupId: 'e'.repeat(64), bagId: 'f'.repeat(64), at: { x: String(at.x), y: String(at.y), z: String(at.z) }, plane: 1 as const, height: HEIGHT }
    const list = await mount(<ChestContents entries={d.entries} from={{ chestId: d.chest.id, chestName: 'Box' }} place={place} />)
    await list.press(/^OPEN$/)
    await settled()
    noRoom(d.lookupId, d.secret, d.door.id)
    await list.unmount()
  })

  it('from its own card, found out of a chest: OPEN leaves the room shut too', async () => {
    const d = await doorInChest()
    const found: Hidden = { eventId: d.door.id, inner: d.door, keyHex: bytesToHex(new Uint8Array(32).fill(1)), bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: HIDER, at, plane: 1, height: HEIGHT, createdAt: T, type: 'chest', chest: chestItemOf(d.door)!, chestId: d.chest.id }
    useShards.setState({ discovered: { [d.door.id]: found }, selectedSecret: d.door.id })
    const card = await mount(<SecretModal />)
    await card.press(/^OPEN$/)
    await settled()
    noRoom(d.lookupId, d.secret, d.door.id)
    await card.unmount()
  })

  it('and asked directly, the store refuses one', async () => {
    const d = await doorInChest()
    const found: Hidden = { eventId: d.door.id, inner: d.door, keyHex: bytesToHex(new Uint8Array(32).fill(1)), bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: HIDER, at, plane: 1, height: HEIGHT, createdAt: T, type: 'chest', chest: chestItemOf(d.door)!, chestId: d.chest.id }
    await expect(enterRoom(found, d.secret)).rejects.toThrow(/inside a chest/)
    noRoom(d.lookupId, d.secret, d.door.id)
  })
})

describe('clearOf: the height a placement left OUTSIDE goes to', () => {
  it('up past every room height around it, down at the limit, null when boxed in', () => {
    expect(clearOf(3, new Set([4, 5]), 12)).toBe(3)
    expect(clearOf(4, new Set([4, 5]), 12)).toBe(6)
    expect(clearOf(11, new Set([11, 12]), 12)).toBe(10)
    expect(clearOf(0, new Set([0]), 0)).toBeNull()
  })
})
