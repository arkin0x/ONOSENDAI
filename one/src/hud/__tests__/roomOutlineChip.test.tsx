/**
 * roomOutlineChip.test.tsx: a room's outline breathes when its door opens, by
 * the door card's real OPEN; the ROOM chip shows while you stand in it, SHOW
 * breathes it again, and it goes when you step out or close the door; in VIEW
 * the room you stand in is a faint outline the whole time, crisp, with no
 * bloom (owner, 2026-12-02). No network.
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

vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))
vi.mock('../../lib/relay', () => ({
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(async () => []),
  queryAny: vi.fn(async () => []),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { OneFactor, ZeroFactor, type LineBasicMaterial, type LineSegments, type Object3D } from 'three'
import { bytesToHex, type NostrEvent } from '../../lib/events'
import { forgeKey, sealEntries } from '../../lib/chests'
import { chestInnerTemplate, chestItemOf, type BagEntry, type Hidden } from '../../lib/hidden'
import { newDoorSecret, roomEntries, roomKeyOf } from '../../lib/doors'
import { regionKeyOffThread } from '../../lib/regionKeyOffThread'
import { BREATH_MS, BREATH_PEAK, VIEW_FAINT } from '../../lib/roomOutline'
import type { Position } from '../../lib/space'
import { mount, settled } from '../../test/elementRoot'
import { r3fRoot } from '../../test/r3fRoot'
import { closeDoor, resetDoorSecrets } from '../../store/rooms'
import { useBuilder } from '../../store/useBuilder'
import { useCyberspace } from '../../store/useCyberspace'
import { useInventory } from '../../store/useInventory'
import { resetOpenedChests } from '../../store/useOpenedChests'
import { breatheRoom, useRoomOutline } from '../../store/useRoomOutline'
import { useRegion } from '../../store/useRegion'
import { useShards } from '../../store/useShards'
import { useToast } from '../../store/useToast'
import { setDrawnLooks } from '../../store/useOpenCeremony'
import { RoomOutline, drawnByBuilder } from '../../scene/RoomOutline'
import { RoomChip } from '../RoomChip'
import { SecretModal } from '../SecretModal'

const hider = generateSecretKey()
const AT: Position = { x: (1n << 40n) + 0x35n, y: (1n << 39n) + 0x12n, z: (1n << 38n) + 0x2an }
/** Outside the door's h3 room, a little way off. */
const AWAY: Position = { x: AT.x + 64n, y: AT.y, z: AT.z }
const T = 1_800_000_000
const me = (): string => useCyberspace.getState().identity.pubkey

async function door(height = 3): Promise<Hidden> {
  const lock = forgeKey('Silver Key')
  const held = finalizeEvent({ kind: 3340, created_at: T, content: '', tags: [] }, hider) as NostrEvent
  useInventory.getState().holdForged(held, lock, { lookupId: 'e'.repeat(64), bagId: 'f'.repeat(64), at: { x: '0', y: '0', z: '0' }, plane: 1, height: 3 })
  const sealed = sealEntries(roomEntries(newDoorSecret()) as BagEntry[], lock.itemPubkey)
  const t = chestInnerTemplate({ name: 'North Door', lockPubkey: lock.itemPubkey, senderPubkey: sealed.senderPubkey, requires: '', payload: sealed.payload }, AT, 1, T)
  t.tags.splice(t.tags.length - 1, 0, ['door', String(height)])
  const event = finalizeEvent(t, hider) as NostrEvent
  const bagKey = (await regionKeyOffThread(AT, height, 20)).key
  return { eventId: event.id, inner: event, keyHex: bytesToHex(bagKey), bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: event.pubkey, at: AT, plane: 1, height, createdAt: T, type: 'chest', chest: chestItemOf(event)! }
}

/** OPEN on the door's card, as a tap does. */
async function openIt(found: Hidden): Promise<void> {
  useShards.setState({ discovered: { [found.eventId]: found }, selectedSecret: found.eventId })
  setDrawnLooks([found.eventId])
  const card = await mount(<SecretModal />)
  await card.press(/^OPEN$/)
  await settled()
  await card.unmount()
}

function standAt(p: Position): void {
  useCyberspace.setState({ position: p, headPlane: 1, anchor: p, anchorPlane: 1, cursor: p })
}

beforeEach(() => {
  localStorage.removeItem('onosendai:door-secrets')
  localStorage.removeItem('onosendai:door-secrets-only-said')
  localStorage.removeItem('onosendai:chests-opened')
  resetDoorSecrets()
  resetOpenedChests()
  useToast.getState().dismiss()
  useRoomOutline.setState({ breath: null })
  useBuilder.setState({ active: false })
  useRegion.setState({ active: false })
  useCyberspace.setState({ focus: null, exploreIndex: null, scaleExp: 0 })
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useShards.setState({ mine: [], discovered: {}, deleted: {}, selectedSecret: null, curated: null })
  standAt(AWAY)
})

describe('OPEN on a door', () => {
  it('breathes its room once, from the tap', async () => {
    const found = await door()
    const before = performance.now()
    await openIt(found)
    const b = useRoomOutline.getState().breath
    expect(b?.room.key).toBe(roomKeyOf(found))
    expect(b?.room.height).toBe(3)
    expect(b!.startedAt).toBeGreaterThanOrEqual(before)
  })
})

describe('OPEN after CLOSE', () => {
  it('breathes the room again', async () => {
    const found = await door()
    await openIt(found)
    await closeDoor(found)
    await settled()
    useRoomOutline.setState({ breath: null })
    await openIt(found)
    expect(useRoomOutline.getState().breath?.room.key).toBe(roomKeyOf(found))
  })
})

describe('the ROOM chip', () => {
  it('shows while you stand in the room you opened, SHOW breathes it again, and it goes when you step out', async () => {
    const found = await door()
    await openIt(found)
    const chip = await mount(<RoomChip />)
    // Opened from outside: no chip.
    expect(chip.says('ROOM')).toBe(false)
    standAt(AT)
    await settled()
    expect(chip.says('ROOM · North Door')).toBe(true)
    const first = useRoomOutline.getState().breath!
    await chip.press(/SHOW/)
    const again = useRoomOutline.getState().breath!
    expect(again.seq).toBe(first.seq + 1)
    expect(again.room.key).toBe(roomKeyOf(found))
    expect(again.startedAt).toBeGreaterThanOrEqual(first.startedAt)
    standAt(AWAY)
    await settled()
    expect(chip.says('ROOM')).toBe(false)
    await chip.unmount()
  })

  it('is not there for a room whose door you never opened, and goes when you close the door', async () => {
    const found = await door()
    useShards.setState({ discovered: { [found.eventId]: found } })
    standAt(AT)
    const chip = await mount(<RoomChip />)
    expect(chip.says('ROOM')).toBe(false)
    await chip.unmount()
    await openIt(found)
    const chip2 = await mount(<RoomChip />)
    expect(chip2.says('ROOM')).toBe(true)
    await closeDoor(found)
    await settled()
    expect(chip2.says('ROOM')).toBe(false)
    await chip2.unmount()
  })

  it('stands down in region mode, as the rest of the stack does', async () => {
    const found = await door()
    await openIt(found)
    standAt(AT)
    useRegion.setState({ active: true })
    const chip = await mount(<RoomChip />)
    expect(chip.says('ROOM')).toBe(false)
    await chip.unmount()
  })

  it('stands down in BUILD, where your own rooms show', async () => {
    const found = await door()
    await openIt(found)
    standAt(AT)
    useBuilder.setState({ active: true })
    const chip = await mount(<RoomChip />)
    expect(chip.says('ROOM')).toBe(false)
    await chip.unmount()
  })
})

/** Every outline drawn, as line segments with their material. */
function outlines(root: Object3D): LineBasicMaterial[] {
  const out: LineBasicMaterial[] = []
  root.traverse((o) => { if ((o as LineSegments).isLineSegments) out.push((o as LineSegments).material as LineBasicMaterial) })
  return out
}

describe('the outline in the scene', () => {
  const axes = () => useCyberspace.getState().axes()

  it('in VIEW, while you stand in the room: faint the whole time, crisp (no alpha of its own, so no bloom)', async () => {
    const found = await door()
    await openIt(found)
    useRoomOutline.setState({ breath: null })
    standAt(AT)
    const r = await r3fRoot()
    await r.render(<RoomOutline axes={axes()} />)
    await r.frame()
    expect(outlines(r.state().scene)).toHaveLength(0)
    useCyberspace.setState({ focus: { position: AT, plane: 1, label: 'HERE', view: true, drive: true }, exploreIndex: null })
    await r.render(<RoomOutline axes={axes()} />)
    await r.frame()
    const [m] = outlines(r.state().scene)
    expect(m.opacity).toBeCloseTo(VIEW_FAINT, 6)
    expect(m.visible).toBe(true)
    // The alpha under it written as the tag, whatever was there: never bloomed.
    expect(m.blendSrcAlpha).toBe(ZeroFactor)
    expect(m.blendDstAlpha).toBe(ZeroFactor)
    expect(m.toneMapped).toBe(false)
    // Still: a faint line, no breathing frames (here a whole room, so none anyway).
    // Stepping out of the room: gone.
    standAt(AWAY)
    useCyberspace.setState({ focus: { position: AWAY, plane: 1, label: 'HERE', view: true, drive: true } })
    await r.render(<RoomOutline axes={axes()} />)
    await r.frame()
    expect(outlines(r.state().scene)).toHaveLength(0)
    await r.unmount()
  })

  it('a room too big to draw whole: the outline clipped about you, and a frame on each face it was cut at, coming and going with it', async () => {
    const found = await door(6)
    await openIt(found)
    standAt(AT)
    const room = useRoomOutline.getState().breath!.room
    breatheRoom(room, performance.now() - BREATH_MS / 2)
    const r = await r3fRoot()
    await r.render(<RoomOutline axes={axes()} />)
    // Two frames: the frames read the outline's share from the frame before.
    await r.frame()
    await r.frame()
    const lines = outlines(r.state().scene)
    // The outline and at least one cut face's frame (64 cells across, 25 drawn).
    expect(lines.length).toBeGreaterThan(1)
    const frames = lines.slice(1)
    expect(frames.every((m) => m.opacity > 0)).toBe(true)
    // Kept out of the bloom.
    expect(frames.every((m) => m.blendDstAlpha === OneFactor && m.blendSrcAlpha === ZeroFactor)).toBe(true)
    breatheRoom(room, performance.now() - BREATH_MS - 50)
    await r.render(<RoomOutline axes={axes()} />)
    await vi.waitFor(async () => {
      await r.frame()
      expect(outlines(r.state().scene)).toHaveLength(0)
    })
    await r.unmount()
  })

  it('in BUILD: your own rooms are DoorRooms\' to draw; anyone else\'s still breathes', async () => {
    expect(drawnByBuilder({ key: `${me()}:1:3:0:0:0` }, me(), true)).toBe(true)
    expect(drawnByBuilder({ key: `${me()}:1:3:0:0:0` }, me(), false)).toBe(false)
    const found = await door()
    await openIt(found)
    expect(drawnByBuilder(useRoomOutline.getState().breath!.room, me(), true)).toBe(false)
    useBuilder.setState({ active: true })
    breatheRoom(useRoomOutline.getState().breath!.room, performance.now() - BREATH_MS / 2)
    const r = await r3fRoot()
    await r.render(<RoomOutline axes={axes()} />)
    await r.frame()
    expect(outlines(r.state().scene).length).toBeGreaterThan(0)
    await r.unmount()
  })

  it('breathes: at its peak halfway through, then nothing drawn once it is over', async () => {
    const found = await door()
    await openIt(found)
    standAt(AWAY)
    const room = useRoomOutline.getState().breath!.room
    breatheRoom(room, performance.now() - BREATH_MS / 2)
    const r = await r3fRoot()
    await r.render(<RoomOutline axes={axes()} />)
    await r.frame()
    const [m] = outlines(r.state().scene)
    expect(m.opacity).toBeGreaterThan(BREATH_PEAK * 0.95)
    breatheRoom(room, performance.now() - BREATH_MS - 50)
    await r.render(<RoomOutline axes={axes()} />)
    await r.frame()
    await vi.waitFor(async () => {
      await r.frame()
      expect(outlines(r.state().scene)).toHaveLength(0)
    })
    await r.unmount()
  })
})
