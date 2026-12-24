/**
 * foundStorage.test.ts: bags you have opened, kept in IndexedDB per identity
 * and brought back on the next load before any relay answers (arkinox,
 * 2026-10-13). A page load is a fresh copy of the store module over the
 * same database. The shard store, the inventory, the stars and the relay are
 * stand-ins: what is checked is what reaches addDiscovered, and when.
 */

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { finalizeEvent, generateSecretKey, type NostrEvent } from 'nostr-tools/pure'
import { regionKeyAt } from '../../lib/shardCrypto'
import { bagTemplate, messageInnerTemplate, referenceTo, type Hidden } from '../../lib/hidden'
import { newShard, toPayload } from 'sno-core/shards'
import { staleFinds } from '../../lib/bagVersions'
import { BAGS_STORE, FOUND_DB } from '../../lib/foundDb'

const ME = 'ee'.repeat(32)
const OTHER = 'dd'.repeat(32)
let identity = ME
/** Runs once, right after the next addDiscovered: a test's way to act exactly between two hand-overs. */
let onAdd: (() => void) | null = null
/** Where the player stands, for the nearest-first load (undefined: not known). */
let standing: { x: bigint; y: bigint; z: bigint } | undefined
let discovered: Record<string, Hidden> = {}
const added: Hidden[][] = []
/** How each addDiscovered was asked: watched (by Cyberspace TV) or played. */
const addedHow: Array<{ watched?: boolean } | undefined> = []
let relayAnswers: (filter: unknown) => NostrEvent[] | Promise<NostrEvent[]> = () => []
let held: Record<string, { id: string }> = {}
let starred: Array<{ input: string; plane: number }> = []

/** What the store subscribed to useCyberspace, so a test can switch identity under it. */
type IdentityListener = (s: { identity: { pubkey: string } }, prev: { identity: { pubkey: string } }) => void
let identityListeners: IdentityListener[] = []
vi.mock('../useCyberspace', () => ({
  useCyberspace: {
    getState: () => ({ identity: { pubkey: identity, npub: '' }, position: standing, headPlane: 0, anchor: standing, anchorPlane: 0 }),
    subscribe: (fn: IdentityListener) => { identityListeners.push(fn); return () => undefined },
  },
}))
vi.mock('../useShards', () => ({
  useShards: {
    getState: () => ({
      discovered,
      addDiscovered: (items: Hidden[], how?: { watched?: boolean }) => { added.push(items); addedHow.push(how); for (const h of items) discovered[h.eventId] = h; const hook = onAdd; onAdd = null; hook?.() },
    }),
    setState: (s: { discovered: Record<string, Hidden> }) => { discovered = s.discovered },
  },
}))
vi.mock('../useInventory', () => ({ useInventory: { getState: () => ({ items: held }) } }))
vi.mock('../useStarred', () => ({ useStarred: { getState: () => ({ places: starred }) } }))
vi.mock('../../lib/relay', () => ({ query: async (f: unknown) => relayAnswers(f) }))

type Mod = typeof import('../useFound')
type Cache = typeof import('../../lib/foundCache')

/** A page load: the modules fresh, then the store's load for the identity. */
async function boot(owner = identity): Promise<{ found: Mod; cache: Cache }> {
  vi.resetModules()
  identityListeners = []
  const found = await import('../useFound')
  const cache = await import('../../lib/foundCache')
  await found.useFound.getState().load(owner)
  return { found, cache }
}

const hider = generateSecretKey()
const at = { x: 90_000n, y: 4_000n, z: 71n }
const rk = regionKeyAt(at, 6, 20)

async function bagOf(text: string, createdAt = 100): Promise<NostrEvent> {
  const m = finalizeEvent(messageInnerTemplate(text, at, 0, 5), hider)
  return finalizeEvent(await bagTemplate([m], rk.key, rk.lookupId, 6, createdAt), hider)
}

/** A scan opens this bag in the current page. */
async function find(cache: Cache, found: Mod, outer: NostrEvent): Promise<Hidden[]> {
  const items = await cache.unbagRemembered(outer, rk.key, undefined, undefined, 6)
  await found.flushFound()
  return items
}

const texts = (): string[] => Object.values(discovered).map((h) => h.text ?? '').sort()

beforeEach(() => {
  ;(globalThis as { indexedDB?: unknown }).indexedDB = new IDBFactory()
  identity = ME
  onAdd = null
  standing = undefined
  discovered = {}
  added.length = 0
  addedHow.length = 0
  relayAnswers = () => []
  held = {}
  starred = []
  vi.spyOn(console, 'warn').mockImplementation(() => { /* the tests check what happened */ })
})

afterEach(() => { vi.restoreAllMocks() })

describe('a find survives the reload', () => {
  it('is back on the next load with no relay answering', async () => {
    const a = await boot()
    await find(a.cache, a.found, await bagOf('under the arch'))
    discovered = {}
    await boot()
    expect(texts()).toEqual(['under the arch'])
  })

  it('a relay that is silent removes nothing, load after load', async () => {
    const a = await boot()
    await find(a.cache, a.found, await bagOf('still here'))
    for (let i = 0; i < 3; i++) { discovered = {}; const b = await boot(); await b.found.flushFound() }
    expect(texts()).toEqual(['still here'])
  })

  it('a newer version of the bag replaces the row, and an older one never brings it back', async () => {
    const a = await boot()
    await find(a.cache, a.found, await bagOf('v2', 200))
    await find(a.cache, a.found, await bagOf('v1', 100))
    discovered = {}
    const b = await boot()
    expect(texts()).toEqual(['v2'])
    expect(b.found.loadedRows()).toHaveLength(1)
  })
})

describe('what is dropped', () => {
  it('a row edited in storage does not open, is never shown, and is deleted', async () => {
    const a = await boot()
    await find(a.cache, a.found, await bagOf('genuine'))
    const db = await (await import('../../lib/foundDb')).openFoundDb()
    const { readFound, writeFound } = await import('../../lib/foundDb')
    const [row] = await readFound(db, ME)
    await writeFound(db, [{ ...row, outer: { ...row.outer, content: row.outer.content.slice(0, -4) + 'AAAA' } }])
    db.close()
    discovered = {}
    const b = await boot()
    await b.found.flushFound()
    expect(texts()).toEqual([])
    const db2 = await (await import('../../lib/foundDb')).openFoundDb()
    expect(await readFound(db2, ME)).toEqual([])
    db2.close()
  })

  it('the bag author\'s deletion (kind 5) takes it off the screen and out of storage', async () => {
    const a = await boot()
    const outer = await bagOf('deleted later')
    await find(a.cache, a.found, outer)
    relayAnswers = (f) => ((f as { '#e'?: string[] })['#e']?.includes(outer.id)
      ? [finalizeEvent({ kind: 5, created_at: 300, tags: [['e', outer.id]], content: '' }, hider)]
      : [])
    discovered = {}
    const b = await boot()
    await vi.waitFor(() => expect(b.found.loadedRows()).toHaveLength(0))
    await b.found.flushFound()
    expect(texts()).toEqual([])
    relayAnswers = () => []
    discovered = {}
    await boot()
    expect(texts()).toEqual([])
  })
})

describe('deletions asked about on load, in pieces', () => {
  it('2,600 kept bags go out as 11 requests of at most 250 addresses, never more than 3 at once', async () => {
    const b = await boot()
    const list = Array.from({ length: 2_600 }, (_, i) => {
      const pubkey = (i % 7).toString(16).padStart(2, '0').repeat(32)
      const d = i.toString(16).padStart(64, '0')
      return { rowKey: `${ME}:${pubkey}:${d}`, outer: { id: `e${i.toString(16).padStart(63, '0')}`, pubkey, kind: 33330, created_at: 100, tags: [['d', d]], content: '', sig: '' } } as never
    })
    const byAddress: string[][] = []
    const byId: string[][] = []
    let out = 0
    let most = 0
    relayAnswers = async (f) => {
      const filter = f as { '#a'?: string[]; '#e'?: string[] }
      if (filter['#a']) byAddress.push(filter['#a'])
      if (filter['#e']) byId.push(filter['#e'])
      out++
      most = Math.max(most, out)
      await new Promise((r) => setTimeout(r, 2))
      out--
      return []
    }
    await b.found.pruneDeletionsForTests(ME, list)
    expect(byAddress).toHaveLength(11)
    expect(byId).toHaveLength(11)
    expect(Math.max(...byAddress.map((a) => a.length))).toBeLessThanOrEqual(250)
    expect(Math.max(...byId.map((a) => a.length))).toBeLessThanOrEqual(250)
    expect(new Set(byAddress.flat()).size).toBe(2_600)
    expect(new Set(byId.flat()).size).toBe(2_600)
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThanOrEqual(3)
  })

  /**
   * A kept bag the relays deleted, behind 500 bags of another author whose
   * requests fail: those go out first (sorted by author) and drop nothing,
   * and the batch holding the deleted bag still prunes it.
   */
  async function failedBatches(fail: (filter: { authors: string[] }) => NostrEvent[]): Promise<number> {
    const a = await boot()
    const outer = await bagOf('deleted elsewhere')
    await find(a.cache, a.found, outer)
    const deletion = finalizeEvent({ kind: 5, created_at: 300, tags: [['e', outer.id]], content: '' }, hider)
    const fake = Array.from({ length: 500 }, (_, i) => ({ rowKey: `x${i}`, outer: { id: i.toString(16).padStart(64, 'a'), pubkey: '00'.repeat(32), kind: 33330, created_at: 1, tags: [['d', String(i)]], content: '', sig: '' } }) as never)
    relayAnswers = (f) => {
      const filter = f as { authors: string[]; '#e'?: string[] }
      if (filter.authors.includes('00'.repeat(32))) return fail(filter)
      return filter['#e']?.includes(outer.id) ? [deletion] : []
    }
    await a.found.pruneDeletionsForTests(ME, [...a.found.loadedRows(), ...fake])
    return a.found.loadedRows().length
  }

  it('a request no relay answers (an empty answer, as lib/relay query gives) drops nothing of its own, and the others still prune', async () => {
    expect(await failedBatches(() => [])).toBe(0)
  })

  it('so does a request that throws', async () => {
    expect(await failedBatches(() => { throw new Error('could not query events') })).toBe(0)
  })
})

describe('a deletion a scan was told of', () => {
  it('takes the kept copy out of storage, so it does not open again on the next load', async () => {
    const a = await boot()
    const outer = await bagOf('retracted, relay dropped it')
    await find(a.cache, a.found, outer)
    const address = `33330:${outer.pubkey}:${outer.tags.find((t) => t[0] === 'd')![1]}`
    // Someone else's deletion is not the author's: nothing leaves.
    a.cache.heardDeletions([finalizeEvent({ kind: 5, created_at: 300, tags: [['a', address]], content: '' }, generateSecretKey())])
    await a.found.flushFound()
    expect(a.found.loadedRows()).toHaveLength(1)
    a.cache.heardDeletions([finalizeEvent({ kind: 5, created_at: 300, tags: [['a', address]], content: '' }, hider)])
    await a.found.flushFound()
    expect(a.found.loadedRows()).toHaveLength(0)
    const { openFoundDb, readFound } = await import('../../lib/foundDb')
    const db = await openFoundDb()
    expect(await readFound(db, ME)).toEqual([])
    db.close()
    // The relays silent on the next load: nothing comes back.
    relayAnswers = () => []
    discovered = {}
    await boot()
    expect(texts()).toEqual([])
  })
})

describe('one identity\'s finds are its own', () => {
  it('another identity loads none of them, and its own come back for it', async () => {
    const a = await boot()
    await find(a.cache, a.found, await bagOf('mine'))
    identity = OTHER
    discovered = {}
    const b = await boot(OTHER)
    await find(b.cache, b.found, await bagOf('theirs', 150))
    discovered = {}
    await boot(OTHER)
    expect(texts()).toEqual(['theirs'])
    identity = ME
    discovered = {}
    await boot(ME)
    expect(texts()).toEqual(['mine'])
  })
})

describe('what scans opened belongs to the identity they opened it for', () => {
  it('a change of identity forgets every bag a scan kept, so none is handed back', async () => {
    const a = await boot()
    const outer = await bagOf('under the old key')
    const first = await find(a.cache, a.found, outer)
    expect((await find(a.cache, a.found, outer))[0]).toBe(first[0])
    for (const fn of identityListeners) fn({ identity: { pubkey: OTHER } }, { identity: { pubkey: ME } })
    expect(a.cache.forgetOpened()).toBe(0)
  })
})

describe('the budget', () => {
  it('keeps a bag holding something in ITEMS, or in a starred place, and evicts the oldest other', async () => {
    const a = await boot()
    const lookupB = regionKeyAt({ ...at, x: at.x + 10_000n }, 6, 20)
    const lookupC = regionKeyAt({ ...at, x: at.x + 20_000n }, 6, 20)
    const mk = async (text: string, where: { x: bigint; y: bigint; z: bigint }, key: typeof rk, seen: number): Promise<Hidden[]> => {
      const m = finalizeEvent(messageInnerTemplate(text, where, 0, 5), hider)
      const outer = finalizeEvent(await bagTemplate([m], key.key, key.lookupId, 6, 100), hider)
      vi.spyOn(Date, 'now').mockReturnValue(seen * 1000)
      const items = await a.cache.unbagRemembered(outer, key.key, undefined, undefined, 6)
      vi.mocked(Date.now).mockRestore()
      await a.found.flushFound()
      return items
    }
    const heldItems = await mk('held', at, rk, 1_000)
    await mk('starred', { ...at, x: at.x + 10_000n }, lookupB, 2_000)
    await mk('plain', { ...at, x: at.x + 20_000n }, lookupC, 3_000)
    held = { k: { id: heldItems[0].eventId } }
    starred = [{ input: `${at.x + 10_000n} ${at.y} ${at.z}`, plane: 0 }]
    await a.found.enforceBudgetForTests(0)
    await a.found.flushFound()
    discovered = {}
    await boot()
    expect(texts()).toEqual(['held', 'starred'])
  })
})

describe('a bag Cyberspace TV kept', () => {
  /** TV shows this bag whole, and keeps it as watched (store/useTv reveal). */
  async function watch(cache: Cache, found: Mod, outer: NostrEvent): Promise<void> {
    const { items, refs } = await cache.unbagRecording(outer, rk.key, undefined, undefined, 6)
    cache.rememberBag(outer, rk.key, items, refs, 6, undefined, true)
    await found.flushFound()
  }

  it('comes back on the next load as watched, so no chest in it opens by itself', async () => {
    const a = await boot()
    await watch(a.cache, a.found, await bagOf('seen on TV'))
    discovered = {}
    addedHow.length = 0
    const b = await boot()
    expect(texts()).toEqual(['seen on TV'])
    expect(addedHow).toEqual([{ watched: true }])
    expect(b.found.loadedRows()[0].watched).toBe(true)
  })

  it('is played from the moment the same bag is found in play, at once', async () => {
    const a = await boot()
    const outer = await bagOf('then walked to')
    await watch(a.cache, a.found, outer)
    await find(a.cache, a.found, outer)
    discovered = {}
    addedHow.length = 0
    const b = await boot()
    expect(addedHow).toEqual([undefined])
    expect(b.found.loadedRows()[0].watched).toBeUndefined()
  })

  it('never makes a bag found in play watched', async () => {
    const a = await boot()
    const outer = await bagOf('walked to first')
    await find(a.cache, a.found, outer)
    await watch(a.cache, a.found, outer)
    discovered = {}
    addedHow.length = 0
    await boot()
    expect(addedHow).toEqual([undefined])
  })

  it('waits for the rows to be read, so a played row is never made watched', async () => {
    const a = await boot()
    const outer = await bagOf('walked to, then on TV')
    await find(a.cache, a.found, outer)
    // A new page: TV keeps the same bag before the rows have been read.
    vi.resetModules()
    const found = await import('../useFound')
    const cache = await import('../../lib/foundCache')
    const loading = found.useFound.getState().load(ME)
    const { items, refs } = await cache.unbagRecording(outer, rk.key, undefined, undefined, 6)
    cache.rememberBag(outer, rk.key, items, refs, 6, undefined, true)
    await loading
    await found.flushFound()
    discovered = {}
    addedHow.length = 0
    await boot()
    expect(addedHow).toEqual([undefined])
  })
})


describe('on load, the nearest first and handed over as they open', () => {
  const row = (key: string, seenAt: number, origin?: { x: string; y: string; z: string }, plane: 0 | 1 = 0, height?: number) =>
    ({ rowKey: key, owner: ME, outer: {} as NostrEvent, keyHex: '', refs: {}, itemIds: [], seenAt, ...(origin ? { origin: { at: origin, plane } } : {}), ...(height !== undefined ? { height } : {}) })

  it('orders rows in your plane by distance from where you stand to their region, then the rest most recently seen first', async () => {
    const { nearFirst } = await import('../useFound')
    const here = { x: 1000n, y: 1000n, z: 1000n }
    const rows = [
      row('far', 5, { x: '9000', y: '1000', z: '1000' }),
      row('none-old', 1),
      row('near', 2, { x: '1001', y: '1000', z: '999' }),
      // A big region whose corner is far but which you stand inside: distance 0.
      row('around-you', 3, { x: '0', y: '0', z: '0' }, 0, 12),
      row('other-plane', 9, { x: '1000', y: '1000', z: '1000' }, 1),
      row('none-new', 7),
    ]
    expect(nearFirst(rows, here, 0).map((r) => r.rowKey)).toEqual(['around-you', 'near', 'far', 'other-plane', 'none-new', 'none-old'])
    // Not known where you stand: most recently seen first.
    expect(nearFirst(rows, null, 0).map((r) => r.rowKey)).toEqual(['other-plane', 'none-new', 'far', 'around-you', 'near', 'none-old'])
  })

  it('batches end after 8 rows, then each twice the last', async () => {
    const { endsBatch } = await import('../useFound')
    const ends = Array.from({ length: 130 }, (_, i) => i + 1).filter(endsBatch)
    expect(ends).toEqual([8, 24, 56, 120])
  })

  /** Kept bags in n regions along x, each `step` apart, as earlier scans left them; returns the bag texts by region. */
  async function keepBags(n: number, step = 4_000_000n): Promise<void> {
    const a = await boot()
    for (let i = 0; i < n; i++) {
      const p = { x: 90_000n + BigInt(i) * step, y: 4_000n, z: 71n }
      const k = regionKeyAt(p, 6, 20)
      const m = finalizeEvent(messageInnerTemplate(`bag ${i}`, p, 0, 5), hider)
      const outer = finalizeEvent(await bagTemplate([m], k.key, k.lookupId, 6, 100), hider)
      await a.cache.unbagRemembered(outer, k.key, undefined, { at: { x: (p.x >> 6n) << 6n, y: (p.y >> 6n) << 6n, z: (p.z >> 6n) << 6n }, plane: 0 }, 6)
    }
    await a.found.flushFound()
    discovered = {}
    added.length = 0
  }

  it('a long list reaches the world in pieces: 8, then 16, then the rest', async () => {
    const { FIRST_ROWS } = await import('../useFound')
    const n = FIRST_ROWS + 2 * FIRST_ROWS + 1
    await keepBags(n)
    const b = await boot()
    expect(b.found.loadedRows()).toHaveLength(n)
    expect(added.map((x) => x.length)).toEqual([8, 16, 1])
    expect(texts()).toHaveLength(n)
  })

  it('a row a scan replaced while it waited for its piece is not handed over: only the newer version is in the world', async () => {
    await keepBags(3)
    const a = await boot()
    // Another hider's bag where the first of those stands.
    const builder = generateSecretKey()
    const version = async (text: string, createdAt: number): Promise<NostrEvent> =>
      finalizeEvent(await bagTemplate([finalizeEvent(messageInnerTemplate(text, at, 0, 5), builder)], rk.key, rk.lookupId, 6, createdAt), builder)
    const older = await version('v1', 100)
    // Kept with where its region is, as a scan keeps it: among the nearest rows.
    await a.cache.unbagRemembered(older, rk.key, undefined, { at: { x: (at.x >> 6n) << 6n, y: (at.y >> 6n) << 6n, z: (at.z >> 6n) << 6n }, plane: 0 }, 6)
    await a.found.flushFound()
    discovered = {}
    added.length = 0
    const newer = await version('v2', 200)
    // Standing at it: it is the first row opened, and waits for the piece.
    standing = at
    vi.resetModules()
    identityListeners = []
    const found = await import('../useFound')
    const cache = await import('../../lib/foundCache')
    const hidden = await import('../../lib/hidden')
    const real = hidden.unbag
    let [openedOlder, scanned] = [false, false]
    // The scan lands as the next row opens: after the older version was opened, before the piece is handed over.
    vi.spyOn(hidden, 'unbag').mockImplementation(async (...args: Parameters<typeof real>) => {
      if (args[0].id === older.id) openedOlder = true
      else if (openedOlder && !scanned && args[0].id !== newer.id) {
        scanned = true
        const items = await cache.unbagRemembered(newer, rk.key, undefined, undefined, 6)
        // Filed as a scan files it (useShards dropStale): what an older version of the bag placed goes first.
        for (const id of staleFinds(discovered, [newer], [], new Set(items.map((h) => h.eventId)))) delete discovered[id]
        for (const h of items) discovered[h.eventId] = h
      }
      return real(...args)
    })
    await found.useFound.getState().load(ME)
    await found.flushFound()
    expect([openedOlder, scanned]).toEqual([true, true])
    expect(texts()).toEqual(['bag 0', 'bag 1', 'bag 2', 'v2'])
    expect(found.loadedRows().map((r) => r.outer.id)).toContain(newer.id)
    expect(found.loadedRows().map((r) => r.outer.id)).not.toContain(older.id)
  })

  it('the bags nearest where you stand are in the first piece', async () => {
    await keepBags(12)
    // Standing at the last bag's place: bags 11 down to 4 are the nearest eight.
    standing = { x: 90_000n + 11n * 4_000_000n, y: 4_000n, z: 71n }
    await boot()
    expect(added[0].map((h) => h.text).sort()).toEqual([4, 5, 6, 7, 8, 9, 10, 11].map((i) => `bag ${i}`).sort())
  })

  it('more rows than one read takes (lib/foundDb.ts READ_PAGE): every one back, the nearest still in the first piece', async () => {
    const { READ_PAGE } = await import('../../lib/foundDb')
    const n = READ_PAGE + 4
    await keepBags(n)
    standing = { x: 90_000n + BigInt(n - 1) * 4_000_000n, y: 4_000n, z: 71n }
    const b = await boot()
    expect(b.found.loadedRows()).toHaveLength(n)
    expect(added[0].map((h) => h.text).sort()).toEqual(Array.from({ length: 8 }, (_, i) => `bag ${n - 8 + i}`).sort())
  })

  it('the rows are opened with a frame drawn every 8 ms of it, not in one go', async () => {
    await keepBags(10)
    vi.resetModules()
    identityListeners = []
    const stats = await import('../../lib/taskStats')
    const counting = stats.countTasks()
    const found = await import('../useFound')
    // Each look at the clock is 5 ms on: past the budget every other row.
    let clock = 0
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 5))
    await found.useFound.getState().load(ME)
    expect(found.loadedRows()).toHaveLength(10)
    expect(counting.take().get('yield:found')?.n ?? 0).toBeGreaterThanOrEqual(4)
  })

  it('switching identity mid-load leaves none of the last identity\'s finds, and the old load hands over nothing more', async () => {
    await keepBags(12)
    vi.resetModules()
    identityListeners = []
    const found = await import('../useFound')
    // The switch lands right after the first piece is handed over, before the next row opens.
    onAdd = () => {
      identity = OTHER
      for (const l of identityListeners) l({ identity: { pubkey: OTHER } }, { identity: { pubkey: ME } })
    }
    await found.useFound.getState().load(ME)
    await found.useFound.getState().load(OTHER)
    expect(added.length).toBe(1)
    expect(texts()).toEqual([])
  })
})

describe('bags there is not room for all of (lib/placeRoom.ts)', () => {
  const stone = { ...newShard('stone'), mode: 'points' as const, unit: 4, vertices: [{ p: [0, 0, 0] as [number, number, number], c: [1, 0, 0] as [number, number, number] }] }
  const large = (d: string, by: Uint8Array): NostrEvent => finalizeEvent({ kind: 33331, created_at: 50, tags: [['d', d], ['alt', 'x'.repeat(240_000)]], content: JSON.stringify(toPayload({ ...stone, name: d })) }, by)
  const origin = { at: { x: at.x - (at.x % 64n), y: at.y - (at.y % 64n), z: at.z - (at.z % 64n) }, plane: 0 as const }
  const other = generateSecretKey()

  /** A bag of `n` large pieces by this author, found in the current page. */
  async function findLarge(p: { cache: Cache; found: Mod }, name: string, n: number, by: Uint8Array): Promise<{ outer: NostrEvent; items: Hidden[] }> {
    const pieces = Array.from({ length: n }, (_, i) => large(`${name} ${i}`, by))
    const outer = finalizeEvent(await bagTemplate(pieces.map((o) => referenceTo(o, at, 0, '')), rk.key, rk.lookupId, 6, 100), by)
    const items = await p.cache.unbagRemembered(outer, rk.key, async (r) => pieces.find((e) => r[1].endsWith(`:${e.tags[0][1]}`)) ?? null, origin, 6)
    await p.found.flushFound()
    return { outer, items }
  }

  it('keeps only what was taken in, and gives each author its share again on the next load', async () => {
    standing = at
    const a = await boot()
    // The other's first, so the first author's is what the limit falls on.
    const small = await findLarge(a, 'other', 12, other)
    const { items } = await findLarge(a, 'first', 60, hider)
    expect(small.items).toHaveLength(12)
    expect(items.length).toBeLessThan(40)
    const row = a.found.loadedRows().find((r) => r.outer.pubkey !== small.outer.pubkey)!
    expect(Object.keys(row.refs)).toHaveLength(items.length)
    discovered = {}
    await boot()
    const names = Object.values(discovered).map((h) => h.shard!.name)
    expect(names.filter((n) => n.startsWith('other'))).toHaveLength(12)
    expect(names.length).toBeGreaterThanOrEqual(items.length + 12 - 1)
  }, 60_000)

  it('a star in the cube of a bag read in part keeps its row, wherever in the cube it is', async () => {
    standing = at
    const a = await boot()
    const { items } = await findLarge(a, 'first', 60, hider)
    expect(items.length).toBeLessThan(60)
    // What stands at the star may be what was left out.
    starred = [{ input: `${at.x + 20n} ${at.y} ${at.z}`, plane: 0 }]
    await a.found.enforceBudgetForTests(0)
    expect(a.found.loadedRows()).toHaveLength(1)
    starred = [{ input: `${at.x + 20_000n} ${at.y} ${at.z}`, plane: 0 }]
    await a.found.enforceBudgetForTests(0)
    expect(a.found.loadedRows()).toHaveLength(0)
  }, 60_000)

  it('a held find a later reading of the same bag leaves out still keeps its row', async () => {
    standing = at
    const a = await boot()
    const { outer, items } = await findLarge(a, 'first', 60, hider)
    const kept = a.found.loadedRows()[0].refs
    // Read again in part, without the first of them and with one more.
    const { entryKey } = await import('../../lib/hidden')
    const first = entryKey(items[0].ref!)
    expect(kept[first]).toBeDefined()
    const without = { ...Object.fromEntries(Object.entries(kept).filter(([name]) => name !== first)), 'a:one more': large('one more', hider) }
    a.cache.rememberBag(outer, rk.key, items.slice(1), without, 6, origin, false, true)
    await a.found.flushFound()
    expect(Object.keys(a.found.loadedRows()[0].refs).sort()).toEqual(Object.keys(without).sort())
    held = { k: { id: items[0].eventId } }
    await a.found.enforceBudgetForTests(0)
    expect(a.found.loadedRows()).toHaveLength(1)
  }, 60_000)

  it('an older version of an object, read later, never takes the place of the newer one kept', async () => {
    standing = at
    const a = await boot()
    const { outer, items } = await findLarge(a, 'first', 6, hider)
    const kept = { ...a.found.loadedRows()[0].refs }
    const older = Object.fromEntries(Object.entries(kept).map(([k, ev]) => [k, { ...ev, id: 'f'.repeat(64), created_at: ev.created_at - 1 }]))
    a.cache.rememberBag(outer, rk.key, items, older, 6, origin, false, true)
    await a.found.flushFound()
    expect(a.found.loadedRows()[0].refs).toEqual(kept)
    const newer = Object.fromEntries(Object.entries(kept).map(([k, ev]) => [k, { ...ev, id: 'f'.repeat(64), created_at: ev.created_at + 1 }]))
    a.cache.rememberBag(outer, rk.key, items, newer, 6, origin, false, true)
    await a.found.flushFound()
    expect(a.found.loadedRows()[0].refs).toEqual(newer)
  }, 60_000)
})

describe('a saved find a scan has since read (lib/placeRoom.ts)', () => {
  /** Another connection holds a write on the kept bags: a load's read of them waits behind it until `release`. */
  async function holdTheRows(): Promise<{ release: () => void }> {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(FOUND_DB)
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    return new Promise((on) => {
      const tx = db.transaction([BAGS_STORE], 'readwrite')
      const os = tx.objectStore(BAGS_STORE)
      tx.oncomplete = () => db.close()
      let held = true
      let first = true
      const spin = (): void => {
        os.get('nobody').onsuccess = () => {
          if (first) { first = false; on({ release: () => { held = false } }) }
          if (held) spin()
        }
      }
      spin()
    })
  }

  it('is not opened when a newer version of its bag stands already, and takes nothing of its room', async () => {
    const a = await boot()
    const older = await bagOf('v1', 100)
    await find(a.cache, a.found, older)
    discovered = {}
    const newer = await bagOf('v2', 200)
    vi.resetModules()
    identityListeners = []
    const found = await import('../useFound')
    const cache = await import('../../lib/foundCache')
    const opens = vi.spyOn(await import('../../lib/hidden'), 'unbag')
    // The scan is first: the load has begun, and its read of the rows waits.
    const rows = await holdTheRows()
    const loading = found.useFound.getState().load(ME)
    const items = await cache.unbagRemembered(newer, rk.key, undefined, undefined, 6)
    // Filed as a scan files it (useShards dropStale): what an older version of the bag placed goes first.
    for (const id of staleFinds(discovered, [newer], [], new Set(items.map((h) => h.eventId)))) delete discovered[id]
    for (const h of items) discovered[h.eventId] = h
    rows.release()
    await loading
    await found.flushFound()
    // It saw the scan open the newer one, so it would have seen the older one opened.
    expect(opens.mock.calls.map((c) => c[0].id)).toContain(newer.id)
    expect(opens.mock.calls.map((c) => c[0].id)).not.toContain(older.id)
    expect(texts()).toEqual(['v2'])
    expect(found.loadedRows().map((r) => r.outer.id)).toEqual([newer.id])
  })
})

describe('a door you opened, for its bag (lib/placeRoom.ts openDoors)', () => {
  it('is said by the bag it stands in, until it is closed', async () => {
    const { found } = await boot()
    const { rememberOpened } = await import('../useOpenedChests')
    const lock = 'a1'.repeat(32)
    const door = (id: string, author: string, tags: string[][]): Hidden => ({ eventId: id, bagId: 'b', lookupId: rk.lookupId, author, at, plane: 0, height: 6, createdAt: 1, type: 'chest', chest: { lockPubkey: lock }, inner: { id, tags } } as unknown as Hidden)
    const [a, b, c] = ['a', 'b', 'c'].map((x) => x.repeat(64))
    discovered = { d1: door('d1', a, [['door', '6']]), d2: door('d2', b, [['door', '6']]), box: door('box', c, []) }
    expect(found.openDoors().size).toBe(0)
    for (const id of ['d1', 'd2', 'box']) rememberOpened(ME, id, lock, [])
    // Not the box: nothing stands on it.
    expect([...found.openDoors()]).toEqual([`${a}:${rk.lookupId}`, `${b}:${rk.lookupId}`])
    const { writeClosed } = await import('../closedDoors')
    await writeClosed([{ owner: ME, doorId: 'd1', lock, room: '', shut: true }])
    expect([...found.openDoors()]).toEqual([`${b}:${rk.lookupId}`])
  })
})
