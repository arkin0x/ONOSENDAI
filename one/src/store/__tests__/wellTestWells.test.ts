/**
 * wellTestWells.test.ts - test wells on a preview build (store/wellTest.ts; ruled 2026-12-18 in the review of the core
 * grant on #1345): a well paid with any test cores never publishes. While test cores are held a well takes those only
 * and is kept on that preview alone, drawn and pulling like any well, its pick-up giving test cores back; any well
 * read from the relays or a bag gives your own cores back, always, credited to the synced record. Both directions
 * across hosts, a reload between placing and picking up, and an identity switch. The cores are a real inventory
 * (lib/terrain/terrainDb.ts) per identity, as store/useTerrain.ts hands them over.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { roomBaseOf } from '../../lib/aurora/auroraEntry'
import { CORE_BLOCK, wellTemplate } from '../../lib/gravityWell/wellRules'
import { coresBack, coresSpent, emptyInventory, realCoresOf, testCoresOf, wellCoresOf, withCoreGrant, type Inventory } from '../../lib/terrain/terrainDb'
import { deltaOf } from '../../lib/inventoryRecord'
import type { RoomBags } from '../useAuroras'
import { ownWellEntries, ownWellsIn, reloadOwnWellsForTest, resetOwnWellsForTest } from '../wellOwn'
import { resetTestWellsForTest, testWellRooms, testWellsIn } from '../wellTest'
import { wellField } from '../wellHold'
import {
  beginWellPlacing, flushPendingWells, heldWritesForTest, ownWellStandingAt, pickUpWell, placeWell, resetGravityWellsForTest,
  runHeldWritesForTest, setWellDeps, setWellSay, setWellStrength, takeRoom, useGravityWells,
} from '../useGravityWells'

const MY_SK = generateSecretKey()
const ME = getPublicKey(MY_SK)
const B_SK = generateSecretKey()
const B = getPublicKey(B_SK)
const LOOKUP = '7'.repeat(64)
const KEY = new Uint8Array(32).fill(9)
const BASE: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
const HEAD: Position = { x: BASE.x + 100n, y: BASE.y + 100n, z: BASE.z + 100n }
const T0 = 1_795_000_000_000

let now = T0
let me = ME
/** Each identity's inventory, as useTerrain keeps one per identity. */
const invs = new Map<string, Inventory>()
const inv = (who = me): Inventory => invs.get(who) ?? emptyInventory()
const opened = new Map<string, unknown[]>()
let bags: NostrEvent[] = []
let mem = new Map<string, string>()
const write = vi.fn(async (): Promise<{ published: boolean; reason?: string }> => ({ published: true }))
const relayWells = vi.fn(async (): Promise<NostrEvent[] | null> => null)
const said: string[] = []

const nowS = (): number => Math.floor(now / 1000)
const flush = async (): Promise<void> => { for (let i = 0; i < 30; i++) await Promise.resolve() }
const wellsOf = (owner: string) => useGravityWells.getState().owners.find((o) => o.owner === owner)?.wells ?? []

function room(): RoomBags {
  return { lookupId: LOOKUP, key: KEY, base: BASE, bags, open: async (bag) => opened.get(bag.id) ?? [], alive: () => true, answered: true }
}
async function read(): Promise<void> { takeRoom(room()); await flush() }

/** Your bag on the relays holding one standing well of `cores`, placed by another device of yours. */
function myBagWith(cores: number): NostrEvent {
  const placed = nowS() - 100
  const entry = finalizeEvent(wellTemplate({ at: { x: BASE.x + 50n, y: BASE.y + 60n, z: BASE.z + 70n }, plane: 0, cores, strength: '1', placed, createdAt: placed }), MY_SK) as NostrEvent
  const bag = finalizeEvent({ kind: 33330, created_at: nowS() - 90, content: 'sealed', tags: [['d', LOOKUP]] }, MY_SK) as NostrEvent
  opened.set(bag.id, [entry])
  return bag
}

function onPreview(): void {
  vi.stubGlobal('location', { hostname: 'onosendai-git-feat-gravity-well.vercel.app', search: '' })
  vi.stubEnv('DEV', false)
  vi.stubEnv('VITE_VERCEL_ENV', 'preview')
}
function onProduction(): void {
  vi.stubGlobal('location', { hostname: 'www.onosendai.tech', search: '' })
  vi.stubEnv('DEV', false)
  vi.stubEnv('VITE_VERCEL_ENV', 'production')
}

/** A page load: everything in memory gone, this device's storage kept, the grant applied to the inventory again. */
function reload(): void {
  resetGravityWellsForTest()
  reloadOwnWellsForTest()
  resetTestWellsForTest()
  for (const [who, i] of invs) invs.set(who, withCoreGrant(i))
}

/** A well placed `dz` gibsons from where you stand. */
async function place(cores: number, dz = 0n): Promise<void> {
  expect(beginWellPlacing({ ...HEAD, z: HEAD.z + dz }, 0, HEAD)).toBeNull()
  expect(placeWell(cores, '1', HEAD)).toBeNull()
  await flush()
}

beforeEach(() => {
  now = T0
  me = ME
  invs.clear()
  opened.clear()
  bags = []
  mem = new Map()
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, String(v)) }, removeItem: (k: string) => { mem.delete(k) } })
  write.mockClear()
  relayWells.mockClear()
  said.length = 0
  setWellSay((w) => { said.push(w) })
  resetGravityWellsForTest()
  resetOwnWellsForTest([ME, B])
  resetTestWellsForTest([ME, B])
  setWellDeps({
    now: () => now,
    clock: () => 50_000,
    me: () => me,
    sign: async (t) => finalizeEvent(t, me === ME ? MY_SK : B_SK) as NostrEvent,
    write,
    relayWells,
    regionKey: async () => ({ key: KEY, lookupId: LOOKUP }),
    room: () => ({ lookupId: LOOKUP, key: KEY, base: BASE }),
    readAgain: () => takeRoom(room()),
    verify: () => true,
    mutes: () => ({ pubkeys: new Set(), wells: new Set() }),
    cores: {
      held: () => wellCoresOf(inv()),
      testing: () => testCoresOf(inv()) > 0,
      spend: (n, test) => { invs.set(me, coresSpent(inv(), n, test)) },
      back: (n, test) => { invs.set(me, coresBack(inv(), n, test)) },
    },
  })
})

afterEach(() => {
  resetGravityWellsForTest()
  setWellDeps(null)
  setWellSay(null)
  resetTestWellsForTest([ME, B])
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('a test well on a preview', () => {
  it('never reaches the bag writer or the relays, yet is drawn, pulls, is yours, and its pick-up gives test cores back', async () => {
    onPreview()
    invs.set(ME, withCoreGrant(emptyInventory()))
    const before = inv()
    await read()
    await place(16)
    // Kept on this preview only.
    expect(testWellsIn(ME, LOOKUP)?.entries).toHaveLength(1)
    expect(ownWellsIn(ME, LOOKUP)).toBeNull()
    expect(testCoresOf(inv())).toBe(16)
    // Drawn, pulling, and yours to pick up, like any well.
    expect(wellsOf(ME)).toHaveLength(1)
    expect(wellField.n).toBe(1)
    expect(ownWellStandingAt(HEAD, 0)).not.toBeNull()
    // Its strength changed: kept here too.
    const [w] = testWellsIn(ME, LOOKUP)!.entries
    now += 5_000
    expect(setWellStrength(LOOKUP, w.id, '2')).toBeNull()
    await flush()
    const [changed] = testWellsIn(ME, LOOKUP)!.entries
    expect(changed.tags.find((t) => t[0] === 'strength')?.[1]).toBe('2')
    // Picked up: gone, the test cores back.
    now += 5_000
    expect(await pickUpWell(LOOKUP, changed.id)).toBe(true)
    expect(testWellsIn(ME, LOOKUP)).toBeNull()
    expect(wellsOf(ME)).toEqual([])
    expect(testCoresOf(inv())).toBe(32)
    expect(realCoresOf(inv())).toBe(0)
    // Nothing ever went to the bag writer, the relays or a held write, now or later.
    now += 10 * 60_000
    await runHeldWritesForTest()
    flushPendingWells()
    await flush()
    expect(write).not.toHaveBeenCalled()
    expect(relayWells).not.toHaveBeenCalled()
    expect(heldWritesForTest()).toEqual([])
    expect(ownWellsIn(ME, LOOKUP)).toBeNull()
    // And nothing for the synced record either way.
    const d = deltaOf(before, inv())
    expect(d.add[String(CORE_BLOCK)]).toBeUndefined()
    expect(d.spend[String(CORE_BLOCK)]).toBeUndefined()
  })

  it('takes test cores only, never your own: the most is the test cores held', async () => {
    onPreview()
    // Five of your own, 27 test cores on top.
    invs.set(ME, withCoreGrant({ ...emptyInventory(), counts: { [CORE_BLOCK]: 5 } }))
    expect(wellCoresOf(inv())).toBe(27)
    await read()
    // 32 is past the test cores: refused, nothing spent.
    expect(beginWellPlacing(HEAD, 0, HEAD)).toBeNull()
    expect(placeWell(32, '1', HEAD)).not.toBeNull()
    await place(16)
    expect(realCoresOf(inv())).toBe(5)
    expect(testCoresOf(inv())).toBe(11)
    expect(write).not.toHaveBeenCalled()
  })

  it('with no test cores held a preview places as before: your own cores, written to the bag', async () => {
    onPreview()
    invs.set(ME, withCoreGrant({ ...emptyInventory(), counts: { [CORE_BLOCK]: 40 } }))
    expect(testCoresOf(inv())).toBe(0)
    await read()
    await place(32)
    expect(write).toHaveBeenCalledTimes(1)
    expect(testWellRooms(ME)).toEqual({})
    expect(realCoresOf(inv())).toBe(8)
  })
})

describe('a well of the bag picked up gives your own cores back, always', () => {
  it('on a preview holding test cores: a relay well gives real cores, credited to the record', async () => {
    onPreview()
    invs.set(ME, withCoreGrant(emptyInventory()))
    bags = [myBagWith(8)]
    await read()
    const [w] = wellsOf(ME)
    expect(w).toBeDefined()
    const before = inv()
    now += 5_000
    expect(await pickUpWell(LOOKUP, w.id)).toBe(true)
    expect(realCoresOf(inv())).toBe(8)
    expect(testCoresOf(inv())).toBe(32)
    expect(deltaOf(before, inv()).add[String(CORE_BLOCK)]).toBe(8)
    expect(write).toHaveBeenCalledTimes(1)
    expect(testWellRooms(ME)).toEqual({})
  })

  it('on production: a published well picked up as before, its cores your own, no test cores anywhere', async () => {
    onProduction()
    invs.set(ME, withCoreGrant(emptyInventory()))
    expect(inv().testCores).toBeUndefined()
    bags = [myBagWith(8)]
    await read()
    const [w] = wellsOf(ME)
    const before = inv()
    now += 5_000
    expect(await pickUpWell(LOOKUP, w.id)).toBe(true)
    expect(inv().counts[CORE_BLOCK]).toBe(8)
    expect(inv().testCores).toBeUndefined()
    expect(deltaOf(before, inv()).add[String(CORE_BLOCK)]).toBe(8)
    expect(write).toHaveBeenCalledTimes(1)
    // A test well copied into production's storage is never read there.
    mem.set(`onosendai:well-test:${ME}`, JSON.stringify({ [LOOKUP]: { entries: ownWellEntries(ME, LOOKUP), keyHex: '09'.repeat(32) } }))
    expect(testWellRooms(ME)).toEqual({})
  })
})

describe('a reload between placing and picking up keeps the kind', () => {
  it('a test well still gives test cores back, and a well of the bag your own', async () => {
    onPreview()
    // A well of the bag first, placed while no test cores were held.
    invs.set(ME, withCoreGrant({ ...emptyInventory(), counts: { [CORE_BLOCK]: 40 } }))
    await read()
    await place(32)
    const [real] = ownWellEntries(ME, LOOKUP)
    expect(write).toHaveBeenCalledTimes(1)
    // Reloaded: 8 of your own left, topped up with 24 test cores. A test well placed with them.
    reload()
    expect(realCoresOf(inv())).toBe(8)
    expect(testCoresOf(inv())).toBe(24)
    await read()
    now += 60_000
    await place(16, 3n)
    const [test] = testWellsIn(ME, LOOKUP)!.entries
    expect(write).toHaveBeenCalledTimes(1)
    // Reloaded again (8 test cores left, topped up to 32 held): both still standing, each its own kind.
    reload()
    expect(testCoresOf(inv())).toBe(24)
    await read()
    expect(wellsOf(ME)).toHaveLength(2)
    now += 60_000
    expect(await pickUpWell(LOOKUP, test.id)).toBe(true)
    expect(testCoresOf(inv())).toBe(40)
    expect(realCoresOf(inv())).toBe(8)
    now += 60_000
    expect(await pickUpWell(LOOKUP, real.id)).toBe(true)
    expect(realCoresOf(inv())).toBe(40)
    expect(testCoresOf(inv())).toBe(40)
    expect(write).toHaveBeenCalledTimes(2)
  })
})

describe('an identity switch', () => {
  it('test wells and test cores are each identity\'s own: another never sees, picks up or pays with them', async () => {
    onPreview()
    invs.set(ME, withCoreGrant(emptyInventory()))
    await read()
    await place(16)
    const [mine] = testWellsIn(ME, LOOKUP)!.entries
    // B signs in: its own grant, none of ME's test wells.
    me = B
    invs.set(B, withCoreGrant(emptyInventory()))
    await read()
    expect(testWellRooms(B)).toEqual({})
    expect(wellsOf(ME)).toEqual([])
    expect(wellsOf(B)).toEqual([])
    expect(ownWellStandingAt(HEAD, 0)).toBeNull()
    expect(await pickUpWell(LOOKUP, mine.id)).toBe(false)
    expect(testCoresOf(inv(B))).toBe(32)
    // B's own test well spends B's test cores only.
    await place(8, 3n)
    expect(testCoresOf(inv(B))).toBe(24)
    expect(testCoresOf(inv(ME))).toBe(16)
    // ME back: its test well still there, picked up into ME's inventory.
    me = ME
    await read()
    expect(wellsOf(ME)).toHaveLength(1)
    expect(await pickUpWell(LOOKUP, mine.id)).toBe(true)
    expect(testCoresOf(inv(ME))).toBe(32)
    expect(testCoresOf(inv(B))).toBe(24)
    expect(write).not.toHaveBeenCalled()
  })
})
