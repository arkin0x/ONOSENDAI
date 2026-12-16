/**
 * speakeasyBindingsIdb.test.ts - SPEAKEASY MODE: the bindings' IndexedDB
 * store (lib/speakeasyRoute.ts idbStore). One record read at a time, never
 * every record; a record is pruned BOUND_KEEP_MS after the speakeasy took its
 * event (not after it was written); one it never took is kept, however old,
 * so its event stays bound.
 * fake-indexeddb stands in for the browser's; nothing opens a socket.
 */
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOUND_KEEP_MS, idbStore } from '../speakeasyRoute'

const ME = 'b'.repeat(64)
const YOU = 'c'.repeat(64)
const ROOM = 'wss://relay.onosendai.tech/C/abc'

afterEach(() => { vi.useRealTimers() })

describe('the bindings kept in IndexedDB', () => {
  it('reads one record by id, under its identity only', async () => {
    const store = idbStore()!
    await store.put(ME, '1'.repeat(64), ROOM)
    expect(await store.get(ME, '1'.repeat(64))).toBe(ROOM)
    expect(await store.get(YOU, '1'.repeat(64))).toBeNull()
    expect(await store.get(ME, '2'.repeat(64))).toBeNull()
  })

  it('prunes from when the speakeasy took it: old sends go; never-sent, recent sends and other identities stay', async () => {
    const store = idbStore()!
    const old = Date.now() - BOUND_KEEP_MS - 60_000
    // Written long ago, all of them.
    vi.useFakeTimers({ toFake: ['Date'], now: old })
    for (const id of ['a', 'b', 'd', 'f']) await store.put(ME, id.repeat(64), ROOM)
    await store.put(YOU, 'c'.repeat(64), ROOM)
    // Taken long ago: a, and c (another identity).
    await store.sent!(ME, 'a'.repeat(64))
    await store.sent!(YOU, 'c'.repeat(64))
    vi.useRealTimers()
    // Taken just now, though written long ago: d. Never taken: b. f is taken now too.
    await store.sent!(ME, 'd'.repeat(64))
    await store.sent!(ME, 'f'.repeat(64))
    await store.prune!(ME, Date.now() - BOUND_KEEP_MS)
    expect(await store.get(ME, 'a'.repeat(64))).toBeNull()
    expect(await store.get(ME, 'b'.repeat(64))).toBe(ROOM)
    expect(await store.get(ME, 'd'.repeat(64))).toBe(ROOM)
    expect(await store.get(ME, 'f'.repeat(64))).toBe(ROOM)
    // Another identity's records are its own page's to prune.
    expect(await store.get(YOU, 'c'.repeat(64))).toBe(ROOM)
  })

  it('marked sent twice: the first time it was taken counts', async () => {
    const store = idbStore()!
    const old = Date.now() - BOUND_KEEP_MS - 60_000
    await store.put(ME, '7'.repeat(64), ROOM)
    vi.useFakeTimers({ toFake: ['Date'], now: old })
    await store.sent!(ME, '7'.repeat(64))
    vi.useRealTimers()
    await store.sent!(ME, '7'.repeat(64))
    await store.prune!(ME, Date.now() - BOUND_KEEP_MS)
    expect(await store.get(ME, '7'.repeat(64))).toBeNull()
  })

  it('marking a record sent that is not there writes nothing', async () => {
    const store = idbStore()!
    await store.sent!(ME, 'e'.repeat(64))
    expect(await store.get(ME, 'e'.repeat(64))).toBeNull()
  })
})
