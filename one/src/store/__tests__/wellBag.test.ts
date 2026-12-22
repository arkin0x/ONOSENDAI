/**
 * wellBag.test.ts - your gravity wells in your bag of the room (DECK-0010 §8.12.4, §8.12.9), written from two devices:
 * a rewrite carries this device's wells merged with the relay's, so a well another device of yours placed is never
 * dropped, and one picked up and placed again (its whole line re-used, §8.12.9) never stands again, from this
 * device's older copy or the relay's (reviews of #1345).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const relay = vi.hoisted(() => ({ events: [] as Array<{ id: string; kind: number; pubkey: string; created_at: number; tags: string[][]; content: string }> }))
vi.mock('../../lib/relay', async (orig) => {
  const real = await orig<typeof import('../../lib/relay')>()
  const answer = async (f: { kinds?: number[]; authors?: string[]; ids?: string[]; '#d'?: string[] }): Promise<unknown[]> => relay.events.filter((e) => (!f.kinds || f.kinds.includes(e.kind)) && (!f.authors || f.authors.includes(e.pubkey)) && (!f.ids || f.ids.includes(e.id)) && (!f['#d'] || f['#d'].includes(e.tags.find((t) => t[0] === 'd')?.[1] ?? '')))
  return {
    ...real,
    publishMany: vi.fn(async (_r: string[], ev: (typeof relay.events)[number]) => {
      const d = ev.tags.find((t) => t[0] === 'd')?.[1]
      if (ev.kind >= 30000 && ev.kind < 40000) relay.events = relay.events.filter((e) => !(e.kind === ev.kind && e.pubkey === ev.pubkey && e.tags.find((t) => t[0] === 'd')?.[1] === d))
      relay.events.push(ev)
      return { ok: true }
    }),
    publishRetried: vi.fn(async () => true),
    query: vi.fn(answer),
    queryAny: vi.fn((_r: string[], f: Parameters<typeof answer>[0]) => answer(f)),
    queryEach: vi.fn(async (f: Parameters<typeof answer>[0]) => [{ url: 'wss://relay.test', outcome: 'answered', events: await answer(f) }]),
    relaySet: () => ['wss://relay.test'],
  }
})

import { HIDDEN_KIND, bagEntries } from '../../lib/hidden'
import type { NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { roomBaseOf } from '../../lib/aurora/auroraEntry'
import { WELL_KIND, wellTemplate } from '../../lib/gravityWell/wellRules'
import { ownWellEntries, resetOwnWellsForTest, setOwnWells, wellLine } from '../wellOwn'
import { useCyberspace } from '../useCyberspace'
import { useShards } from '../useShards'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
const KEY = new Uint8Array(32).fill(7)
const KEY_HEX = '07'.repeat(32)
const LOOKUP = 'd'.repeat(64)
const BASE: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
const T = Math.floor(Date.now() / 1000) - 1000

const wellAt = async (dx: bigint, cores: number, createdAt: number): Promise<NostrEvent> =>
  C().signEvent(wellTemplate({ at: { x: BASE.x + 10n + dx, y: BASE.y + 10n, z: BASE.z + 10n }, plane: 0, cores, strength: '1', placed: createdAt, createdAt }))
const bagNow = (): NostrEvent => relay.events.filter((e) => e.kind === HIDDEN_KIND && e.tags.some((t) => t[0] === 'd' && t[1] === LOOKUP)).sort((a, b) => b.created_at - a.created_at)[0] as NostrEvent
const wellIdsIn = async (bag: NostrEvent): Promise<string[]> => (await bagEntries(bag, KEY)).filter((e) => (e as NostrEvent).kind === WELL_KIND).map((e) => (e as NostrEvent).id).sort()
/** This device's own set for the room: by default as a placing leaves it (every entry still to be written). */
const keepHere = (entries: NostrEvent[], pending = entries.map((e) => e.id)): void => setOwnWells(me(), LOOKUP, { entries, keyHex: KEY_HEX, published: false, writtenAt: 0, gone: [], pending })
const place = { at: { x: BASE.x + 10n, y: BASE.y + 10n, z: BASE.z + 10n }, plane: 0 as const }

beforeEach(() => {
  relay.events = []
  resetOwnWellsForTest([me()])
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null })
  useCyberspace.setState({ live: true, spectate: null, transit: null })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('your wells in your bag of the room, from two devices', () => {
  it('a well placed on another device stays in the bag when this device writes its own', async () => {
    // Device one places a well, written to the relay.
    const one = await wellAt(0n, 2, T)
    keepHere([one])
    expect((await S().writeWells(KEY, LOOKUP, place)).published).toBe(true)
    expect(await wellIdsIn(bagNow())).toEqual([one.id])
    // Device two, which never saw it, places its own, newer.
    resetOwnWellsForTest([me()])
    const two = await wellAt(5n, 4, T + 100)
    keepHere([two])
    expect((await S().writeWells(KEY, LOOKUP, place)).published).toBe(true)
    expect(await wellIdsIn(bagNow())).toEqual([one.id, two.id].sort())
    // And device two now knows both.
    expect(ownWellEntries(me(), LOOKUP).map((e) => e.id).sort()).toEqual([one.id, two.id].sort())
  })

  it('of one well, the newest version wins, whichever device wrote it', async () => {
    const first = await wellAt(0n, 2, T)
    keepHere([first])
    await S().writeWells(KEY, LOOKUP, place)
    // Another device changed its strength since (the same C, cores and placed).
    const changed = await C().signEvent(wellTemplate({ at: { x: BASE.x + 10n, y: BASE.y + 10n, z: BASE.z + 10n }, plane: 0, cores: 2, strength: '2', placed: T, createdAt: T + 50 }))
    resetOwnWellsForTest([me()])
    keepHere([changed])
    await S().writeWells(KEY, LOOKUP, place)
    // Back on the first device, still holding the old version, a rewrite keeps the newer one only.
    resetOwnWellsForTest([me()])
    const extra = await wellAt(9n, 1, T + 60)
    keepHere([first, extra])
    await S().writeWells(KEY, LOOKUP, place)
    expect(await wellIdsIn(bagNow())).toEqual([changed.id, extra.id].sort())
  })
})

describe('a well picked up and placed again never stands again (§8.12.9)', () => {
  it('one device, within one held minute: the standing copy the relay holds does not come back beside the new well', async () => {
    // Placed, written at once.
    const standing = await wellAt(0n, 2, T)
    keepHere([standing])
    await S().writeWells(KEY, LOOKUP, place)
    const firstAt = bagNow().created_at
    // Picked up (held, not written), then placed again with 4 cores re-using that entry: its whole line is gone.
    const out = await C().signEvent(wellTemplate({ at: { x: BASE.x + 10n, y: BASE.y + 10n, z: BASE.z + 10n }, plane: 0, cores: 2, strength: '1', placed: T, createdAt: T + 10, out: true }))
    const again = await wellAt(0n, 4, T + 20)
    setOwnWells(me(), LOOKUP, { entries: [again], keyHex: KEY_HEX, published: true, writtenAt: firstAt, gone: [wellLine(out)], pending: [again.id] })
    // The held write, its minute up.
    await S().writeWells(KEY, LOOKUP, place)
    expect(await wellIdsIn(bagNow())).toEqual([again.id])
    expect(ownWellEntries(me(), LOOKUP).map((e) => e.id)).toEqual([again.id])
  })

  it('a second device that read the pick-up: once the picked-up entry is re-used, the old well never stands again', async () => {
    // Device one placed a well and picked it up; the pick-up went out, and device two read it.
    const out = await C().signEvent(wellTemplate({ at: { x: BASE.x + 10n, y: BASE.y + 10n, z: BASE.z + 10n }, plane: 0, cores: 2, strength: '1', placed: T, createdAt: T + 10, out: true }))
    keepHere([out])
    await S().writeWells(KEY, LOOKUP, place)
    // Device one places again, re-using that entry: its line retired there.
    resetOwnWellsForTest([me()])
    const again = await wellAt(0n, 4, T + 90)
    setOwnWells(me(), LOOKUP, { entries: [again], keyHex: KEY_HEX, published: true, writtenAt: 0, gone: [wellLine(out)], pending: [again.id] })
    await S().writeWells(KEY, LOOKUP, place)
    // Device two, holding the picked-up copy, writes: at most that picked-up entry comes back, pulling nothing.
    resetOwnWellsForTest([me()])
    keepHere([out], [])
    await S().writeWells(KEY, LOOKUP, place)
    const standing = (await bagEntries(bagNow(), KEY)).filter((e) => (e as NostrEvent).kind === WELL_KIND && !(e as NostrEvent).tags.some((t) => t[0] === 'status'))
    expect(standing.map((e) => (e as NostrEvent).id)).toEqual([again.id])
    // Device one's next write drops that picked-up entry again (its line retired there): one entry, as ever stood.
    resetOwnWellsForTest([me()])
    setOwnWells(me(), LOOKUP, { entries: [again], keyHex: KEY_HEX, published: true, writtenAt: 0, gone: [wellLine(out)], pending: [] })
    await S().writeWells(KEY, LOOKUP, place)
    expect(await wellIdsIn(bagNow())).toEqual([again.id])
  })
})

describe('a well is never lost to a bag that did not know it', () => {
  it('device two writes a bag without having seen device one\'s well (a relay that lags): the well survives', async () => {
    const one = await wellAt(0n, 2, T)
    keepHere([one])
    await S().writeWells(KEY, LOOKUP, place)
    const deviceOne = { entries: [one], keyHex: KEY_HEX, published: true, writtenAt: bagNow().created_at, gone: [], pending: [] }
    // Device two: the relays it reads have not got device one's bag yet; it writes a newer bag with its own well only.
    const held = relay.events
    relay.events = []
    resetOwnWellsForTest([me()])
    const two = await wellAt(5n, 4, T + 100)
    keepHere([two])
    await S().writeWells(KEY, LOOKUP, place)
    expect(await wellIdsIn(bagNow())).toEqual([two.id])
    relay.events = [...held.filter((e) => e.kind !== HIDDEN_KIND), bagNow()]
    // Device one's next write: its well, absent from that newer bag, is kept, and device two's is carried too.
    resetOwnWellsForTest([me()])
    setOwnWells(me(), LOOKUP, deviceOne)
    await S().writeWells(KEY, LOOKUP, place)
    expect(await wellIdsIn(bagNow())).toEqual([one.id, two.id].sort())
    expect(ownWellEntries(me(), LOOKUP).map((e) => e.id).sort()).toEqual([one.id, two.id].sort())
  })
})
