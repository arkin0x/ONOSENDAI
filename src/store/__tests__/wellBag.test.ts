/**
 * wellBag.test.ts - your gravity wells in your bag of the room (DECK-0010 §8.12.4, §8.12.9), written from two devices:
 * a rewrite carries this device's wells merged with the relay's, so a well another device of yours placed is never
 * dropped (review of #1345).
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
import { ownWellEntries, resetOwnWellsForTest, setOwnWells } from '../wellOwn'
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
/** This device's own set for the room, as a placing leaves it. */
const keepHere = (entries: NostrEvent[]): void => setOwnWells(me(), LOOKUP, { entries, keyHex: KEY_HEX, published: false, writtenAt: 0, gone: [] })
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
