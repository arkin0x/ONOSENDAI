/**
 * foundDbPages.test.ts: the bags an identity found are read back in pages,
 * each its own request, so a long list is never copied out of the database in
 * one task (owner's diag, 2026-12-04: one read of all of them, 1,348 ms at load).
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NostrEvent } from 'nostr-tools/pure'
import { READ_PAGE, openFoundDb, readFound, writeFound, type FoundBag } from '../foundDb'

const ME = 'ee'.repeat(32)
const OTHER = 'ef'.repeat(32)
const BEFORE = 'ed'.repeat(32)

const row = (owner: string, n: number): FoundBag => ({
  rowKey: `${owner}/${'ab'.repeat(32)}:${String(n).padStart(4, '0')}`,
  owner,
  outer: { id: `id${n}` } as NostrEvent,
  keyHex: '00'.repeat(32),
  refs: {},
  itemIds: [],
  seenAt: n,
})

beforeEach(() => { ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory() })
afterEach(() => { vi.restoreAllMocks() })

describe('found bags are read back a page at a time', () => {
  it('every row of this identity, in pages of READ_PAGE requests, and none of the identities beside it', async () => {
    const db = await openFoundDb()
    const mine = Array.from({ length: READ_PAGE * 2 + 5 }, (_, i) => row(ME, i))
    // Keys just below and just above this identity's: a page must not run into them.
    await writeFound(db, [...mine, row(OTHER, 1), row(OTHER, 2), row(BEFORE, 1)])
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll')
    const back = await readFound(db, ME)
    expect(back.map((r) => r.rowKey).sort()).toEqual(mine.map((r) => r.rowKey).sort())
    expect(getAll).toHaveBeenCalledTimes(3)
    for (const call of getAll.mock.calls) expect(call[1]).toBe(READ_PAGE)
  })

  it('an exact multiple of a page ends on an empty read; no rows is one read', async () => {
    const db = await openFoundDb()
    await writeFound(db, Array.from({ length: READ_PAGE * 2 }, (_, i) => row(ME, i)))
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll')
    expect(await readFound(db, ME)).toHaveLength(READ_PAGE * 2)
    expect(getAll).toHaveBeenCalledTimes(3)
    getAll.mockClear()
    expect(await readFound(db, OTHER)).toEqual([])
    expect(getAll).toHaveBeenCalledTimes(1)
  })

  it('a row that is not a found bag is skipped, and the pages go on past it', async () => {
    const db = await openFoundDb()
    const rows = Array.from({ length: READ_PAGE + 3 }, (_, i) => row(ME, i))
    await writeFound(db, rows)
    const bad = { ...row(ME, 5), refs: undefined } as unknown as FoundBag
    await writeFound(db, [bad])
    const back = await readFound(db, ME, 4)
    expect(back).toHaveLength(READ_PAGE + 2)
    expect(back.some((r) => r.rowKey === bad.rowKey)).toBe(false)
  })
})
