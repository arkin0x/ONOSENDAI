/**
 * markerTiers.test.ts - the Region Marker's sizes in play (store/useMarkers.ts, store/markerNames.ts,
 * lib/marker/markerItems.ts, lib/marker/markerWalls.ts): which sizes the picker offers, which size a placing takes, a
 * sealed tier written into its own room's bag at its own height, a public tier's proof, record and sign, a relay that
 * refuses the record's kind (the Marker kept, the record kept and sent again), and the walls saying the largest tier
 * crossed. Every socket is answered here and every proof is faked: nothing is sent.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure'
import type { EventTemplate, NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { setMarkerOnForTest } from '../../lib/marker/markerFlag'
import {
  DESKTOP_ONLY, NONE_LEFT, beginMarkerPlacing, markerTierChoices, placeMarker, refusedWords, resetMarkersForTest, sendKeptRecords,
  setMarkerDeps, setPlacingTier, useMarkers,
} from '../useMarkers'
import { ownMarkerIn, ownMarkerKey, ownMarkers, resetOwnMarkersForTest } from '../markerOwn'
import { markerFreeBySize, sizeForTier } from '../../lib/marker/markerItems'
import { faceWords, nextKey, tierFaces, tierRoomKey, wallLabels } from '../../lib/marker/markerWalls'
import { roomBaseAt } from '../../lib/marker/markerEntry'
import { nameLookup, regionBaseHex } from '../../lib/marker/nameRecord'
import type { PublishResult } from '../../lib/relay'
import { useShards } from '../useShards'

const GRID = 'f'.repeat(63) + '1'
const KEY = new Uint8Array(32).fill(7)
const base: Position = { x: 12288n, y: 8192n, z: 28672n }
const at = (dx: bigint): Position => ({ x: base.x + dx, y: base.y + 10n, z: base.z + 10n })
const T = 1_797_600_000
const lookupAt = (h: number): string => h.toString(16).padStart(2, '0').repeat(32)
const FAKE_PROOF = { proof: 'a'.repeat(64), mn: '0', mp: 'b' }
const wait = async (): Promise<void> => { for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0)) }
type MarkerDepsPart = NonNullable<Parameters<typeof setMarkerDeps>[0]>

let sk: Uint8Array
let me: string
let clock = T * 1000
let written: Array<{ entry: NostrEvent; lookupId: string; height: number | undefined }> = []
let sent: NostrEvent[] = []
let answer: PublishResult = { ok: true }

beforeEach(() => {
  resetMarkersForTest()
  sk = generateSecretKey()
  me = getPublicKey(sk)
  resetOwnMarkersForTest([me])
  setMarkerOnForTest(true)
  clock = (T + 1000) * 1000
  written = []
  sent = []
  answer = { ok: true }
  setMarkerDeps(testDeps())
})
const testDeps = (): MarkerDepsPart => ({
    now: () => clock,
    me: () => me,
    head: () => at(0n),
    sign: async (t: EventTemplate) => finalizeEvent(t, sk) as NostrEvent,
    write: async (entry: NostrEvent, _key: Uint8Array, lookupId: string, _place: unknown, height?: number) => { written.push({ entry, lookupId, height }); return { published: true } },
    regionKey: async () => ({ key: KEY, lookupId: GRID }),
    regionKeyAt: async (_at, h) => ({ key: KEY, lookupId: h === 12 ? GRID : lookupAt(h) }),
    room: () => ({ lookupId: GRID, key: KEY, base }),
    readAgain: () => {},
    readBags: async () => ({ events: [], complete: true }),
    readBagsOf: async () => ({ events: [], complete: true }),
    openBag: async () => [],
    verify: (e) => verifyEvent(e),
    mutes: () => ({ pubkeys: new Set<string>() }),
    inGame: () => false,
    tiersOn: () => true,
    follows: () => new Set<string>(),
    queryNames: async () => [],
    publish: async (ev) => { sent.push(ev); return answer },
    proveName: async (_claim, o) => { o.onProgress?.(0.5); o.onProgress?.(1); return FAKE_PROOF },
    verifyName: async () => 'pass',
})
afterEach(() => { resetMarkersForTest(); setMarkerDeps(null); setMarkerOnForTest(null) })

describe('which size a placing takes', () => {
  it('is the smallest free size as big as the tier; a bigger one names a smaller region', () => {
    const free = markerFreeBySize({ markers: 0, markerTiers: { '8': 1, '20': 1 } }, me)
    expect(free[8]).toBe(1)
    expect(free[20]).toBe(1)
    expect(sizeForTier(free, 5)).toBe(8)
    expect(sizeForTier(free, 12)).toBe(20)
    expect(sizeForTier(free, 20)).toBe(20)
    expect(sizeForTier(free, 24)).toBeNull()
  })
})

describe('the picker', () => {
  it('opens on the Grid, offers what you hold can name, and says which proofs a browser cannot make', () => {
    expect(beginMarkerPlacing(at(5n), 0, at(0n), { markers: 0, markerTiers: {} })).toBe(NONE_LEFT)
    expect(beginMarkerPlacing(at(5n), 0, at(0n), { markers: 0, markerTiers: { '20': 1 } })).toBeNull()
    expect(useMarkers.getState().placing?.tier).toBe(12)
    const c = markerTierChoices()
    expect(c.map((x) => x.tier)).toEqual([5, 8, 12, 16, 20, 24, 30])
    expect(c.map((x) => x.open)).toEqual([true, true, true, true, true, false, false])
    expect(c.find((x) => x.tier === 20)?.proof?.browserCan).toBe(true)
    // A Nexus's axis roots are past a JavaScript BigInt's limit, a Sector's are 11.4 GB each: desktop work.
    expect(c.find((x) => x.tier === 24)?.proof?.browserCan).toBe(false)
    expect(c.find((x) => x.tier === 30)?.proof?.browserCan).toBe(false)
    expect(c.find((x) => x.tier === 12)?.proof).toBeNull()
  })
  it('opens on the biggest it can name when no Grid can be', () => {
    expect(beginMarkerPlacing(at(5n), 0, at(0n), { markers: 0, markerTiers: { '8': 1 } })).toBeNull()
    expect(useMarkers.getState().placing?.tier).toBe(8)
  })
  it('refuses a Sector in a browser before anything is spent', () => {
    expect(beginMarkerPlacing(at(5n), 0, at(0n), { markers: 0, markerTiers: { '30': 1 } })).toBeNull()
    setPlacingTier(30)
    expect(placeMarker('Far Reach', '', { markers: 0, markerTiers: { '30': 1 } })).toBe(DESKTOP_ONLY)
    expect(written).toHaveLength(0)
  })
})

describe('a sealed tier', () => {
  it('reaches the bag writer with its height: the app\'s own write passes it on', async () => {
    const heights: Array<number | undefined> = []
    const real = useShards.getState().writeMarker
    useShards.setState({ writeMarker: async (_e, _k, _l, _p, height) => { heights.push(height); return { published: true } } })
    try {
      const { write: _w, ...rest } = testDeps()
      setMarkerDeps(rest)
      const held = { markers: 0, markerTiers: { '5': 1 } }
      expect(beginMarkerPlacing(at(5n), 0, at(0n), held)).toBeNull()
      setPlacingTier(5)
      expect(placeMarker('Quiet Corner', '', held)).toBeNull()
      await wait()
      expect(heights).toEqual([5])
    } finally {
      useShards.setState({ writeMarker: real })
    }
  })
  it('goes into its own room\'s bag at its own height, keeping the size it took', async () => {
    const held = { markers: 0, markerTiers: { '8': 1 } }
    expect(beginMarkerPlacing(at(5n), 0, at(0n), held)).toBeNull()
    setPlacingTier(5)
    expect(placeMarker('Quiet Corner', '', held)).toBeNull()
    await wait()
    expect(written).toHaveLength(1)
    expect(written[0].lookupId).toBe(lookupAt(5))
    expect(written[0].height).toBe(5)
    expect(written[0].entry.tags).toContainEqual(['tier', '5'])
    const row = ownMarkerIn(me, lookupAt(5))
    expect(row?.item).toBe(8)
    // The Quarter Marker now stands: none left of that size.
    expect(markerFreeBySize(held, me)[8]).toBe(0)
  })
})

describe('a public tier', () => {
  const held = { markers: 0, markerTiers: { '20': 1 } }
  const place = async (): Promise<void> => {
    expect(beginMarkerPlacing(at(5n), 0, at(0n), held)).toBeNull()
    setPlacingTier(20)
    expect(placeMarker('Neon Lattice', 'A long way out.', held)).toBeNull()
    await wait()
  }
  it('proves, signs the record and the sign, writes the sign into the Grid, and sends the record', async () => {
    await place()
    expect(written).toHaveLength(1)
    expect(written[0].lookupId).toBe(GRID)
    expect(written[0].height).toBe(12)
    expect(written[0].entry.tags).toContainEqual(['tier', '20'])
    expect(sent).toHaveLength(1)
    const rec = sent[0]
    expect(rec.kind).toBe(33346)
    const d = nameLookup(20, regionBaseHex(at(5n), 20))
    expect(rec.tags.find((t) => t[0] === 'd')?.[1]).toBe(d)
    expect(rec.tags.find((t) => t[0] === 'placed')).toEqual(written[0].entry.tags.find((t) => t[0] === 'placed'))
    expect(rec.tags).toContainEqual(['proof', FAKE_PROOF.proof])
    const row = ownMarkerIn(me, ownMarkerKey(GRID, 20))
    expect(row?.record?.id).toBe(rec.id)
    expect(row?.recordSent).toBe(true)
    expect(row?.item).toBe(20)
    expect(useMarkers.getState().proof).toBeNull()
  })
  it('keeps the Marker and the record when a relay refuses the kind, says so, and sends it again later', async () => {
    answer = { ok: false, reason: 'blocked: kind 33346 is not accepted', refused: true }
    await place()
    const key = ownMarkerKey(GRID, 20)
    let row = ownMarkerIn(me, key)
    // The sign stands and the size is held down; the record is kept with the plain words.
    expect(written).toHaveLength(1)
    expect(row?.record).toBeTruthy()
    expect(row?.recordSent).toBe(false)
    expect(row?.recordRefused).toBe(refusedWords(20))
    expect(refusedWords(20)).toBe('Saved on this device. The relay does not take Lattice names yet.')
    expect(markerFreeBySize(held, me)[20]).toBe(0)
    // The relay takes it now: the next send goes through and the words go.
    answer = { ok: true }
    sendKeptRecords()
    await wait()
    row = ownMarkerIn(me, key)
    expect(row?.recordSent).toBe(true)
    expect(row?.recordRefused).toBeUndefined()
    expect(sent).toHaveLength(2)
    expect(sent[1].id).toBe(sent[0].id)
  })
  it('loses nothing when the proof is stopped', async () => {
    setMarkerDeps({ ...testDeps(), proveName: async () => { throw new Error('stopped') } })
    await place()
    expect(written).toHaveLength(0)
    expect(Object.keys(ownMarkers(me))).toHaveLength(0)
    expect(useMarkers.getState().proof?.state).toBe('failed')
  })
})

describe('the walls, every tier', () => {
  it('say the largest tier crossed that has a name', () => {
    // A gibson 3 from a face that is a Chunk's, a Quarter's and a Grid's at once (x = base.x).
    const p = { x: base.x + 2n, y: base.y + 16n, z: base.z + 16n }
    const [fx] = tierFaces(p)
    expect(fx.tiers).toEqual([5, 8, 12])
    const inside = (t: number): string | null => (t === 5 ? 'Nook' : t === 12 ? 'Quiet Stacks' : null)
    const outside = (t: number, b: Position): string | null => (t === 8 && b.x === roomBaseAt(p, 8).x - 256n ? 'Neon Row' : null)
    expect(faceWords(fx, inside, outside)).toEqual(wallLabels('Quiet Stacks', null))
    // Only the Chunk named: its words.
    expect(faceWords(fx, (t) => (t === 5 ? 'Nook' : null), () => null)).toEqual(wallLabels('Nook', null))
    expect(faceWords(fx, () => null, () => null)).toEqual([])
  })
  it('keep the Grid\'s names next door by their old key, every other tier\'s with its tier', () => {
    expect(nextKey(12, base)).toBe(`${base.x}:${base.y}:${base.z}`)
    expect(nextKey(5, base)).toBe(tierRoomKey(5, base))
  })
})
