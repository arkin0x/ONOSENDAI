/**
 * auroraSpectate.test.ts - spectating, the room read is the one the person you watch stands in, and the sky is theirs as
 * they see it (owner, 2027-01-01: a spectator far away saw no Aurora over him). Their own Aurora first, unless you muted
 * it or set it aside; back at your head, your own room again. Only the relays and the bag code are stubbed
 * (setAuroraDeps): where the room is comes from the app's own store.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { auroraTemplate, roomBaseOf } from '../../lib/aurora/auroraEntry'
import { resetOwnAurorasForTest } from '../auroraOwn'
import { checkRoom, resetAurorasForTest, roomFocus, setAuroraDeps, toggleAurora, useAuroras } from '../useAuroras'
import { useCyberspace } from '../useCyberspace'

const ME = getPublicKey(generateSecretKey())
const HIM_SK = generateSecretKey(), HIM = getPublicKey(HIM_SK)
const OTHER_SK = generateSecretKey(), OTHER = getPublicKey(OTHER_SK)
/** Your head, and where he stands upside down under his Aurora, 2^40 gibsons away. */
const HEAD: Position = { x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n }
const HIS: Position = { x: HEAD.x + (1n << 40n), y: HEAD.y, z: HEAD.z }
const MY_ROOM = '1'.repeat(64), HIS_ROOM = '2'.repeat(64)
const KEY = new Uint8Array(32).fill(9)
const T0 = 1_795_000_000_000
const nowS = Math.floor(T0 / 1000)

const opened = new Map<string, unknown[]>()
let mutes: { pubkeys: Set<string>; auroras: Set<string> } = { pubkeys: new Set(), auroras: new Set() }
const flush = async (): Promise<void> => { for (let i = 0; i < 10; i++) await Promise.resolve() }

/** Someone's bag of his room holding their Aurora there. */
function bagOf(sk: Uint8Array, color: string, placed: number): NostrEvent {
  const base = roomBaseOf(HIS)
  const entry = finalizeEvent(auroraTemplate({ at: { x: base.x + 5n, y: base.y + 6n, z: base.z + 7n }, plane: 0, color, placed, createdAt: placed, out: false }), sk) as NostrEvent
  const bag = finalizeEvent({ kind: 33330, created_at: placed + 1, content: 'sealed', tags: [['d', HIS_ROOM]] }, sk) as NostrEvent
  opened.set(bag.id, [entry])
  return bag
}

/** His chain as the spectation holds it: one hop, to where he stands. */
const chain = [{ id: 'a'.repeat(64), pubkey: HIM, createdAt: nowS, type: 'hop', name: 'hop', role: 'link', coordHex: '', position: HIS, plane: 0 as const }]
let before: ReturnType<typeof useCyberspace.getState>
function watch(on: boolean): void {
  if (!on) { useCyberspace.setState({ spectate: null, focusChain: before.focusChain, focusStand: before.focusStand } as never); return }
  useCyberspace.setState({
    spectate: { pubkey: HIM, npub: '', events: [], actions: chain, lastActive: nowS, status: 'live', known: null },
    focusChain: () => chain,
    focusStand: (i: number) => chain[i] ?? null,
  } as never)
}

const regionKey = vi.fn(async (at: Position) => ({ key: KEY, lookupId: roomBaseOf(at).x === roomBaseOf(HIS).x ? HIS_ROOM : MY_ROOM }))

beforeEach(() => {
  before = useCyberspace.getState()
  useCyberspace.setState({ position: HEAD, cursor: HEAD, walking: false, standing: null, spectate: null } as never)
  opened.clear()
  mutes = { pubkeys: new Set(), auroras: new Set() }
  regionKey.mockClear()
  resetAurorasForTest()
  resetOwnAurorasForTest()
  // His room holds two Auroras: another owner's, placed first, and his own.
  const bags = [bagOf(OTHER_SK, '#00ff00', nowS - 200), bagOf(HIM_SK, '#8a2be2', nowS - 100)]
  // Where the room is and whom you watch are the app's own (left out here): only the relays and the bags are stubbed.
  setAuroraDeps({
    now: () => T0,
    me: () => ME,
    sign: async () => { throw new Error('nothing is signed here') },
    write: async () => ({ published: false }),
    regionKey,
    readBags: async (lookupId) => ({ events: lookupId === HIS_ROOM ? bags : [], answered: true }),
    subscribeBags: () => () => {},
    openBag: async (bag) => opened.get(bag.id) ?? [],
    verify: () => true,
    mutes: () => mutes,
    storage: null,
  })
})

afterEach(() => {
  watch(false)
  resetAurorasForTest()
  setAuroraDeps(null)
  useCyberspace.setState({ position: before.position, cursor: before.cursor, walking: before.walking, standing: before.standing } as never)
})

describe('the room read while you spectate', () => {
  it('stands where he stands; back at your head without him', () => {
    expect(roomFocus(useCyberspace.getState())).toEqual(HEAD)
    watch(true)
    expect(roomFocus(useCyberspace.getState())).toEqual(HIS)
    watch(false)
    expect(roomFocus(useCyberspace.getState())).toEqual(HEAD)
  })

  it('is his room, and its sky is his own Aurora, not the first placed', async () => {
    watch(true)
    checkRoom()
    await flush(); await flush()
    expect(regionKey).toHaveBeenLastCalledWith(HIS)
    expect(useAuroras.getState().room?.lookupId).toBe(HIS_ROOM)
    expect(useAuroras.getState().standing.map((a) => a.owner).sort()).toEqual([HIM, OTHER].sort())
    expect(useAuroras.getState().sky).toBe('#8a2be2')
    expect(useAuroras.getState().seen).toBe(HIM)
  })

  it('your own mute or the switch passes his over, to the first placed', async () => {
    watch(true)
    checkRoom()
    await flush(); await flush()
    toggleAurora(HIM)
    expect(useAuroras.getState().sky).toBe('#00ff00')
    toggleAurora(HIM)
    expect(useAuroras.getState().sky).toBe('#8a2be2')
  })

  it('ended, your own room again, and its sky (none here)', async () => {
    watch(true)
    checkRoom()
    await flush(); await flush()
    expect(useAuroras.getState().sky).toBe('#8a2be2')
    watch(false)
    checkRoom()
    await flush(); await flush()
    expect(regionKey).toHaveBeenLastCalledWith(HEAD)
    expect(useAuroras.getState().room?.lookupId).toBe(MY_ROOM)
    expect(useAuroras.getState().sky).toBeNull()
  })
})
