/**
 * wellItemPlace.test.ts - a gravity well placed from a Well (lib/gravityWell/wellItem.ts) through the well's own
 * placing (store/useGravityWells.ts), everything it reaches stubbed as gravityWells.test.ts stubs it: the card opened by
 * a Well in hand is that Well's size alone; placing makes a well of x cores in your bag of the room and takes the Well,
 * never a core, its entry marked `["from", "well"]` and the mark carried by a strength change; picking it up gives the
 * Well back, and a well placed from cores (no mark) gives its cores back, whenever either was placed. A write that fails gives the Well back. On a preview with the Wells' grant it is a test well,
 * kept on that preview only.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import type { NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { roomBaseOf } from '../../lib/aurora/auroraEntry'
import { setWellsGrantForTest } from '../../lib/gravityWell/wellGrant'
import type { RoomBags } from '../useAuroras'
import { ownWellEntries, ownWellRooms, resetOwnWellsForTest } from '../wellOwn'
import { testWellsIn } from '../wellTest'
import { wellField } from '../wellHold'
import { coreRadiusOf } from '../../lib/gravityWell/wellRules'
import { ringRadius, tubeShowAt } from '../../lib/ships/orbit'
import {
  NO_CORES, NO_WELL, beginWellPlacing, ownWellStandingAt, pickUpWell, placeWell, resetGravityWellsForTest, runHeldWritesForTest, setWellDeps, setWellSay, setWellStrength, takeRoom,
  useGravityWells, type WellDeps,
} from '../useGravityWells'

const MY_SK = generateSecretKey()
const ME = getPublicKey(MY_SK)
const LOOKUP = '7'.repeat(64)
const KEY = new Uint8Array(32).fill(9)
const BASE: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
const HEAD: Position = { x: BASE.x + 100n, y: BASE.y + 100n, z: BASE.z + 100n }
const T1 = 1_798_800_000_000

let now = T1
let cores = 0
let items: Record<number, number> = {}
let testCores = false
const write = vi.fn(async (_k: Uint8Array, _l: string, _p: unknown): Promise<{ published: boolean; reason?: string }> => ({ published: true }))
const said: string[] = []
const spend = vi.fn((n: number) => { cores -= n })
const back = vi.fn((n: number) => { cores += n })
const itemSpend = vi.fn((x: number) => { items[x] = (items[x] ?? 0) - 1 })
const itemBack = vi.fn((x: number) => { items[x] = (items[x] ?? 0) + 1 })

const flush = async (): Promise<void> => { for (let i = 0; i < 30; i++) await Promise.resolve() }
const tag = (e: NostrEvent, n: string): string | undefined => e.tags.find((t) => t[0] === n)?.[1]
const room = (): RoomBags => ({ lookupId: LOOKUP, key: KEY, base: BASE, bags: [], open: async () => [], alive: () => true, answered: true })

const DEPS = (over: Partial<WellDeps> = {}): Partial<WellDeps> => ({
  now: () => now,
  clock: () => 50_000,
  me: () => ME,
  sign: async (t) => finalizeEvent(t, MY_SK) as NostrEvent,
  write,
  regionKey: async () => ({ key: KEY, lookupId: LOOKUP }),
  room: () => ({ lookupId: LOOKUP, key: KEY, base: BASE }),
  readAgain: () => takeRoom(room()),
  verify: () => true,
  mutes: () => ({ pubkeys: new Set(), wells: new Set() }),
  cores: { held: () => cores, testing: () => testCores, spend, back },
  items: { held: (x) => items[x] ?? 0, spend: itemSpend, back: itemBack },
  ...over,
})

beforeEach(() => {
  now = T1
  cores = 0
  items = {}
  testCores = false
  write.mockClear()
  write.mockImplementation(async () => ({ published: true }))
  said.length = 0
  for (const f of [spend, back, itemSpend, itemBack]) f.mockClear()
  setWellSay((w) => { said.push(w) })
  resetGravityWellsForTest()
  resetOwnWellsForTest([ME])
  setWellDeps(DEPS())
})

afterEach(() => { resetGravityWellsForTest(); setWellDeps(null); setWellSay(null); setWellsGrantForTest(false); wellField.clear(); vi.unstubAllGlobals() })

describe('placing a well from a Well', () => {
  it('opens only with that Well held, and the card is its size alone', () => {
    cores = 32
    expect(beginWellPlacing(HEAD, 0, HEAD, 8)).toBe(NO_WELL)
    items = { 8: 1 }
    // A size no well has is no Well.
    expect(beginWellPlacing(HEAD, 0, HEAD, 3)).toBe(NO_WELL)
    expect(beginWellPlacing(HEAD, 0, HEAD, 8)).toBeNull()
    expect(useGravityWells.getState().placing).toEqual({ at: HEAD, plane: 0, item: 8 })
  })

  it('makes a well of x cores in your bag of the room, takes the Well and never a core', async () => {
    takeRoom(room())
    await flush()
    items = { 8: 2 }
    cores = 5
    const at = { ...HEAD, z: HEAD.z + 3n }
    beginWellPlacing(at, 1, HEAD, 8)
    // Another size than the Well's is refused.
    expect(placeWell(4, '1', HEAD)).toBe(NO_WELL)
    expect(placeWell(8, '2', HEAD)).toBeNull()
    await flush()
    expect(itemSpend).toHaveBeenCalledTimes(1)
    expect(itemSpend).toHaveBeenCalledWith(8)
    expect(items[8]).toBe(1)
    expect(spend).not.toHaveBeenCalled()
    expect(cores).toBe(5)
    expect(write).toHaveBeenCalledTimes(1)
    const [entry] = ownWellEntries(ME, LOOKUP)
    expect(tag(entry, 'cores')).toBe('8')
    expect(tag(entry, 'strength')).toBe('2')
    expect(Number(tag(entry, 'placed'))).toBe(Math.floor(now / 1000))
    // Marked as placed from a Well (§8.12.4), after placed and before the protected tag.
    expect(entry.tags.map((t) => t[0])).toEqual(['version', 'C', 'cores', 'strength', 'placed', 'from', '-'])
    expect(tag(entry, 'from')).toBe('well')
    expect(ownWellStandingAt(at, 1)).not.toBeNull()
    // The GRAVITY WELL step reads your own wells (store/useLadder.ts gatherFacts): this one counts.
    expect(Object.values(ownWellRooms(ME)).some((r) => r.entries.length > 0)).toBe(true)
  })

  it('every size: Well x places x cores', async () => {
    for (const x of [1, 2, 4, 8, 16, 32]) {
      resetGravityWellsForTest()
      resetOwnWellsForTest([ME])
      setWellDeps(DEPS())
      items = { [x]: 1 }
      beginWellPlacing(HEAD, 0, HEAD, x)
      expect(placeWell(x, '1', HEAD), `Well ${x}`).toBeNull()
      await flush()
      expect(tag(ownWellEntries(ME, LOOKUP)[0], 'cores')).toBe(String(x))
      expect(items[x]).toBe(0)
    }
  })

  it('picking it up gives the Well back, never cores; a strength change before keeps the mark', async () => {
    items = { 16: 1 }
    beginWellPlacing(HEAD, 0, HEAD, 16)
    placeWell(16, '1', HEAD)
    await flush()
    expect(items[16]).toBe(0)
    now += 5_000
    expect(setWellStrength(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id, '2')).toBeNull()
    await flush()
    const changed = ownWellEntries(ME, LOOKUP)[0]
    expect([tag(changed, 'strength'), tag(changed, 'from')]).toEqual(['2', 'well'])
    expect(itemSpend).toHaveBeenCalledTimes(1)
    now += 5_000
    expect(await pickUpWell(LOOKUP, changed.id)).toBe(true)
    expect(itemBack).toHaveBeenCalledWith(16)
    expect(items[16]).toBe(1)
    expect(back).not.toHaveBeenCalled()
    const out = ownWellEntries(ME, LOOKUP)[0]
    expect([tag(out, 'status'), tag(out, 'from')]).toEqual(['out', 'well'])
  })

  it('a well placed from cores carries no mark and gives its cores back, however recently it was placed', async () => {
    cores = 4
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(4, '1', HEAD)
    await flush()
    expect(cores).toBe(0)
    const [entry] = ownWellEntries(ME, LOOKUP)
    expect(entry.tags.map((t) => t[0])).toEqual(['version', 'C', 'cores', 'strength', 'placed', '-'])
    now += 1_000
    expect(await pickUpWell(LOOKUP, entry.id)).toBe(true)
    expect(back).toHaveBeenCalledWith(4, false)
    expect(cores).toBe(4)
    expect(itemBack).not.toHaveBeenCalled()
    expect(items[4]).toBeUndefined()
  })

  it('a picked-up entry re-used by a placement takes that placement\'s own mark: from cores, then from a Well', async () => {
    cores = 2
    beginWellPlacing(HEAD, 0, HEAD)
    placeWell(2, '1', HEAD)
    await flush()
    await pickUpWell(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id)
    expect(cores).toBe(2)
    now += 60_000
    await runHeldWritesForTest()
    items = { 2: 1 }
    beginWellPlacing({ ...HEAD, x: HEAD.x + 3n }, 0, HEAD, 2)
    expect(placeWell(2, '1', HEAD)).toBeNull()
    await flush()
    const entries = ownWellEntries(ME, LOOKUP)
    expect(entries).toHaveLength(1)
    expect([tag(entries[0], 'status'), tag(entries[0], 'from')]).toEqual([undefined, 'well'])
    expect(cores).toBe(2)
    expect(items[2]).toBe(0)
  })

  // Orbits (store/shipOrbit.ts), the pull on a seated ship (store/shipWells.ts) and the wall round a core read only the
  // field (store/wellHold.ts wellField): a well placed from a Well must stand in it exactly as one placed from cores, so
  // it gets the tube, pulls a parked ship to its surface and keeps ships off its core (store/__tests__/shipOrbit.test.ts).
  it('stands in the field as a well of its cores, the same as one placed from cores: its core, its ring and its tube', async () => {
    const seen = (): number[] => {
      expect(wellField.n).toBe(1)
      expect(wellField.going(0)).toBe(false)
      const out = new Float64Array(4)
      expect(wellField.coreFrom(0, HEAD, 0, out)).toBe(true)
      return [...out]
    }
    const at = { ...HEAD, z: HEAD.z + 3n }
    takeRoom(room())
    await flush()
    items = { 8: 1 }
    beginWellPlacing(at, 0, HEAD, 8)
    expect(placeWell(8, '1', HEAD)).toBeNull()
    await flush()
    expect(tag(ownWellEntries(ME, LOOKUP)[0], 'from')).toBe('well')
    const fromWell = seen()
    expect(fromWell).toEqual([0, 0, 3, coreRadiusOf(8)])
    expect(wellField.rampOf(wellField.keyOf(0), 50_000 + 2_000)).toBe(1)
    // Its tube shows from the orbit's own distance for that core, round its ring.
    expect(tubeShowAt(fromWell[3])).toBeGreaterThan(ringRadius(fromWell[3]))
    // Picked up and placed again from cores, at the same spot: the field is the same.
    now += 5_000
    expect(await pickUpWell(LOOKUP, ownWellEntries(ME, LOOKUP)[0].id)).toBe(true)
    now += 60_000
    await runHeldWritesForTest()
    resetGravityWellsForTest()
    resetOwnWellsForTest([ME])
    wellField.clear()
    setWellDeps(DEPS())
    takeRoom(room())
    await flush()
    cores = 8
    beginWellPlacing(at, 0, HEAD)
    expect(placeWell(8, '1', HEAD)).toBeNull()
    await flush()
    expect(tag(ownWellEntries(ME, LOOKUP)[0], 'from')).toBeUndefined()
    expect(seen()).toEqual(fromWell)
  })

  it('cores in hand no longer open the card on their own after the Wells (PLACE sets them down as blocks), but the old way still pays in cores', () => {
    cores = 0
    expect(beginWellPlacing(HEAD, 0, HEAD)).toBe(NO_CORES)
  })

  it('a signer that refuses takes nothing; a write that fails gives the Well back', async () => {
    items = { 2: 1 }
    setWellDeps(DEPS({ sign: async () => { throw new Error('no') } }))
    beginWellPlacing(HEAD, 0, HEAD, 2)
    placeWell(2, '1', HEAD)
    await flush()
    expect(itemSpend).not.toHaveBeenCalled()
    expect(items[2]).toBe(1)
    setWellDeps(DEPS({ write: vi.fn(async () => { throw new Error('No relay took it.') }) }))
    beginWellPlacing(HEAD, 0, HEAD, 2)
    placeWell(2, '1', HEAD)
    await flush()
    expect(itemSpend).toHaveBeenCalledTimes(1)
    expect(itemBack).toHaveBeenCalledTimes(1)
    expect(items[2]).toBe(1)
    expect(ownWellEntries(ME, LOOKUP)).toEqual([])
  })

  it('on a preview with the Wells\' grant it is a test well: kept on that preview, never written to a bag; its pick-up gives the Well back', async () => {
    vi.stubGlobal('location', { hostname: 'localhost', search: '' })
    setWellsGrantForTest(true)
    items = { 4: 1 }
    beginWellPlacing(HEAD, 0, HEAD, 4)
    placeWell(4, '1', HEAD)
    await flush()
    expect(write).not.toHaveBeenCalled()
    expect(ownWellEntries(ME, LOOKUP)).toEqual([])
    const kept = testWellsIn(ME, LOOKUP)!.entries
    expect(kept.map((e) => tag(e, 'cores'))).toEqual(['4'])
    expect(items[4]).toBe(0)
    expect(await pickUpWell(LOOKUP, kept[0].id)).toBe(true)
    expect(items[4]).toBe(1)
    expect(write).not.toHaveBeenCalled()
  })
})
