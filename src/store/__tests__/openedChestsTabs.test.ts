/**
 * openedChestsTabs.test.ts: the OPEN list (useOpenedChests) with two tabs open on one
 * device (review of #1335). A "page" is the modules fresh over one localStorage; two
 * tabs are two pages side by side. A write in one tab never drops an OPEN the other
 * kept since it last read, and a tab hears another's OPEN and draws it open.
 */

import 'fake-indexeddb/auto'
import { setMaxListeners } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.setConfig({ testTimeout: 20_000 })

const h = vi.hoisted(() => {
  const mem = new Map<string, string>()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    get length() { return mem.size },
    key: (i: number) => [...mem.keys()][i] ?? null,
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => { mem.set(k, String(v)) },
    removeItem: (k: string) => { mem.delete(k) },
    clear: () => { mem.clear() },
  }
  // Tests run without a DOM: a window to hear another tab's `storage` event on, as a browser's.
  const win = new EventTarget()
  ;(globalThis as { window?: unknown }).window = win
  return { mem, win }
})

// Every page loaded listens on the one window, as every tab would on its own.
setMaxListeners(100, h.win)

const X = 'a1'.repeat(32)
const LOCK = 'c3'.repeat(32)
const KEY = 'onosendai:chests-opened'
const door = (n: number): string => n.toString(16).padStart(64, '0')

/** A tab loaded now: the modules fresh, reading what localStorage holds. */
async function tab() {
  vi.resetModules()
  return import('../useOpenedChests')
}

/** What a browser tells every other tab when one writes `key`. */
function otherTabWrote(key: string | null): void {
  h.win.dispatchEvent(Object.assign(new Event('storage'), { key }))
}

const stored = (): string[] => (JSON.parse(h.mem.get(KEY) ?? '{}') as Record<string, string[]>)[X] ?? []

beforeEach(() => { h.mem.clear() })

describe('the OPEN list across two tabs', () => {
  it("one tab's OPEN is not written over by the other tab's next OPEN", async () => {
    const a = await tab()
    const b = await tab()
    // Both have read the list, empty, before either opens anything.
    expect(a.openedByHand(X, door(1), LOCK)).toBe(false)
    expect(b.openedByHand(X, door(2), LOCK)).toBe(false)
    a.rememberOpened(X, door(1), LOCK, [])
    b.rememberOpened(X, door(2), LOCK, [])
    expect(stored()).toEqual([`${door(1)}:${LOCK}`, `${door(2)}:${LOCK}`])
    // And after a reload both are open.
    const c = await tab()
    expect(c.openedByHand(X, door(1), LOCK)).toBe(true)
    expect(c.openedByHand(X, door(2), LOCK)).toBe(true)
  })

  it("a door carried to a new id in one tab keeps the other tab's OPEN of another door", async () => {
    const a = await tab()
    a.rememberOpened(X, door(1), LOCK, [])
    const b = await tab()
    expect(b.openedByHand(X, door(1), LOCK)).toBe(true)
    a.rememberOpened(X, door(2), LOCK, [])
    b.carryOpened(X, door(1), door(3), LOCK)
    expect(stored()).toEqual([`${door(2)}:${LOCK}`, `${door(3)}:${LOCK}`])
  })

  it("a tab hears another tab's OPEN: it reads the list again and draws the door open", async () => {
    const a = await tab()
    const b = await tab()
    expect(b.openedByHand(X, door(1), LOCK)).toBe(false)
    const before = b.openedVersion()
    const seen = b.useOpenedChests.getState()
    a.rememberOpened(X, door(1), LOCK, [])
    // Not yet told: what it read stands.
    expect(b.openedByHand(X, door(1), LOCK)).toBe(false)
    otherTabWrote(KEY)
    expect(b.openedByHand(X, door(1), LOCK)).toBe(true)
    expect(b.openedVersion()).toBeGreaterThan(before)
    // A fresh record, so everything drawn from it is drawn again.
    expect(b.useOpenedChests.getState()).not.toBe(seen)
  })

  it("a write to another key leaves the tab's list as it read it", async () => {
    const b = await tab()
    expect(b.openedByHand(X, door(1), LOCK)).toBe(false)
    const before = b.openedVersion()
    otherTabWrote('onosendai:something-else')
    expect(b.openedVersion()).toBe(before)
  })
})
