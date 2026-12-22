/**
 * auroras.test.ts - the Aurora in play (store/useAuroras.ts), everything it reaches stubbed (setAuroraDeps): no relay,
 * no signer but a test key, no bag code. Placing only near where you stand, and only with one free; placing again in
 * the same room re-using the entry with a new placement time; one colour change a minute; a pick-up marked out, never
 * deleted; a room's Auroras read from its bags, the first seen, your own over it, mutes passing one over, and another
 * owner's change held to its minute.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const relay = vi.hoisted(() => ({ queryChecked: vi.fn() }))
vi.mock('../../lib/relay', async (orig) => ({ ...(await orig<typeof import('../../lib/relay')>()), queryChecked: relay.queryChecked }))

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { auroraTemplate, roomBaseOf } from '../../lib/aurora/auroraEntry'
import { auroraMuteKey } from '../../lib/muteList'
import { resetOwnAurorasForTest } from '../auroraOwn'
import {
  NONE_LEFT, TOO_FAR, aurorasFree, enterRoom, evaluateNowForTest, onRoomBags, ownAuroraStandingAt, pickUpAurora, placeAurora, recolourAurora,
  resetAurorasForTest, setAuroraDeps, takeBag, tickGateForTest, toggleAurora, useAuroras, type AuroraDeps,
} from '../useAuroras'

const MY_SK = generateSecretKey()
const ME = getPublicKey(MY_SK)
const A_SK = generateSecretKey()
const B_SK = generateSecretKey()
const A = getPublicKey(A_SK)
const B = getPublicKey(B_SK)
const LOOKUP = '7'.repeat(64)
const KEY = new Uint8Array(32).fill(9)
const BASE: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
const HEAD: Position = { x: BASE.x + 100n, y: BASE.y + 100n, z: BASE.z + 100n }
const T0 = 1_795_000_000_000

let now = T0
let mutes: { pubkeys: Set<string>; auroras: Set<string> } = { pubkeys: new Set(), auroras: new Set() }
const opened = new Map<string, unknown[]>()
const write = vi.fn(async (_e: NostrEvent, _k: Uint8Array, _l: string, _p: unknown) => ({ published: true }))

const nowS = (): number => Math.floor(now / 1000)
const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await Promise.resolve() }

/** Someone's bag of this room holding their Aurora entry. */
function bagOf(sk: Uint8Array, color: string, placed: number, createdAt = placed, out = false): NostrEvent {
  const entry = finalizeEvent(auroraTemplate({ at: { x: BASE.x + 5n, y: BASE.y + 6n, z: BASE.z + 7n }, plane: 0, color, placed, createdAt, out }), sk) as NostrEvent
  const bag = finalizeEvent({ kind: 33330, created_at: createdAt + 1, content: 'sealed', tags: [['d', LOOKUP]] }, sk) as NostrEvent
  opened.set(bag.id, [entry])
  return bag
}

beforeEach(() => {
  now = T0
  mutes = { pubkeys: new Set(), auroras: new Set() }
  opened.clear()
  write.mockClear()
  resetAurorasForTest()
  resetOwnAurorasForTest()
  setAuroraDeps({
    now: () => now,
    me: () => ME,
    head: () => HEAD,
    sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent,
    write,
    regionKey: async () => ({ key: KEY, lookupId: LOOKUP }),
    readBags: async () => ({ events: [], answered: true }),
    subscribeBags: () => () => {},
    openBag: async (bag) => opened.get(bag.id) ?? [],
    verify: () => true,
    mutes: () => mutes,
    storage: null,
  })
})

afterEach(() => { resetAurorasForTest(); setAuroraDeps(null) })

describe('the room handed on to the gravity wells', () => {
  /** Entering a room: what the wells hear about the relays having answered. */
  async function heardIn(lookupId: string, read: AuroraDeps['readBags'] | undefined): Promise<boolean[]> {
    const heard: boolean[] = []
    const off = onRoomBags((r) => { if (r) heard.push(r.answered) })
    setAuroraDeps({ now: () => now, me: () => ME, head: () => HEAD, ...(read ? { readBags: read } : {}), subscribeBags: () => () => {}, openBag: async () => [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId, key: KEY, base: BASE })
    await flush()
    off()
    return heard
  }

  it('says the relays have answered only once they have, with nothing there too', async () => {
    expect(await heardIn('8'.repeat(64), () => new Promise(() => {}))).toEqual([false])
    expect((await heardIn('9'.repeat(64), async () => ({ events: [], answered: true }))).at(-1)).toBe(true)
  })

  it('through the app\'s own read: the main relay silent, or asking to be signed in to, has not answered', async () => {
    for (const [n, trouble] of (['auth', 'unreachable', null] as const).entries()) {
      relay.queryChecked.mockResolvedValueOnce({ events: [], trouble })
      const heard = await heardIn(String(n + 1).repeat(64), undefined)
      expect(relay.queryChecked).toHaveBeenCalledTimes(n + 1)
      expect(heard.includes(true)).toBe(trouble === null)
    }
  })
})

describe('placing yours (§8.8.3, §8.8.6)', () => {
  it('only near where you stand: 16 gibsons on each axis', async () => {
    expect(placeAurora({ ...HEAD, x: HEAD.x + 17n }, 0, HEAD, 1)).toBe(TOO_FAR)
    expect(placeAurora({ ...HEAD, z: HEAD.z - 17n }, 0, HEAD, 1)).toBe(TOO_FAR)
    expect(placeAurora({ ...HEAD, x: HEAD.x + 16n }, 0, HEAD, 1)).toBeNull()
    await flush()
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('writes one signed 3344 entry into your bag of the room, its placed now, and one fewer is free', async () => {
    const at = { ...HEAD, y: HEAD.y + 2n }
    expect(aurorasFree(1, ME)).toBe(1)
    expect(placeAurora(at, 1, HEAD, 1)).toBeNull()
    await flush()
    const [entry, key, lookupId, place] = write.mock.calls[0]
    expect(entry.kind).toBe(3344)
    expect(entry.pubkey).toBe(ME)
    expect(entry.tags.find((t) => t[0] === 'placed')![1]).toBe(String(nowS()))
    expect(key).toBe(KEY)
    expect(lookupId).toBe(LOOKUP)
    expect(place).toEqual({ at, plane: 1 })
    expect(aurorasFree(1, ME)).toBe(0)
    expect(ownAuroraStandingAt(at, 1)).toBe(LOOKUP)
  })

  it('with none free, nothing; in the room where yours stands, it moves there with a new placement time', async () => {
    placeAurora(HEAD, 0, HEAD, 1)
    await flush()
    now += 5_000
    const there = { ...HEAD, x: HEAD.x + 3n }
    expect(placeAurora(there, 0, HEAD, 1)).toBeNull()
    await flush()
    const second = write.mock.calls[1][0]
    expect(second.tags.find((t) => t[0] === 'placed')![1]).toBe(String(nowS()))
    expect(ownAuroraStandingAt(there, 0)).toBe(LOOKUP)
    expect(ownAuroraStandingAt(HEAD, 0)).toBeNull()
    // Another room needs another one.
    setAuroraDeps({ now: () => now, me: () => ME, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: '8'.repeat(64) }), storage: null })
    const far: Position = { x: HEAD.x + 4096n, y: HEAD.y, z: HEAD.z }
    expect(placeAurora(far, 0, far, 1)).toBe(NONE_LEFT)
  })
})

describe('colour and pick-up (§8.8.6, §8.8.10)', () => {
  it('one change a minute: a sooner one is refused with the seconds left; the change keeps placed', async () => {
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    placeAurora(HEAD, 0, HEAD, 1)
    await flush()
    const placed = write.mock.calls[0][0].tags.find((t) => t[0] === 'placed')![1]
    now += 20_000
    expect(recolourAurora('#00ff00')).toMatch(/^One change a minute\. The next in 40 s\.$/)
    now += 40_000
    expect(recolourAurora('#00ff00')).toBeNull()
    await flush()
    const changed = write.mock.calls[1][0]
    expect(changed.tags.find((t) => t[0] === 'color')![1]).toBe('#00ff00')
    expect(changed.tags.find((t) => t[0] === 'placed')![1]).toBe(placed)
  })

  it('picking up re-publishes the entry marked out, never a deletion, and it is free again', async () => {
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    placeAurora(HEAD, 0, HEAD, 1)
    await flush()
    now += 1_000
    expect(await pickUpAurora()).toBe(true)
    const out = write.mock.calls[1][0]
    expect(out.kind).toBe(3344)
    expect(out.tags).toContainEqual(['status', 'out'])
    expect(write.mock.calls.every(([e]) => e.kind !== 5)).toBe(true)
    expect(aurorasFree(1, ME)).toBe(1)
  })

  it('your own pick-up shows at once, a second after placing: no stone, no sky, never held to the minute (owner, 2026-12-18)', async () => {
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    placeAurora(HEAD, 0, HEAD, 1)
    await flush(); await flush()
    expect(useAuroras.getState().standing.map((a) => a.owner)).toEqual([ME])
    expect(useAuroras.getState().sky).not.toBeNull()
    now += 1_000
    expect(await pickUpAurora()).toBe(true)
    await flush(); await flush()
    expect(useAuroras.getState().standing).toEqual([])
    expect(useAuroras.getState().sky).toBeNull()
    expect(useAuroras.getState().seen).toBeNull()
    expect(ownAuroraStandingAt(HEAD, 0)).toBeNull()
    // Both were your own hand: the sky answers each in 5 s (scene/AuroraSky.tsx reads `acted`), not a change's 60.
    expect(useAuroras.getState().acted).toBe(2)
  })

  it('`acted` goes up in the very step that shows your own placing and your own pick-up, not before', async () => {
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush()
    const steps: Array<{ acted: number; sky: string | null }> = []
    const stop = useAuroras.subscribe((st, was) => { if (st.acted !== was.acted) steps.push({ acted: st.acted, sky: st.sky }) })
    placeAurora(HEAD, 0, HEAD, 1)
    await flush(); await flush()
    now += 1_000
    await pickUpAurora()
    await flush(); await flush()
    stop()
    // One step each, and each already carries its sky: yours on, then off.
    expect(steps).toHaveLength(2)
    expect(steps[0].acted).toBe(1)
    expect(steps[0].sky).not.toBeNull()
    expect(steps[1]).toEqual({ acted: 2, sky: null })
  })

  it('a signer that takes 20 s: nothing counts until it has signed, then the one step', async () => {
    let sign: (() => void) | null = null
    setAuroraDeps({ now: () => now, me: () => ME, head: () => HEAD, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), subscribeBags: () => () => {}, openBag: async (bag: NostrEvent) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null, readBags: async () => ({ events: [], answered: true }), sign: (t) => new Promise<NostrEvent>((res) => { sign = () => res(finalizeEvent(t, MY_SK) as NostrEvent) }) })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush()
    placeAurora(HEAD, 0, HEAD, 1)
    await flush(); await flush()
    now += 20_000
    expect(useAuroras.getState().acted).toBe(0)
    expect(useAuroras.getState().sky).toBeNull()
    sign!()
    await flush(); await flush()
    expect(useAuroras.getState().acted).toBe(1)
    expect(useAuroras.getState().sky).not.toBeNull()
  })

  it('a signer that refuses, and a placing in another room: no quick fade is owed', async () => {
    setAuroraDeps({ now: () => now, me: () => ME, head: () => HEAD, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), subscribeBags: () => () => {}, openBag: async (bag: NostrEvent) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null, readBags: async () => ({ events: [], answered: true }), sign: async () => { throw new Error('refused') } })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush()
    placeAurora(HEAD, 0, HEAD, 1)
    await flush(); await flush()
    expect(useAuroras.getState().acted).toBe(0)
    // Signed, but for a room you do not stand in (its key is another's).
    const OTHER = '8'.repeat(64)
    setAuroraDeps({ now: () => now, me: () => ME, head: () => HEAD, write, subscribeBags: () => () => {}, openBag: async (bag: NostrEvent) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null, readBags: async () => ({ events: [], answered: true }), sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, regionKey: async () => ({ key: KEY, lookupId: OTHER }) })
    const there = { x: HEAD.x + 10n, y: HEAD.y + 4096n, z: HEAD.z }
    placeAurora(there, 0, { x: there.x, y: there.y - 5n, z: there.z }, 1)
    await flush(); await flush()
    expect(write).toHaveBeenCalledTimes(1)
    expect(useAuroras.getState().acted).toBe(0)
    // And a later read of this room (another's bag in) owes none either.
    await evaluateNowForTest()
    expect(useAuroras.getState().acted).toBe(0)
  })

  it('another\'s change right after your own act still waits its minute, and its step is not yours', async () => {
    const s = nowS()
    let bags = [bagOf(A_SK, '#ff0000', s - 100)]
    let push: ((ev: NostrEvent) => void) | null = null
    setAuroraDeps({ readBags: async () => ({ events: bags, answered: true }), subscribeBags: (_l, _s, on) => { push = on; return () => {} }, now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush(); await flush()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    // Yours placed, then picked up: theirs is the sky again, and both steps were your hand's.
    now += 1_000
    placeAurora(HEAD, 0, HEAD, 1)
    await flush(); await flush()
    now += 1_000
    await pickUpAurora()
    await flush(); await flush()
    expect(useAuroras.getState().acted).toBe(2)
    expect(useAuroras.getState().sky).toBe('#ff0000')
    // A second later they change colour: held, as any change of theirs inside their minute.
    now += 1_000
    const changed = bagOf(A_SK, '#00ff00', s - 100, nowS())
    bags = [changed]
    push!(changed)
    await evaluateNowForTest()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    expect(useAuroras.getState().acted).toBe(2)
    now += 60_000
    tickGateForTest()
    expect(useAuroras.getState().sky).toBe('#00ff00')
    // Not your hand: `acted` is as it was, so the sky takes a change's 60 s (lib/aurora/auroraSky.ts skyFadeMs).
    expect(useAuroras.getState().acted).toBe(2)
  })

  it('yours picked up from under another\'s: theirs is the sky at once', async () => {
    const s = nowS()
    const ba = bagOf(A_SK, '#ff0000', s - 100)
    setAuroraDeps({ readBags: async () => ({ events: [ba], answered: true }), now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), subscribeBags: () => () => {}, openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush(); await flush()
    placeAurora(HEAD, 0, HEAD, 1)
    await flush(); await flush()
    expect(useAuroras.getState().seen).toBe(ME)
    now += 2_000
    expect(await pickUpAurora()).toBe(true)
    await flush(); await flush()
    expect(useAuroras.getState().seen).toBe(A)
    expect(useAuroras.getState().sky).toBe('#ff0000')
    expect(useAuroras.getState().standing.map((a) => a.owner)).toEqual([A])
  })

  it('a write that fails leaves the entry as it was', async () => {
    write.mockRejectedValueOnce(new Error('No relay took the bag.'))
    placeAurora(HEAD, 0, HEAD, 1)
    await flush()
    expect(aurorasFree(1, ME)).toBe(1)
  })
})

describe('the room\'s sky (§8.8.7, §8.8.8)', () => {
  it('shows the first placed; a mute of the owner or of the Aurora passes it over; the toggle sets it aside', async () => {
    const s = nowS()
    const ba = bagOf(A_SK, '#ff0000', s - 100)
    const bb = bagOf(B_SK, '#0000ff', s - 50)
    setAuroraDeps({ readBags: async () => ({ events: [ba, bb], answered: true }), now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), subscribeBags: () => () => {}, openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush(); await flush()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    expect(useAuroras.getState().seen).toBe(A)
    expect(useAuroras.getState().standing.map((a) => a.owner).sort()).toEqual([A, B].sort())
    mutes = { pubkeys: new Set([A]), auroras: new Set() }
    await evaluateNowForTest()
    expect(useAuroras.getState().sky).toBe('#0000ff')
    mutes = { pubkeys: new Set(), auroras: new Set([auroraMuteKey(A, LOOKUP)]) }
    await evaluateNowForTest()
    expect(useAuroras.getState().sky).toBe('#0000ff')
    mutes = { pubkeys: new Set(), auroras: new Set() }
    await evaluateNowForTest()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    toggleAurora(A)
    expect(useAuroras.getState().sky).toBe('#0000ff')
    toggleAurora(A)
    expect(useAuroras.getState().sky).toBe('#ff0000')
  })

  it('yours is always yours to see', async () => {
    const s = nowS()
    const ba = bagOf(A_SK, '#ff0000', s - 100)
    setAuroraDeps({ readBags: async () => ({ events: [ba], answered: true }), now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), subscribeBags: () => () => {}, openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush(); await flush()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    placeAurora(HEAD, 0, HEAD, 1)
    await flush(); await flush()
    expect(useAuroras.getState().seen).toBe(ME)
  })

  it('another owner\'s change waits its minute, then shows', async () => {
    const s = nowS()
    let bags = [bagOf(A_SK, '#ff0000', s - 100)]
    let push: ((ev: NostrEvent) => void) | null = null
    setAuroraDeps({ readBags: async () => ({ events: bags, answered: true }), subscribeBags: (_l, _s, on) => { push = on; return () => {} }, now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush(); await flush()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    now += 10_000
    const changed = bagOf(A_SK, '#00ff00', s - 100, nowS())
    bags = [changed]
    push!(changed)
    await evaluateNowForTest()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    now += 60_000
    tickGateForTest()
    expect(useAuroras.getState().sky).toBe('#00ff00')
  })

  it('an owner met before but gone from a later read has none: their sky fades out', async () => {
    const s = nowS()
    let push: ((ev: NostrEvent) => void) | null = null
    setAuroraDeps({ readBags: async () => ({ events: [bagOf(A_SK, '#ff0000', s - 100)], answered: true }), subscribeBags: (_l, _s, on) => { push = on; return () => {} }, now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush(); await flush()
    expect(useAuroras.getState().sky).toBe('#ff0000')
    // A's newer bag no longer holds the entry (rewritten without it): not a pick-up, simply absent.
    now += 61_000
    const without = finalizeEvent({ kind: 33330, created_at: nowS(), content: 'sealed', tags: [['d', LOOKUP]] }, A_SK) as NostrEvent
    opened.set(without.id, [finalizeEvent({ kind: 3330, created_at: nowS(), content: 'a shard', tags: [] }, A_SK)])
    push!(without)
    await evaluateNowForTest()
    expect(useAuroras.getState().sky).toBeNull()
    expect(useAuroras.getState().standing).toEqual([])
  })

  it('a room\'s first read finding yours picked up never holds back placing it again', async () => {
    const s = nowS()
    const mine = bagOf(MY_SK, '#3a2fd0', s - 300, s - 200, true)
    setAuroraDeps({ readBags: async () => ({ events: [mine], answered: true }), now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), subscribeBags: () => () => {}, openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    await flush(); await flush()
    expect(useAuroras.getState().sky).toBeNull()
    now += 3_000
    expect(placeAurora(HEAD, 0, HEAD, 1)).toBeNull()
    await flush(); await flush()
    expect(useAuroras.getState().seen).toBe(ME)
    expect(useAuroras.getState().sky).toBe('#3a2fd0')
  })

  it('a room\'s read runs once at a time, and stops when the room is left', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    const alives: Array<() => boolean> = []
    const readBags = vi.fn(async (_l: string, alive: () => boolean) => { alives.push(alive); await held; return { events: [] as NostrEvent[], answered: true } })
    setAuroraDeps({ readBags, now: () => now, me: () => ME, head: () => HEAD, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), subscribeBags: () => () => {}, openBag: async (bag) => opened.get(bag.id) ?? [], verify: () => true, mutes: () => mutes, storage: null })
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    // Entered again while its read runs: the same read, not a second.
    enterRoom({ lookupId: LOOKUP, key: KEY, base: BASE })
    expect(readBags).toHaveBeenCalledTimes(1)
    expect(alives[0]()).toBe(true)
    // Another room: the first read is told to stop before its next page.
    enterRoom({ lookupId: '8'.repeat(64), key: KEY, base: { ...BASE, x: BASE.x + 4096n } })
    expect(alives[0]()).toBe(false)
    release()
    await flush()
  })

  it('an older bag of an author is never taken once a newer was seen', () => {
    const c = { lookupId: LOOKUP, bags: new Map<string, NostrEvent>() }
    const newer = bagOf(A_SK, '#ff0000', 1000, 2000)
    const older = bagOf(A_SK, '#00ff00', 1000, 1500)
    expect(takeBag(c, newer)).toBe(true)
    expect(takeBag(c, older)).toBe(false)
  })
})
