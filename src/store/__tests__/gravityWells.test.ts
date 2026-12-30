/**
 * gravityWells.test.ts - gravity wells in play (store/useGravityWells.ts), everything it reaches stubbed
 * (setWellDeps): no relay, no signer but a test key, no bag code, the room's bags handed in as the Auroras' read
 * hands them (takeRoom). Placing near where you stand from held cores, pooled into a step with the rest kept, the
 * cores spent and given back; a picked-up entry re-used; a strength change keeping its placement; a pick-up marked
 * out and never removed; your own changes at once and another owner's held to one a minute, the newest waiting
 * applied; mutes and the switch leaving wells out; at most 64 others' wells; what pulls going into the walk's field.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { bytesToHex, type NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { roomBaseOf } from '../../lib/aurora/auroraEntry'
import { auroraMuteKey } from '../../lib/muteList'
import { WELL_KIND, fieldsOf, placementKey, wellTemplate, type Strength } from '../../lib/gravityWell/wellRules'
import { RAMP_MS } from '../../lib/gravityWell/wellField'
import { TOUR_BUILDS_NOTHING } from '../tourBuilds'
import { BAG_NOT_READ } from '../useShards'
import type { RoomBags } from '../useAuroras'
import { keepRelayWells, mergeOwnWells, ownWellEntries, ownWellsIn, reloadOwnWellsForTest, resetOwnWellsForTest, wellLine, withOwnWells } from '../wellOwn'
import { wellField, wellHold } from '../wellHold'
import {
  NO_CORES, TOO_FAR, WRITE_GAP_MS, beginWellPlacing, flushPendingWells, heldWritesForTest, ownWellStandingAt, pickUpWell,
  placeWell, resetGravityWellsForTest, setWellDeps, setWellSay, runHeldWritesForTest, setWellStrength, startGravityWells,
  takeRoom, tickWellGateForTest, toggleWells, useGravityWells, wellsActive,
} from '../useGravityWells'

const MY_SK = generateSecretKey()
const ME = getPublicKey(MY_SK)
const A_SK = generateSecretKey()
const A = getPublicKey(A_SK)
const B_SK = generateSecretKey()
const B = getPublicKey(B_SK)
const LOOKUP = '7'.repeat(64)
const KEY = new Uint8Array(32).fill(9)
const BASE: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
const HEAD: Position = { x: BASE.x + 100n, y: BASE.y + 100n, z: BASE.z + 100n }
const T0 = 1_795_000_000_000

let now = T0
let clock = 50_000
let cores = 0
let mutes: { pubkeys: Set<string>; wells: Set<string> } = { pubkeys: new Set(), wells: new Set() }
const opened = new Map<string, unknown[]>()
let bags: NostrEvent[] = []
const write = vi.fn(async (_k: Uint8Array, _l: string, _p: unknown): Promise<{ published: boolean; reason?: string }> => ({ published: true }))
let me = ME
const said: string[] = []
/** While set, the signer waits on it: what happens meanwhile is what happens mid-signer. */
let signGate: Promise<void> | null = null
const spend = vi.fn((n: number) => { cores -= n })
const back = vi.fn((n: number) => { cores += n })

const nowS = (): number => Math.floor(now / 1000)
const flush = async (): Promise<void> => { for (let i = 0; i < 30; i++) await Promise.resolve() }
const tag = (e: NostrEvent, n: string): string | undefined => e.tags.find((t) => t[0] === n)?.[1]

function room(): RoomBags {
  return { lookupId: LOOKUP, key: KEY, base: BASE, bags, open: async (bag) => opened.get(bag.id) ?? [], alive: () => true, answered: true }
}
/** The room read again, as the Auroras' read hands it over. */
async function read(): Promise<void> {
  takeRoom(room())
  await flush()
}

/** Someone's bag of this room holding their wells (each: an offset in the room, cores, strength, placed). */
function bagOf(sk: Uint8Array, wells: Array<{ dx: bigint; cores: number; strength: Strength; placed: number; out?: boolean }>, createdAt: number): NostrEvent {
  const entries = wells.map((w) => finalizeEvent(wellTemplate({ at: { x: BASE.x + 50n + w.dx, y: BASE.y + 60n, z: BASE.z + 70n }, plane: 0, cores: w.cores, strength: w.strength, placed: w.placed, createdAt: Math.max(w.placed, createdAt - 1), out: w.out }), sk) as NostrEvent)
  const bag = finalizeEvent({ kind: 33330, created_at: createdAt, content: 'sealed', tags: [['d', LOOKUP]] }, sk) as NostrEvent
  opened.set(bag.id, entries)
  return bag
}
const ownersNow = (): string[] => useGravityWells.getState().owners.map((o) => o.owner)
const wellsOf = (owner: string) => useGravityWells.getState().owners.find((o) => o.owner === owner)?.wells ?? []

beforeEach(() => {
  now = T0
  clock = 50_000
  cores = 0
  mutes = { pubkeys: new Set(), wells: new Set() }
  opened.clear()
  bags = []
  write.mockClear()
  write.mockImplementation(async () => ({ published: true }))
  me = ME
  signGate = null
  said.length = 0
  setWellSay((w) => { said.push(w) })
  spend.mockClear()
  back.mockClear()
  resetGravityWellsForTest()
  resetOwnWellsForTest([ME])
  setWellDeps({
    now: () => now,
    clock: () => clock,
    me: () => me,
    sign: async (t) => { if (signGate) await signGate; return finalizeEvent(t, MY_SK) as NostrEvent },
    write,
    regionKey: async () => ({ key: KEY, lookupId: LOOKUP }),
    room: () => ({ lookupId: LOOKUP, key: KEY, base: BASE }),
    readAgain: () => takeRoom(room()),
    verify: () => true,
    mutes: () => mutes,
    cores: { held: () => cores, testing: () => false, spend, back },
  })
})

afterEach(() => { resetGravityWellsForTest(); setWellDeps(null); setWellSay(null) })

describe('placing yours (§8.12.3, §8.12.4)', () => {
  it('only near where you stand (16 gibsons on each axis), and only with cores held', () => {
    cores = 1
    expect(beginWellPlacing({ ...HEAD, x: HEAD.x + 17n }, 0, HEAD)).toBe(TOO_FAR)
    expect(beginWellPlacing({ ...HEAD, y: HEAD.y - 17n }, 0, HEAD)).toBe(TOO_FAR)
    cores = 0
    expect(beginWellPlacing({ ...HEAD, x: HEAD.x + 16n }, 0, HEAD)).toBe(NO_CORES)
    cores = 3
    expect(beginWellPlacing({ ...HEAD, x: HEAD.x + 16n }, 0, HEAD)).toBeNull()
    expect(useGravityWells.getState().placing).not.toBeNull()
  })

  it('pools held cores into a step: one signed 3345 with exactly the spec tags, the step spent, the rest kept', async () => {
    await read()
    cores = 7
    const at = { ...HEAD, z: HEAD.z + 3n }
    beginWellPlacing(at, 1, HEAD)
    // Seven held reach the step of four; asking for more than is held, or a number that is no step, is refused.
    expect(placeWell(8, '1', HEAD)).toBe(NO_CORES)
    expect(placeWell(3, '1', HEAD)).toBe(NO_CORES)
    expect(placeWell(4, '2', HEAD)).toBeNull()
    await flush()
    expect(spend).toHaveBeenCalledWith(4, false)
    expect(cores).toBe(3)
    expect(write).toHaveBeenCalledTimes(1)
    const [key, lookupId, place] = write.mock.calls[0]
    expect(key).toEqual(KEY)
    expect(lookupId).toBe(LOOKUP)
    expect(place).toEqual({ at, plane: 1 })
    const [entry] = ownWellEntries(ME, LOOKUP)
    expect(entry.kind).toBe(WELL_KIND)
    expect(entry.content).toBe('')
    expect(entry.tags.map((t) => t[0])).toEqual(['version', 'C', 'cores', 'strength', 'placed', '-'])
    expect(tag(entry, 'cores')).toBe('4')
    expect(tag(entry, 'strength')).toBe('2')
    expect(tag(entry, 'placed')).toBe(String(nowS()))
    expect(entry.created_at).toBe(nowS())
    expect(ownWellStandingAt(at, 1)).not.toBeNull()
    expect(useGravityWells.getState().placing).toBeNull()
  })

  it('a signer that refuses spends nothing, and a write that fails gives the cores back and the entries as they were', async () => {
    cores = 2
    setWellDeps({ now: () => now, clock: () => clock, me: () => ME, sign: async () => { throw new Error('no') }, write, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), room: () => ({ lookupId: LOOKUP, key: KEY, base: BASE }), readAgain: () => {}, verify: () => true, mutes: () => mutes, cores: { held: () => cores, testing: () => false, spend, back } })
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    expect(spend).not.toHaveBeenCalled()
    expect(cores).toBe(2)
    const failing = vi.fn(async () => { throw new Error('No relay took it.') })
    setWellDeps({ now: () => now, clock: () => clock, me: () => ME, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write: failing, regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), room: () => ({ lookupId: LOOKUP, key: KEY, base: BASE }), readAgain: () => {}, verify: () => true, mutes: () => mutes, cores: { held: () => cores, testing: () => false, spend, back } })
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    expect(cores).toBe(2)
    expect(ownWellEntries(ME, LOOKUP)).toEqual([])
  })
})

describe('strength and pick-up (§8.12.9)', () => {
  it('a strength change keeps C, cores and placed; a pick-up is the entry marked out, kept, its cores back', async () => {
    await read()
    cores = 1
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(1, '1', HEAD)
    await flush()
    const [placedEntry] = ownWellEntries(ME, LOOKUP)
    now += 5_000
    expect(setWellStrength(LOOKUP, placedEntry.id, '0.5')).toBeNull()
    await flush()
    const [changed] = ownWellEntries(ME, LOOKUP)
    expect(tag(changed, 'strength')).toBe('0.5')
    for (const t of ['C', 'cores', 'placed']) expect(tag(changed, t)).toBe(tag(placedEntry, t))
    expect(changed.created_at).toBe(nowS())
    now += 5_000
    expect(await pickUpWell(LOOKUP, changed.id)).toBe(true)
    const entries = ownWellEntries(ME, LOOKUP)
    expect(entries).toHaveLength(1)
    expect(tag(entries[0], 'status')).toBe('out')
    expect(tag(entries[0], 'placed')).toBe(tag(placedEntry, 'placed'))
    expect(back).toHaveBeenCalledWith(1, false)
    expect(cores).toBe(1)
    expect(wellsOf(ME)).toEqual([])
  })

  it('placing again re-uses a picked-up entry, with a new placement time, rather than adding one', async () => {
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const [first] = ownWellEntries(ME, LOOKUP)
    await pickUpWell(LOOKUP, first.id)
    now += 60_000
    // The pick-up is written when its minute is up; only then is its entry re-used (one still held is not).
    await runHeldWritesForTest()
    beginWellPlacing({ ...HEAD, x: HEAD.x + 4n }, 0, HEAD)
    placeWell(2, '2', HEAD)
    await flush()
    const entries = ownWellEntries(ME, LOOKUP)
    expect(entries).toHaveLength(1)
    expect(tag(entries[0], 'status')).toBeUndefined()
    expect(tag(entries[0], 'placed')).toBe(String(nowS()))
  })

  it('every rewrite of your bag carries all your well entries, picked-up ones too, never removed', async () => {
    cores = 3
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    beginWellPlacing({ ...HEAD, y: HEAD.y + 2n }, 0, HEAD)
    placeWell(1, '1', HEAD)
    await flush()
    const [a] = ownWellEntries(ME, LOOKUP)
    await pickUpWell(LOOKUP, a.id)
    const local = ownWellEntries(ME, LOOKUP)
    expect(local).toHaveLength(2)
    // A rewrite from an older relay copy: this device's set, every other entry kept as it was.
    const other = { kind: 3343, pubkey: ME, id: 'x', created_at: 1, tags: [], content: '', sig: '' }
    const stale = { ...local[1], created_at: 1, id: 'stale' }
    const merged = withOwnWells([other, stale], ME, ownWellsIn(ME, LOOKUP))
    expect(merged).toHaveLength(3)
    expect(merged).toContain(other)
    const ids = (es: readonly { id: string }[]): string[] => es.map((e) => e.id).sort()
    expect(ids(merged.filter((e) => e.kind === WELL_KIND))).toEqual(ids(local))
  })

  it('another device\'s wells are merged in, never dropped: each well\'s newest version, from whichever side has it', async () => {
    // This device: one well, its strength changed since.
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(1, '1', HEAD)
    await flush()
    const [mine] = ownWellEntries(ME, LOOKUP)
    // The relay: an older version of that well, and a well another device of yours placed, newer than anything here.
    const older = finalizeEvent(wellTemplate({ ...fieldsOf(mine)!, strength: '2', createdAt: mine.created_at - 50 }), MY_SK) as NostrEvent
    const otherDevice = finalizeEvent(wellTemplate({ at: { ...HEAD, z: HEAD.z + 3n }, plane: 0, cores: 4, strength: '0.5', placed: mine.created_at + 100, createdAt: mine.created_at + 100 }), MY_SK) as NostrEvent
    const merged = withOwnWells([older, otherDevice], ME, ownWellsIn(ME, LOOKUP)) as NostrEvent[]
    expect(merged.map((e) => e.id).sort()).toEqual([mine.id, otherDevice.id].sort())
    // Read from the room: this device now knows the other device's well too, and its own newer version is kept.
    expect(keepRelayWells(ME, LOOKUP, [older, otherDevice], bytesToHex(KEY))).toBe(true)
    expect(ownWellEntries(ME, LOOKUP).map((e) => e.id).sort()).toEqual([mine.id, otherDevice.id].sort())
    // A well this device re-used for a new placement (its whole line) never comes back from an older copy.
    const row = { entries: [otherDevice], gone: [wellLine(mine)] }
    expect(withOwnWells([older], ME, row).map((e) => (e as NostrEvent).id)).toEqual([otherDevice.id])
  })
})

describe('your writes, once a minute (§8.12.6: a writer SHOULD NOT change one well more often)', () => {
  it('shown at once, written at once the first time; changes within the minute wait, and go as one write of the last', async () => {
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(1, '1', HEAD)
    await flush()
    expect(write).toHaveBeenCalledTimes(1)
    const [e] = ownWellEntries(ME, LOOKUP)
    now += 5_000
    expect(setWellStrength(LOOKUP, e.id, '2')).toBeNull()
    await flush()
    // Here at once: the store and the walk's field.
    expect(wellsOf(ME).map((w) => w.strength)).toEqual(['2'])
    expect(write).toHaveBeenCalledTimes(1)
    now += 5_000
    expect(setWellStrength(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id, '0.5')).toBeNull()
    await flush()
    expect(wellsOf(ME).map((w) => w.strength)).toEqual(['0.5'])
    expect(write).toHaveBeenCalledTimes(1)
    // Not yet: 50 s past the first write.
    now += 40_000
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(1)
    // The minute up: one write, of the last value.
    now += 10_000
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(2)
    expect(ownWellEntries(ME, LOOKUP).map((x) => tag(x, 'strength'))).toEqual(['0.5'])
    expect(ownWellsIn(ME, LOOKUP)?.writtenAt).toBe(nowS())
    // And the next change waits its own minute from that write.
    now += 1_000
    expect(await pickUpWell(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id)).toBe(true)
    expect(write).toHaveBeenCalledTimes(2)
    expect(cores).toBe(2)
    now += 59_000
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(3)
  })
})

describe('a held write is never lost (review of #1345)', () => {
  /** One well placed and written at once; its strength changed within the minute, so that write is held. */
  async function placeThenChange(): Promise<NostrEvent> {
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(1, '1', HEAD)
    await flush()
    expect(write).toHaveBeenCalledTimes(1)
    now += 5_000
    setWellStrength(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id, '2')
    await flush()
    expect(write).toHaveBeenCalledTimes(1)
    const [changed] = ownWellEntries(ME, LOOKUP)
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([changed.id])
    return changed
  }

  it('placed again once the pick-up is out: the re-used line is retired here, so no copy of it stands again', async () => {
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const [standing] = ownWellEntries(ME, LOOKUP)
    now += 5_000
    await pickUpWell(LOOKUP, standing.id)
    const [out] = ownWellEntries(ME, LOOKUP)
    now = T0 + WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
    now += 5_000
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '2', HEAD)
    await flush()
    const [again] = ownWellEntries(ME, LOOKUP)
    expect(ownWellEntries(ME, LOOKUP)).toHaveLength(1)
    expect(ownWellsIn(ME, LOOKUP)?.gone).toEqual([wellLine(standing)])
    // A rewrite from a relay copy still holding that well, standing or picked up: only the new one is carried.
    expect((withOwnWells([standing, out], ME, ownWellsIn(ME, LOOKUP)) as NostrEvent[]).map((e) => e.id)).toEqual([again.id])
    keepRelayWells(ME, LOOKUP, [standing], bytesToHex(KEY))
    expect(ownWellEntries(ME, LOOKUP).map((e) => e.id)).toEqual([again.id])
    expect(cores).toBe(0)
  })

  it('picked up and placed again within one held minute: the pick-up is not re-used, so a standing copy elsewhere is overtaken by it', async () => {
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const [standing] = ownWellEntries(ME, LOOKUP)
    now += 5_000
    await pickUpWell(LOOKUP, standing.id)
    now += 5_000
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '2', HEAD)
    await flush()
    const entries = ownWellEntries(ME, LOOKUP)
    expect(entries).toHaveLength(2)
    expect(entries.filter((e) => tag(e, 'status') === 'out')).toHaveLength(1)
    expect(ownWellsIn(ME, LOOKUP)?.gone).toEqual([])
    // Another device knowing the well only standing: the picked-up version this write carries is newer, so it wins.
    const merged = mergeOwnWells([standing], entries)
    expect(merged.filter((e) => !tag(e, 'status')).map((e) => e.id)).toEqual([entries.find((e) => !tag(e, 'status'))!.id])
    expect(cores).toBe(0)
  })

  it('a picked-up entry only the relays hold is re-used too, so the bag holds no more entries than ever stood at once', async () => {
    await read()
    const outThere = finalizeEvent(wellTemplate({ at: { ...HEAD, z: HEAD.z + 2n }, plane: 0, cores: 1, strength: '1', placed: nowS() - 500, createdAt: nowS() - 400, out: true }), MY_SK) as NostrEvent
    setWellDeps({ now: () => now, clock: () => clock, me: () => me, sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent, write, relayWells: async () => [outThere], regionKey: async () => ({ key: KEY, lookupId: LOOKUP }), room: () => ({ lookupId: LOOKUP, key: KEY, base: BASE }), readAgain: () => takeRoom(room()), verify: () => true, mutes: () => mutes, cores: { held: () => cores, testing: () => false, spend, back } })
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const entries = ownWellEntries(ME, LOOKUP)
    expect(entries).toHaveLength(1)
    expect(tag(entries[0], 'cores')).toBe('2')
    expect(ownWellsIn(ME, LOOKUP)?.gone).toEqual([wellLine(outThere)])
  })

  it('a bag from another device that never saw your well leaves it standing, its cores still in it', async () => {
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const [standing] = ownWellEntries(ME, LOOKUP)
    // The other device's newer bag holds only its own well: it had not seen this one (a race, a lagging relay).
    const other = finalizeEvent(wellTemplate({ at: { ...HEAD, z: HEAD.z + 2n }, plane: 0, cores: 4, strength: '1', placed: standing.created_at + 120, createdAt: standing.created_at + 120 }), MY_SK) as NostrEvent
    keepRelayWells(ME, LOOKUP, [other], bytesToHex(KEY))
    expect(ownWellEntries(ME, LOOKUP).map((e) => e.id).sort()).toEqual([standing.id, other.id].sort())
    expect((withOwnWells([other], ME, ownWellsIn(ME, LOOKUP)) as NostrEvent[]).map((e) => e.id).sort()).toEqual([standing.id, other.id].sort())
    expect(ownWellStandingAt(HEAD, 0)).not.toBeNull()
  })

  it('a reload or a closed tab: the held change is stored, and written at the next load when its minute is up', async () => {
    const mem = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) } })
    const changed = await placeThenChange()
    // The tab closes: timers gone, memory gone, storage kept.
    resetGravityWellsForTest()
    reloadOwnWellsForTest()
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([changed.id])
    startGravityWells()
    expect(heldWritesForTest()).toEqual([{ owner: ME, lookupId: LOOKUP, due: T0 + WRITE_GAP_MS, tries: 0 }])
    now = T0 + WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(2)
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
    expect(ownWellEntries(ME, LOOKUP).map((e) => tag(e, 'strength'))).toEqual(['2'])
    vi.unstubAllGlobals()
  })

  it('the page hidden: a held write whose time is up is written then', async () => {
    const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
    vi.stubGlobal('document', page)
    await placeThenChange()
    startGravityWells()
    now = T0 + WRITE_GAP_MS
    page.visibilityState = 'hidden'
    page.dispatchEvent(new Event('visibilitychange'))
    await flush()
    vi.unstubAllGlobals()
    expect(write).toHaveBeenCalledTimes(2)
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
  })

  it('another identity signed in: the held write waits, kept for its owner, and is written when that owner is back', async () => {
    const changed = await placeThenChange()
    const OTHER = getPublicKey(generateSecretKey())
    me = OTHER
    now += WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(1)
    expect(heldWritesForTest()).toEqual([])
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([changed.id])
    // The other identity's own wells are its own: nothing of yours is held under it.
    flushPendingWells(OTHER)
    expect(heldWritesForTest()).toEqual([])
    me = ME
    flushPendingWells(ME)
    expect(heldWritesForTest().map((h) => h.owner)).toEqual([ME])
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(2)
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
  })

  it('a held write no relay took: said once, in words that match what you did, and tried again, each wait longer', async () => {
    await placeThenChange()
    write.mockImplementation(async () => ({ published: false, reason: 'No relay took the bag. Try again when one is reachable.' }))
    now = T0 + WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(2)
    expect(said).toEqual(['Your well\'s new strength is not on the relays yet. Trying again.'])
    expect(heldWritesForTest()).toEqual([{ owner: ME, lookupId: LOOKUP, due: now + WRITE_GAP_MS, tries: 1 }])
    now += WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(3)
    expect(said).toHaveLength(1)
    expect(heldWritesForTest()[0].due).toBe(now + 2 * WRITE_GAP_MS)
    expect(ownWellsIn(ME, LOOKUP)?.pending).toHaveLength(1)
    write.mockImplementation(async () => ({ published: true }))
    now += 2 * WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(4)
    expect(heldWritesForTest()).toEqual([])
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
  })

  it('a write at once no relay took: kept, said in words that match, and tried again', async () => {
    await read()
    write.mockImplementation(async () => ({ published: false, reason: 'No relay took the bag. Try again when one is reachable.' }))
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const [standing] = ownWellEntries(ME, LOOKUP)
    expect(said).toEqual(['Your new well is not on the relays yet. Trying again.'])
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([standing.id])
    expect(heldWritesForTest()).toEqual([{ owner: ME, lookupId: LOOKUP, due: now + WRITE_GAP_MS, tries: 1 }])
    write.mockImplementation(async () => ({ published: true }))
    now += WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
    expect(said).toHaveLength(1)
  })

  it('a change while a held write is under way waits its minute: never a second write beside it', async () => {
    await placeThenChange()
    let finish: (r: { published: boolean }) => void = () => {}
    write.mockImplementationOnce(() => new Promise((res) => { finish = res }))
    now = T0 + WRITE_GAP_MS
    const running = runHeldWritesForTest()
    await flush()
    expect(write).toHaveBeenCalledTimes(2)
    setWellStrength(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id, '0.5')
    await flush()
    expect(write).toHaveBeenCalledTimes(2)
    expect(heldWritesForTest()).toEqual([{ owner: ME, lookupId: LOOKUP, due: now + WRITE_GAP_MS, tries: 0 }])
    finish({ published: true })
    await running
    // What that write carried is written; the change made meanwhile is still to go.
    expect(ownWellsIn(ME, LOOKUP)?.pending).toHaveLength(1)
    now += WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(3)
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
  })

  it('a write at once that fails says what failed and why: a pick-up is not "could not be placed", the tour says so', async () => {
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const [standing] = ownWellEntries(ME, LOOKUP)
    write.mockImplementation(async () => { throw new Error(TOUR_BUILDS_NOTHING) })
    now += WRITE_GAP_MS
    expect(await pickUpWell(LOOKUP, standing.id)).toBe(false)
    expect(said).toEqual([`It could not be picked up. ${TOUR_BUILDS_NOTHING}`])
    expect(ownWellEntries(ME, LOOKUP).map((e) => e.id)).toEqual([standing.id])
    expect(cores).toBe(0)
    write.mockImplementation(async () => { throw new Error(BAG_NOT_READ) })
    setWellStrength(LOOKUP, standing.id, '2')
    await flush()
    expect(said[1]).toBe(`Its strength could not be changed. ${BAG_NOT_READ}`)
  })

  it('the room\'s minute runs from the signed bag\'s own created_at, and a write that failed does not restart it', async () => {
    await read()
    write.mockImplementation(async () => ({ published: true, at: nowS() - 3 }))
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    expect(ownWellsIn(ME, LOOKUP)?.writtenAt).toBe(nowS() - 3)
    write.mockImplementation(async () => ({ published: false, reason: 'No relay took the bag. Try again when one is reachable.' }))
    now += WRITE_GAP_MS
    setWellStrength(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id, '2')
    await flush()
    expect(write).toHaveBeenCalledTimes(2)
    expect(ownWellsIn(ME, LOOKUP)?.writtenAt).toBe(nowS() - 63)
  })

  it('a held write is never started beside one under way, and a failure carries its count of tries', async () => {
    await placeThenChange()
    let finish: (r: { published: boolean; reason?: string }) => void = () => {}
    write.mockImplementationOnce(() => new Promise((res) => { finish = res }))
    now = T0 + WRITE_GAP_MS
    const running = runHeldWritesForTest()
    await flush()
    expect(write).toHaveBeenCalledTimes(2)
    // A change, and its minute up, while the slow write is still out: held again, not a second write.
    setWellStrength(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id, '0.5')
    await flush()
    now += WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(2)
    expect(heldWritesForTest()).toHaveLength(1)
    // The slow write fails: said once, and the wait after it is the first retry's, not a fresh minute at try zero.
    finish({ published: false, reason: 'No relay took the bag. Try again when one is reachable.' })
    await running
    expect(said).toEqual(['Your well\'s new strength is not on the relays yet. Trying again.'])
    expect(heldWritesForTest()).toEqual([{ owner: ME, lookupId: LOOKUP, due: now + WRITE_GAP_MS, tries: 1 }])
  })

  it('a held write the signer refused: said once, kept, and not tried on a timer; your next change or the next load tries it', async () => {
    const changed = await placeThenChange()
    write.mockImplementation(async () => { throw new Error('Your signer refused.') })
    now = T0 + WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(2)
    expect(said).toEqual(['Your well\'s new strength is kept here, not on the relays yet: it goes with your next change. Your signer refused.'])
    expect(heldWritesForTest()).toEqual([])
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([changed.id])
    flushPendingWells(ME)
    expect(heldWritesForTest()).toEqual([])
    now += 10 * WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(2)
    // Your next change tries again, carrying the one kept.
    write.mockImplementation(async () => ({ published: true }))
    setWellStrength(LOOKUP, changed.id, '0.5')
    await flush()
    expect(write).toHaveBeenCalledTimes(3)
    expect(ownWellsIn(ME, LOOKUP)?.pending).toEqual([])
    // The next load would have too: a refused write is this tab's own pause.
    write.mockImplementation(async () => { throw new Error('Your signer refused.') })
    now += 1_000
    setWellStrength(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id, '1')
    await flush()
    now += WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(write).toHaveBeenCalledTimes(4)
    flushPendingWells(ME)
    expect(heldWritesForTest()).toEqual([])
    resetGravityWellsForTest()
    flushPendingWells(ME)
    expect(heldWritesForTest()).toHaveLength(1)
  })

  it('two tabs, a storage event mid-signer: the change, and the put-back of a failed pick-up, go onto the row as stored now', async () => {
    const mem = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) } })
    const page = new EventTarget()
    vi.stubGlobal('window', page)
    resetOwnWellsForTest([ME])
    const key = `onosendai:well-own:${ME}`
    /** The other tab places a well of its own (its cores spent there) and stores it; this tab hears the storage event. */
    const otherTabPlaces = (dz: bigint): NostrEvent => {
      const theirs = JSON.parse(mem.get(key)!)
      const w = finalizeEvent(wellTemplate({ at: { ...HEAD, z: HEAD.z + dz }, plane: 0, cores: 1, strength: '1', placed: nowS(), createdAt: nowS() }), MY_SK) as NostrEvent
      theirs[LOOKUP].entries.push(w)
      theirs[LOOKUP].pending.push(w.id)
      mem.set(key, JSON.stringify(theirs))
      page.dispatchEvent(Object.assign(new Event('storage'), { key }))
      return w
    }
    await read()
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    const [standing] = ownWellEntries(ME, LOOKUP)
    // A strength change: the signer waits, the other tab stores its well, then the signer answers.
    let open: () => void = () => {}
    signGate = new Promise((res) => { open = res })
    now += 5_000
    setWellStrength(LOOKUP, standing.id, '2')
    await flush()
    const tabOne = otherTabPlaces(5n)
    open()
    await flush()
    const stored = (): { entries: NostrEvent[]; pending: string[] } => JSON.parse(mem.get(key)!)[LOOKUP]
    const changed = ownWellEntries(ME, LOOKUP).find((e) => e.id !== tabOne.id)!
    expect(tag(changed, 'strength')).toBe('2')
    expect(stored().entries.map((e) => e.id).sort()).toEqual([changed.id, tabOne.id].sort())
    expect(stored().pending.sort()).toEqual([changed.id, tabOne.id].sort())
    // A pick-up whose write fails: the signer waits, the other tab stores another well, the write fails, and the
    // put-back keeps both of the other tab's wells while yours stands again and its cores leave your hands again.
    now = T0 + WRITE_GAP_MS
    await runHeldWritesForTest()
    expect(stored().pending).toEqual([])
    now += WRITE_GAP_MS
    write.mockImplementation(async () => { throw new Error(BAG_NOT_READ) })
    signGate = new Promise((res) => { open = res })
    const picking = pickUpWell(LOOKUP, changed.id)
    await flush()
    const tabTwo = otherTabPlaces(9n)
    open()
    expect(await picking).toBe(false)
    expect(cores).toBe(0)
    expect(stored().entries.map((e) => e.id).sort()).toEqual([changed.id, tabOne.id, tabTwo.id].sort())
    expect(stored().pending).toEqual([tabTwo.id])
    expect(ownWellEntries(ME, LOOKUP).map((e) => e.id).sort()).toEqual([changed.id, tabOne.id, tabTwo.id].sort())
    vi.unstubAllGlobals()
  })

  it('two tabs: a save merges what the other tab stored since, so neither erases the other\'s pending or gone', async () => {
    const mem = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) } })
    const changed = await placeThenChange()
    // The other tab, since: a well of its own still to write, and a line it retired.
    const key = `onosendai:well-own:${ME}`
    const theirs = JSON.parse(mem.get(key)!)
    const tabWell = finalizeEvent(wellTemplate({ at: { ...HEAD, z: HEAD.z + 5n }, plane: 0, cores: 1, strength: '1', placed: nowS(), createdAt: nowS() }), MY_SK) as NostrEvent
    theirs[LOOKUP].entries.push(tabWell)
    theirs[LOOKUP].pending.push(tabWell.id)
    theirs[LOOKUP].gone.push('their-retired-line')
    mem.set(key, JSON.stringify(theirs))
    // This tab saves a change of its own over it.
    now += 1_000
    setWellStrength(LOOKUP, changed.id, '0.5')
    await flush()
    const stored = JSON.parse(mem.get(key)!)[LOOKUP]
    const mine = ownWellEntries(ME, LOOKUP).find((e) => e.id !== tabWell.id)!
    expect(stored.pending.sort()).toEqual([mine.id, tabWell.id].sort())
    expect(stored.gone).toEqual(['their-retired-line'])
    expect(stored.entries.map((e: NostrEvent) => e.id).sort()).toEqual([mine.id, tabWell.id].sort())
    vi.unstubAllGlobals()
  })
})

describe('the room (§8.12.6, §8.12.8)', () => {
  it('a well placed before cores became blocks (owner, 2026-12-30), a 3345 entry in your own bag, still loads: it stands, pulls, and is picked up with its cores back', async () => {
    const placed = nowS() - 3600
    const at = { x: BASE.x + 50n, y: BASE.y + 60n, z: BASE.z + 70n }
    bags = [bagOf(MY_SK, [{ dx: 0n, cores: 4, strength: '1', placed }], placed + 10)]
    await read()
    expect(wellsOf(ME).map((w) => [w.cores, w.strength])).toEqual([[4, '1']])
    expect(wellField.any()).toBe(true)
    const standing = ownWellStandingAt(at, 0)
    expect(standing).not.toBeNull()
    expect(await pickUpWell(LOOKUP, standing!.id)).toBe(true)
    expect(back).toHaveBeenCalledWith(4, false)
    expect(wellsOf(ME)).toEqual([])
  })

  it('its wells count as read once the relays have answered and they are in the field, for that room alone', async () => {
    const here = { x: BASE.x + 5n, y: BASE.y + 5n, z: BASE.z + 5n }
    bags = [bagOf(A_SK, [{ dx: 0n, cores: 1, strength: '1', placed: Math.floor(now / 1000) - 50 }], Math.floor(now / 1000) - 40)]
    takeRoom({ ...room(), answered: false })
    await flush()
    expect(wellHold.known?.(here)).toBe(false)
    takeRoom(room())
    expect(wellHold.known?.(here)).toBe(false)
    await flush()
    expect(wellField.any()).toBe(true)
    expect(wellHold.known?.(here)).toBe(true)
    expect(wellHold.known?.({ ...here, x: BASE.x - 1n })).toBe(false)
    takeRoom(null)
    expect(wellHold.known?.(here)).toBe(false)
  })

  it('another owner\'s wells apply at once when first read; a change of theirs waits its minute, the newest waiting applied', async () => {
    bags = [bagOf(A_SK, [{ dx: 0n, cores: 1, strength: '1', placed: nowS() - 100 }], nowS() - 90)]
    await read()
    expect(wellsOf(A).map((w) => w.strength)).toEqual(['1'])
    now += 10_000
    bags = [bagOf(A_SK, [{ dx: 0n, cores: 1, strength: '2', placed: nowS() - 110 }], nowS())]
    await read()
    expect(wellsOf(A).map((w) => w.strength)).toEqual(['1'])
    now += 5_000
    bags = [bagOf(A_SK, [{ dx: 0n, cores: 1, strength: '0.5', placed: nowS() - 115 }], nowS())]
    await read()
    expect(wellsOf(A).map((w) => w.strength)).toEqual(['1'])
    now += 60_000
    tickWellGateForTest()
    expect(wellsOf(A).map((w) => w.strength)).toEqual(['0.5'])
  })

  it('your own changes show at once, whatever the minute', async () => {
    await read()
    cores = 1
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(1, '1', HEAD)
    await flush()
    expect(wellsOf(ME)).toHaveLength(1)
    const [e] = ownWellEntries(ME, LOOKUP)
    now += 1_000
    setWellStrength(LOOKUP, e.id, '2')
    await flush()
    expect(wellsOf(ME).map((w) => w.strength)).toEqual(['2'])
    now += 1_000
    await pickUpWell(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id)
    expect(wellsOf(ME)).toEqual([])
  })

  it('a muted owner, or their wells in this room, are left out; the chip\'s switch sets them aside for the session', async () => {
    bags = [
      bagOf(A_SK, [{ dx: 0n, cores: 1, strength: '1', placed: nowS() - 100 }], nowS() - 90),
      bagOf(B_SK, [{ dx: 10n, cores: 2, strength: '1', placed: nowS() - 80 }], nowS() - 70),
    ]
    await read()
    expect(ownersNow().sort()).toEqual([A, B].sort())
    mutes = { pubkeys: new Set(), wells: new Set([auroraMuteKey(A, LOOKUP)]) }
    await read()
    expect(ownersNow()).toEqual([B])
    mutes = { pubkeys: new Set([B]), wells: new Set() }
    await read()
    expect(ownersNow()).toEqual([A])
    expect(wellsActive(useGravityWells.getState())).toBe(1)
    toggleWells(A)
    expect(wellsActive(useGravityWells.getState())).toBe(0)
    // Set aside, it pulls nothing: out of the field.
    clock += RAMP_MS
    expect(wellField.any()).toBe(false)
  })

  it('at most 64 others\' wells, bags oldest first; your own never counted against them', async () => {
    const many = Array.from({ length: 64 }, (_, i) => ({ dx: BigInt(i), cores: 1, strength: '1' as Strength, placed: nowS() - 1000 + i }))
    bags = [bagOf(A_SK, many, nowS() - 500), bagOf(B_SK, [{ dx: 100n, cores: 1, strength: '1', placed: nowS() - 400 }], nowS() - 300)]
    cores = 1
    await read()
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(1, '1', HEAD)
    await flush()
    expect(wellsOf(A)).toHaveLength(64)
    expect(wellsOf(B)).toHaveLength(0)
    expect(wellsOf(ME)).toHaveLength(1)
    expect(useGravityWells.getState().capped).toBe(true)
  })

  it('what pulls goes into the walk\'s field, easing in over 2 s', async () => {
    bags = [bagOf(A_SK, [{ dx: 0n, cores: 1, strength: '1', placed: nowS() - 100 }], nowS() - 90)]
    await read()
    const [w] = wellsOf(A)
    const key = `${placementKey(w)}|${w.strength}`
    expect(wellField.n).toBe(1)
    expect(wellField.rampOf(key, clock)).toBe(0)
    expect(wellField.rampOf(key, clock + RAMP_MS / 2)).toBeCloseTo(0.5, 9)
    expect(wellField.rampOf(key, clock + RAMP_MS)).toBe(1)
  })
})
