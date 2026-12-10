/**
 * chainPages.test.ts - a chain read a page at a time (lib/chainStore.ts
 * readChainPaged) reads what one whole read reads (lib/eventDb/chainRows.ts
 * readChain), flags and all, and a chain that changes between its pages is
 * read again, never stitched from two versions.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure'
import { closeEventDb, withEventDb } from '../connection'
import { commitChain, markSeen, readChain, readChainPage, type ChainCommit } from '../chainRows'
import type { NostrEvent } from '../../events'

/** Between pages: what the test does there, once (a commit of another tab). */
const between: { run: (() => Promise<void>) | null; pages: number } = { run: null, pages: 0 }
vi.mock('../client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../client')>()
  return {
    ...real,
    callEventDb: async (...a: Parameters<typeof real.callEventDb>) => {
      const answer = await real.callEventDb(...a)
      if (a[0] === 'readChainPage') {
        between.pages++
        const run = between.run
        between.run = null
        if (run) await run()
      }
      return answer
    },
  }
})

const { chainOfPages, readPaging, readRows } = await import('../../chainStore')
const { CANONICAL_URL: RELAY } = await import('../../canonicalHeld')

const sk = generateSecretKey()
const pk = getPublicKey(sk)
const action = (n: number): NostrEvent => finalizeEvent({ kind: 3333, created_at: 1000 + n, tags: [['A', 'hop'], ['n', String(n)]], content: '' }, sk) as NostrEvent
const chain = Array.from({ length: 8 }, (_, i) => action(i))

function commit(events: NostrEvent[], keep: number, expectHead: string | null, acks: string[] = []): ChainCommit {
  return {
    pubkey: pk, expectHead, keep, rows: events.slice(keep).map((event, i) => ({ event, nip01: (i % 2 === 0 ? 1 : 0) as 0 | 1, acked: false })), acks,
    length: events.length, headId: events[events.length - 1].id, spawnId: events[0].id, savedAt: 5, held: false, stats: { hops: 3 },
  }
}

const plainIds = (events: NostrEvent[]): string[] => events.map((e) => e.id)

beforeEach(async () => {
  closeEventDb()
  ;(globalThis as { indexedDB?: IDBFactory }).indexedDB = new IDBFactory()
  between.run = null
  between.pages = 0
  await withEventDb((db) => commitChain(db, commit(chain, 0, null)))
  await withEventDb((db) => commitChain(db, commit(chain, 8, chain[7].id, [chain[1].id, chain[4].id])))
  await withEventDb((db) => markSeen(db, pk, [chain[1].id, chain[6].id], RELAY))
})

afterEach(() => { readPaging.rows = 2_000 })

describe('a chain read in pages', () => {
  it('joins into exactly what one whole read reads', async () => {
    const whole = await withEventDb((db) => readChain(db, pk, RELAY))
    const pages = []
    for (let from = 0; from < chain.length; from += 3) pages.push((await withEventDb((db) => readChainPage(db, pk, from, 3, RELAY)))!)
    expect(pages.map((p) => p.events.length)).toEqual([3, 3, 2])
    const joined = chainOfPages(pages)
    expect(plainIds(joined.events)).toEqual(plainIds(whole!.events))
    expect(joined).toEqual(whole)
  })

  it('reads none for an identity with no chain, and nothing past the end', async () => {
    expect(await withEventDb((db) => readChainPage(db, 'f'.repeat(64), 0, 3, RELAY))).toBeNull()
    expect((await withEventDb((db) => readChainPage(db, pk, 8, 3, RELAY)))!.events).toEqual([])
  })

  it('the load reads it a page at a time, and takes the same chain', async () => {
    readPaging.rows = 3
    const read = await readRows(pk)
    expect(between.pages).toBe(3)
    const whole = await withEventDb((db) => readChain(db, pk, RELAY))
    expect(read).toEqual(whole)
  })

  it('a move of another tab between pages: read again from the start, and the new chain is taken whole', async () => {
    readPaging.rows = 3
    const longer = [...chain, action(8)]
    between.run = async () => { await withEventDb((db) => commitChain(db, commit(longer, 8, chain[7].id))) }
    const read = await readRows(pk)
    expect(read).not.toBe('timeout')
    expect(read).not.toBe('unreadable')
    const got = read as Exclude<typeof read, 'timeout' | 'unreadable' | null>
    expect(plainIds(got.events)).toEqual(plainIds(longer))
    expect(got.generation).toBe(2)
    // Two pages of the first try (the second sees the new record), then three of the second (9 rows).
    expect(between.pages).toBe(2 + 3)
  })
})
