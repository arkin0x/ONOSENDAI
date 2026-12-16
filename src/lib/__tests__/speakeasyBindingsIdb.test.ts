/**
 * speakeasyBindingsIdb.test.ts - SPEAKEASY MODE: the bindings' IndexedDB
 * store (lib/speakeasyRoute.ts idbStore). One record read at a time, never
 * every record; a record whose event the speakeasy took is pruned once old;
 * one it never took is kept, however old, so its event stays bound.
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

  it('prunes what the speakeasy took once old; keeps what it never took, and anything newer', async () => {
    const store = idbStore()!
    const old = Date.now() - BOUND_KEEP_MS - 60_000
    vi.useFakeTimers({ toFake: ['Date'], now: old })
    await store.put(ME, 'a'.repeat(64), ROOM)
    await store.put(ME, 'b'.repeat(64), ROOM)
    await store.put(YOU, 'c'.repeat(64), ROOM)
    vi.useRealTimers()
    await store.put(ME, 'd'.repeat(64), ROOM)
    // Taken by the speakeasy: a (old), c (old, another identity), d (new). b never was.
    await store.sent!(ME, 'a'.repeat(64))
    await store.sent!(YOU, 'c'.repeat(64))
    await store.sent!(ME, 'd'.repeat(64))
    await store.prune!(ME, Date.now() - BOUND_KEEP_MS)
    expect(await store.get(ME, 'a'.repeat(64))).toBeNull()
    expect(await store.get(ME, 'b'.repeat(64))).toBe(ROOM)
    expect(await store.get(ME, 'd'.repeat(64))).toBe(ROOM)
    // Another identity's records are its own page's to prune.
    expect(await store.get(YOU, 'c'.repeat(64))).toBe(ROOM)
  })

  it('marking a record sent that is not there writes nothing', async () => {
    const store = idbStore()!
    await store.sent!(ME, 'e'.repeat(64))
    expect(await store.get(ME, 'e'.repeat(64))).toBeNull()
  })
})
