/**
 * adoptOldSpawns.test.ts - a head look's answer carries every spawn the
 * identity ever signed (chains.ts spawnsFilter). A spawn older than the chain
 * in hand's own changes nothing (newest spawn wins), so an answer of those and
 * moves already in hand must end at adoptChain's early return, not build the
 * whole chain to find so: about 0.5 s a look on the owner's 31,000-move chain,
 * frozen mid-walk (owner's desktop diag, 2026-12-04).
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

if (typeof localStorage === 'undefined') {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
}

const builds = vi.hoisted(() => ({ n: 0 }))
vi.mock('../../lib/events', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../lib/events')>()
  return { ...real, buildChain: (...a: Parameters<typeof real.buildChain>) => { builds.n++; return real.buildChain(...a) } }
})

import { ACTION_KIND, spawnTemplate, type NostrEvent } from '../../lib/events'
import { withoutLosingSpawns } from '../../lib/chainOrphans'
import { setMarkFlusher, useCyberspace } from '../useCyberspace'
import { placeSpawn } from '../fixtures/placeSpawn'

const S = () => useCyberspace.getState()
const hex = (n: number): string => n.toString(16).padStart(64, '0')

/** A hop that parses: the tags parseAction insists on, and nothing else. */
function hop(id: string, prev: string, genesis: string, createdAt: number, coord: string): NostrEvent {
  return {
    id,
    pubkey: S().identity.pubkey,
    created_at: createdAt,
    kind: ACTION_KIND,
    content: '',
    sig: '0'.repeat(128),
    tags: [
      ['A', 'hop'],
      ['C', coord],
      ['c', S().identity.pubkey],
      ['S', '0-0-0'],
      ['e', genesis, '', 'genesis'],
      ['e', prev, '', 'previous'],
      ['proof', hex(0xbeef)],
    ],
  } as NostrEvent
}

function spawnAt(id: string, createdAt: number, pubkey = S().identity.pubkey): NostrEvent {
  return { ...spawnTemplate(pubkey, createdAt), id, pubkey, sig: '0'.repeat(128) } as NostrEvent
}

describe('spawns older than the chain in hand', () => {
  let fresh: Pick<ReturnType<typeof S>, 'events' | 'prevEventId' | 'genesisId' | 'published'>

  beforeAll(async () => {
    await placeSpawn()
    const spawn = S().events[0]
    const first = hop(hex(1), spawn.id, spawn.id, spawn.created_at + 10, hex(0xaa))
    const second = hop(hex(2), first.id, spawn.id, spawn.created_at + 20, hex(0xbb))
    fresh = {
      events: [spawn, first, second],
      prevEventId: second.id,
      genesisId: spawn.id,
      published: { ...S().published, [first.id]: 'ok', [second.id]: 'ok' },
    }
  })

  beforeEach(() => {
    useCyberspace.setState({ ...fresh, events: [...fresh.events], published: { ...fresh.published }, forkNotice: null, chainConflict: null })
    S().actions()
    builds.n = 0
  })

  it('a head look answered with the old spawns and the moves in hand builds nothing and changes nothing', () => {
    const [spawn, , second] = S().events
    const before = S().events
    S().adoptChain([spawnAt(hex(0x51), spawn.created_at - 500), spawnAt(hex(0x52), spawn.created_at - 100), spawn, second])
    expect(builds.n).toBe(0)
    expect(S().events).toBe(before)
    expect(S().genesisId).toBe(spawn.id)
    expect(S().forkNotice).toBeNull()
  })

  it('nor does it write the publish marks inside the relay message: nothing new of this identity\'s came', () => {
    const [spawn, , second] = S().events
    let flushed = 0
    setMarkFlusher(() => { flushed++ })
    try {
      S().adoptChain([spawnAt(hex(0x51), spawn.created_at - 500), spawnAt(hex(0x52), spawn.created_at - 100), spawn, second])
      expect(flushed).toBe(0)
      // A move not in hand still writes them first, as before.
      S().adoptChain([spawnAt(hex(0x51), spawn.created_at - 500), hop(hex(4), second.id, spawn.id, spawn.created_at + 40, hex(0xdd))])
      expect(flushed).toBe(1)
    } finally {
      setMarkFlusher(null)
    }
  })

  it('a newer spawn among them still takes over', () => {
    const [spawn] = S().events
    const respawn = spawnAt(hex(0x60), spawn.created_at + 100)
    S().adoptChain([spawnAt(hex(0x51), spawn.created_at - 500), respawn])
    expect(S().genesisId).toBe(respawn.id)
    expect(S().forkNotice).toEqual(expect.objectContaining({ replaced: true }))
  })

  it('a move of another device among them is still adopted', () => {
    const [spawn, , second] = S().events
    const theirs = hop(hex(3), second.id, spawn.id, spawn.created_at + 30, hex(0xcc))
    S().adoptChain([spawnAt(hex(0x51), spawn.created_at - 500), spawn, second, theirs])
    expect(S().prevEventId).toBe(theirs.id)
  })

  it('a same-second spawn loses on the smaller id and wins on the larger (CYBERSPACE_V2.md §8.7.3 rule 1)', () => {
    const spawn = S().events[0]
    const smaller = spawnAt('0'.repeat(64), spawn.created_at)
    const larger = spawnAt('f'.repeat(64), spawn.created_at)
    expect(withoutLosingSpawns([smaller], spawn)).toEqual([])
    expect(withoutLosingSpawns([larger], spawn)).toEqual([larger])
  })

  it('keeps what is not an older spawn of the same identity, and the same array when nothing goes', () => {
    const spawn = S().events[0]
    const someoneElse = spawnAt(hex(0x70), spawn.created_at - 100, 'ab'.repeat(32))
    const moves = S().events.slice(1)
    const incoming = [spawn, ...moves, someoneElse]
    expect(withoutLosingSpawns(incoming, spawn)).toBe(incoming)
    expect(withoutLosingSpawns(incoming, undefined)).toBe(incoming)
  })
})
