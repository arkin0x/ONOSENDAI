/**
 * auroraBag.test.ts - an Aurora written into your bag of the room (store/useShards.ts writeAurora; DECK-0010 §8.8.4):
 * the bag is your ordinary h12 room bag, `d` its lookup id, the entry sealed inside it with the room's key; each change
 * replaces your one entry, never adds a second; a stranger's 3344 never goes in; everything else in the bag is
 * carried; LOCAL publishes nothing. The relay is a mock that keeps what is published
 * and answers by `d`. No network.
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
import { resetOwnAurorasForTest } from '../auroraOwn'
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

const entryOf = async (color: string, createdAt: number): Promise<NostrEvent> => C().signEvent(auroraTemplate({ at: AT, plane: 0, color, placed: T, createdAt }))
const bagNow = (): NostrEvent => relay.events.filter((e) => e.kind === HIDDEN_KIND && e.tags.some((t) => t[0] === 'd' && t[1] === LOOKUP)).sort((a, b) => b.created_at - a.created_at)[0] as NostrEvent
const auroraEntriesIn = async (bag: NostrEvent): Promise<NostrEvent[]> => (await bagEntries(bag, KEY)).filter((e) => (e as NostrEvent).kind === 3344) as NostrEvent[]

beforeEach(() => {
  relay.events = []
  resetOwnAurorasForTest()
  useShards.setState({ mine: [], deleted: {}, deletedBags: {}, discovered: {}, pending: null })
  useCyberspace.setState({ live: true, spectate: null, transit: null })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('the Aurora in your room bag', () => {
  it('goes into your bag of the room, sealed with its key, d = the lookup id', async () => {
    const e = await entryOf('#3a2fd0', T)
    const r = await S().writeAurora(e, KEY, LOOKUP, { at: AT, plane: 0 })
    expect(r.published).toBe(true)
    const bag = bagNow()
    expect(bag.pubkey).toBe(me())
    expect(bag.kind).toBe(33330)
    expect(bag.content).not.toContain('3a2fd0')
    const inside = await auroraEntriesIn(bag)
    expect(inside.map((x) => x.id)).toEqual([e.id])
  })

  it('each change replaces your one entry; it never adds a second, and never takes a stranger\'s', async () => {
    await S().writeAurora(await entryOf('#3a2fd0', T), KEY, LOOKUP, { at: AT, plane: 0 })
    const second = await entryOf('#00ff00', T + 60)
    await S().writeAurora(second, KEY, LOOKUP, { at: AT, plane: 0 })
    expect((await auroraEntriesIn(bagNow())).map((x) => x.id)).toEqual([second.id])
    const stranger = finalizeEvent(auroraTemplate({ at: AT, plane: 0, color: '#ffffff', placed: T, createdAt: T }), generateSecretKey()) as NostrEvent
    await expect(S().writeAurora(stranger, KEY, LOOKUP, { at: AT, plane: 0 })).rejects.toThrow()
  })

  it('LOCAL publishes nothing', async () => {
    useCyberspace.setState({ live: false })
    const r = await S().writeAurora(await entryOf('#3a2fd0', T), KEY, LOOKUP, { at: AT, plane: 0 })
    expect(r.published).toBe(false)
    expect(relay.events).toEqual([])
  })
})
