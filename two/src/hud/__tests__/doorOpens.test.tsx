/**
 * doorOpens.test.tsx: OPEN on a door, by its real button (his ruling, 2026-10-30:
 * "OPEN closes the modal", the door decodes away, "WALK passes at once"). The relay
 * here never answers until told to, so nothing of the door's opening may wait on it.
 * A room that does not come back is said in a toast, since the card has gone
 * (§3.7.3). No network.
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

const relay = vi.hoisted(() => ({ answer: null as null | ((events: unknown[]) => void), asked: 0, events: [] as unknown[], hold: false }))
// The card's one shared canvas lives outside the card (scene/CardSpin), and nothing here draws.
vi.mock('../../scene/CardSpin', () => ({ CardSpin: () => null }))
vi.mock('../../lib/relay', () => ({
  // The backup relay's sign-in line (RelayTrouble BackupTrouble): signed in.
  onAuthChange: () => () => {},
  signInFailed: () => false,
  publishMany: vi.fn(async () => ({ ok: true })),
  query: vi.fn(() => { relay.asked++; return relay.hold ? new Promise((r) => { relay.answer = r }) : Promise.resolve(relay.events) }),
  queryAny: vi.fn(async () => []),
  queryAnyChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryChecked: vi.fn(async () => ({ events: [], trouble: null })),
  queryEach: vi.fn(async () => []),
  relaySet: () => ['wss://relay.test'],
}))
vi.mock('../../scene/ShardSpin', () => ({ ShardSpin: () => null }))

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { bytesToHex, hexToBytes, type NostrEvent } from '../../lib/events'
import { forgeKey, sealEntries } from '../../lib/chests'
import { HIDDEN_KIND, bagTemplate, chestInnerTemplate, chestItemOf, messageInnerTemplate, rumorOf, type BagEntry, type Hidden } from '../../lib/hidden'
import { ROOM_BAG_SETTINGS, newDoorSecret, roomEntries, roomKey, roomLookupId } from '../../lib/doors'
import { regionKeyOffThread } from '../../lib/regionKeyOffThread'
import { encryptForRegion } from '../../lib/shardCrypto'
import type { Position } from '../../lib/space'
import { mount, settled } from '../../test/elementRoot'
import { doorSecretOnlySaid, resetDoorSecrets } from '../../store/rooms'
import { useCyberspace } from '../../store/useCyberspace'
import { standAt } from '../../test/standAt'
import { useInventory } from '../../store/useInventory'
import { openedByHand, resetOpenedChests } from '../../store/useOpenedChests'
import { useShards } from '../../store/useShards'
import { useToast } from '../../store/useToast'
import { setDrawnLooks } from '../../store/useOpenCeremony'
import { doorWallKey, wallItems } from '../../store/walkWalls'
import { SecretModal } from '../SecretModal'

const hider = generateSecretKey()
const AT: Position = { x: (1n << 40n) + 0x35n, y: (1n << 39n) + 0x12n, z: (1n << 38n) + 0x2an }
const T = 1_800_000_000
const me = (): string => useCyberspace.getState().identity.pubkey

async function door(text = 'behind it'): Promise<{ lock: ReturnType<typeof forgeKey>; found: Hidden; room: NostrEvent }> {
  const lock = forgeKey('Silver Key')
  const held = finalizeEvent({ kind: 3340, created_at: T, content: '', tags: [] }, hider) as NostrEvent
  useInventory.getState().holdForged(held, lock, { lookupId: 'e'.repeat(64), bagId: 'f'.repeat(64), at: { x: '0', y: '0', z: '0' }, plane: 1, height: 3 })
  const secret = newDoorSecret()
  const sealed = sealEntries(roomEntries(secret) as BagEntry[], lock.itemPubkey)
  const t = chestInnerTemplate({ name: 'North Door', lockPubkey: lock.itemPubkey, senderPubkey: sealed.senderPubkey, requires: '', payload: sealed.payload }, AT, 1, T)
  t.tags.splice(t.tags.length - 1, 0, ['door', '3'])
  const event = finalizeEvent(t, hider) as NostrEvent
  const bagKey = (await regionKeyOffThread(AT, 3, 20)).key
  const key = roomKey(bagKey, hexToBytes(secret))
  const room = finalizeEvent(await bagTemplate([rumorOf(messageInnerTemplate(text, AT, 1, T), event.pubkey)], key, roomLookupId(key), 3, T, HIDDEN_KIND, ROOM_BAG_SETTINGS), hider) as NostrEvent
  return { lock, room, found: { eventId: event.id, inner: event, keyHex: bytesToHex(bagKey), bagId: 'f'.repeat(64), lookupId: 'e'.repeat(64), author: event.pubkey, at: AT, plane: 1, height: 3, createdAt: T, type: 'chest', chest: chestItemOf(event)! } }
}

beforeEach(() => {
  standAt(AT, 1)
  relay.answer = null
  relay.asked = 0
  relay.events = []
  relay.hold = false
  localStorage.removeItem('onosendai:door-secrets')
  localStorage.removeItem('onosendai:door-secrets-only-said')
  localStorage.removeItem('onosendai:chests-opened')
  resetDoorSecrets()
  resetOpenedChests()
  useToast.getState().dismiss()
  useInventory.setState({ owner: me(), items: {}, storage: 'memory' })
  useShards.setState({ mine: [], discovered: {}, deleted: {}, selectedSecret: null, curated: null })
})

describe('OPEN on a door', () => {
  it('opens at once while the relay says nothing: remembered, the card gone, WALK through; the room comes when it comes', async () => {
    relay.hold = true
    const { found, room } = await door()
    useShards.setState({ discovered: { [found.eventId]: found }, selectedSecret: found.eventId })
    expect(wallItems(1).map((w) => w.key)).toContain(doorWallKey(found.eventId))
    // Drawn in the scene: the card yields to it (scene/ChestLooks).
    setDrawnLooks([found.eventId])
    const card = await mount(<SecretModal />)
    await card.press(/^OPEN$/)
    await settled()
    // The relay was asked, and has not answered.
    await vi.waitFor(() => expect(relay.answer).not.toBeNull())
    expect(openedByHand(me(), found.eventId, found.chest!.lockPubkey)).toBe(true)
    expect(useShards.getState().selectedSecret).toBeNull()
    expect(wallItems(1).map((w) => w.key)).not.toContain(doorWallKey(found.eventId))
    expect(Object.values(useShards.getState().discovered).some((h) => h.room)).toBe(false)
    relay.answer!([room])
    await vi.waitFor(() => expect(Object.values(useShards.getState().discovered).some((h) => h.room)).toBe(true))
    expect(useToast.getState().toast).toBeNull()
    await card.unmount()
  })

  it('says in a toast when the room does not come back: not found is not empty (§3.7.3)', async () => {
    const { found } = await door()
    useShards.setState({ discovered: { [found.eventId]: found }, selectedSecret: found.eventId })
    const card = await mount(<SecretModal />)
    await card.press(/^OPEN$/)
    await vi.waitFor(() => expect(useToast.getState().toast?.label).toBe('THE ROOM COULD NOT BE RETRIEVED'))
    expect(openedByHand(me(), found.eventId, found.chest!.lockPubkey)).toBe(true)
    await card.unmount()
  })

  it('says so too when the relay fails outright, and the door stays open', async () => {
    const { query } = await import('../../lib/relay')
    vi.mocked(query).mockRejectedValueOnce(new Error('every relay fell over'))
    const { found } = await door()
    useShards.setState({ discovered: { [found.eventId]: found }, selectedSecret: found.eventId })
    const card = await mount(<SecretModal />)
    await card.press(/^OPEN$/)
    await vi.waitFor(() => expect(useToast.getState().toast?.label).toBe('THE ROOM COULD NOT BE RETRIEVED'))
    expect(openedByHand(me(), found.eventId, found.chest!.lockPubkey)).toBe(true)
    await card.unmount()
  })

  it('a room bag the relays hold that does not open with its key is said as unreadable, not as missing, and the door stays open', async () => {
    const { found, room } = await door()
    const d = room.tags.find((t) => t[0] === 'd')![1]
    const ct = await encryptForRegion(generateSecretKey(), '[]')
    relay.events = [finalizeEvent({ kind: HIDDEN_KIND, created_at: T + 1, content: '', tags: [['d', d], ['encrypted', 'aes-256-gcm', ct], ['version', '2']] }, hider)]
    useShards.setState({ discovered: { [found.eventId]: found }, selectedSecret: found.eventId })
    const card = await mount(<SecretModal />)
    await card.press(/^OPEN$/)
    await vi.waitFor(() => expect(useToast.getState().toast?.label).toBe('THE ROOM WILL NOT OPEN'))
    expect(useToast.getState().toast?.meta).toBe('North Door is open. The room behind it is unreadable.')
    expect(openedByHand(me(), found.eventId, found.chest!.lockPubkey)).toBe(true)
    await card.unmount()
  })

  it('two secrets at one height: the door opened only by the other gives its own OPEN once its key is held, and its room comes', async () => {
    const a = await door('behind the first')
    const b = await door('behind the second')
    // Only a's key: door() holds the same event each time, so b's is not held yet.
    useShards.setState({ discovered: { [a.found.eventId]: a.found, [b.found.eventId]: b.found }, selectedSecret: a.found.eventId })
    relay.events = [a.room]
    const first = await mount(<SecretModal />)
    await first.press(/^OPEN$/)
    await settled()
    await first.unmount()
    // As §3.7.5 says it is open too, and with no key here there is nothing to press.
    expect(openedByHand(me(), b.found.eventId, b.found.chest!.lockPubkey)).toBe(true)
    expect(doorSecretOnlySaid(me(), b.found.eventId)).toBe(true)
    useShards.setState({ selectedSecret: b.found.eventId })
    const shut = await mount(<SecretModal />)
    expect(shut.buttons(/^OPEN$/)).toEqual([])
    await shut.unmount()
    // Its key comes.
    const held = finalizeEvent({ kind: 3340, created_at: T, content: b.lock.itemPubkey, tags: [] }, hider) as NostrEvent
    useInventory.getState().holdForged(held, b.lock, { lookupId: 'e'.repeat(64), bagId: 'f'.repeat(64), at: { x: '0', y: '0', z: '0' }, plane: 1, height: 3 })
    relay.events = [b.room]
    const card = await mount(<SecretModal />)
    await card.press(/^OPEN$/)
    await vi.waitFor(() => expect(Object.values(useShards.getState().discovered).some((h) => h.room?.doorId === b.found.eventId)).toBe(true))
    expect(doorSecretOnlySaid(me(), b.found.eventId)).toBe(false)
    expect(doorSecretOnlySaid(me(), a.found.eventId)).toBe(false)
    // Both rooms stand: neither was lost to the other's secret.
    const texts = Object.values(useShards.getState().discovered).filter((h) => h.room).map((h) => h.text)
    expect(texts).toEqual(expect.arrayContaining(['behind the first', 'behind the second']))
    await card.unmount()
  })
})
