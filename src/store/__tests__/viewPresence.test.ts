/**
 * viewPresence.test.ts - who the view's own feed holds (store/viewPresence.ts): each person's newest action there,
 * nobody whose newest action stands elsewhere, and nobody once the feed closes.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Filter } from 'nostr-tools/filter'

const subs: Array<{ filter: Filter; onEvent: (ev: NostrEvent) => void; onEose?: () => void; open: boolean }> = []
/** What a read by author answers. */
let byAuthor: NostrEvent[] = []
const authorReads: Filter[] = []

vi.mock('../../lib/relay', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/relay')>()),
  subscribe: (filter: Filter, onEvent: (ev: NostrEvent) => void, onEose?: () => void) => {
    const s = { filter, onEvent, onEose, open: true }
    subs.push(s)
    return () => { s.open = false }
  },
  query: async () => [],
  queryEach: async (filter: Filter) => {
    if (!filter.authors) return [{ url: 'wss://relay.test/', outcome: 'answered' as const, events: [] }]
    authorReads.push(filter)
    const authors = new Set(filter.authors)
    return [{ url: 'wss://relay.test/', outcome: 'answered' as const, events: byAuthor.filter((e) => authors.has(e.pubkey)) }]
  },
}))
vi.mock('../../lib/neighborChains', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/neighborChains')>()),
  readChain: async () => null,
}))

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { hopTemplate, positionHex, type NostrEvent } from '../../lib/events'
import type { Position } from '../../lib/space'
import { useCyberspace } from '../useCyberspace'
import { startPresence, stopPresence, usePresence } from '../usePresence'
import { VIEW_PRESENCE_LIMIT, useViewPresence, viewFeedSector } from '../viewPresence'
import { useTv } from '../useTv'

const SECTOR = 1n << 30n
const here: Position = { x: 5n * SECTOR + 7n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }
const far: Position = { x: 40n * SECTOR + 100n, y: 9n * SECTOR + 1n, z: 3n * SECTOR + 2n }

const hopBy = (sk: Uint8Array, to: Position, createdAt: number): NostrEvent =>
  finalizeEvent(hopTemplate({ createdAt, genesisId: 'a'.repeat(64), previousId: 'b'.repeat(64), prevCoordHex: positionHex(to, 0), to, plane: 0, proofHash: 'c'.repeat(64), mn: '0'.repeat(16), mp: '00' }), sk) as NostrEvent

const viewFeed = () => subs.find((s) => s.open && !s.filter.authors && (s.filter['#X'] as string[])[1] === '40')

async function viewFar(): Promise<NonNullable<ReturnType<typeof viewFeed>>> {
  startPresence()
  useCyberspace.setState({ focus: { position: far, plane: 0, label: 'VIEW', drive: true, view: true }, cursor: far, anchor: far, anchorPlane: 0, walking: false })
  await vi.waitFor(() => expect(viewFeed()).toBeDefined(), { timeout: 3000 })
  return viewFeed()!
}

beforeEach(() => {
  stopPresence()
  useTv.setState({ on: false })
  localStorage.clear()
  subs.length = 0
  authorReads.length = 0
  byAuthor = []
  useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: getPublicKey(generateSecretKey()) }, position: here, cursor: here, anchor: here, anchorPlane: 0, plane: 0, focus: null, spectate: null, targets: {}, scaleExp: 0 })
})

describe('when the view needs a feed of its own', () => {
  const s = { focus: null, spectate: null, scaleExp: 0, anchor: far, position: here }
  it('a view up, resting in another sector, below 2^10', () => {
    expect(viewFeedSector({ ...s, focus: { position: far, plane: 0, label: 'VIEW' } })).toBe('40-9-3')
    expect(viewFeedSector({ ...s, spectate: {} as never })).toBe('40-9-3')
  })
  it('not on Cyberspace TV, whose shots are views nothing draws people in', () => {
    expect(viewFeedSector({ ...s, focus: { position: far, plane: 0, label: 'CYBERSPACE TV' } }, true)).toBeNull()
  })

  it('not without a view, not at 2^10, not in your own sector', () => {
    expect(viewFeedSector(s)).toBeNull()
    expect(viewFeedSector({ ...s, focus: { position: far, plane: 0, label: 'VIEW' }, scaleExp: 10 })).toBeNull()
    expect(viewFeedSector({ ...s, focus: { position: here, plane: 0, label: 'VIEW' }, anchor: { ...here, x: here.x + 9n } })).toBeNull()
  })
})

describe("the view's feed", () => {
  it('asks for the newest actions there, then live ones, in one subscription', async () => {
    const f = await viewFar()
    expect(f.filter.limit).toBe(VIEW_PRESENCE_LIMIT)
    expect(subs.filter((x) => x.open && !x.filter.authors)).toHaveLength(2)
  })

  it('holds each person at their newest action there, and not you', async () => {
    const f = await viewFar()
    const sk = generateSecretKey()
    f.onEvent(hopBy(sk, { ...far, x: far.x + 1n }, 100))
    f.onEvent(hopBy(sk, { ...far, x: far.x + 2n }, 200))
    f.onEvent(hopBy(sk, { ...far, x: far.x + 3n }, 150))
    expect(useViewPresence.getState().people[getPublicKey(sk)].position.x).toBe(far.x + 2n)
    const mine = generateSecretKey()
    useCyberspace.setState({ identity: { ...useCyberspace.getState().identity, pubkey: getPublicKey(mine) } })
    f.onEvent(hopBy(mine, far, 300))
    expect(useViewPresence.getState().people[getPublicKey(mine)]).toBeUndefined()
    expect(usePresence.getState().people[getPublicKey(sk)]).toBeUndefined()
  })

  it('after its first answer, drops someone whose newest action stands elsewhere, and an older one there never brings them back', async () => {
    const f = await viewFar()
    const stays = generateSecretKey(), leaves = generateSecretKey()
    f.onEvent(hopBy(stays, { ...far, x: far.x + 1n }, 100))
    const old = hopBy(leaves, { ...far, x: far.x + 4n }, 100)
    f.onEvent(old)
    byAuthor = [hopBy(leaves, here, 500)]
    f.onEose?.()
    await vi.waitFor(() => expect(useViewPresence.getState().people[getPublicKey(leaves)]).toBeUndefined())
    expect(authorReads).toHaveLength(1)
    expect(authorReads[0].limit).toBeGreaterThan(0)
    f.onEvent(old)
    expect(useViewPresence.getState().people[getPublicKey(leaves)]).toBeUndefined()
    expect(useViewPresence.getState().people[getPublicKey(stays)]).toBeDefined()
  })

  it('opens nothing while Cyberspace TV is on, closes when it comes on, and asks again when it goes off', async () => {
    useTv.setState({ on: true })
    startPresence()
    useCyberspace.setState({ focus: { position: far, plane: 0, label: 'CYBERSPACE TV' }, cursor: far, anchor: far, anchorPlane: 0, walking: false })
    await new Promise((r) => setTimeout(r, 1500))
    expect(viewFeed()).toBeUndefined()
    useTv.setState({ on: false })
    await vi.waitFor(() => expect(viewFeed()).toBeDefined(), { timeout: 3000 })
    const f = viewFeed()!
    useTv.setState({ on: true })
    expect(f.open).toBe(false)
    expect(useViewPresence.getState().sector).toBeNull()
  })

  it('forgets everyone when it closes', async () => {
    const f = await viewFar()
    f.onEvent(hopBy(generateSecretKey(), { ...far, x: far.x + 1n }, 100))
    expect(Object.keys(useViewPresence.getState().people)).toHaveLength(1)
    useCyberspace.setState({ focus: null, anchor: here, cursor: here, walking: true })
    expect(f.open).toBe(false)
    expect(useViewPresence.getState()).toMatchObject({ sector: null, people: {} })
    // A late event for the closed feed is not taken in.
    f.onEvent(hopBy(generateSecretKey(), { ...far, x: far.x + 2n }, 200))
    expect(Object.keys(useViewPresence.getState().people)).toHaveLength(0)
  })
})
