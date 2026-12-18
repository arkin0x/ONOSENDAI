/**
 * roomDoorState.test.tsx: a room of your own, shut until you open it, and CLOSE
 * kept through a reload (owner, 2026-12-18: "I created a room and it's always
 * open by default when I refresh my tab"; "I did tap CLOSE and it was open on
 * refresh"). DECK-0004 §3.7.3: until its user opens a door, a reader draws the
 * door closed and shows nothing of the room.
 *
 * His path, by the card's real buttons: SEAL A DOOR, hide something in its room,
 * OPEN, CLOSE, reload. The relay is a mock that keeps what is published and
 * answers by `d`. No network.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

const relay = vi.hoisted(() => ({
  events: [] as Array<{ id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string }>,
  /** A slow relay: every query answers this late, and how many are still out. */
  slowMs: 0,
  out: 0,
}))
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../lib/relay', () => {
  const answer = async (f: { kinds?: number[]; authors?: string[]; '#d'?: string[] }): Promise<unknown[]> => {
    if (relay.slowMs) {
      relay.out++
      try { await new Promise((r) => setTimeout(r, relay.slowMs)) } finally { relay.out-- }
    }
    return now(f)
  }
  const now = (f: { kinds?: number[]; authors?: string[]; '#d'?: string[] }): unknown[] => relay.events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))
  const keep = (ev: (typeof relay.events)[number]): void => {
    const d = ev.tags.find((t) => t[0] === 'd')?.[1]
    if (ev.kind >= 30000 && ev.kind < 40000) relay.events = relay.events.filter((e) => !(e.kind === ev.kind && e.pubkey === ev.pubkey && e.tags.find((t) => t[0] === 'd')?.[1] === d))
    relay.events.push(ev)
  }
  return {
    onAuthChange: () => () => {},
    signInFailed: () => false,
    publish: vi.fn(async (ev: (typeof relay.events)[number]) => { keep(ev); return { ok: true } }),
    publishMany: vi.fn(async (_r: string[], ev: (typeof relay.events)[number]) => { keep(ev); return { ok: true } }),
    publishLight: vi.fn(async () => true),
    query: vi.fn(answer),
    queryAny: vi.fn((_r: string[], f: Parameters<typeof answer>[0]) => answer(f)),
    queryAnyChecked: vi.fn(async (_r: string[], f: Parameters<typeof answer>[0]) => ({ events: await answer(f), trouble: null })),
    queryChecked: vi.fn(async (f: Parameters<typeof answer>[0]) => ({ events: await answer(f), trouble: null })),
    queryEach: vi.fn(async (f: Parameters<typeof answer>[0]) => [{ url: 'wss://relay.test', outcome: 'answered', events: await answer(f) }]),
    relaySet: () => ['wss://relay.test'],
  }
})

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { newShard, type ShardModel } from 'sno-core/shards'
import { forgeKey } from '../../lib/chests'
import { roomOf } from '../../lib/doors'
import { sealedLookAddresses } from '../../lib/sealedLooks'
import type { NostrEvent } from '../../lib/events'
import type { KeyItem } from '../../lib/hidden'
import type { Position } from '../../lib/space'
import { mount, settled } from '../../test/elementRoot'
import { SecretModal } from '../../hud/SecretModal'
import { resetDoorSecrets } from '../doorSecrets'
import { closedByMe, resetClosedDoors } from '../closedDoors'
import { doorAsFound, reopensSettled, resetReopens } from '../rooms'
import { useBuilder } from '../useBuilder'
import { useCyberspace } from '../useCyberspace'
import { useInventory } from '../useInventory'
import { openedByHand, resetOpenedChests } from '../useOpenedChests'
import { positionOf, setRoomFillWaitForTests, useShards, type MyDeployment } from '../useShards'
import { useWorkshop } from '../useWorkshop'
import { useStash } from '../../hud/stash'

const S = () => useShards.getState()
const me = (): string => useCyberspace.getState().identity.pubkey
const CURSOR: Position = { x: (1n << 70n) + 0x1d3c5a7f0n, y: (1n << 60n) + 0x2b0n, z: (1n << 72n) + 0x7e0n }
const HEIGHT = 4
let lock: KeyItem

/** SEAL A DOOR at the cursor, named and locked to the Silver Key. */
async function sealDoor(name = 'North Door', room: number | null = null, look?: string): Promise<MyDeployment> {
  const before = new Set(S().mine.map((d) => d.eventId))
  S().startPlaceDoor()
  S().setDeployHeight(HEIGHT)
  S().setDeployDoorHeight(room)
  S().placeChest()
  if (look) S().setDeployLook({ from: 'mine', shardId: look })
  await S().sealPlacedChest({ name, lock: { pubkey: lock.itemPubkey, label: lock.name }, requires: 'the Silver Key', contents: [] })
  expect(S().deployError).toBeNull()
  return S().mine.find((d) => !before.has(d.eventId))!
}

/** Hide a message at the cursor, in the room (at `h`, the room's height by default). */
async function hideInside(text: string, h = HEIGHT): Promise<MyDeployment> {
  const before = new Set(S().mine.map((d) => d.eventId))
  S().startDeployMessage(text)
  S().setDeployHeight(h)
  await S().deploy()
  expect(S().deployError).toBeNull()
  S().cancelDeploy()
  return S().mine.find((d) => !before.has(d.eventId))!
}

async function press(id: string, words: RegExp): Promise<void> {
  useShards.setState({ selectedSecret: id })
  const card = await mount(<SecretModal />)
  await card.press(words)
  await settled()
  await card.unmount()
  useShards.setState({ selectedSecret: null })
}

async function buttonsOn(id: string): Promise<string[]> {
  useShards.setState({ selectedSecret: id })
  const card = await mount(<SecretModal />)
  const out = ['OPEN', 'CLOSE'].filter((w) => card.buttons(new RegExp(`^${w}$`)).length > 0)
  await card.unmount()
  useShards.setState({ selectedSecret: null })
  return out
}

/** A reload: memory gone, what is kept read again, nothing found yet. */
function reload(): void {
  resetOpenedChests()
  resetDoorSecrets()
  resetClosedDoors()
  resetReopens()
  useShards.setState({ discovered: {} })
}

const worldTexts = (): string[] => S().worldItems().map((w) => w.text ?? w.chest?.name ?? '').sort()
const isOpen = (d: MyDeployment): boolean => openedByHand(me(), d.eventId, d.chest!.lockPubkey)

// A room opened as your tap fetches its bag after (openRoomAsTap): let it land before the next test starts.
afterEach(async () => { await settled(); await new Promise((r) => setTimeout(r, 50)); await reopensSettled() })

beforeEach(() => {
  relay.events = []
  lock = forgeKey('Silver Key')
  for (const k of ['onosendai:door-secrets', 'onosendai:door-secrets-only-said', 'onosendai:chests-opened', 'onosendai:doors-closed']) localStorage.removeItem(k)
  resetDoorSecrets()
  resetOpenedChests()
  resetClosedDoors()
  resetReopens()
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null, chestBack: null, deployHeight: 0, deployUnit: 0, deployTurn: [0, 0, 0], deployStatus: 'idle', deployError: null, selectedSecret: null, deployLeaveOut: [], deployRoomSnap: null, deployInto: null, placedLast: null, curated: null })
  useBuilder.getState().exit()
  useStash.getState().close()
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  // The Silver Key is held, as the author who forged it holds it.
  const held = finalizeEvent({ kind: 3340, created_at: 1_800_000_000, content: '', tags: [] }, generateSecretKey()) as NostrEvent
  useInventory.getState().holdForged(held, lock, { lookupId: 'e'.repeat(64), bagId: 'f'.repeat(64), at: { x: '0', y: '0', z: '0' }, plane: 1, height: 3 })
  useCyberspace.setState({ live: true, position: CURSOR, anchor: CURSOR, cursor: CURSOR, spectate: null, exploreIndex: null, transit: null })
  vi.spyOn(console, 'warn').mockImplementation(() => { /* IndexedDB is absent here */ })
})

describe('his path: create a room, OPEN, CLOSE, reload', () => {
  it('CLOSE stays closed after a reload: the door shut, its room hidden, OPEN offered', async () => {
    const door = await sealDoor()
    await press(door.eventId, /^OPEN$/)
    await vi.waitFor(() => expect(isOpen(door)).toBe(true))
    await hideInside('behind it')
    expect(worldTexts()).toContain('behind it')
    await press(door.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(closedByMe(me(), door.eventId, door.chest!.lockPubkey)).toBe(true))
    expect(worldTexts()).not.toContain('behind it')

    reload()
    // The scan finds the door in its own bag, as a reload's does.
    S().addDiscovered([doorAsFound(door.eventId)!])
    await settled()
    await new Promise((r) => setTimeout(r, 20))
    expect(closedByMe(me(), door.eventId, door.chest!.lockPubkey)).toBe(true)
    expect(isOpen(door)).toBe(false)
    expect(worldTexts()).not.toContain('behind it')
    expect(await buttonsOn(door.eventId)).toEqual(['OPEN'])
  })

  it('a door renamed after CLOSE is still closed, here and after a reload: its new id keeps the close', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    await press(door.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(closedByMe(me(), door.eventId, door.chest!.lockPubkey)).toBe(true))
    expect(await S().resealDoor(door.eventId, { name: 'Renamed', requires: 'a word', lock: { pubkey: lock.itemPubkey, label: lock.name } })).toBeNull()
    const now = S().mine.find((d) => d.chest?.door !== undefined)!
    expect(now.eventId).not.toBe(door.eventId)
    await vi.waitFor(() => expect(closedByMe(me(), now.eventId, now.chest!.lockPubkey)).toBe(true))
    expect(worldTexts()).not.toContain('behind it')
    reload()
    S().addDiscovered([doorAsFound(now.eventId)!])
    await settled()
    await new Promise((r) => setTimeout(r, 20))
    expect(closedByMe(me(), now.eventId, now.chest!.lockPubkey)).toBe(true)
    expect(isOpen(now)).toBe(false)
    expect(worldTexts()).not.toContain('behind it')
    expect(await buttonsOn(now.eventId)).toEqual(['OPEN'])
  })

  it('a door moved after CLOSE is still closed after a reload', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    await press(door.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(closedByMe(me(), door.eventId, door.chest!.lockPubkey)).toBe(true))
    S().startMoveChest(door.eventId)
    useCyberspace.setState({ cursor: { ...CURSOR, x: CURSOR.x + 2n }, position: { ...CURSOR, x: CURSOR.x + 2n }, anchor: { ...CURSOR, x: CURSOR.x + 2n } })
    await S().deploy()
    expect(S().deployError).toBeNull()
    const now = S().mine.find((d) => d.chest?.door !== undefined)!
    expect(now.eventId).not.toBe(door.eventId)
    reload()
    expect(closedByMe(me(), now.eventId, now.chest!.lockPubkey)).toBe(true)
    expect(worldTexts()).not.toContain('behind it')
  })

  it('a door renamed while open stays open, here and after a reload', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    expect(isOpen(door)).toBe(true)
    expect(await S().resealDoor(door.eventId, { name: 'Renamed', requires: 'a word', lock: { pubkey: lock.itemPubkey, label: lock.name } })).toBeNull()
    const now = S().mine.find((d) => d.chest?.door !== undefined)!
    expect(isOpen(now)).toBe(true)
    expect(worldTexts()).toContain('behind it')
    reload()
    expect(isOpen(now)).toBe(true)
    expect(worldTexts()).toContain('behind it')
  })
})

describe('a room of yours is shut until you open it here (option C)', () => {
  it('a new room shows nothing of what is behind its door, and its door offers OPEN, not CLOSE', async () => {
    const door = await sealDoor()
    expect(isOpen(door)).toBe(false)
    expect(await buttonsOn(door.eventId)).toEqual(['OPEN'])
  })

  it('placing SEALED IN ROOM into it opens it, as a tap of yours: what you placed shows, and CLOSE is offered', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    expect(isOpen(door)).toBe(true)
    expect(worldTexts()).toContain('behind it')
    expect(await buttonsOn(door.eventId)).toEqual(['CLOSE'])
  })

  it('on a device that never opened it (nothing kept of an OPEN), its room is shut, and OPEN brings it back', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    // Another device, or one from before this build: the room's contents are known, its opening is not.
    localStorage.removeItem('onosendai:chests-opened')
    reload()
    expect(isOpen(door)).toBe(false)
    expect(worldTexts()).toEqual(['North Door'])
    await press(door.eventId, /^OPEN$/)
    await vi.waitFor(() => expect(worldTexts()).toContain('behind it'))
    reload()
    expect(worldTexts()).toContain('behind it')
  })

  it('placing SEALED IN ROOM into a room you CLOSEd opens it again, as OPEN does', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    await press(door.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(worldTexts()).not.toContain('behind it'))
    await hideInside('also behind it')
    expect(S().mine.find((d) => d.text === 'also behind it')!.room).toEqual({ doorId: door.eventId })
    expect(isOpen(door)).toBe(true)
    expect(closedByMe(me(), door.eventId, door.chest!.lockPubkey)).toBe(false)
    expect(worldTexts()).toEqual(expect.arrayContaining(['behind it', 'also behind it']))
    reload()
    expect(worldTexts()).toEqual(expect.arrayContaining(['behind it', 'also behind it']))
  })
})

const doorNamed = (name: string): MyDeployment => S().mine.find((d) => d.chest?.name === name)!
const closedNow = (d: MyDeployment): boolean => closedByMe(me(), d.eventId, d.chest!.lockPubkey)
const newLock = (): { pubkey: string; label: string } => {
  const k = forgeKey('Gold Key')
  const held = finalizeEvent({ kind: 3340, created_at: 1_800_000_001, content: '', tags: [] }, generateSecretKey()) as NostrEvent
  useInventory.getState().holdForged(held, k, { lookupId: 'e'.repeat(64), bagId: 'f'.repeat(64), at: { x: '0', y: '0', z: '0' }, plane: 1, height: 3 })
  return { pubkey: k.itemPubkey, label: k.name }
}

describe('a door signed again keeps its state: one record, under its new id (review of #1335)', () => {
  it('a new lock rotates the room: CLOSEd before, closed after, here and after a reload; the old id keeps no record', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    await press(door.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(closedNow(door)).toBe(true))
    expect(await S().resealDoor(door.eventId, { name: 'North Door', requires: 'gold', lock: newLock() })).toBeNull()
    const now = doorNamed('North Door')
    expect(now.eventId).not.toBe(door.eventId)
    await vi.waitFor(() => expect(closedNow(now)).toBe(true))
    expect(closedByMe(me(), door.eventId)).toBe(false)
    expect(worldTexts()).not.toContain('behind it')
    reload()
    expect(closedNow(now)).toBe(true)
    expect(worldTexts()).not.toContain('behind it')
  })

  it('a new lock on an open door: open after, and the old id keeps no opening', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    expect(await S().resealDoor(door.eventId, { name: 'North Door', requires: 'gold', lock: newLock() })).toBeNull()
    const now = doorNamed('North Door')
    reload()
    expect(isOpen(now)).toBe(true)
    expect(JSON.parse(localStorage.getItem('onosendai:chests-opened')!)[me()].some((e: string) => e.startsWith(door.eventId))).toBe(false)
    expect(worldTexts()).toContain('behind it')
  })

  it('one of two doors deleted: the other keeps the room as it was, closed or open', async () => {
    const north = await sealDoor('North Door')
    await hideInside('behind it')
    const east = await sealDoor('East Door')
    await press(north.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(closedNow(north)).toBe(true))
    expect(await S().deleteDoor(north.eventId, false)).toBeNull()
    expect(S().mine.find((d) => d.text === 'behind it')!.room).toEqual({ doorId: east.eventId })
    await vi.waitFor(() => expect(closedNow(east)).toBe(true))
    reload()
    expect(worldTexts()).toEqual(['East Door'])
    await press(east.eventId, /^OPEN$/)
    await vi.waitFor(() => expect(worldTexts()).toContain('behind it'))
  })

  it('a door wearing its own sealed model, inside a room whose lock rotates, keeps its CLOSE through the move', async () => {
    const big: ShardModel = { ...newShard('Monument'), unit: 0, vertices: Array.from({ length: 1400 }, (_, i) => ({ p: [i % 8, (i >> 3) % 8, (i >> 6) % 8] as [number, number, number], c: [1, 0.5, 0] as [number, number, number] })), faces: [[0, 1, 2]] }
    useWorkshop.setState({ shards: [big] })
    const outer = await sealDoor('Outer Door')
    const inner = await sealDoor('Inner Door', 2, big.id)
    expect(inner.room).toEqual({ doorId: outer.eventId })
    // Too big for its tag: sealed as its own object, so a move of the room re-signs the door (stageMove).
    expect(sealedLookAddresses(inner.chest?.look, me())).toHaveLength(1)
    await hideInside('deep inside', 2)
    await press(inner.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(closedNow(inner)).toBe(true))
    expect(await S().resealDoor(outer.eventId, { name: 'Outer Door', requires: 'gold', lock: newLock() })).toBeNull()
    const moved = doorNamed('Inner Door')
    expect(moved.eventId).not.toBe(inner.eventId)
    await vi.waitFor(() => expect(closedNow(moved)).toBe(true))
    reload()
    expect(closedNow(moved)).toBe(true)
    expect(worldTexts()).not.toContain('deep inside')
    useWorkshop.setState({ shards: [] })
  }, 30000)
})

describe('rooms of yours, shut until opened here (review of #1335)', () => {
  it('nested: the outer room open, the inner never opened here: the inner door shows, nothing behind it; CLOSE on the outer hides both', async () => {
    const outer = await sealDoor('Outer Door')
    // Before the inner door: after it, a placement here goes into the innermost room (#633).
    await hideInside('in the outer room')
    const inner = await sealDoor('Inner Door', 2)
    await hideInside('deep inside', 2)
    expect(S().mine.find((d) => d.text === 'in the outer room')!.room).toEqual({ doorId: outer.eventId })
    expect(S().mine.find((d) => d.text === 'deep inside')!.room).toEqual({ doorId: inner.eventId })
    // Only the outer opened on this device.
    localStorage.removeItem('onosendai:chests-opened')
    reload()
    await press(outer.eventId, /^OPEN$/)
    await vi.waitFor(() => expect(worldTexts()).toContain('in the outer room'))
    expect(worldTexts()).toContain('Inner Door')
    expect(worldTexts()).not.toContain('deep inside')
    await press(inner.eventId, /^OPEN$/)
    await vi.waitFor(() => expect(worldTexts()).toContain('deep inside'))
    await press(outer.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(worldTexts()).toEqual(['Outer Door']))
  })

  it('X leaves a placement out of the room: placed outside, and the room stays shut', async () => {
    const door = await sealDoor()
    S().startDeployMessage('left out')
    S().setDeployHeight(HEIGHT)
    S().setDeployLeaveOut(roomOf(positionOf(door), door.plane, HEIGHT))
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    expect(S().mine.find((d) => d.text === 'left out')!.room).toBeUndefined()
    expect(isOpen(door)).toBe(false)
  })

  it('a scan that finds a door of yours never opened here leaves it shut', async () => {
    const door = await sealDoor()
    await hideInside('behind it')
    localStorage.removeItem('onosendai:chests-opened')
    reload()
    S().addDiscovered([doorAsFound(door.eventId)!])
    await settled()
    await new Promise((r) => setTimeout(r, 20))
    expect(isOpen(door)).toBe(false)
    expect(worldTexts()).toEqual(['North Door'])
  })

  it('a MOVE of something behind a CLOSEd door does not open it', async () => {
    const door = await sealDoor()
    const row = await hideInside('behind it')
    await press(door.eventId, /^CLOSE$/)
    await vi.waitFor(() => expect(closedNow(door)).toBe(true))
    S().startMoveItem(row.eventId)
    const next = { ...CURSOR, x: CURSOR.x + 1n }
    useCyberspace.setState({ cursor: next, position: next, anchor: next })
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    expect(S().mine.find((d) => d.text === 'behind it')!.room).toEqual({ doorId: door.eventId })
    expect(closedNow(door)).toBe(true)
    expect(isOpen(door)).toBe(false)
    expect(worldTexts()).not.toContain('behind it')
  })

  it('SEAL of something hidden in the cube before the door opens the room, as your tap', async () => {
    const loose = await hideInside('there before')
    const door = await sealDoor()
    expect(isOpen(door)).toBe(false)
    expect(await S().sealIntoRoom(door.eventId, [loose.eventId])).toBeNull()
    await vi.waitFor(() => expect(isOpen(door)).toBe(true))
    expect(worldTexts()).toContain('there before')
  })

  it('a slow relay does not hold SEAL: it lets go while the room is still on the way, and what comes late lands between writes', async () => {
    const loose = await hideInside('there before')
    const door = await sealDoor()
    relay.slowMs = 150
    setRoomFillWaitForTests(20)
    try {
      expect(await S().sealIntoRoom(door.eventId, [loose.eventId])).toBeNull()
      // Let go before the room's fetch came back; the door is open already, and what was sealed shows from your rows.
      expect(relay.out).toBeGreaterThan(0)
      expect(isOpen(door)).toBe(true)
      expect(worldTexts()).toContain('there before')
      // A placement into the room straight after, while the fetch is still out: neither is lost.
      const next = await hideInside('placed straight after')
      expect(next.room).toEqual({ doorId: door.eventId })
      await vi.waitFor(() => expect(relay.out).toBe(0), { timeout: 5000 })
      await settled()
      expect(worldTexts()).toEqual(expect.arrayContaining(['there before', 'placed straight after']))
      expect(S().mine.filter((d) => d.room?.doorId === door.eventId).map((d) => d.text).sort()).toEqual(['placed straight after', 'there before'])
    } finally {
      relay.slowMs = 0
      setRoomFillWaitForTests(3000)
    }
    // And after a reload it is still open, as you left it.
    reload()
    expect(isOpen(door)).toBe(true)
    expect(await buttonsOn(door.eventId)).toEqual(['CLOSE'])
  })

  it('CONVERT TO DOOR opens the new room, so what the chest held shows where it stands', async () => {
    S().startDeployChest({ name: 'Box', lock: { pubkey: lock.itemPubkey, label: lock.name }, requires: '', contents: [{ kind: 'message', text: 'was in the box' }] })
    S().setDeployHeight(HEIGHT)
    await S().deploy()
    expect(S().deployError).toBeNull()
    S().cancelDeploy()
    const chest = S().mine.find((d) => d.type === 'chest')!
    expect(await S().convertToDoor(chest.eventId)).toBeNull()
    const door = S().mine.find((d) => d.chest?.door !== undefined)!
    expect(isOpen(door)).toBe(true)
    expect(worldTexts()).toContain('was in the box')
  })
})

