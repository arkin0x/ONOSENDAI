/**
 * codexPlaces.test.ts - a pinned landfall's place, read back from the player's own hyperjumps (lib/codexPlaces.ts):
 * the earliest ride to the height that came down in dataspace on their current chain; nothing from another key,
 * another height, ideaspace or an abandoned chain.
 */

import { describe, expect, it, vi } from 'vitest'

const relay = vi.hoisted(() => ({ filters: [] as Array<Record<string, unknown>>, answer: (_f: Record<string, unknown>): unknown[] => [], whole: (_f: Record<string, unknown>): boolean => true }))
vi.mock('../relay', () => ({
  CYBERSPACE_RELAY: 'wss://main-relay.test',
  queryAny: vi.fn(async (_relays: string[], f: Record<string, unknown>, _wait: number, opts: { onAnswers?: (a: unknown[], whole: boolean) => void } = {}) => {
    relay.filters.push(f)
    opts.onAnswers?.([], relay.whole(f))
    return relay.answer(f)
  }),
}))
import { hyperjumpTemplate, positionHex, type NostrEvent } from '../events'
import { surfacePosition } from '../earthSurface'
import { MAX_HEIGHTS, RIDES_PER_HEIGHT, chainOf, placesOf, readLandfallPlaces } from '../codexPlaces'
import { parseAction } from '../events'

const ME = 'a'.repeat(64)
const YOU = 'b'.repeat(64)
const MPLS = positionHex(surfacePosition(44.97, -93.26), 0)
const SYDNEY = positionHex(surfacePosition(-33.86, 151.2), 0)
const IDEA = positionHex(surfacePosition(10, 10), 1)

let n = 0
const NOW = '1'.repeat(64)
const OLD = '4'.repeat(64)

function ride(to: number, coordHex: string, at: number, pubkey = ME, genesis = NOW): NostrEvent {
  n += 1
  const t = hyperjumpTemplate({ createdAt: at, genesisId: genesis, previousId: '2'.repeat(64), prevCoordHex: '0'.repeat(64), toCoordHex: coordHex, fromHeight: to - 1, toHeight: to, rootHex: '3'.repeat(64), mp: 'aa', mnHex: '0'.repeat(16) })
  return { ...t, id: String(n).padStart(64, '0'), pubkey, sig: 's' }
}

describe('a pinned landfall\'s place', () => {
  it('the earliest ride to the height that came down in dataspace', () => {
    const events = [ride(873_402, SYDNEY, 300), ride(873_402, MPLS, 200), ride(873_402, IDEA, 100), ride(901_900, IDEA, 50)]
    expect(placesOf(events, ME, [873_402, 901_900], NOW)).toEqual({ 873402: MPLS })
  })

  it('nothing from another key, or for a height not asked', () => {
    expect(placesOf([ride(873_402, MPLS, 100, YOU), ride(873_403, SYDNEY, 100)], ME, [873_402], NOW)).toEqual({})
  })

  it('the current chain only: an earlier ride on an abandoned chain is passed over; no chain known, no place', () => {
    const events = [ride(873_402, MPLS, 100, ME, OLD), ride(873_402, SYDNEY, 200, ME, NOW)]
    expect(placesOf(events, ME, [873_402], NOW)).toEqual({ 873402: SYDNEY })
    expect(placesOf(events, ME, [873_402], null)).toEqual({})
  })

  it('the current chain is the newest action\'s genesis', () => {
    expect(chainOf(parseAction(ride(5, MPLS, 300)))).toBe(NOW)
    expect(chainOf(null)).toBeNull()
  })
})

describe('asking the main relay', () => {
  it('the newest action first, then one request per height, each its own limit; at most MAX_HEIGHTS', async () => {
    relay.filters = []
    relay.whole = () => true
    relay.answer = (f) => (f.limit === 1 ? [ride(1, MPLS, 900)] : (f['#B'] as string[])[0] === '873402' ? [ride(873_402, MPLS, 100)] : [])
    const heights = Array.from({ length: 15 }, (_, i) => 873_402 + i)
    const got = await readLandfallPlaces(ME, heights)
    expect(got).toEqual({ at: { 873402: MPLS }, complete: true })
    expect(relay.filters[0]).toEqual({ kinds: [3333], authors: [ME], limit: 1 })
    const per = relay.filters.slice(1)
    expect(per).toHaveLength(MAX_HEIGHTS)
    for (const [i, f] of per.entries()) expect(f).toEqual({ kinds: [3333], authors: [ME], '#B': [String(873_402 + i)], limit: RIDES_PER_HEIGHT })
  })

  it('no newest action (the relay silent): nothing asked per height, and nothing worth keeping', async () => {
    relay.filters = []
    relay.answer = () => []
    expect(await readLandfallPlaces(ME, [873_402])).toEqual({ at: {}, complete: false })
    expect(relay.filters).toHaveLength(1)
  })

  it('one height\'s request not answered whole: the places found are drawn, but the read is not complete', async () => {
    relay.filters = []
    relay.answer = (f) => (f.limit === 1 ? [ride(1, MPLS, 900)] : (f['#B'] as string[])[0] === '873402' ? [ride(873_402, MPLS, 100)] : [])
    relay.whole = (f) => (f['#B'] as string[] | undefined)?.[0] !== '873403'
    expect(await readLandfallPlaces(ME, [873_402, 873_403])).toEqual({ at: { 873402: MPLS }, complete: false })
    relay.whole = () => true
  })
})
