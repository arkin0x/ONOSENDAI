/**
 * markerBag.test.ts - a Region Marker written into your bag of the room (store/useShards.ts writeMarker; DECK-0010
 * §8.19 draft): your ordinary h12 room bag, `d` its lookup id, sealed with the room's key; each change replaces your
 * one entry; a stranger's 3346 never goes in; and every rewrite of that bag carries your Marker forward, whatever
 * else is written into it (an Aurora here). The relay is a mock that keeps what is published. No network.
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

import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure'
import { HIDDEN_KIND, bagEntries } from '../../lib/hidden'
import type { NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { auroraTemplate, roomBaseOf } from '../../lib/aurora/auroraEntry'
import { markerTemplate, placingFields, editFields, markerFieldsOf } from '../../lib/marker/markerEntry'
import { resetOwnAurorasForTest } from '../auroraOwn'
import { keepOwnMarker, resetOwnMarkersForTest } from '../markerOwn'
import { useCyberspace } from '../useCyberspace'
import { useShards } from '../useShards'

const S = () => useShards.getState()
const C = () => useCyberspace.getState()
const me = (): string => C().identity.pubkey
const KEY = new Uint8Array(32).fill(7)
const LOOKUP = 'c'.repeat(64)
const BASE: Position = roomBaseOf({ x: (1n << 70n) + 0x5000n, y: (1n << 60n) + 0x3000n, z: (1n << 72n) + 0x9000n })
const AT: Position = { x: BASE.x + 3n, y: BASE.y + 4n, z: BASE.z + 5n }
const T = Math.floor(Date.now() / 1000) - 100

const auroraOf = async (color: string, createdAt: number): Promise<NostrEvent> => C().signEvent(auroraTemplate({ at: AT, plane: 0, color, placed: T, createdAt }))
const markerOf = async (title: string, createdAt: number): Promise<NostrEvent> => C().signEvent(markerTemplate(placingFields(AT, 0, title, '', createdAt)))
const bagNow = (): NostrEvent => relay.events.filter((e) => e.kind === HIDDEN_KIND && e.tags.some((t) => t[0] === 'd' && t[1] === LOOKUP)).sort((a, b) => b.created_at - a.created_at)[0] as NostrEvent
const kindIn = async (bag: NostrEvent, kind: number): Promise<NostrEvent[]> => (await bagEntries(bag, KEY)).filter((e) => (e as NostrEvent).kind === kind) as NostrEvent[]

beforeEach(() => {
  relay.events = []
  resetOwnAurorasForTest()
  resetOwnMarkersForTest([me()])
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null })
  useCyberspace.setState({ live: true, spectate: null, transit: null })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('the Region Marker in your room bag', () => {
  it('goes into your bag of the room, sealed with its key, d = the lookup id', async () => {
    const e = await markerOf('Quiet Stacks', T)
    expect((await S().writeMarker(e, KEY, LOOKUP, { at: AT, plane: 0 })).published).toBe(true)
    const bag = bagNow()
    expect([bag.pubkey, bag.kind]).toEqual([me(), 33330])
    expect(bag.content).not.toContain('Quiet Stacks')
    expect((await kindIn(bag, 3346)).map((x) => x.id)).toEqual([e.id])
  })

  it('each change replaces your one entry, and a stranger\'s never goes in', async () => {
    const first = await markerOf('Quiet Stacks', T)
    await S().writeMarker(first, KEY, LOOKUP, { at: AT, plane: 0 })
    const edited = await C().signEvent(markerTemplate(editFields(markerFieldsOf(first)!, 'Quiet Stacks, renamed', '', T + 60)))
    await S().writeMarker(edited, KEY, LOOKUP, { at: AT, plane: 0 })
    expect((await kindIn(bagNow(), 3346)).map((x) => x.id)).toEqual([edited.id])
    const stranger = finalizeEvent(markerTemplate(placingFields(AT, 0, 'Not yours', '', T)), generateSecretKey()) as NostrEvent
    await expect(S().writeMarker(stranger, KEY, LOOKUP, { at: AT, plane: 0 })).rejects.toThrow()
  })

  it('an Aurora written into the same bag carries your Marker forward, and the Marker carries the Aurora', async () => {
    const marker = await markerOf('Quiet Stacks', T)
    keepOwnMarker(me(), LOOKUP, { entry: marker, keyHex: '07'.repeat(32), published: false, changedAt: Date.now() })
    await S().writeMarker(marker, KEY, LOOKUP, { at: AT, plane: 0 })
    const aurora = await auroraOf('#3a2fd0', T + 30)
    await S().writeAurora(aurora, KEY, LOOKUP, { at: AT, plane: 0 })
    expect((await kindIn(bagNow(), 3346)).map((x) => x.id)).toEqual([marker.id])
    expect((await kindIn(bagNow(), 3344)).map((x) => x.id)).toEqual([aurora.id])
    const edited = await C().signEvent(markerTemplate(editFields(markerFieldsOf(marker)!, 'Renamed', '', T + 90)))
    await S().writeMarker(edited, KEY, LOOKUP, { at: AT, plane: 0 })
    expect((await kindIn(bagNow(), 3346)).map((x) => x.id)).toEqual([edited.id])
    expect((await kindIn(bagNow(), 3344)).map((x) => x.id)).toEqual([aurora.id])
  })

  it('a Marker this device holds but the relay\'s bag lacks is carried into the next rewrite', async () => {
    // Placed on this device, its write lost: the next rewrite of the bag puts it back.
    const marker = await markerOf('Quiet Stacks', T)
    keepOwnMarker(me(), LOOKUP, { entry: marker, keyHex: '07'.repeat(32), published: false, changedAt: Date.now() })
    await S().writeAurora(await auroraOf('#3a2fd0', T + 30), KEY, LOOKUP, { at: AT, plane: 0 })
    expect((await kindIn(bagNow(), 3346)).map((x) => x.id)).toEqual([marker.id])
  })

  it('LOCAL publishes nothing', async () => {
    useCyberspace.setState({ live: false })
    expect((await S().writeMarker(await markerOf('Quiet Stacks', T), KEY, LOOKUP, { at: AT, plane: 0 })).published).toBe(false)
    expect(relay.events).toEqual([])
  })
})
